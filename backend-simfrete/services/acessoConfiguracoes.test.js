const assert = require('node:assert/strict');
const { test } = require('node:test');
const { criarAcessoConfiguracoes, interpretarPerfis, parametrosDeAplicacao } =
  require('./acessoConfiguracoes');

test('usa o perfil consultado pelo código da sessão e aplica a lista atual a cada consulta', async () => {
  let lista = '9000, 545';
  let codigoPerfil = '545';
  const acesso = criarAcessoConfiguracoes({
    async get(rota, { params }) {
      assert.equal(rota, 'parsConf');
      return params.offset === 0
        ? { data: { items: [{ seq_conf: 5, des_conf: 'EMPRESA_NOME', parametro: 'Empresa', txt_observacao: 'Nota' }], hasMore: true } }
        : { data: { items: [{ seq_conf: 100, des_conf: 'PERFIS_ACESSO_CONFIGURACOES', parametro: lista }] } };
    }
  }, async codigoPessoa => {
    assert.equal(codigoPessoa, 12510);
    return { cod_perfil: codigoPerfil };
  });

  const delegado = await acesso.consultar(12510);
  assert.equal(delegado.permitido, true);
  assert.deepEqual(parametrosDeAplicacao(delegado.items), [{ seq_conf: 5, des_conf: 'EMPRESA_NOME', parametro: 'Empresa' }]);

  lista = '9000';
  assert.equal((await acesso.consultar(12510)).permitido, false);
  codigoPerfil = 9000;
  assert.equal((await acesso.consultar(12510)).permitido, true);
  lista = '545';
  assert.equal((await acesso.consultar(12510)).permitido, false);
  lista = '9000,inválido';
  assert.equal((await acesso.consultar(12510)).permitido, false);
});

test('sem o parâmetro 100, nenhum perfil pode acessar', async () => {
  const acesso = criarAcessoConfiguracoes({
    get: async () => ({ data: { items: [] } })
  }, async codigo => ({ cod_perfil: codigo }));
  assert.equal((await acesso.consultar(9000)).permitido, false);
  assert.equal((await acesso.consultar(545)).permitido, false);
  assert.deepEqual([...interpretarPerfis('9000, 545, 9000')], [9000, 545]);
  assert.equal(interpretarPerfis('9000,'), null);
});
