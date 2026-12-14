// Teste de carga do Solus Frete com k6 (Dia 6).
// Cada usuario virtual (VU) repete o fluxo do app: catalogo -> cotacao -> (as vezes) pedido.
// Uso:
//   k6 run observabilidade/k6/fluxo-pedido.js                       # rampa padrao (ate 40 VUs)
//   k6 run -e PICO=120 observabilidade/k6/fluxo-pedido.js           # pico maior
//   k6 run -e PICO=10 -e DURACAO=3m observabilidade/k6/fluxo-pedido.js   # carga leve e longa
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';

const API = __ENV.API || 'http://localhost:3333';
const PICO = Number(__ENV.PICO || 40);
const DURACAO = __ENV.DURACAO || '1m';
const pedidosCriados = new Counter('pedidos_criados');

export const options = {
  scenarios: {
    rampa: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: Math.ceil(PICO / 2) }, // aquece
        { duration: DURACAO, target: PICO },              // sobe ate o pico
        { duration: '30s', target: PICO },                // segura no pico
        { duration: '15s', target: 0 },                   // desce
      ],
    },
  },
  // Os SLOs do Dia 5 viram criterios de aprovacao do teste
  thresholds: {
    'http_req_duration{rota:cotacao}': ['p(95)<500'],
    'http_req_duration{rota:pedido}': ['p(95)<500'],
    http_req_failed: ['rate<0.01'],
  },
};

const JSON_H = { 'Content-Type': 'application/json' };
const PARADAS = [
  { latitude: -23.5505, longitude: -46.6333, tipo: 'coleta', logradouro: 'Av. Paulista', numero: '1000', cidade: 'Sao Paulo', uf: 'SP' },
  { latitude: -23.5617, longitude: -46.6560, tipo: 'entrega', logradouro: 'Rua Augusta', numero: '500', cidade: 'Sao Paulo', uf: 'SP' },
];
const CARGA = { tipoCarga: 'caixas_pacotes', pesoKg: 20, comprimentoCm: 50, larguraCm: 40, alturaCm: 30, volumes: 2 };

// roda uma vez: faz login e entrega o token para todos os VUs
export function setup() {
  const r = http.post(`${API}/auth/login`, JSON.stringify({ telefone: '11940135904', senha: 'solus123' }), { headers: JSON_H });
  check(r, { 'login ok': (x) => x.status === 200 });
  return { token: r.json('token') };
}

export default function ({ token }) {
  const auth = { ...JSON_H, Authorization: `Bearer ${token}` };

  // 1. abre o app: catalogo de veiculos
  const cat = http.get(`${API}/catalogo/veiculos`, { tags: { rota: 'catalogo' } });
  check(cat, { 'catalogo 200': (r) => r.status === 200 });
  sleep(Math.random() * 2); // pessoa escolhendo

  // 2. cotacao (Carro, Utilitario ou Van)
  const categoriaId = 2 + Math.floor(Math.random() * 3);
  const cot = http.post(`${API}/cotacao`, JSON.stringify({ categoriaId, paradas: PARADAS }), { headers: auth, tags: { rota: 'cotacao' } });
  check(cot, { 'cotacao 200': (r) => r.status === 200 });
  sleep(1 + Math.random() * 2); // pessoa comparando ofertas

  // 3. cerca de 30% das cotacoes viram pedido
  const oferta = cot.status === 200 ? cot.json('ofertas.0') : null;
  if (oferta && Math.random() < 0.3) {
    const ped = http.post(`${API}/pedidos`, JSON.stringify({
      categoriaId, parceiroTipo: oferta.parceiroTipo, parceiroId: oferta.parceiroId,
      paradas: PARADAS, carga: CARGA, formaPagamento: 'pix', aceiteItensProibidos: true,
    }), { headers: auth, tags: { rota: 'pedido' } });
    if (check(ped, { 'pedido 201': (r) => r.status === 201 })) pedidosCriados.add(1);
  }
  sleep(1);
}
