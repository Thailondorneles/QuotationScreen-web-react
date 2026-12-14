// Confere no backend o pedido que o navegador montou antes de enviá-lo ao NL.
// O cálculo continua no Oracle (calcularTributacao), com as mesmas entradas da tela.
// As regras abaixo repetem as do frontend e devem mudar junto com elas:
//   - formatação: src/domain/pedido/formatacao.js
//   - resposta do Oracle: src/domain/pedido/tributacaoOracle.js
//   - parâmetros de sobra: src/config/parametrosAplicacao.js
//   - listas de preço: src/domain/pedido/regrasItens.js e exigirTributacaoAtual (usePedidoVenda.js)
//   - situação 70/32/6: src/hooks/pedido/acoes/integracao.js (avaliarSituacoesPedidoErp)

class ErroPedidoErp extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

const MENSAGEM_RECALCULAR = 'Os valores do pedido não conferem com o cálculo do Oracle. Recalcule a cotação e envie novamente.';

function numeroDecimalBR(valor) {
  const texto = String(valor ?? '').trim();
  const normalizado = texto.includes(',') ? texto.replace(/\./g, '').replace(',', '.') : texto;
  const numero = Number(normalizado);
  return Number.isFinite(numero) ? numero : 0;
}

function valorDecimalErp(valor) {
  return numeroDecimalBR(valor).toFixed(4).replace('.', ',');
}

const PADROES_SOBRA = {
  SOBRA_MINIMA_MMT_ITEM: 6,
  SOBRA_MINIMA_AC_ITEM: 4,
  SOBRA_MINIMA_TOTAL_AC: 4,
  SOBRA_MINIMA_TOTAL_GERAL: 6,
  SOBRA_CLASSES_MMT: ['T', 'I'],
  SOBRA_CLASSES_AC: ['A', 'B']
};

function parametrosSobra(items) {
  const resultado = { ...PADROES_SOBRA };
  for (const item of Array.isArray(items) ? items : []) {
    const chave = String(item?.des_conf ?? '').trim().toUpperCase();
    if (!Object.hasOwn(PADROES_SOBRA, chave)) continue;
    const valor = String(item.parametro ?? '').trim();
    if (!valor) continue;
    if (Array.isArray(PADROES_SOBRA[chave])) {
      const classes = valor.toUpperCase().split(',').map(classe => classe.trim()).filter(Boolean);
      if (classes.length && classes.every(classe => /^[A-Z0-9]+$/.test(classe))) resultado[chave] = [...new Set(classes)];
    } else {
      const numero = Number(valor.replace(',', '.'));
      if (Number.isFinite(numero) && numero >= 0 && numero <= 100) resultado[chave] = numero;
    }
  }
  if (resultado.SOBRA_CLASSES_AC.some(classe => resultado.SOBRA_CLASSES_MMT.includes(classe))) {
    resultado.SOBRA_CLASSES_AC = PADROES_SOBRA.SOBRA_CLASSES_AC;
    resultado.SOBRA_CLASSES_MMT = PADROES_SOBRA.SOBRA_CLASSES_MMT;
  }
  return resultado;
}

const codigoPositivo = valor => Number.isSafeInteger(valor) && valor > 0;
const numeroFinito = valor => typeof valor === 'number' && Number.isFinite(valor);

// Aceita somente o formato produzido por montarPayloadTributacao e descarta qualquer outra chave.
function prepararTributacao(tributacao) {
  if (tributacao === undefined) {
    throw new ErroPedidoErp(400, 'A tela está desatualizada. Atualize a página (F5) e envie o pedido novamente.');
  }
  const invalido = () => new ErroPedidoErp(400, 'Os dados do cálculo tributário enviados são inválidos. Recalcule a cotação e envie novamente.');
  if (!tributacao || typeof tributacao !== 'object' || Array.isArray(tributacao)) throw invalido();
  const { codCliente, codOper, codCondPgto, itens } = tributacao;
  if (![codCliente, codOper, codCondPgto].every(codigoPositivo) || !Array.isArray(itens) || !itens.length) throw invalido();
  if (itens.length > 500) {
    throw new ErroPedidoErp(400, 'O cálculo tributário aceita até 500 linhas por cotação, contando as duas unidades.');
  }
  const tipos = new Set();
  const linhas = itens.map(item => {
    if (!item || typeof item !== 'object') throw invalido();
    const { seq, codItem, codUnidade, quantidade, selecionado, precoUnitarioNegociado, custoUnitarioMedio,
      freteCustoRateado, freteCobradoNaNota, tipoCobranca, freteFixoRateado } = item;
    if (!Number.isSafeInteger(seq) || !codigoPositivo(codItem) || ![201, 203].includes(codUnidade) ||
        !numeroFinito(quantidade) || ![0, 1].includes(selecionado) ||
        !(precoUnitarioNegociado === null || numeroFinito(precoUnitarioNegociado)) ||
        ![custoUnitarioMedio, freteCustoRateado, freteCobradoNaNota].every(numeroFinito) ||
        !['CIF', 'FIXO', 'PERCENTUAL'].includes(tipoCobranca) ||
        (tipoCobranca === 'FIXO' ? !numeroFinito(freteFixoRateado) : freteFixoRateado !== undefined)) {
      throw invalido();
    }
    tipos.add(tipoCobranca);
    return {
      seq, codItem, codUnidade, quantidade, selecionado, precoUnitarioNegociado, custoUnitarioMedio,
      freteCustoRateado, freteCobradoNaNota, tipoCobranca,
      ...(tipoCobranca === 'FIXO' ? { freteFixoRateado } : {})
    };
  });
  if (tipos.size !== 1 || new Set(linhas.map(linha => linha.seq)).size !== linhas.length) throw invalido();
  return { codCliente, codOper, codCondPgto, itens: linhas };
}

const CHAVES_TRIBUTOS = ['icms', 'ipi', 'fcp', 'difal', 'st', 'pis', 'cofins', 'icmsDesonerado', 'cbs', 'ibsUf', 'ibsMun'];
const numeroOuNulo = valor => valor === null || Number.isFinite(valor);
const statusIvaValido = status => status === 'CALCULADO' || status === 'PENDENTE';

function mapearTributacaoOracle(resposta, payload) {
  const invalida = () => new ErroPedidoErp(502, 'O Oracle retornou um cálculo tributário incompleto ou incompatível com a cotação.');
  if (resposta?.status !== 'OK' || !Array.isArray(resposta.items) || !Array.isArray(resposta.totaisUnidade)) throw invalida();
  const entradas = new Map(payload.itens.map(item => [item.seq, item]));
  const itens = new Map();
  for (const item of resposta.items) {
    const entrada = entradas.get(item?.seq);
    if (!entrada || itens.has(item.seq) || item.codItem !== entrada.codItem || item.codUnidade !== entrada.codUnidade ||
        item.quantidade !== entrada.quantidade || item.selecionado !== Boolean(entrada.selecionado) ||
        typeof item.semTributacao !== 'boolean' || typeof item.icmsProvisorio !== 'boolean' ||
        !statusIvaValido(item.statusIva) || !item.componentesBases ||
        ![item.valorVendaTotal, item.sobraReal, item.sobraPercentual, item.totalIva, item.totalComIva].every(numeroOuNulo) ||
        !CHAVES_TRIBUTOS.every(chave => item.tributos?.[chave] && numeroOuNulo(item.tributos[chave].valor))) {
      throw invalida();
    }
    itens.set(item.seq, item);
  }
  const unidadesSelecionadas = new Set(payload.itens.filter(item => item.selecionado).map(item => item.codUnidade));
  const totais = new Map();
  for (const total of resposta.totaisUnidade) {
    if (!unidadesSelecionadas.has(total?.codUnidade) || totais.has(total.codUnidade) || !statusIvaValido(total.statusIva) ||
        ![total.valorVendaTotal, total.totalIva, total.totalComIva, total.freteCustoRateado, total.freteCobradoNaNota,
          total.fretePercentual, total.sobraReal, total.sobraPercentual].every(numeroOuNulo)) {
      throw invalida();
    }
    totais.set(total.codUnidade, total);
  }
  if (itens.size !== payload.itens.length || totais.size !== unidadesSelecionadas.size) throw invalida();
  return { itens, totais };
}

function tributacaoDefinitiva(item) {
  return Boolean(item && !item.semTributacao && !item.icmsProvisorio && item.statusIva === 'CALCULADO' &&
    Number.isFinite(item.totalIva) && Number.isFinite(item.sobraPercentual));
}

const valorFlagListaAtiva = valor => String(valor ?? '').trim() === '1';

function listaPrecoEhPromocional(lista) {
  if (!lista) return false;
  return Object.entries(lista).some(([campo, valor]) =>
    campo.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase() === 'ind_promocao' && valorFlagListaAtiva(valor));
}

const listaPrecoEhContrato = lista => valorFlagListaAtiva(lista?.tip_aplicacao);

function avaliarSituacao({ itens, total, listas, classificacoes, parametros, modalidade }) {
  const classe = item => String(classificacoes.get(String(item.codItem)) ?? '').trim().toUpperCase();
  const minimoItem = item => {
    if (parametros.SOBRA_CLASSES_MMT.includes(classe(item))) return parametros.SOBRA_MINIMA_MMT_ITEM;
    if (parametros.SOBRA_CLASSES_AC.includes(classe(item))) return parametros.SOBRA_MINIMA_AC_ITEM;
    return null;
  };
  const somenteAC = itens.every(item => parametros.SOBRA_CLASSES_AC.includes(classe(item)));
  const minimoTotal = somenteAC ? parametros.SOBRA_MINIMA_TOTAL_AC : parametros.SOBRA_MINIMA_TOTAL_GERAL;
  const itemForaRegra = itens.some(item => {
    if (listaPrecoEhContrato(listas.get(item.seq))) return false;
    const minimo = minimoItem(item);
    return minimo !== null && item.sobraPercentual < minimo;
  });
  if (total.sobraPercentual < minimoTotal || itemForaRegra) return 70;
  return modalidade === 7 ? 32 : 6;
}

const escalar = valor => ['string', 'number'].includes(typeof valor);

function copiarCampos(origem, campos, erro) {
  const destino = {};
  for (const campo of campos) {
    const valor = origem?.[campo];
    if (valor === undefined || valor === null || valor === '') continue;
    if (!escalar(valor)) throw erro();
    destino[campo] = valor;
  }
  return destino;
}

const mesmoCodigo = (valor, codigo) => escalar(valor) && /^\s*\d+\s*$/.test(String(valor)) && Number(valor) === codigo;

function conferirCabecalhoSalvo(cabecalho, esperado) {
  for (const [coluna, valor] of Object.entries(esperado)) {
    const salvo = cabecalho?.[coluna];
    if (salvo != null && Number(salvo) !== valor) {
      throw new ErroPedidoErp(409, 'O pedido não corresponde à versão salva da cotação. Salve a cotação e envie novamente.');
    }
  }
}

async function mapComConcorrencia(itens, limite, fn) {
  const resultados = new Array(itens.length);
  let proximo = 0;
  const trabalhar = async () => {
    while (proximo < itens.length) {
      const indice = proximo++;
      resultados[indice] = await fn(itens[indice]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limite, itens.length) }, trabalhar));
  return resultados;
}

function criarPreparacaoPedidoErp({ api, listarParametros }) {
  const calculosEmAndamento = new Map();

  // As duas unidades chegam quase juntas com o mesmo cálculo: compartilha a consulta ao Oracle.
  function calcular(payload) {
    const chave = JSON.stringify(payload);
    if (!calculosEmAndamento.has(chave)) {
      const promessa = consultarOracle(payload).finally(() => calculosEmAndamento.delete(chave));
      calculosEmAndamento.set(chave, promessa);
    }
    return calculosEmAndamento.get(chave);
  }

  async function consultarOracle(payload) {
    let resposta;
    try {
      resposta = await api.post('calcularTributacao', payload, {
        responseType: 'text', timeout: 55000, validateStatus: () => true
      });
    } catch (erro) {
      const expirou = erro.code === 'ECONNABORTED' || erro.code === 'ETIMEDOUT';
      throw new ErroPedidoErp(expirou ? 504 : 502, expirou
        ? 'O cálculo tributário excedeu o tempo de espera. Pedido não enviado ao ERP.'
        : 'Não foi possível consultar a tributação no Oracle. Pedido não enviado ao ERP.');
    }
    let dados;
    try {
      dados = typeof resposta.data === 'string' ? JSON.parse(resposta.data) : resposta.data;
    } catch {
      throw new ErroPedidoErp(502, 'Resposta inválida do serviço de tributação. Pedido não enviado ao ERP.');
    }
    if (dados?.status === 'ERRO') {
      throw new ErroPedidoErp(422, dados.erro || 'O Oracle rejeitou o cálculo tributário.');
    }
    if (resposta.status < 200 || resposta.status >= 300) {
      throw new ErroPedidoErp(502, 'Resposta inválida do serviço de tributação. Pedido não enviado ao ERP.');
    }
    return mapearTributacaoOracle(dados, payload);
  }

  async function consultarListas(itens) {
    const consultas = new Map();
    const listas = new Map();
    await mapComConcorrencia(itens, 6, async item => {
      const lista = String(item.codListaPreco ?? '').trim();
      if (!lista) return;
      const chave = `${lista}-${item.codItem}`;
      if (!consultas.has(chave)) {
        consultas.set(chave, api.get(`listaPreco/${encodeURIComponent(lista)}/${encodeURIComponent(item.codItem)}`)
          .then(({ data }) => data?.items?.[0] || null)
          .catch(() => {
            throw new ErroPedidoErp(502, `Não foi possível consultar a lista de preços ${lista} do item ${item.codItem}. Pedido não enviado ao ERP.`);
          }));
      }
      listas.set(item.seq, await consultas.get(chave));
    });
    return listas;
  }

  async function consultarClassificacoes(itens) {
    const codigos = [...new Set(itens.map(item => String(item.codItem)))];
    try {
      const { data } = await api.get(`itensClassificacao/${codigos.join(',')}`);
      return new Map((data?.items || []).map(item => [String(item.cod_item), item.des_geral]));
    } catch {
      throw new ErroPedidoErp(502, 'Não foi possível consultar a classificação dos itens. Pedido não enviado ao ERP.');
    }
  }

  async function consultarParametros() {
    try {
      return parametrosSobra(await listarParametros());
    } catch {
      throw new ErroPedidoErp(502, 'Não foi possível consultar os parâmetros de sobra. Pedido não enviado ao ERP.');
    }
  }

  async function consultarPortador(unidade, { codOper, codCondPgto, codCliente }) {
    let data;
    try {
      ({ data } = await api.get(`DefinePortador/${[unidade, codOper, codCondPgto, codCliente].join('/')}`));
    } catch {
      throw new ErroPedidoErp(502, `Não foi possível consultar portador e posição da unidade ${unidade}. Pedido não enviado ao ERP.`);
    }
    const codigoValido = valor => (typeof valor === 'number' && Number.isSafeInteger(valor) && valor >= 0) ||
      (typeof valor === 'string' && /^\d+$/.test(valor.trim()));
    if (!codigoValido(data?.codPortador) || !codigoValido(data?.codPosicao)) {
      throw new ErroPedidoErp(502, `DefinePortador não retornou portador e posição válidos para a unidade ${unidade}. Pedido não enviado ao ERP.`);
    }
    return { codPortador: String(data.codPortador).trim(), codPosicao: String(data.codPosicao).trim() };
  }

  // Devolve o pedido da unidade com situação, portador e posição definidos aqui.
  async function prepararPedidoErp({ corpo, unidade, cabecalhoSalvo }) {
    const tributacao = prepararTributacao(corpo?.tributacao);
    const invalido = () => new ErroPedidoErp(400, 'O pedido enviado tem campos em formato inválido.');
    const pedido = corpo?.pePedidos;
    if (!pedido || typeof pedido !== 'object' || Array.isArray(pedido) || !Array.isArray(pedido.peItens) || !pedido.peItens.length) {
      throw invalido();
    }

    const modalidade = pedido.numSeqConf;
    if (!codigoPositivo(modalidade)) throw invalido();
    if (!mesmoCodigo(pedido.codCliente, tributacao.codCliente) || !mesmoCodigo(pedido.codOper, tributacao.codOper) ||
        !mesmoCodigo(pedido.codCondPgto, tributacao.codCondPgto)) {
      throw new ErroPedidoErp(409, MENSAGEM_RECALCULAR);
    }
    conferirCabecalhoSalvo(cabecalhoSalvo, {
      cod_cliente: tributacao.codCliente, cod_oper: tributacao.codOper,
      cod_cond_pgto: tributacao.codCondPgto, cod_modalidade: modalidade
    });

    const tipoCobranca = tributacao.itens[0].tipoCobranca;
    const cobraNaNota = tipoCobranca !== 'CIF';
    if (pedido.tipFrete !== (cobraNaNota ? 3 : 1) ||
        (pedido.perFretePago != null && tipoCobranca !== 'PERCENTUAL') ||
        (pedido.vlrFretePago != null && tipoCobranca !== 'FIXO')) {
      throw new ErroPedidoErp(409, MENSAGEM_RECALCULAR);
    }

    const [{ itens: calculados, totais }, parametros] = await Promise.all([calcular(tributacao), consultarParametros()]);
    const itensUnidade = [...calculados.values()].filter(item => item.selecionado && item.codUnidade === unidade);
    const total = totais.get(unidade);
    const pendente = itensUnidade.find(item => !tributacaoDefinitiva(item));
    if (pendente) {
      throw new ErroPedidoErp(409, `Tributação pendente para o item ${pendente.codItem} da unidade ${unidade}. ` +
        (pendente.motivoIvaPendente || 'Aguarde um cálculo definitivo antes de enviar ao ERP.'));
    }
    if (!itensUnidade.length || !Number.isFinite(total?.sobraPercentual)) {
      throw new ErroPedidoErp(409, 'O Oracle ainda não retornou a sobra definitiva desta unidade. Recalcule a cotação e envie novamente.');
    }

    // Cada linha enviada ao NL precisa ser uma linha selecionada do cálculo, com os mesmos valores.
    const assinatura = ({ codItem, codLista, qtdNegociada, vlrUniBruto, vlrMedioUnitario }) => JSON.stringify([
      /^\s*\d+\s*$/.test(String(codItem)) ? Number(codItem) : codItem,
      codLista == null || String(codLista) === '' ? null : String(codLista),
      qtdNegociada, vlrUniBruto, vlrMedioUnitario
    ]);
    const esperadas = new Map();
    for (const item of itensUnidade) {
      const chave = assinatura({
        codItem: item.codItem, codLista: item.codListaPreco, qtdNegociada: item.quantidade,
        vlrUniBruto: valorDecimalErp(item.precoUnitarioNegociado), vlrMedioUnitario: valorDecimalErp(item.custoUnitarioMedio)
      });
      esperadas.set(chave, (esperadas.get(chave) || 0) + 1);
    }
    const peItens = pedido.peItens.map(item => {
      if (!item || typeof item !== 'object') throw invalido();
      const { codItem, codLista, qtdNegociada, vlrUniBruto, vlrMedioUnitario, numItem } = item;
      if (typeof codItem !== 'string' || !(codLista == null || typeof codLista === 'string') ||
          !numeroFinito(qtdNegociada) || typeof vlrUniBruto !== 'string' || typeof vlrMedioUnitario !== 'string' ||
          !(numItem == null || (Number.isSafeInteger(numItem) && numItem >= 0))) {
        throw invalido();
      }
      const chave = assinatura(item);
      const restantes = esperadas.get(chave) || 0;
      if (!restantes) throw new ErroPedidoErp(409, MENSAGEM_RECALCULAR);
      esperadas.set(chave, restantes - 1);
      return {
        codItem, ...(codLista != null && { codLista }), codReserva: 7, qtdNegociada, vlrUniBruto, vlrMedioUnitario,
        codUnidadeRetira: unidade, tipTransacao: 1, qtdReservada: qtdNegociada, indVlrAlterado: 0,
        ...(numItem != null && { numItem })
      };
    });
    if (peItens.length !== itensUnidade.length || pedido.vlrFrete !== valorDecimalErp(total.freteCobradoNaNota)) {
      throw new ErroPedidoErp(409, MENSAGEM_RECALCULAR);
    }

    const [listas, classificacoes, portador] = await Promise.all([
      consultarListas(itensUnidade),
      consultarClassificacoes(itensUnidade),
      consultarPortador(unidade, tributacao)
    ]);
    const precoInvalido = itensUnidade.find(item => {
      const lista = listas.get(item.seq);
      return (listaPrecoEhPromocional(lista) && item.precoUnitarioNegociado < item.precoUnitarioOriginal) ||
        (listaPrecoEhContrato(lista) && item.precoUnitarioNegociado !== item.precoUnitarioOriginal);
    });
    if (precoInvalido) throw new ErroPedidoErp(409, `Revise o preço de lista do item ${precoInvalido.codItem} antes de enviar ao ERP.`);

    const codSituacao = avaliarSituacao({ itens: itensUnidade, total, listas, classificacoes, parametros, modalidade });

    const peObservacoes = Array.isArray(pedido.peObservacoes)
      ? pedido.peObservacoes.map(obs => ({
        ...copiarCampos(obs, ['txtObs', 'indPedido', 'indNf', 'indRegistro', 'indCr', 'numSeq'], invalido), tipTransacao: 1
      }))
      : undefined;
    const peEndEntrega = pedido.peEndEntrega && typeof pedido.peEndEntrega === 'object' && !Array.isArray(pedido.peEndEntrega)
      ? {
        codEmp: '01', codUnidade: unidade, codCompl: 0,
        ...copiarCampos(pedido.peEndEntrega, ['desEndereco', 'desLogradouro', 'codTipoLogradouro', 'desReferencia',
          'desBairro', 'codCidade', 'numCep', 'numLogradouro', 'dtaTransacao'], invalido),
        tipTransacao: 1
      }
      : undefined;
    const campos = nomes => copiarCampos(pedido, nomes, invalido);

    return {
      codSituacao,
      pedido: {
        codEmp: '01',
        codMaquina: 1,
        pePedidos: {
          codEmp: '01', codUnidade: unidade, numPedido: '-1', numSeqConf: modalidade, codCompl: 0,
          ...campos(['desNumOcCliente']),
          codSituacao,
          ...campos(['dtaEmissao', 'dtaDigitacao']),
          tipFrete: pedido.tipFrete, indDestaqueFrete: 1,
          ...campos(['perFretePago', 'vlrFretePago', 'vlrFrete', 'codCondPgto', 'codOper', 'codOperRemessa',
            'indConsumidor', 'codCliente', 'codClienteRemessa', 'codRepresentante']),
          tipTransacao: 1,
          peItens,
          ...(peObservacoes && { peObservacoes }),
          ...(peEndEntrega && { peEndEntrega }),
          ...portador
        }
      }
    };
  }

  return { prepararPedidoErp };
}

module.exports = { criarPreparacaoPedidoErp, ErroPedidoErp, parametrosSobra, valorDecimalErp };
