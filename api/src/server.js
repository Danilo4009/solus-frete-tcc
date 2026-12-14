require('dotenv').config();
// telemetria primeiro: precisa instrumentar o express antes dele ser carregado
if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT) require('./telemetria');
const express = require('express');
const cors = require('cors');
const pinoHttp = require('pino-http');
const { pool } = require('./db');
const logger = require('./logger');

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

// Um log por requisicao, ao terminar: metodo, url, status e tempo (responseTime em ms).
// O nivel segue o status: 5xx = error, 4xx = warn, resto = info. /health nao gera log.
app.use(pinoHttp({
  logger,
  autoLogging: { ignore: (req) => req.url === '/health' },
  customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error'
    : res.statusCode >= 400 ? 'warn' : 'info'),
  customSuccessMessage: (req, res) => `${req.method} ${req.originalUrl} ${res.statusCode}`,
  customErrorMessage: (req, res) => `${req.method} ${req.originalUrl} ${res.statusCode}`,
  serializers: {
    req: (req) => ({ method: req.method, url: req.url }),
    res: (res) => ({ statusCode: res.statusCode }),
  },
}));

// Dia 5 (laboratorio): atraso artificial para testar o alerta de latencia.
// So existe quando LAB_LATENCIA_MS > 0; em producao a variavel nao e definida.
const atrasoLab = Number(process.env.LAB_LATENCIA_MS || 0);
if (atrasoLab > 0) {
  logger.warn({ atrasoMs: atrasoLab }, 'LAB: atraso artificial ligado em /cotacao e /pedidos');
  app.use(['/cotacao', '/pedidos'], (_req, _res, next) => setTimeout(next, atrasoLab));
}

// Dia 6 (laboratorio): erro 500 em uma fracao dos POST /pedidos, simulando uma falha intermitente.
// LAB_ERRO_PCT=20 -> cerca de 20% dos pedidos falham. Desligado por padrao.
const erroLabPct = Number(process.env.LAB_ERRO_PCT || 0);
if (erroLabPct > 0) {
  logger.warn({ erroPct: erroLabPct }, 'LAB: erro intermitente ligado em POST /pedidos');
  app.post('/pedidos', (_req, _res, next) => {
    if (Math.random() * 100 < erroLabPct) return next(new Error('LAB: falha intermitente simulada no gateway de pagamento'));
    next();
  });
}

app.get('/health', async (_req, res) => {
  try {
    const conn = await pool.getConnection();
    await conn.ping();
    conn.release();
    res.json({ status: 'ok', banco: 'conectado' });
  } catch (erro) {
    res.status(503).json({ status: 'erro', banco: 'indisponivel', detalhe: erro.message });
  }
});

app.use('/auth',      require('./routes/auth'));
app.use('/catalogo',  require('./routes/catalogo'));
app.use('/cotacao',   require('./routes/cotacao'));
app.use('/enderecos', require('./routes/enderecos'));
app.use('/pedidos',   require('./routes/pedidos'));
app.use('/perfil',    require('./routes/perfil'));

app.use((_req, res) => res.status(404).json({ erro: 'Rota não encontrada' }));

app.use((erro, req, res, _next) => {
  if (erro.status) return res.status(erro.status).json({ erro: erro.message });
  req.log.error({ err: erro }, 'Erro nao tratado');
  res.status(500).json({ erro: 'Erro interno', detalhe: erro.message });
});

const porta = Number(process.env.PORT || 3333);
app.listen(porta, () => logger.info({ porta }, 'Solus Frete API no ar'));
