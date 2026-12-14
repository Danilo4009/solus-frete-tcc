// Spans manuais: marcam etapas do negocio dentro do trace de uma requisicao.
// Sem o SDK ligado (telemetria.js), o tracer e no-op e emSpan so executa a funcao.
const { trace, SpanStatusCode } = require('@opentelemetry/api');

const tracer = trace.getTracer('solus-frete');

// Executa fn dentro de um span chamado `nome`. Funciona com funcoes sync e async.
// fn recebe o span, para acrescentar atributos com o resultado (ex.: quantas ofertas).
function emSpan(nome, atributos, fn) {
  return tracer.startActiveSpan(nome, { attributes: atributos }, (span) => {
    const falhou = (erro) => {
      span.recordException(erro);
      span.setStatus({ code: SpanStatusCode.ERROR, message: erro.message });
      span.end();
      throw erro;
    };
    try {
      const r = fn(span);
      if (r && typeof r.then === 'function') {
        return r.then((v) => { span.end(); return v; }, falhou);
      }
      span.end();
      return r;
    } catch (erro) {
      return falhou(erro);
    }
  });
}

module.exports = { emSpan };
