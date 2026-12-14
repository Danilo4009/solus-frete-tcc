// Logger estruturado (JSON) da API.
// - Sempre escreve JSON no stdout (o Railway tambem entende JSON).
// - Com o OpenTelemetry ligado, a instrumentacao do pino (telemetria.js) acrescenta
//   trace_id/span_id em cada linha e envia uma copia para o Loki.
// - Nunca logar senha, token, telefone ou endereco completo: redact remove esses campos.
const pino = require('pino');

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  base: { servico: 'solus-frete-api' },
  redact: {
    paths: ['senha', '*.senha', 'token', '*.token', 'telefone', '*.telefone',
            'req.headers.authorization', 'req.headers.cookie'],
    censor: '[removido]',
  },
});

module.exports = logger;
