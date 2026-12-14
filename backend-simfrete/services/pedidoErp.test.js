const assert = require('node:assert/strict');
const { test } = require('node:test');
const { criarPreparacaoPedidoErp, ErroPedidoErp, parametrosSobra, valorDecimalErp } = require('./pedidoErp');

const TRIBUTOS = ['icms', 'ipi', 'fcp', 'difal', 'st', 'pis', 'cofins', 'icmsDesonerado', 'cbs', 'ibsUf', 'ibsMun'];
const ITENS = [
  { seq: 1, codItem: 11028, codUnidade: 201, quantidade: 50, preco: 23.9, original: 24.0445, custo: 16.2957 },
  { seq: 2, codItem: 11028, codUnidade: 203, quantidade: 2, preco: 100, original: 24.0445, custo: 75 },
  { seq: 3, codItem: 20500, codUnidade: 201, quantidade: 10, preco: 5.5, original: 5.5, custo: 4 }
];

function tributacao(itens = ITENS) {
  return {
    codCliente: 1975, codOper: 140, codCondPgto: 1,
    itens: itens.map(item => ({
      seq: item.seq, codItem: item.codItem, codUnidade: item.codUnidade, quantidade: item.quantidade, selecionado: 1,
      precoUnitarioNegociado: item.preco, custoUnitarioMedio: item.custo, freteCustoRateado: 0,
      freteCobradoNaNota: 0, tipoCobranca: 'CIF'
    }))
  };
}

// Reproduz o pedido que src/domain/pedido/mapeadores.js monta para a unidade.
function pedidoDaTela(unidade, { situacao = 6, modalidade = 2, itens = ITENS } = {}) {
  return {
    codEmp: '01', codUnidade: unidade, numPedido: '-1', numSeqConf: modalidade, codCompl: 0, codSituacao: situacao,
    dtaEmissao: '14/12/2026', dtaDigitacao: '14/12/2026', tipFrete: 1, indDestaqueFrete: 1, vlrFrete: '0,0000',
    codCondPgto: '1', codOper: '140', indConsumidor: 0, codCliente: '1975', codRepresentante: '77', tipTransacao: 1,
    peItens: itens.filter(item => item.codUnidade === unidade).map(item => ({
      codItem: String(item.codItem), codLista: '1', codReserva: 7, qtdNegociada: item.quantidade,
      vlrUniBruto: valorDecimalErp(item.preco), vlrMedioUnitario: valorDecimalErp(item.custo), codUnidadeRetira: unidade,
      tipTransacao: 1, qtdReservada: item.quantidade, indVlrAlterado: 0, numItem: item.seq
    })),
    peObservacoes: [{ txtObs: 'Entregar pela manhã', indPedido: 1, indNf: 0, indRegistro: 0, indCr: 0, numSeq: 1, tipTransacao: 1 }]
  };
}

function preparar({ sobraTotal = {}, sobraItem = {}, listas = {}, classificacoes = {}, parametros = [], oracle } = {}) {
  const chamadas = [];
  const api = {
    post: async (recurso, payload) => {
      chamadas.push(recurso);
      assert.equal(recurso, 'calcularTributacao');
      await new Promise(resolve => setImmediate(resolve));
      const entradas = new Map(ITENS.map(item => [item.seq, item]));
      const resposta = oracle?.(payload) ?? {
        status: 'OK',
        items: payload.itens.map(item => ({
          seq: item.seq, codItem: item.codItem, codUnidade: item.codUnidade, quantidade: item.quantidade,
          selecionado: Boolean(item.selecionado), semTributacao: false, icmsProvisorio: false, statusIva: 'CALCULADO',
          componentesBases: {}, precoUnitarioOriginal: entradas.get(item.seq).original,
          precoUnitarioNegociado: item.precoUnitarioNegociado ?? entradas.get(item.seq).original,
          custoUnitarioMedio: item.custoUnitarioMedio, codListaPreco: 1, valorVendaTotal: 100, sobraReal: 10,
          sobraPercentual: item.seq in sobraItem ? sobraItem[item.seq] : 10, totalIva: 1, totalComIva: 101,
          tributos: Object.fromEntries(TRIBUTOS.map(chave => [chave, { valor: 0 }]))
        })),
        totaisUnidade: [201, 203].map(codUnidade => ({
          codUnidade, statusIva: 'CALCULADO', valorVendaTotal: 100, totalIva: 1, totalComIva: 101, freteCustoRateado: 0,
          freteCobradoNaNota: 0, fretePercentual: null, sobraReal: 10, sobraPercentual: sobraTotal[codUnidade] ?? 10
        }))
      };
      return { status: 200, data: JSON.stringify(resposta) };
    },
    get: async url => {
      chamadas.push(url);
      const lista = /^listaPreco\/(\d+)\/(\d+)$/.exec(url);
      if (lista) return { data: { items: listas[lista[2]] ? [listas[lista[2]]] : [] } };
      if (url.startsWith('itensClassificacao/')) {
        return { data: { items: url.split('/')[1].split(',').map(cod => ({ cod_item: Number(cod), des_geral: classificacoes[cod] ?? null })) } };
      }
      const portador = /^DefinePortador\/(\d+)\/140\/1\/1975$/.exec(url);
      if (portador) return { data: { codPortador: 341, codPosicao: ` ${portador[1] === '201' ? 5 : 6} ` } };
      throw new Error(`URL inesperada: ${url}`);
    }
  };
  const { prepararPedidoErp } = criarPreparacaoPedidoErp({ api, listarParametros: async () => parametros });
  const enviar = (unidade, { pePedidos = pedidoDaTela(unidade), corpo = {}, cabecalhoSalvo = {} } = {}) =>
    prepararPedidoErp({ corpo: { numSeqPedido: 1500, tributacao: tributacao(), pePedidos, ...corpo }, unidade, cabecalhoSalvo });
  return { enviar, chamadas };
}

const rejeita = (promessa, status, mensagem) => assert.rejects(promessa, erro =>
  erro instanceof ErroPedidoErp && erro.status === status && mensagem.test(erro.message));

test('define a situação 70 pela sobra do Oracle, mesmo com 6 enviado pelo navegador', async () => {
  const { enviar } = preparar({ sobraTotal: { 201: 3.2 } });
  const tela = pedidoDaTela(201);
  const { pedido, codSituacao } = await enviar(201, {
    pePedidos: {
      ...tela, codPortador: '1', codPosicao: '1', vlrDesconto: '99',
      peItens: tela.peItens.map(item => ({ ...item, perDesconto: 50, codReserva: 1 }))
    },
    corpo: { usuario: 'forjado', codMaquina: 9 }
  });
  assert.equal(codSituacao, 70);
  // Campos fora do contrato são descartados e as constantes voltam ao valor da tela.
  assert.deepEqual(pedido, {
    codEmp: '01', codMaquina: 1,
    pePedidos: { ...tela, codSituacao: 70, codPortador: '341', codPosicao: '5' }
  });
});

test('mantém 6 ou 32 conforme a modalidade quando a sobra atinge os mínimos', async () => {
  const { enviar } = preparar();
  assert.equal((await enviar(201)).codSituacao, 6);
  const modalidade7 = await enviar(203, { pePedidos: pedidoDaTela(203, { modalidade: 7 }) });
  assert.equal(modalidade7.codSituacao, 32);
  assert.equal(modalidade7.pedido.pePedidos.numSeqConf, 7);
  assert.equal(modalidade7.pedido.pePedidos.codPosicao, '6');
});

test('item MMT abaixo do mínimo vai para aprovação, exceto lista de contrato', async () => {
  const cenario = { sobraItem: { 3: 5.9 }, classificacoes: { 20500: 't' } };
  assert.equal((await preparar(cenario).enviar(201)).codSituacao, 70);
  const contrato = preparar({ ...cenario, listas: { 20500: { tip_aplicacao: '1' } } });
  assert.equal((await contrato.enviar(201)).codSituacao, 6);
  const semClassificacao = preparar({ sobraItem: { 3: 1 } });
  assert.equal((await semClassificacao.enviar(201)).codSituacao, 6);
});

test('usa o mínimo total AC só quando todos os itens da unidade são AC e lê os parâmetros atuais', async () => {
  const classificacoes = { 11028: 'A', 20500: 'B' };
  assert.equal((await preparar({ sobraTotal: { 201: 5 }, classificacoes }).enviar(201)).codSituacao, 6);
  assert.equal((await preparar({ sobraTotal: { 201: 5 }, classificacoes: { 11028: 'A' } }).enviar(201)).codSituacao, 70);
  const parametros = [{ des_conf: ' sobra_minima_total_ac ', parametro: '5,5' }];
  assert.equal((await preparar({ sobraTotal: { 201: 5 }, classificacoes, parametros }).enviar(201)).codSituacao, 70);
});

test('recusa pedido com valores diferentes do cálculo do Oracle', async () => {
  const { enviar } = preparar();
  const tela = pedidoDaTela(201);
  const alterarItem = campos => ({ ...tela, peItens: [{ ...tela.peItens[0], ...campos }, tela.peItens[1]] });
  for (const pePedidos of [
    alterarItem({ vlrUniBruto: '1,0000' }),
    alterarItem({ qtdNegociada: 500 }),
    alterarItem({ vlrMedioUnitario: '0,0100' }),
    alterarItem({ codLista: '2' }),
    { ...tela, peItens: [tela.peItens[0]] },
    { ...tela, peItens: [...tela.peItens, tela.peItens[0]] },
    { ...tela, vlrFrete: '50,0000' },
    { ...tela, codCliente: '1976' },
    { ...tela, tipFrete: 3 }
  ]) {
    await rejeita(enviar(201, { pePedidos }), 409, /Recalcule a cotação/);
  }
  await rejeita(enviar(201, { cabecalhoSalvo: { cod_cliente: 1975, cod_oper: 141 } }), 409, /versão salva/);
  await rejeita(enviar(201, { cabecalhoSalvo: { cod_modalidade: 7 } }), 409, /versão salva/);
  assert.equal((await enviar(201, { cabecalhoSalvo: { cod_cliente: '1975', cod_oper: 140, cod_cond_pgto: 1, cod_modalidade: 2 } })).codSituacao, 6);
});

test('recusa promoção abaixo do mínimo e contrato com preço alterado', async () => {
  const promocao = preparar({ listas: { 11028: { 'IND_PROMOÇÃO': '1' } } });
  await rejeita(promocao.enviar(201), 409, /preço de lista do item 11028/);
  const contrato = preparar({ listas: { 11028: { tip_aplicacao: 1 } } });
  await rejeita(contrato.enviar(201), 409, /preço de lista do item 11028/);
  const promocaoAcima = preparar({ listas: { 20500: { ind_promocao: '1' } } });
  assert.equal((await promocaoAcima.enviar(201)).codSituacao, 6);
});

test('pede atualização da tela sem o cálculo e recusa cálculo malformado ou pendente', async () => {
  const { enviar } = preparar();
  await rejeita(enviar(201, { corpo: { tributacao: undefined } }), 400, /Atualize a página/);
  const invalida = tributacao();
  invalida.itens[0].tipoCobranca = 'FIXO';
  await rejeita(enviar(201, { corpo: { tributacao: invalida } }), 400, /cálculo tributário enviados são inválidos/);
  await rejeita(enviar(201, { pePedidos: { ...pedidoDaTela(201), peItens: [] } }), 400, /formato inválido/);
});

test('recusa tributação pendente e erro do Oracle', async () => {
  const pendente = preparar({ sobraItem: { 1: null } });
  await rejeita(pendente.enviar(201), 409, /Tributação pendente para o item 11028/);
  const erro = preparar({ oracle: () => ({ status: 'ERRO', erro: 'Cliente bloqueado.' }) });
  await rejeita(erro.enviar(201), 422, /Cliente bloqueado/);
});

test('consulta o Oracle uma vez para as unidades enviadas juntas', async () => {
  const { enviar, chamadas } = preparar();
  const [matriz, filial] = await Promise.all([enviar(201), enviar(203)]);
  assert.equal(matriz.pedido.pePedidos.codUnidade, 201);
  assert.equal(filial.pedido.pePedidos.codUnidade, 203);
  assert.equal(chamadas.filter(chamada => chamada === 'calcularTributacao').length, 1);
  await enviar(201);
  assert.equal(chamadas.filter(chamada => chamada === 'calcularTributacao').length, 2);
});

test('valida os parâmetros de sobra como a tela', () => {
  assert.deepEqual(parametrosSobra([]), {
    SOBRA_MINIMA_MMT_ITEM: 6, SOBRA_MINIMA_AC_ITEM: 4, SOBRA_MINIMA_TOTAL_AC: 4, SOBRA_MINIMA_TOTAL_GERAL: 6,
    SOBRA_CLASSES_MMT: ['T', 'I'], SOBRA_CLASSES_AC: ['A', 'B']
  });
  const lidos = parametrosSobra([
    { des_conf: 'SOBRA_MINIMA_MMT_ITEM', parametro: '7,5' },
    { des_conf: 'SOBRA_MINIMA_AC_ITEM', parametro: '101' },
    { des_conf: 'SOBRA_MINIMA_TOTAL_GERAL', parametro: 'abc' },
    { des_conf: 'SOBRA_CLASSES_MMT', parametro: 'x, y,x' },
    { des_conf: 'SOBRA_CLASSES_AC', parametro: 'A;B' }
  ]);
  assert.equal(lidos.SOBRA_MINIMA_MMT_ITEM, 7.5);
  assert.equal(lidos.SOBRA_MINIMA_AC_ITEM, 4);
  assert.equal(lidos.SOBRA_MINIMA_TOTAL_GERAL, 6);
  assert.deepEqual(lidos.SOBRA_CLASSES_MMT, ['X', 'Y']);
  assert.deepEqual(lidos.SOBRA_CLASSES_AC, ['A', 'B']);
  const sobrepostos = parametrosSobra([{ des_conf: 'SOBRA_CLASSES_AC', parametro: 'T' }]);
  assert.deepEqual([sobrepostos.SOBRA_CLASSES_AC, sobrepostos.SOBRA_CLASSES_MMT], [['A', 'B'], ['T', 'I']]);
});
