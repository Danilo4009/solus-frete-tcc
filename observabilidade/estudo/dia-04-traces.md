# Dia 4 — Traces

Material completo (versão web): https://claude.ai/artifact/NbF8fpSb1bTaL5sAyg85bL#dia-4

## Objetivo
Ver o caminho completo de uma requisição (rota → regras de negócio → cada query no MySQL)
com o tempo de cada etapa, no Tempo.

## Conceitos
- **Trace**: a história de uma requisição. Tem um `trace_id`.
- **Span**: uma etapa dentro do trace (o handler, uma query, um cálculo). Tem início, fim,
  atributos, status e um pai. Os spans formam uma árvore (cascata, ou *waterfall*).
- **Contexto**: o SDK guarda o span ativo (AsyncLocalStorage); tudo o que roda dentro dele vira filho.
- **Auto-instrumentação**: http, express e mysql2 geram spans sozinhos.
- **Span manual**: marca etapas de negócio que a biblioteca não conhece (`cotacao.montar`).
- **Status de erro**: `recordException` + `setStatus(ERROR)` fazem o span aparecer em `status=error`.

## O que mudou
| Arquivo | Mudança |
|---|---|
| `api/src/telemetria.js` | `MySQL2Instrumentation`: um span por query, com o SQL em `db.query.text`. |
| `api/src/rastreamento.js` | `emSpan(nome, atributos, fn)`: cria um span manual (sync ou async) e trata erros. |
| `api/src/ofertas.js` | Spans `cotacao.montar` (cidade, categoria, ofertas, distância) e `cotacao.selecionar_ofertas`. |
| `api/src/routes/pedidos.js` | Spans `pedido.verificar_compatibilidade` e `pedido.gravar` (a transação). |

## Um pedido de ponta a ponta (≈ 10 ms, 35 spans)
```
POST /pedidos                              9.9 ms
  middleware - autenticar                  0.3 ms
  request handler - /pedidos               8.8 ms
    SELECT (categoria)                     0.5 ms
    pedido.verificar_compatibilidade       0.03 ms
    cotacao.montar                         1.8 ms
      SELECT ×5 (preço, serviços, parceiros)
      cotacao.selecionar_ofertas           0.01 ms
    pedido.gravar                          4.4 ms
      START, SELECT, INSERT ×8, COMMIT (1.7 ms)
    SELECT ×5 (carregar o pedido criado)
```
Leitura: quase metade do tempo é a gravação, e o COMMIT é a operação mais cara.
O servidor refaz a cotação ao criar o pedido (o preço nunca vem do app).

## TraceQL usada
```traceql
{resource.service.name="solus-frete-api" && kind=server && duration > 20ms}   # lentas
{resource.service.name="solus-frete-api" && status=error}                     # com erro
{name="POST /pedidos" && span.http.response.status_code=201}                  # pedidos criados
{name="cotacao.montar" && span.solus.categoria_id=2}                          # atributo próprio
```

## Dashboard
Nova linha **Traces**: requisições mais lentas, requisições com erro e pedidos criados.
O ID de cada linha abre a cascata no Tempo.

## Teste de falha
Com o MySQL parado, `GET /catalogo/veiculos` gerou um trace com status de erro e a exceção
`getaddrinfo ENOTFOUND mysql` no span do handler. Não há span de query: a conexão falhou antes.

## Exercícios
1. Abra um `POST /pedidos` e ache o span mais lento. Faz sentido?
2. Ache uma cotação da categoria Van usando só TraceQL.
3. Por que `selecionar_ofertas` leva microssegundos e `cotacao.montar` leva milissegundos?
4. Crie um span manual em `aplicarCupom` e confira no Tempo.
5. Desafio: do painel de latência (métrica), como chegar num trace lento? (Pesquise "exemplars".)
