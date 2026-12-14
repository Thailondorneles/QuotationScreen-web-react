const ID_PERFIS_CONFIGURACOES = 100;
const CHAVE_PERFIS_CONFIGURACOES = 'PERFIS_ACESSO_CONFIGURACOES';

const chavesAplicacao = new Set([
  'EMPRESA_NOME', 'EMPRESA_TELEFONE', 'EMPRESA_EMAIL',
  'PROPOSTA_VALIDADE_DIAS', 'PROPOSTA_TITULO', 'PROPOSTA_COR_PRINCIPAL', 'PROPOSTA_LOGO',
  'SOBRA_MINIMA_MMT_ITEM', 'SOBRA_MINIMA_AC_ITEM', 'SOBRA_MINIMA_TOTAL_AC', 'SOBRA_MINIMA_TOTAL_GERAL',
  'SOBRA_CLASSES_MMT', 'SOBRA_CLASSES_AC', 'CLIENTE_COMPRA_RECENTE_DIAS', 'HISTORICO_COMPRAS_POR_ITEM',
  'AMBIENTE_COR_PRINCIPAL'
]);

function interpretarPerfis(valor) {
  const codigos = String(valor ?? '').split(',').map(codigo => codigo.trim());
  if (codigos.some(codigo => !/^[1-9]\d*$/.test(codigo) || !Number.isSafeInteger(Number(codigo)))) return null;
  return new Set(codigos.map(Number));
}

function criarAcessoConfiguracoes(api, consultarPerfil) {
  async function listarParametros() {
    const items = [];
    while (true) {
      const { data } = await api.get('parsConf', { params: { offset: items.length, limit: 500 } });
      if (!Array.isArray(data?.items) || (data.hasMore === true && !data.items.length)) {
        throw new Error('Resposta inválida dos parâmetros.');
      }
      items.push(...data.items);
      if (data.hasMore !== true) return items;
    }
  }

  async function consultar(codigoPessoa) {
    const [items, perfil] = await Promise.all([listarParametros(), consultarPerfil(codigoPessoa)]);
    const lista = items.find(item => Number(item.seq_conf) === ID_PERFIS_CONFIGURACOES);
    const perfis = String(lista?.des_conf ?? '').trim() === CHAVE_PERFIS_CONFIGURACOES
      ? interpretarPerfis(lista.parametro) : null;
    const codigoPerfil = Number(perfil?.cod_perfil);
    return {
      items,
      permitido: perfis?.has(codigoPerfil) === true
    };
  }

  return { consultar, listarParametros };
}

function parametrosDeAplicacao(items) {
  return items.filter(item => chavesAplicacao.has(String(item.des_conf ?? '').trim().toUpperCase()))
    .map(({ seq_conf, des_conf, parametro }) => ({ seq_conf, des_conf, parametro }));
}

module.exports = {
  criarAcessoConfiguracoes, interpretarPerfis, parametrosDeAplicacao, ID_PERFIS_CONFIGURACOES
};
