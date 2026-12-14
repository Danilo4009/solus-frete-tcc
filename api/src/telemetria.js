// Liga o OpenTelemetry. So e carregado quando OTEL_EXPORTER_OTLP_ENDPOINT esta definido,
// entao a API continua funcionando igual sem o Grafana (ex.: Railway, subir.sh).
// Precisa ser carregado ANTES do express: a instrumentacao "remenda" os modulos no require.
const { NodeSDK } = require('@opentelemetry/sdk-node');
const { PeriodicExportingMetricReader } = require('@opentelemetry/sdk-metrics');
const { OTLPMetricExporter } = require('@opentelemetry/exporter-metrics-otlp-http');
const { HttpInstrumentation } = require('@opentelemetry/instrumentation-http');
const { ExpressInstrumentation } = require('@opentelemetry/instrumentation-express');
const { MySQL2Instrumentation } = require('@opentelemetry/instrumentation-mysql2');
const { PinoInstrumentation } = require('@opentelemetry/instrumentation-pino');
const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-http');
const { OTLPLogExporter } = require('@opentelemetry/exporter-logs-otlp-http');
const { BatchLogRecordProcessor } = require('@opentelemetry/sdk-logs');

const sdk = new NodeSDK({
  // Dia 3: traces ligados para cada log ganhar um trace_id (o Dia 4 explora os traces a fundo)
  traceExporter: new OTLPTraceExporter(),
  // Dia 3: logs enviados em lote ao Collector, que entrega ao Loki
  logRecordProcessors: [new BatchLogRecordProcessor({ exporter: new OTLPLogExporter() })],
  // nome do servico vem de OTEL_SERVICE_NAME; endpoint de OTEL_EXPORTER_OTLP_ENDPOINT
  metricReader: new PeriodicExportingMetricReader({
    exporter: new OTLPMetricExporter(),
    exportIntervalMillis: 10000, // envia a cada 10 s
  }),
  instrumentations: [
    // gera a metrica http.server.request.duration (contagem, erros e latencia por rota)
    new HttpInstrumentation({ ignoreIncomingRequestHook: (req) => req.url === '/health' }),
    new ExpressInstrumentation(), // preenche o atributo http.route (/pedidos/:id)
    // Dia 3: injeta trace_id/span_id nos logs do pino e envia cada log ao OTel (Loki)
    new PinoInstrumentation(),
    // Dia 4: um span por query no MySQL, com o SQL (sem os valores dos parametros)
    new MySQL2Instrumentation(),
  ],
});

sdk.start();
process.on('SIGTERM', () => sdk.shutdown().finally(() => process.exit(0)));
