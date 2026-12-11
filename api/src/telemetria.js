// Liga o OpenTelemetry. So e carregado quando OTEL_EXPORTER_OTLP_ENDPOINT esta definido,
// entao a API continua funcionando igual sem o Grafana (ex.: Railway, subir.sh).
// Precisa ser carregado ANTES do express: a instrumentacao "remenda" os modulos no require.
const { NodeSDK } = require('@opentelemetry/sdk-node');
const { PeriodicExportingMetricReader } = require('@opentelemetry/sdk-metrics');
const { OTLPMetricExporter } = require('@opentelemetry/exporter-metrics-otlp-http');
const { HttpInstrumentation } = require('@opentelemetry/instrumentation-http');
const { ExpressInstrumentation } = require('@opentelemetry/instrumentation-express');

const sdk = new NodeSDK({
  // nome do servico vem de OTEL_SERVICE_NAME; endpoint de OTEL_EXPORTER_OTLP_ENDPOINT
  metricReader: new PeriodicExportingMetricReader({
    exporter: new OTLPMetricExporter(),
    exportIntervalMillis: 10000, // envia a cada 10 s
  }),
  instrumentations: [
    // gera a metrica http.server.request.duration (contagem, erros e latencia por rota)
    new HttpInstrumentation({ ignoreIncomingRequestHook: (req) => req.url === '/health' }),
    new ExpressInstrumentation(), // preenche o atributo http.route (/pedidos/:id)
  ],
});

sdk.start();
process.on('SIGTERM', () => sdk.shutdown().finally(() => process.exit(0)));
