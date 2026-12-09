const { EventEmitter } = require('node:events');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { criarHandlerTributacaoOracle } = require('./tributacaoOracle');

function resposta() {
  const res = new EventEmitter();
  res.status = codigo => { res.codigo = codigo; return res; };
  res.type = tipo => { res.contentType = tipo; return res; };
  res.send = res.json = corpo => { res.corpo = corpo; return res; };
  return res;
}

test('encaminha o POST com JSON e devolve os decimais exatamente como o Oracle enviou', async () => {
  const res = resposta();
  const payload = { codCliente: 1975, itens: [{ seq: 1 }, { seq: 2 }] };
  const data = '{"status":"OK","sobraPercentual":19.35951357924686192468619246861924686192}';
  const unimedApi = {
    post: async (rota, corpo, config) => {
      assert.equal(rota, 'calcularTributacao');
      assert.deepEqual(corpo, payload);
      assert.equal(config.responseType, 'text');
      assert.equal(config.signal.aborted, false);
      return { status: 200, data };
    }
  };
  await criarHandlerTributacaoOracle(unimedApi)({ body: payload }, res);
  assert.equal(res.codigo, 200);
  assert.equal(res.contentType, 'application/json');
  assert.equal(res.corpo, data);
});

test('converte erro de negócio em HTTP 200 e preserva o status de erro enviado pelo ORDS', async () => {
  for (const [status, esperado] of [[200, 422], [400, 400], [500, 500]]) {
    const res = resposta();
    const data = '{"status":"ERRO","erro":"Seq duplicado.","backtrace":"informação interna"}';
    const unimedApi = { post: async () => ({ status, data }) };
    await criarHandlerTributacaoOracle(unimedApi)({}, res);
    assert.equal(res.codigo, esperado);
    assert.deepEqual(res.corpo, { erro: 'Seq duplicado.' });
  }
});

test('cancela a solicitação ao Oracle quando o cliente fecha a conexão', async () => {
  const res = resposta();
  const unimedApi = {
    post: async (_rota, _dados, { signal }) => {
      res.emit('close');
      assert.equal(signal.aborted, true);
      throw new Error('cancelado');
    }
  };
  await criarHandlerTributacaoOracle(unimedApi)({}, res);
  assert.equal(res.codigo, undefined);
});
