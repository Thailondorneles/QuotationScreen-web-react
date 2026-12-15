// Os códigos da carteira de cada representante ficam guardados por alguns minutos.
// Assim a validação de cada requisição não relê a carteira inteira no ORDS.
const TTL_CARTEIRA_MS = 5 * 60 * 1000;

function criarConsultaCarteira(api, { ttlCarteira = TTL_CARTEIRA_MS, agora = Date.now } = {}) {
  const carteiras = new Map();
  const paginasEmAndamento = new Map();

  async function consultarEscopo(recurso, params, representante) {
    const resposta = await api.get(recurso, { params: { ...params, cod_rep_externo: representante } });
    if (!Array.isArray(resposta.data?.items) || resposta.data.items.some(
      item => String(item?.cod_rep_externo ?? '').trim() !== String(representante)
    )) {
      throw new Error('Resposta do ORDS fora do escopo do representante.');
    }
    return resposta;
  }

  function consultarPaginaClientes(params, representante) {
    const chave = JSON.stringify([representante, params.offset ?? 0, params.limit]);
    if (paginasEmAndamento.has(chave)) return paginasEmAndamento.get(chave);
    const consulta = consultarEscopo('clientes', params, representante)
      .finally(() => paginasEmAndamento.delete(chave));
    paginasEmAndamento.set(chave, consulta);
    return consulta;
  }

  async function lerCodigosCarteira(representante) {
    const clientes = new Set();
    let offset = 0;
    while (true) {
      const { data } = await consultarPaginaClientes({ offset: String(offset), limit: '500' }, representante);
      for (const item of data.items) clientes.add(String(item.cod_pessoa));
      if (data.hasMore !== true) return clientes;
      if (!data.items.length) throw new Error('Paginacao invalida da carteira.');
      offset += data.items.length;
    }
  }

  // Compartilha a leitura em andamento e guarda o resultado; falhas não ficam guardadas.
  function listarCodigosCarteira(representante) {
    const chave = String(representante);
    const atual = carteiras.get(chave);
    if (atual && (atual.pendente || atual.expiraEm > agora())) return atual.consulta;
    const entrada = { pendente: true, expiraEm: 0 };
    entrada.consulta = lerCodigosCarteira(representante).then(codigos => {
      entrada.pendente = false;
      entrada.expiraEm = agora() + ttlCarteira;
      return codigos;
    }, erro => {
      if (carteiras.get(chave) === entrada) carteiras.delete(chave);
      throw erro;
    });
    carteiras.set(chave, entrada);
    return entrada.consulta;
  }

  async function pertenceACarteira(cliente, representante) {
    return (await listarCodigosCarteira(representante)).has(String(cliente));
  }

  async function consultar(recurso, query, representante, somenteCarteira = false) {
    const nome = recurso.replace(/\/{2,}/g, '/').replace(/\/$/, '').toLowerCase();
    const propostasAguardando = nome === 'propostasaguardandocliente';
    const listagem = nome === 'clientes' || nome === 'demandacontratos' || propostasAguardando;
    const detalhe = /^(clientes|clientedetalhado|representantescliente)\/([^/]+)$/.exec(nome);
    const vendas = nome === 'notassaida';
    if (!listagem && !detalhe && !vendas) return somenteCarteira ? null : api.get(recurso, { params: query });
    if (!Number.isSafeInteger(representante) || representante <= 0) return null;

    if (listagem) {
      const { offset, limit, situacao, cod_cliente } = query;
      if (propostasAguardando) return consultarEscopo(recurso, { offset, limit }, representante);
      if (nome === 'demandacontratos' && cod_cliente !== undefined &&
          (typeof cod_cliente !== 'string' || !/^[0-9]+$/.test(cod_cliente) ||
          !await pertenceACarteira(cod_cliente, representante))) return null;
      const params = nome === 'clientes' ? { offset, limit } : { offset, limit, situacao, cod_cliente };
      if (nome === 'clientes') return consultarPaginaClientes(params, representante);
      return consultarEscopo(recurso, params, representante);
    }

    const cliente = detalhe ? detalhe[2] : query.cod_cliente;
    if (typeof cliente !== 'string' || !/^[0-9]+$/.test(cliente) ||
        !await pertenceACarteira(cliente, representante)) return null;
    const { offset, limit, data_inicio, data_fim } = query;
    const params = vendas ? { cod_cliente: cliente, data_inicio, data_fim, offset, limit } : { offset, limit };
    return api.get(recurso, { params });
  }

  consultar.pertenceACarteira = pertenceACarteira;
  consultar.listarCodigosCarteira = listarCodigosCarteira;
  return consultar;
}

module.exports = { criarConsultaCarteira };
