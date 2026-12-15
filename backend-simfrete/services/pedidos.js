const { mensagemErroUnimed } = require('./erroUnimed');

const RECURSO = 'EsPePedidos';
const RECURSOS_VERSAO = ['EsPeItens', 'EsPeObservacoes', 'EsPeEnderecos'];
const MENSAGENS_EXCLUSAO = {
  400: 'Informe um sequencial de pedido válido.',
  404: 'Pedido não encontrado.',
  409: 'O pedido possui uma versão integrada ou fora de rascunho.',
  500: 'O ORDS não conseguiu excluir o pedido.'
};

class ErroPedidos extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

function inteiro(valor, mensagem, minimo = 1) {
  if (!['number', 'string'].includes(typeof valor) || !/^-?\d+$/.test(String(valor)) ||
      !Number.isSafeInteger(Number(valor)) || Number(valor) < minimo) {
    throw new ErroPedidos(400, mensagem);
  }
  return Number(valor);
}

const informarId = valor => inteiro(valor, 'Informe um sequencial de pedido válido.');
const informarVersao = valor => inteiro(valor, 'Informe uma versão de cotação válida.');

function preenchido(valor) {
  return valor != null && !(typeof valor === 'string' && !valor.trim());
}

function dataIso(valor) {
  const partes = typeof valor === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  if (partes && Number(partes[1]) > 0) {
    const [ano, mes, dia] = partes.slice(1).map(Number);
    const fevereiro = ano % 4 === 0 && (ano % 100 !== 0 || ano % 400 === 0) ? 29 : 28;
    if (mes >= 1 && mes <= 12 && dia >= 1 && dia <= [31, fevereiro, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mes - 1]) return valor;
  }
  throw new ErroPedidos(400, 'Informe datas válidas no formato AAAA-MM-DD.');
}

function dataLegada(valor) {
  if (!preenchido(valor)) return undefined;
  if (typeof valor !== 'string' || !/^\d{2}\/\d{2}\/\d{4}$/.test(valor)) {
    throw new ErroPedidos(400, 'Informe datas válidas no formato DD/MM/AAAA.');
  }
  return valor.split('/').reverse().join('-');
}

function filtrosPedidos({ id, versao, todasVersoes, dtaInicio, dtaFim }) {
  const headers = {};
  if (preenchido(id)) headers.id = informarId(id);
  if (preenchido(versao)) headers.versao = informarVersao(versao);
  if (preenchido(todasVersoes)) {
    const todas = inteiro(todasVersoes, 'O filtro de todas as versões deve ser um número inteiro.', Number.MIN_SAFE_INTEGER);
    if (headers.versao === undefined) {
      headers['todas-versoes'] = todas;
      // O handler publicado lê o cabeçalho com o nome do bind SQL.
      if (todas === 1) headers.todas_versoes = todas;
    }
  }
  if (preenchido(dtaInicio)) headers['dta-inicio'] = dataIso(dtaInicio);
  if (preenchido(dtaFim)) headers['dta-fim'] = dataIso(dtaFim);
  if (headers['dta-inicio'] > headers['dta-fim']) {
    throw new ErroPedidos(400, 'A data inicial deve ser anterior ou igual à data final.');
  }
  return headers;
}

function inteiroPaginacao(valor, minimo) {
  if (typeof valor !== 'number' && (typeof valor !== 'string' || !/^\d+$/.test(valor))) return undefined;
  const numero = Number(valor);
  return Number.isSafeInteger(numero) && numero >= minimo ? numero : undefined;
}

async function* paginasOrds(api, recurso, { headers, signal }) {
  let offset = 0;
  let limit = 500;
  while (true) {
    const resposta = await api.get(recurso, { headers, signal, params: { offset, limit } });
    const { data } = resposta;
    if (!Array.isArray(data?.items)) throw new ErroPedidos(502, `O ORDS retornou uma coleção inválida em ${recurso}.`);
    const atual = inteiroPaginacao(data.offset, 0) ?? offset;
    if (atual !== offset) throw new ErroPedidos(502, `O ORDS retornou um offset inesperado em ${recurso}.`);
    yield resposta;
    const href = data.links?.find?.(link => link?.rel === 'next')?.href;
    if (data.hasMore === false || (data.hasMore !== true && !href)) return;

    // O link fornece parâmetros de paginação. A URL de destino continua fixa no cliente do ORDS.
    let parametros;
    try { if (href) parametros = new URL(href, 'http://ords.local').searchParams; } catch { /* usa os metadados da página */ }
    const proximo = inteiroPaginacao(parametros?.get('offset'), 0) ?? atual + data.items.length;
    limit = inteiroPaginacao(parametros?.get('limit'), 1) ?? inteiroPaginacao(data.limit, 1) ?? limit;
    if (!data.items.length || !Number.isSafeInteger(proximo) || proximo <= atual) {
      throw new ErroPedidos(502, `O ORDS não avançou a paginação em ${recurso}.`);
    }
    offset = proximo;
  }
}

function criarAcessoPedidos(api) {
  const gravando = new Set();
  const gravacoesDeVersao = new Map();

  async function gravarPedido(id, gravar) {
    const chave = Number(id);
    if (!Number.isSafeInteger(chave) || chave < 1) return gravar();
    if (gravando.has(chave)) throw new ErroPedidos(409, 'Já existe uma gravação em andamento para esta cotação.');
    gravando.add(chave);
    try {
      return await gravar();
    } finally {
      gravando.delete(chave);
    }
  }

  async function buscarPedidos(filtros = {}, { signal } = {}) {
    const headers = filtrosPedidos(filtros);
    const pedidos = new Map();
    for await (const { data } of paginasOrds(api, RECURSO, { headers, signal })) {
      for (const pedido of data.items) {
        const id = inteiroPaginacao(pedido?.num_seq_pedido, 1);
        const versao = inteiroPaginacao(pedido?.cod_vers_cotacao, 1);
        if (id === undefined || versao === undefined || (headers.id !== undefined && headers.id !== id) ||
            (headers.versao !== undefined && headers.versao !== versao)) {
          throw new ErroPedidos(502, 'O ORDS retornou um pedido ou uma versão fora da consulta solicitada.');
        }
        const chave = headers['todas-versoes'] === 1 ? `${id}:${versao}` : id;
        if (pedidos.has(chave) && Number(pedidos.get(chave).cod_vers_cotacao) !== versao) {
          throw new ErroPedidos(502, 'O ORDS retornou mais de uma versão para a consulta da cotação atual.');
        }
        if (!pedidos.has(chave)) pedidos.set(chave, pedido);
      }
    }
    return [...pedidos.values()];
  }

  async function buscarDadosVersao(recurso, id, versao, { signal } = {}) {
    id = informarId(id);
    versao = informarVersao(versao);
    const items = [];
    for await (const { data } of paginasOrds(api, recurso, { headers: { id, versao }, signal })) {
      for (const registro of data.items) {
        if (inteiroPaginacao(registro?.num_seq_pedido, 1) !== id || inteiroPaginacao(registro?.cod_vers_cotacao, 1) !== versao) {
          throw new ErroPedidos(502, `O ORDS retornou dados sem a chave da versão solicitada em ${recurso}.`);
        }
        items.push(registro);
      }
    }
    return items;
  }

  async function excluirPedido(id) {
    // No ORDS a exclusão do pedido inteiro é o handler POST de EsPePedidos (não há DELETE nessa rota).
    const { status, data } = await api.post(RECURSO, undefined, {
      headers: { id: informarId(id), 'Content-Type': null }
    });
    if (status !== 200 || data?.success !== true || data?.erro) {
      const mensagem = [data?.erro, data?.mensagem, data?.message].find(valor => typeof valor === 'string' && valor.trim());
      throw new ErroPedidos(502, mensagem || 'O ORDS não confirmou a exclusão do pedido.');
    }
    return data;
  }

  async function buscarComposicao(pedido, { signal } = {}) {
    const secoes = await Promise.all(RECURSOS_VERSAO.map(async recurso => {
      try {
        return [recurso, { items: await buscarDadosVersao(recurso, pedido.num_seq_pedido, pedido.cod_vers_cotacao, { signal }) }];
      } catch (erro) {
        return [recurso, { erro: erro instanceof ErroPedidos ? erro.message : `Não foi possível consultar a versão em ${recurso}.` }];
      }
    }));
    return Object.fromEntries(secoes);
  }

  async function buscarDependencia(recurso, id, versao, { signal } = {}) {
    if (!preenchido(id)) return [];
    const [pedido] = await buscarPedidos({ id: informarId(id), versao }, { signal });
    return pedido ? buscarDadosVersao(recurso, pedido.num_seq_pedido, pedido.cod_vers_cotacao, { signal }) : [];
  }

  async function salvarNovaVersao({ chave, versaoOrigem, cabecalho, itens, observacoes, endereco } = {}, usuario) {
    const id = informarId(cabecalho?.numSeqPedido);
    const origem = informarVersao(versaoOrigem);
    if (typeof chave !== 'string' || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(chave) ||
        !Array.isArray(itens) || !Array.isArray(observacoes) ||
        (endereco != null && (typeof endereco !== 'object' || Array.isArray(endereco)))) {
      throw new ErroPedidos(400, 'Informe os dados da versão e da cotação que será gravada.');
    }
    const operacao = `${usuario}:${id}:${chave}`;
    const assinar = JSON.stringify([origem, cabecalho, itens, observacoes, endereco]);
    for (const [chave, estado] of gravacoesDeVersao) {
      if (estado.concluida && Date.now() - estado.atualizadaEm > 60 * 60 * 1000) gravacoesDeVersao.delete(chave);
    }

    return gravarPedido(id, async () => {
      let estado = gravacoesDeVersao.get(operacao);
      if (estado && estado.assinatura !== assinar) throw new ErroPedidos(409, 'Conclua a gravação com os dados já enviados.');
      if (estado?.concluida) return { numSeqPedido: id, versaoAtual: estado.versao };
      if (estado && !estado.versao) {
        throw new ErroPedidos(409, 'A gravação do cabeçalho ficou sem confirmação. Confira o histórico antes de iniciar outra versão.');
      }
      if (!estado) {
        const [[pedidoOrigem], [atual]] = await Promise.all([
          buscarPedidos({ id, versao: origem }), buscarPedidos({ id })
        ]);
        if (!pedidoOrigem || !atual) throw new ErroPedidos(404, 'A versão de origem da cotação não foi encontrada.');

        estado = { assinatura: assinar, atualizadaEm: Date.now() };
        gravacoesDeVersao.set(operacao, estado);
        const anterior = Number(atual.cod_vers_cotacao);
        const { data } = await api.post('EsPePedidosIns', {
          ...cabecalho, numSeqPedido: id, versaoOrigem: origem, versaoEsperada: anterior
        });
        if (data?.success === false) {
          gravacoesDeVersao.delete(operacao);
          throw new ErroPedidos(409, data.erro || 'O ORDS recusou a criação da versão.');
        }
        if (data?.success !== true || data.action !== 'NEW_VERSION' || Number(data.numSeqPedido) !== id ||
            Number(data.versaoAtual) !== anterior + 1 || Number(data.statusCotacao) !== 0) {
          throw new ErroPedidos(502, 'O ORDS não confirmou uma versão nova. Confira o histórico da cotação.');
        }
        estado.versao = Number(data.versaoAtual);
      }

      const partes = [
        ['EsPeItens', { numSeqPedido: id, itens }],
        ['EsPeObservacoes', { numSeqPedido: id, observacoes }],
        ...(endereco ? [['EsPeEnderecos', { numSeqPedido: id, endereco }]] : [])
      ];
      for (let indice = estado.proximaParte ?? 0; indice < partes.length; indice += 1) {
        const [recurso, corpo] = partes[indice];
        const [atual] = await buscarPedidos({ id });
        if (Number(atual?.cod_vers_cotacao) !== estado.versao || Number(atual?.status_cotacao) !== 0) {
          throw new ErroPedidos(409, `A versão ${estado.versao} deixou de ser o rascunho atual. Confira o histórico.`);
        }
        try {
          const { data } = await api.post(recurso, corpo);
          if (data?.success === false || data?.sucesso === false || data?.erro ||
              (typeof data === 'string' && /<!doctype|<html/i.test(data))) throw new Error('Resposta inválida do ORDS.');
        } catch {
          throw new ErroPedidos(502, `A versão ${estado.versao} foi criada, mas a gravação em ${recurso} ficou incompleta. Tente salvar novamente para concluir essa versão.`);
        }
        estado.proximaParte = indice + 1;
      }
      estado.concluida = true;
      estado.atualizadaEm = Date.now();
      return { numSeqPedido: id, versaoAtual: estado.versao };
    });
  }

  return { buscarPedidos, buscarComposicao, buscarDependencia, excluirPedido, gravarPedido, salvarNovaVersao,
    estaGravando: id => gravando.has(Number(id)) };
}

function registrarRotasPedidos(app, acesso, { estaIntegrando = () => false } = {}) {
  const base = '/api/unimed';
  const responder = (operacao, exclusao = false) => async (req, res) => {
    if (res.destroyed) return;
    const controller = new AbortController();
    const cancelar = () => controller.abort();
    if (!exclusao) res.once('close', cancelar);
    res.set('Cache-Control', 'no-store');
    try {
      const data = await operacao(req, controller.signal, res.locals.usuario);
      if (!controller.signal.aborted) res.json(data);
    } catch (erro) {
      if (controller.signal.aborted) return;
      const statusOrds = erro.response?.status;
      const status = erro.status || statusOrds || (exclusao ? 500 : 502);
      const mensagem = erro instanceof ErroPedidos ? erro.message : exclusao
        ? MENSAGENS_EXCLUSAO[status] || 'Não foi possível excluir o pedido.'
        : 'Não foi possível consultar a cotação no ORDS.';
      res.status(status).json({ erro: mensagem, ...(exclusao && { detalhes: statusOrds ? mensagemErroUnimed(erro) : mensagem }) });
    } finally {
      res.off('close', cancelar);
    }
  };

  app.get([`${base}/${RECURSO}`, `${base}/${RECURSO}/:id`], responder(async (req, signal) => {
    const { versao, todasVersoes, dtaInicio, dtaFim, dataInicio, dataFim, incluirDados } = req.query;
    const id = req.params.id !== undefined ? informarId(req.params.id) : req.query.id;
    if (incluirDados !== undefined && (incluirDados !== '1' || !preenchido(id))) {
      throw new ErroPedidos(400, 'Informe o sequencial para consultar a composição da cotação.');
    }
    const items = await acesso.buscarPedidos({
      id, versao, todasVersoes, dtaInicio: dtaInicio ?? dataLegada(dataInicio), dtaFim: dtaFim ?? dataLegada(dataFim)
    }, { signal });
    if (!items.length && preenchido(id)) throw new ErroPedidos(404, 'Cotação ou versão não encontrada.');
    const secoes = incluirDados === '1' ? await acesso.buscarComposicao(items[0], { signal }) : undefined;
    return { items, hasMore: false, ...(secoes && { secoes }) };
  }));

  for (const recurso of RECURSOS_VERSAO) {
    app.get([`${base}/${recurso}`, `${base}/${recurso}/:id`], responder(async (req, signal) => ({
      items: await acesso.buscarDependencia(recurso, req.params.id ?? req.get('id'), req.get('versao'), { signal }),
      hasMore: false
    })));
  }

  app.post(`${base}/${RECURSO}/:id/versoes`, responder((req, _signal, usuario) => {
    const id = informarId(req.params.id);
    if (id !== informarId(req.body?.cabecalho?.numSeqPedido)) {
      throw new ErroPedidos(400, 'O sequencial do cabeçalho deve corresponder à cotação solicitada.');
    }
    if (estaIntegrando(id)) throw new ErroPedidos(409, 'Aguarde a integração da cotação antes de criar uma nova versão.');
    return acesso.salvarNovaVersao(req.body, usuario?.codigoPessoa);
  }));

  app.delete([`${base}/${RECURSO}`, `${base}/${RECURSO}/:id`], responder(req => {
    if (req.query.versao !== undefined || req.get('versao') !== undefined || req.body?.versao !== undefined) {
      throw new ErroPedidos(400, 'A exclusão é feita pelo sequencial do pedido inteiro.');
    }
    return acesso.gravarPedido(informarId(req.params.id), () => acesso.excluirPedido(req.params.id));
  }, true));
}

module.exports = { criarAcessoPedidos, registrarRotasPedidos, ErroPedidos };
