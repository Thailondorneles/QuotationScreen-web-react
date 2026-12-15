const assert = require('node:assert/strict');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');
const { test } = require('node:test');
const { setTimeout: esperar } = require('node:timers/promises');
const axios = require('axios');
const express = require('express');
const { criarAcessoPedidos, registrarRotasPedidos } = require('./pedidos');

const pedido = (id, versao, dtaEmissao, campos = {}) => ({
  num_seq_pedido: id, cod_vers_cotacao: versao, dta_emissao: dtaEmissao,
  status_cotacao: 0, num_pedido_matriz: null, num_pedido_filial: null, ...campos
});

test('valida os cinco filtros e preserva datas no formato do contrato', async () => {
  const chamadas = [];
  const acesso = criarAcessoPedidos({ get: async (_recurso, config) => {
    chamadas.push(config.headers);
    return { data: { items: [] } };
  } });
  const casos = [
    [{}, {}],
    [{ id: 1500 }, { id: 1500 }],
    [{ versao: '2' }, { versao: 2 }],
    [{ id: '1500', versao: 2, todasVersoes: 1 }, { id: 1500, versao: 2 }],
    [{ todasVersoes: 1 }, { 'todas-versoes': 1, todas_versoes: 1 }],
    [{ todasVersoes: -1 }, { 'todas-versoes': -1 }],
    [{ id: 1500, todasVersoes: 1, dtaInicio: '2028-02-29' }, { id: 1500, 'todas-versoes': 1, todas_versoes: 1, 'dta-inicio': '2028-02-29' }],
    [{ dtaFim: '2026-12-31' }, { 'dta-fim': '2026-12-31' }],
    [{ dtaInicio: '2026-12-01', dtaFim: '2026-12-31' }, { 'dta-inicio': '2026-12-01', 'dta-fim': '2026-12-31' }],
    [{ id: null, versao: '', dtaInicio: undefined, dtaFim: ' ' }, {}]
  ];
  for (const [filtros, headers] of casos) {
    await acesso.buscarPedidos(filtros);
    assert.deepEqual(chamadas.at(-1), headers);
  }
  for (const filtros of [
    { id: '1.5' }, { id: [1] }, { id: '9007199254740992' }, { versao: 0 }, { todasVersoes: true },
    { dtaInicio: '2026-02-29' }, { dtaFim: '2026-04-31' }, { dtaInicio: '2026-1-1' },
    { dtaInicio: '0000-01-01' }, { dtaInicio: '2026-12-31', dtaFim: '2026-12-01' }
  ]) {
    await assert.rejects(acesso.buscarPedidos(filtros), { status: 400 });
  }
  assert.equal(chamadas.length, casos.length);
});

test('paginação conserva os filtros, usa apenas offset e limit dos links e elimina chaves compostas repetidas', async () => {
  const a = pedido(1500, 1, '2026-12-01');
  const b = pedido(1500, 2, '2026-12-31');
  const c = pedido(1501, 1, '2026-12-31');
  const respostas = [
    { items: [a], offset: 0, limit: 1, links: [{ rel: 'next', href: 'https://exemplo.invalid/outro?offset=3&limit=2&q=ignorar' }] },
    { items: [a, b], offset: 3, limit: 2, hasMore: true },
    { items: [c], offset: 5, limit: 2, hasMore: false }
  ];
  const chamadas = [];
  const acesso = criarAcessoPedidos({ get: async (recurso, config) => {
    chamadas.push({ recurso, ...config });
    return { data: respostas.shift() };
  } });
  assert.deepEqual(await acesso.buscarPedidos({ todasVersoes: 1, dtaFim: '2026-12-31' }), [a, b, c]);
  assert.deepEqual(chamadas.map(chamada => chamada.params), [
    { offset: 0, limit: 500 }, { offset: 3, limit: 2 }, { offset: 5, limit: 2 }
  ]);
  for (const { recurso, headers } of chamadas) {
    assert.equal(recurso, 'EsPePedidos');
    assert.deepEqual(headers, { 'todas-versoes': 1, todas_versoes: 1, 'dta-fim': '2026-12-31' });
  }
});

test('rejeita páginas inconsistentes e resultados fora do sequencial, da versão ou da regra de última versão', async () => {
  const a = pedido(1500, 1, '2026-12-01');
  const b = pedido(1500, 2, '2026-12-31');
  const casos = [
    [{}, { items: [], hasMore: true }],
    [{}, { items: [a], hasMore: true, links: [{ rel: 'next', href: '?offset=0' }] }],
    [{}, { items: [a], offset: 500 }],
    [{}, { items: [a, b] }],
    [{ id: 1501 }, { items: [a] }],
    [{ id: 1500, versao: 2 }, { items: [a] }]
  ];
  for (const [filtros, data] of casos) {
    const acesso = criarAcessoPedidos({ get: async () => ({ data }) });
    await assert.rejects(acesso.buscarPedidos(filtros), { status: 502 });
  }
});

async function servir(app, contexto) {
  const servidor = app.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  contexto.after(() => new Promise(resolve => servidor.close(resolve)));
  return `http://127.0.0.1:${servidor.address().port}`;
}

test('rotas Express consultam e excluem pedidos de teste via ORDS simulado', async contexto => {
  const registros = [
    pedido(1, 1, '2026-12-05T10:00:00'), pedido(1, 2, '2027-01-01T00:00:00'),
    pedido(2, 1, '2026-12-31T23:59:59'),
    pedido(3, 1, '2026-11-30T23:59:59', { num_pedido_filial: '123/1' }), pedido(3, 2, '2026-12-15T12:00:00'),
    pedido(4, 1, '2026-12-15T12:00:00', { status_cotacao: 1 })
  ];
  const ords = express();
  const requisicoes = [];
  ords.get('/EsPePedidos', (req, res) => {
    assert.equal(req.query.q, undefined);
    assert.equal(req.headers['cod-consultor'], undefined);
    const { id, versao, todas_versoes: todas, 'dta-inicio': de, 'dta-fim': ate } = req.headers;
    if (req.headers['todas-versoes'] === '1') assert.equal(todas, '1');
    const encontrados = registros.filter(r => (!id || Number(id) === r.num_seq_pedido) &&
      (versao ? Number(versao) === r.cod_vers_cotacao : Number(todas) === 1 || !registros.some(atual =>
        atual.num_seq_pedido === r.num_seq_pedido && atual.cod_vers_cotacao > r.cod_vers_cotacao)) &&
      (!de || r.dta_emissao.slice(0, 10) >= de) && (!ate || r.dta_emissao.slice(0, 10) <= ate));
    const offset = Number(req.query.offset);
    res.json({ items: encontrados.slice(offset, offset + 1), offset, limit: 1, hasMore: offset + 1 < encontrados.length });
  });
  let leiturasComposicao = 0;
  ords.get('/EsPeItens', (req, res) => {
    const versao = Number(req.get('versao'));
    assert.equal(req.get('id'), '1');
    assert.ok([1, 2].includes(versao));
    leiturasComposicao += 1;
    res.json({ items: [{ num_seq_pedido: 1, cod_vers_cotacao: versao, vlr_unitario: versao === 1 ? 80 : 90 }] });
  });
  ords.get('/EsPeObservacoes', (_req, res) => res.json({ items: [{ num_seq_pedido: 1, cod_vers_cotacao: 2 }] }));
  ords.get('/EsPeEnderecos', (_req, res) => res.json({ items: [] }));
  ords.post('/EsPePedidos', (req, res) => {
    assert.equal(req.get('versao'), undefined);
    assert.equal(req.get('content-length') ?? '0', '0');
    assert.deepEqual(Object.keys(req.query), []);
    const id = Number(req.get('id'));
    requisicoes.push(id);
    if (id === 40) return res.status(400).json({ success: false });
    if (id === 50) return res.status(500).json({ success: false });
    if (id === 60) return res.json({ success: false, mensagem: 'Exclusão recusada.' });
    const versoes = registros.filter(r => r.num_seq_pedido === id);
    if (!versoes.length) return res.status(404).json({ success: false });
    if (versoes.some(r => r.status_cotacao !== 0 || r.num_pedido_matriz !== null || r.num_pedido_filial !== null)) {
      return res.status(409).json({ success: false });
    }
    registros.splice(0, registros.length, ...registros.filter(r => r.num_seq_pedido !== id));
    return res.json({ success: true });
  });

  const app = express();
  const acesso = criarAcessoPedidos(axios.create({ baseURL: await servir(ords, contexto) }));
  app.use('/api', (req, res, next) => req.get('Cookie') === 'sessao=teste' ? next() : res.sendStatus(401));
  registrarRotasPedidos(app, acesso);
  const url = `${await servir(app, contexto)}/api/unimed`;
  const chamar = (caminho, config = {}) => fetch(url + caminho, {
    ...config, headers: { Cookie: 'sessao=teste', 'cod-consultor': '99', ...config.headers }
  });
  const consultar = async caminho => {
    const resposta = await chamar(`/EsPePedidos${caminho}`);
    assert.equal(resposta.status, 200);
    const { items, hasMore } = await resposta.json();
    assert.equal(hasMore, false);
    return items.map(r => `${r.num_seq_pedido}:${r.cod_vers_cotacao}`);
  };

  assert.equal((await fetch(url + '/EsPePedidos?todasVersoes=1')).status, 401);
  assert.deepEqual(await consultar(''), ['1:2', '2:1', '3:2', '4:1']);
  assert.deepEqual(await consultar('?todasVersoes=1'), ['1:1', '1:2', '2:1', '3:1', '3:2', '4:1']);
  assert.deepEqual(await consultar('/1'), ['1:2']);
  assert.deepEqual(await consultar('/1?todasVersoes=1'), ['1:1', '1:2']);
  assert.deepEqual(await consultar('/1?versao=1&todasVersoes=1'), ['1:1']);
  assert.deepEqual(await consultar('?versao=2'), ['1:2', '3:2']);
  assert.deepEqual(await consultar('?dtaInicio=2026-12-31'), ['1:2', '2:1']);
  assert.deepEqual(await consultar('?dtaFim=2026-12-31&q=ignorar'), ['2:1', '3:2', '4:1']);
  assert.deepEqual(await consultar('?dtaInicio=2026-12-31&dtaFim=2026-12-31'), ['2:1']);
  assert.deepEqual(await consultar('?dataInicio=31/12/2026&dataFim=31/12/2026'), ['2:1']);
  assert.deepEqual(await consultar('?todasVersoes=1&dtaFim=2026-12-05'), ['1:1', '3:1']);
  assert.equal((await chamar('/EsPePedidos?dtaInicio=2026-12-31&dtaFim=2026-12-01')).status, 400);
  assert.equal((await chamar('/EsPePedidos/500')).status, 404);
  assert.equal((await chamar('/EsPePedidos/1?versao=9')).status, 404);

  const historico = await (await chamar('/EsPePedidos/1?versao=1&incluirDados=1')).json();
  assert.equal(historico.items[0].cod_vers_cotacao, 1);
  assert.deepEqual(historico.secoes.EsPeItens.items, [
    { num_seq_pedido: 1, cod_vers_cotacao: 1, vlr_unitario: 80 }
  ]);
  assert.match(historico.secoes.EsPeObservacoes.erro, /chave da versão solicitada/);
  assert.deepEqual(historico.secoes.EsPeEnderecos.items, []);
  const atual = await (await chamar('/EsPePedidos/1?incluirDados=1')).json();
  assert.equal(atual.secoes.EsPeItens.items[0].vlr_unitario, 90);
  assert.deepEqual(atual.secoes.EsPeEnderecos.items, []);
  assert.equal((await chamar('/EsPePedidos/1?versao=9&incluirDados=1')).status, 404);
  assert.equal((await chamar('/EsPePedidos?incluirDados=1')).status, 400);
  assert.equal(leiturasComposicao, 2);

  const excluir = caminho => chamar(`/EsPePedidos${caminho}`, { method: 'DELETE' });
  assert.equal((await excluir('')).status, 400);
  assert.equal((await excluir('/0')).status, 400);
  assert.equal((await excluir('/40')).status, 400);
  assert.equal((await excluir('/55')).status, 404);
  assert.equal((await excluir('/3')).status, 409);
  assert.equal((await excluir('/4')).status, 409);
  assert.equal((await excluir('/50')).status, 500);
  assert.equal((await excluir('/60')).status, 502);
  assert.equal((await excluir('/1?versao=1')).status, 400);
  assert.equal((await excluir('/1')).status, 200);
  assert.deepEqual(await consultar('?todasVersoes=1'), ['2:1', '3:1', '3:2', '4:1']);
  assert.deepEqual(requisicoes, [40, 55, 3, 4, 50, 60, 1]);
});

test('cópia preserva rascunho anterior e retoma a nova versão após uma falha de gravação', async () => {
  const anterior = [pedido(12, 1, '2026-11-01', { status_cotacao: 1, vlr_frete: 5 }), pedido(12, 2, '2026-12-01', { vlr_frete: 15 })];
  const versoes = [...anterior];
  const chamadas = [];
  let falhaObservacoes = true;
  const acesso = criarAcessoPedidos({
    get: async (recurso, { headers } = {}) => {
      assert.equal(recurso, 'EsPePedidos');
      assert.equal(headers.id, 12);
      const versao = headers.versao ? versoes.find(item => item.cod_vers_cotacao === headers.versao) : versoes.at(-1);
      return { data: { items: versao ? [versao] : [] } };
    },
    post: async (recurso, corpo) => {
      chamadas.push([recurso, corpo]);
      if (recurso === 'EsPePedidosIns') {
        assert.equal(corpo.versaoOrigem, 1);
        assert.equal(corpo.versaoEsperada, 2);
        versoes.push(pedido(12, 3, '2026-12-01', { vlr_frete: corpo.vlrFrete }));
        return { data: { success: true, action: 'NEW_VERSION', numSeqPedido: 12, versaoAtual: 3, statusCotacao: 0 } };
      }
      if (recurso === 'EsPeObservacoes' && falhaObservacoes) throw new Error('Falha simulada');
      return { data: { sucesso: true } };
    }
  });
  const dados = {
    chave: 'c1b2ed12-4439-4d88-ab13-c42f6a322d9d', versaoOrigem: '1', cabecalho: { numSeqPedido: 12, vlrFrete: 5 },
    itens: [{ numItem: 1 }], observacoes: [{ numSeqObs: 1 }], endereco: { desLogradouro: 'Rua do teste' }
  };
  await assert.rejects(acesso.salvarNovaVersao(dados, 1), { status: 502, message: /versão 3 foi criada/ });
  falhaObservacoes = false;
  assert.deepEqual(await acesso.salvarNovaVersao(dados, 1), { numSeqPedido: 12, versaoAtual: 3 });
  assert.deepEqual(await acesso.salvarNovaVersao(dados, 1), { numSeqPedido: 12, versaoAtual: 3 });
  assert.deepEqual(versoes.slice(0, 2), anterior);
  assert.equal(versoes.length, 3);
  assert.deepEqual(chamadas, [
    ['EsPePedidosIns', { ...dados.cabecalho, versaoOrigem: 1, versaoEsperada: 2 }],
    ['EsPeItens', { numSeqPedido: 12, itens: dados.itens }],
    ['EsPeObservacoes', { numSeqPedido: 12, observacoes: dados.observacoes }],
    ['EsPeObservacoes', { numSeqPedido: 12, observacoes: dados.observacoes }],
    ['EsPeEnderecos', { numSeqPedido: 12, endereco: dados.endereco }]
  ]);
});

test('servidor completo cria, edita e integra a versão atual com sessão e ERP simulados', async contexto => {
  const ords = express();
  ords.use(express.json());
  const cotacoes = [];
  const gravacoes = [];
  const consultas = [];
  let hash;
  let enviosErp = 0;
  ords.post('/auth/login', (req, res) => {
    hash = req.body.token_hash;
    res.json({ success: true, cod_pessoa: 111 });
  });
  ords.post('/auth/sessao/validar', (req, res) => {
    assert.equal(req.body.token_hash, hash);
    res.json({ cod_pessoa: 111, validade_ms: 100000 });
  });
  ords.get('/parsConf', (_req, res) => res.json({ items: [] }));
  const calculos = [];
  // Sobra de 2%: abaixo do mínimo geral (6%), então o pedido precisa ir em situação 70.
  ords.post('/calcularTributacao', (req, res) => {
    calculos.push(req.body);
    const [item] = req.body.itens;
    const valores = { valorVendaTotal: 1195, totalIva: 45.56, totalComIva: 1240.56, sobraReal: 23.9, sobraPercentual: 2 };
    res.json({
      status: 'OK',
      items: [{
        seq: item.seq, codItem: item.codItem, codUnidade: item.codUnidade, quantidade: item.quantidade, selecionado: true,
        semTributacao: false, icmsProvisorio: false, statusIva: 'CALCULADO', componentesBases: {}, codListaPreco: 1,
        precoUnitarioOriginal: 24.0445, precoUnitarioNegociado: item.precoUnitarioNegociado,
        custoUnitarioMedio: item.custoUnitarioMedio, ...valores,
        tributos: Object.fromEntries(['icms', 'ipi', 'fcp', 'difal', 'st', 'pis', 'cofins', 'icmsDesonerado', 'cbs', 'ibsUf', 'ibsMun']
          .map(chave => [chave, { valor: 0 }]))
      }],
      totaisUnidade: [{
        codUnidade: 201, statusIva: 'CALCULADO', freteCustoRateado: 0, freteCobradoNaNota: 0, fretePercentual: null, ...valores
      }]
    });
  });
  ords.get('/listaPreco/1/11028', (_req, res) => res.json({ items: [{ tip_aplicacao: '0' }] }));
  ords.get('/itensClassificacao/11028', (_req, res) => res.json({ items: [{ cod_item: 11028, des_geral: 'C' }] }));
  ords.get('/DefinePortador/201/140/1/1975', (_req, res) => res.json({ codPortador: 341, codPosicao: 5 }));
  ords.post('/EsPePedidosIns', (req, res) => {
    assert.equal(req.body.versaoOrigem, undefined);
    assert.equal(req.body.versaoEsperada, undefined);
    const atual = cotacoes.at(-1);
    if (atual?.status_cotacao === 0) {
      atual.vlr_frete = req.body.vlrFrete;
      return res.json({ success: true, action: 'UPDATE', numSeqPedido: atual.num_seq_pedido, versaoAtual: atual.cod_vers_cotacao });
    }
    const nova = pedido(req.body.numSeqPedido, cotacoes.length + 1, '2026-12-10', { vlr_frete: req.body.vlrFrete });
    cotacoes.push(nova);
    return res.json({ success: true, action: 'INSERT', numSeqPedido: nova.num_seq_pedido, versaoAtual: nova.cod_vers_cotacao });
  });
  for (const recurso of ['EsPeItens', 'EsPeObservacoes', 'EsPeEnderecos']) {
    ords.post(`/${recurso}`, (req, res) => {
      gravacoes.push([recurso, req.body.numSeqPedido]);
      res.json({ sucesso: true });
    });
  }
  ords.get('/EsPePedidos', (req, res) => {
    consultas.push(req.get('id'));
    const atual = cotacoes.at(-1);
    res.json({ items: atual && Number(req.get('id')) === atual.num_seq_pedido ? [atual] : [] });
  });
  ords.post('/erp', (req, res) => {
    enviosErp += 1;
    assert.equal(req.get('x-nl-token'), 'token-ficticio');
    assert.equal(req.body.numSeqPedido, undefined);
    assert.equal(req.body.pePedidos.numPedido, '-1');
    assert.equal(req.body.pePedidos.peObservacoes.find(obs => obs.numSeq === 99).txtObs, '1500');
    assert.equal(req.body.usuario, '111');
    assert.equal(req.body.tributacao, undefined);
    assert.equal(req.body.pePedidos.codSituacao, 70);
    assert.equal(req.body.pePedidos.codPortador, '341');
    assert.equal(req.body.pePedidos.codPosicao, '5');
    assert.equal(req.body.pePedidos.vlrDesconto, undefined);
    res.json({ sucesso: true });
  });
  ords.post('/EsPePedidosIntegracaoLog', (req, res) => {
    gravacoes.push(['log', req.body.numSeq]);
    assert.equal(req.body.status, 'INTEGRADO');
    assert.equal(req.body.usuario, '111');
    assert.equal(JSON.parse(req.body.payload).usuario, '111');
    res.json({ success: true });
  });
  ords.post('/EsPePedidos/integracao', (req, res) => {
    cotacoes.at(-1).num_pedido_matriz = req.body.numPedidoMatriz;
    cotacoes.at(-1).status_cotacao = 1;
    res.json({ success: true });
  });

  const destino = await servir(ords, contexto);
  const reserva = net.createServer().listen(0, '127.0.0.1');
  await once(reserva, 'listening');
  const porta = reserva.address().port;
  await new Promise(resolve => reserva.close(resolve));
  const api = `http://127.0.0.1:${porta}`;
  const servidor = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
    env: {
      ...process.env, PORT: String(porta), HOST: '127.0.0.1', NO_PROXY: '127.0.0.1',
      UNIMED_API_BASE_URL: destino, AUTH_ORDS_BASE_URL: destino, AUTH_APP_ORIGIN: api, AUTH_ORDS_AUTHORIZATION: '',
      SIMFRETE_USER: 'teste', SIMFRETE_PASS: 'teste', ERP_PEDIDOS_URL: `${destino}/erp`,
      ERP_NL_TOKEN: 'token-ficticio', ERP_NL_APLICACAO: 'teste'
    },
    stdio: 'ignore'
  });
  contexto.after(async () => {
    if (servidor.exitCode !== null || servidor.signalCode !== null) return;
    const fechado = once(servidor, 'exit');
    servidor.kill();
    await fechado;
  });

  let disponivel = false;
  for (let tentativa = 0; tentativa < 50 && servidor.exitCode === null; tentativa += 1) {
    const resposta = await fetch(`${api}/health`).catch(() => null);
    if (resposta?.ok) { disponivel = true; break; }
    await esperar(50);
  }
  assert.ok(disponivel, 'O Express de teste não iniciou.');
  const post = (recurso, body, cookie) => fetch(`${api}/api/${recurso}`, {
    method: 'POST', headers: { Origin: api, 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
    body: JSON.stringify(body)
  });
  const sessao = await post('auth/login', { usuario: 'teste', senha: 'ficticia' });
  assert.equal(sessao.status, 204);
  const cookie = sessao.headers.get('set-cookie').split(';')[0];
  const atual = async () => {
    const resposta = await fetch(`${api}/api/unimed/EsPePedidos/1500`, { headers: { Cookie: cookie } });
    assert.equal(resposta.status, 200);
    return (await resposta.json()).items[0];
  };

  for (const [acao, vlrFrete] of [['INSERT', 8], ['UPDATE', 20]]) {
    const resposta = await post('unimed/EsPePedidosIns', { numSeqPedido: 1500, vlrFrete }, cookie);
    assert.equal(resposta.status, 200);
    assert.equal((await resposta.json()).action, acao);
    for (const recurso of ['EsPeItens', 'EsPeObservacoes', 'EsPeEnderecos']) {
      assert.equal((await post(`unimed/${recurso}`, { numSeqPedido: 1500 }, cookie)).status, 200);
    }
    assert.equal((await atual()).cod_vers_cotacao, 1);
    assert.equal(cotacoes.at(-1).vlr_frete, vlrFrete);
  }
  assert.equal(cotacoes.length, 1);

  // O navegador manda situação 6, portador próprio e um campo extra: o backend recalcula e define tudo.
  // O usuário enviado também é ignorado: vale o cod_pessoa da sessão (111).
  const tributacao = {
    codCliente: 1975, codOper: 140, codCondPgto: 1,
    itens: [{
      seq: 1, codItem: 11028, codUnidade: 201, quantidade: 50, selecionado: 1, precoUnitarioNegociado: 23.9,
      custoUnitarioMedio: 16.2957, freteCustoRateado: 0, freteCobradoNaNota: 0, tipoCobranca: 'CIF'
    }]
  };
  const pePedidos = {
    codEmp: '01', codUnidade: 201, numPedido: '-1', numSeqConf: 2, codCompl: 0, codSituacao: 6,
    dtaEmissao: '14/12/2026', dtaDigitacao: '14/12/2026', tipFrete: 1, indDestaqueFrete: 1, vlrFrete: '0,0000',
    codCondPgto: '1', codOper: '140', indConsumidor: 0, codCliente: '1975', tipTransacao: 1,
    codPortador: '1', codPosicao: '1', vlrDesconto: '99',
    peItens: [{
      codItem: '11028', codLista: '1', codReserva: 7, qtdNegociada: 50, vlrUniBruto: '23,9000',
      vlrMedioUnitario: '16,2957', codUnidadeRetira: 201, tipTransacao: 1, qtdReservada: 50, indVlrAlterado: 0, numItem: 1
    }]
  };
  const semCalculo = await post('pedidos/enviar-erp', { numSeqPedido: 1500, pePedidos }, cookie);
  assert.equal(semCalculo.status, 400);
  assert.deepEqual(await semCalculo.json(), {
    sucesso: false, numSeq: 1500, etapa: 'validar_cotacao',
    erro: 'A tela está desatualizada. Atualize a página (F5) e envie o pedido novamente.'
  });
  const obterEnvio = () => post('pedidos/enviar-erp', {
    numSeqPedido: 1500, usuario: 'forjado', tributacao, pePedidos
  }, cookie);
  const envio = await obterEnvio();
  assert.equal(envio.status, 200);
  const retornoEnvio = await envio.json();
  assert.equal(retornoEnvio.logRegistrado, true);
  assert.equal(retornoEnvio.codSituacao, 70);
  assert.deepEqual(calculos, [tributacao]);
  assert.equal((await post('unimed/EsPePedidos/integracao', { numSeqPedido: 1500, numPedidoMatriz: '200/1' }, cookie)).status, 200);
  const repeticao = await obterEnvio();
  assert.equal(repeticao.status, 200);
  assert.equal((await repeticao.json()).jaIntegrado, true);
  assert.equal((await atual()).num_pedido_matriz, '200/1');
  assert.equal(enviosErp, 1);
  assert.equal(calculos.length, 1);
  assert.deepEqual(consultas, Array(6).fill('1500'));
  assert.deepEqual(gravacoes, [
    ['EsPeItens', 1500], ['EsPeObservacoes', 1500], ['EsPeEnderecos', 1500],
    ['EsPeItens', 1500], ['EsPeObservacoes', 1500], ['EsPeEnderecos', 1500], ['log', 1500]
  ]);
});
