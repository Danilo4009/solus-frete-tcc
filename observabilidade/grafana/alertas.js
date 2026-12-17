// Definicao dos alertas do laboratorio (Dia 5), aplicada por ../aplicar-alertas.sh
// via API de provisionamento do Grafana. Cada regra: consulta PromQL (A) -> limite (C).
const RUNBOOK = 'https://claude.ai/artifact/NbF8fpSb1bTaL5sAyg85bL#runbooks';

function regra({ uid, titulo, expr, condicao, limite, para, severidade, resumo, runbook }) {
  return {
    uid, title: titulo, condition: 'C', for: para, noDataState: 'OK', execErrState: 'Error',
    labels: { severidade, servico: 'solus-frete-api' },
    annotations: { summary: resumo, runbook_url: `${RUNBOOK}-${runbook}` },
    data: [
      { refId: 'A', datasourceUid: 'prometheus', relativeTimeRange: { from: 600, to: 0 },
        model: { refId: 'A', expr, instant: true, range: false } },
      { refId: 'C', datasourceUid: '__expr__', relativeTimeRange: { from: 0, to: 0 },
        model: { refId: 'C', type: 'threshold', expression: 'A',
          conditions: [{ evaluator: { type: condicao, params: [limite] } }] } },
    ],
  };
}

module.exports = {
  pasta: { uid: 'solus-frete', title: 'Solus Frete' },
  contato: {
    uid: 'lab-webhook', name: 'Laboratório (webhook)', type: 'webhook',
    settings: { url: 'http://alertas:8080/grafana', httpMethod: 'POST' },
  },
  // politica: todo alerta vai para o webhook, agrupado por regra; repete a cada 5 min enquanto durar
  politica: { receiver: 'Laboratório (webhook)', group_by: ['alertname'],
    group_wait: '10s', group_interval: '1m', repeat_interval: '5m' },
  grupo: {
    title: 'api-solus-frete', interval: 30, // avalia a cada 30 s
    rules: [
      regra({
        uid: 'solus-banco-fora', titulo: 'Banco de dados indisponível', severidade: 'critico',
        expr: 'min(solus_db_disponivel)', condicao: 'lt', limite: 1, para: '30s', runbook: 'banco',
        resumo: 'A API não consegue falar com o MySQL há mais de 30 s. Cotações e pedidos falham.',
      }),
      regra({
        uid: 'solus-erro-5xx', titulo: 'Taxa de erro 5xx acima de 5%', severidade: 'critico',
        expr: 'sum(rate(http_server_request_duration_seconds_count{http_response_status_code=~"5.."}[2m])) / sum(rate(http_server_request_duration_seconds_count[2m]))',
        condicao: 'gt', limite: 0.05, para: '1m', runbook: 'erros',
        resumo: 'Mais de 5% das requisições estão falhando com erro do servidor.',
      }),
      // Dia 6: criado depois do incidente 2. 20% dos pedidos falhavam e o alerta geral nao via,
      // porque catalogo e cotacao (a maioria das requisicoes) diluiam a taxa para 2,5%.
      regra({
        uid: 'solus-pedidos-falhando', titulo: 'Pedidos falhando (acima de 5%)', severidade: 'critico',
        expr: 'sum(rate(http_server_request_duration_seconds_count{http_route="/pedidos",http_request_method="POST",http_response_status_code=~"5.."}[2m])) / sum(rate(http_server_request_duration_seconds_count{http_route="/pedidos",http_request_method="POST"}[2m]))',
        condicao: 'gt', limite: 0.05, para: '1m', runbook: 'pedidos',
        resumo: 'Mais de 5% das tentativas de criar pedido estão falhando: é receita perdida.',
      }),
      regra({
        uid: 'solus-latencia', titulo: 'Latência p95 acima de 500 ms em cotação/pedidos', severidade: 'aviso',
        expr: 'histogram_quantile(0.95, sum by (le) (rate(http_server_request_duration_seconds_bucket{http_route=~"/cotacao|/pedidos"}[2m])))',
        condicao: 'gt', limite: 0.5, para: '1m', runbook: 'latencia',
        resumo: 'Clientes estão esperando mais de meio segundo para cotar ou pedir frete.',
      }),
      // Blackbox: a sonda externa falhou (fora do ar, timeout, codigo errado ou banco desconectado no /health).
      // Uma serie por alvo, entao o aviso diz QUAL URL caiu (rotulos plataforma e alvo).
      regra({
        uid: 'solus-sonda-falhando', titulo: 'Sonda externa falhando (Blackbox)', severidade: 'critico',
        expr: 'probe_success', condicao: 'lt', limite: 1, para: '1m', runbook: 'sonda',
        resumo: 'Uma URL da plataforma não responde como um usuário espera há mais de 1 min.',
      }),
    ],
  },
};
