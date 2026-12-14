// Metricas de negocio do Solus Frete.
// Usa so a @opentelemetry/api: sem o SDK ligado (telemetria.js), tudo vira no-op.
const { metrics } = require('@opentelemetry/api');
const { pool } = require('./db');

const meter = metrics.getMeter('solus-frete');

const cotacoes = meter.createCounter('solus_cotacoes', {
  description: 'Cotacoes calculadas',
});
const ofertasPorCotacao = meter.createHistogram('solus_cotacao_ofertas', {
  description: 'Quantidade de ofertas devolvidas por cotacao',
  advice: { explicitBucketBoundaries: [0, 1, 2, 4, 6, 8, 10] },
});
const pedidosCriados = meter.createCounter('solus_pedidos_criados', {
  description: 'Pedidos criados com sucesso',
});
const pedidosRecusados = meter.createCounter('solus_pedidos_recusados', {
  description: 'Pedidos recusados na validacao',
});
const valorPedido = meter.createHistogram('solus_pedido_valor', {
  description: 'Valor total do pedido',
  unit: 'BRL',
  advice: { explicitBucketBoundaries: [25, 50, 100, 200, 400, 800, 1600, 3200] },
});

// Gauges observaveis: o SDK pergunta o valor a cada exportacao.
// pool.pool e o pool "de baixo" do mysql2; os campos com _ sao internos, por isso o try.
meter.createObservableGauge('solus_db_conexoes', {
  description: 'Conexoes do pool MySQL por estado',
}).addCallback((r) => {
  try {
    const total = pool.pool._allConnections.length;
    const livres = pool.pool._freeConnections.length;
    r.observe(total - livres, { estado: 'em_uso' });
    r.observe(livres, { estado: 'livre' });
  } catch { /* versao do mysql2 mudou os campos internos */ }
});

// Dia 5: disponibilidade do banco como metrica (1 = respondeu ao ping, 0 = fora).
// O /health so responde a quem pergunta; o alerta precisa de um numero continuo no Prometheus.
// So pinga com a telemetria ligada, para nao gerar consultas extras no Railway.
let bancoOk = 1;
if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) {
  setInterval(async () => {
    try {
      const conn = await pool.getConnection();
      await conn.ping();
      conn.release();
      bancoOk = 1;
    } catch {
      bancoOk = 0;
    }
  }, 5000).unref();
}
meter.createObservableGauge('solus_db_disponivel', {
  description: '1 se o MySQL respondeu ao ultimo ping, 0 se nao',
}).addCallback((r) => r.observe(bancoOk));

module.exports = {
  registrarCotacao({ cidade, categoria, ofertas }) {
    cotacoes.add(1, { cidade: cidade || 'desconhecida', categoria: String(categoria) });
    ofertasPorCotacao.record(ofertas, { cidade: cidade || 'desconhecida' });
  },
  registrarPedido({ categoria, parceiroTipo, valor }) {
    const attrs = { categoria, parceiro_tipo: parceiroTipo };
    pedidosCriados.add(1, attrs);
    valorPedido.record(Number(valor) || 0, attrs);
  },
  registrarRecusa(motivo) {
    pedidosRecusados.add(1, { motivo });
  },
};
