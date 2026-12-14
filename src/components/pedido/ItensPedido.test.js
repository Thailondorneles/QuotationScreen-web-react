import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { ItensPedido } from './ItensPedido';

jest.mock('../LovItens.js', () => ({ LovItens: () => null }));
jest.mock('../LotesDisponiveisItem', () => () => null);
jest.mock('../NotasItemCliente', () => ({ NotasItemCliente: () => null }));
jest.mock('../ModalImportarItens', () => ({ ModalImportarItens: () => null }));
jest.mock('../LoadingOverlay.js', () => () => null);

const item = (seq, unidade, campos = {}) => ({
    seq, unidade, numItem: 1, grupoId: 'g1', cod_item: 10008, descricao: 'agulha desc 13x3 30G', marca: 'BD MDS',
    principiosAtivos: '', classificacao: 'T', quantidade: 10, estoque: unidade === 201 ? 323 : 100,
    valorLista: 25.8, selecionado: unidade === 201, ...campos
});
const valores = (seq, unidade, sobraPercentual) => ({
    seq, codUnidade: unidade, quantidade: 10, precoUnitarioNegociado: 25.8, valorVendaTotal: 258, totalIva: 2.1,
    totalComIva: 260.1, sobraPercentual, sobraReal: sobraPercentual * 2.58, tributos: {}
});

let container;
let root;

function renderizar(variacoes = {}) {
    const itens = [item(1, 201), item(2, 203)];
    const calculados = { 1: valores(1, 201, 19.79), 2: valores(2, 203, 21.33) };
    const props = {
        seqEmSimulacao: null, statusTributacao: 'calculado', erroTributacao: null, loading: false, loadingDadosCliente: false,
        setImportacaoAberta: jest.fn(), recalcularItensManualmente: jest.fn(), itensPedido: itens, importacaoAberta: false,
        importarItensExcel: jest.fn(), itensAgrupadosOrdenados: [{ grupoId: 'g1', 201: itens[0], 203: itens[1] }],
        itemPossuiAcordo: () => false, itemPossuiPrecoListaBloqueado: () => false, itemPossuiUltimaCompra: () => false,
        itemSemTributacao: () => false, lotesProximosMap: {}, getDestaqueClassificacao: () => '(MMT)',
        getClasseLinhaItem: () => '', removerItem: jest.fn(), setMenuSelecaoItensOpen: jest.fn(), menuSelecaoItensOpen: null,
        selecionarItensPorUnidade: jest.fn(), calcularValoresItem: linha => calculados[linha.seq],
        handleCheckboxChange: jest.fn(), handleQuantidadeChange: jest.fn(), validarMultiplo: jest.fn(),
        navegarCamposItens: jest.fn(), aplicarPrecoUnitario: jest.fn(), handleSobraPercentualChange: jest.fn(),
        aplicarSobraPercentual: jest.fn(), cliente: { cod_pessoa: 1 }, setModalErro: jest.fn(), operacao: { cod_oper: 1 },
        CondPgto: { cod_cond_pgto: 1 }, setOpenLovItens: jest.fn(), cotar: jest.fn(), openLovItens: false,
        ultimasComprasClienteMap: {}, notasCliente: null, adicionarItem: jest.fn(), ordenacaoItens: { coluna: null },
        alternarOrdenacaoItens: jest.fn(), totaisPorUnidade: {}, freteSelecionado: {}, opcaoFrete: 'CIF',
        cobrancaCalculada: {}, cotacoesFrete: {}, selecionarTransportadora: jest.fn(),
        formatarDataUltimaCompraItem: () => '-', getPedidosAcordoTexto: () => '-', getCodigoUnidadeCompra: () => '-',
        formatarDataHistoricoCliente: () => '-', ...variacoes
    };
    act(() => root.render(<ItensPedido {...props} />));
    return props;
}

const linhaUnidade = unidade => container.querySelector(`input[data-field="quantidade-unidade"][data-unidade="${unidade}"]`).closest('tr');

beforeEach(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete global.IS_REACT_ACT_ENVIRONMENT;
});

test('mostra o item em um cartão com uma linha por unidade e os valores do Oracle', () => {
    renderizar();
    const cartoes = container.querySelectorAll('.item-pedido-card');
    expect(cartoes).toHaveLength(1);
    expect(cartoes[0].querySelector('.item-pedido-cabecalho').textContent).toContain('agulha desc 13x3 30G (MMT)');
    expect(cartoes[0].querySelector('.item-pedido-chip').textContent).toBe('MMT · mín. 6%');
    const matriz = linhaUnidade(201);
    expect(matriz.querySelector('.item-unidade-badge-201').textContent).toBe('Matriz 201');
    expect(linhaUnidade(203).querySelector('.item-unidade-badge-203').textContent).toBe('Filial 203');
    expect(matriz.textContent).toMatch(/258,00/);
    expect(matriz.textContent).toMatch(/260,10/);
    expect(matriz.textContent).toMatch(/0,21/);
    expect(matriz.textContent).toMatch(/26,01/);
    expect(matriz.textContent).toContain('Acima do mín.');
    expect(matriz.textContent).not.toContain('Maior sobra');
    expect(linhaUnidade(203).textContent).toContain('★ Maior sobra');
    for (const campo of ['quantidade-unidade', 'valor-lista', 'sobra-percentual']) {
        expect(container.querySelectorAll(`input[data-field="${campo}"]`)).toHaveLength(2);
    }
    expect(container.querySelectorAll('.info-cell')).toHaveLength(2);
});

test('indica sobra abaixo do mínimo e contrato sem regra individual', () => {
    renderizar({ calcularValoresItem: linha => valores(linha.seq, linha.unidade, linha.unidade === 201 ? 5 : 5) });
    expect(linhaUnidade(201).textContent).toContain('Abaixo do mín.');
    expect(container.textContent).not.toContain('Maior sobra');

    const itens = [item(1, 201, { precoListaBloqueado: true }), item(2, 203)];
    renderizar({ itensPedido: itens, itensAgrupadosOrdenados: [{ grupoId: 'g1', 201: itens[0], 203: itens[1] }],
        calcularValoresItem: linha => valores(linha.seq, linha.unidade, 1) });
    expect(linhaUnidade(201).textContent).toContain('Contrato');
});

test('recolhe e expande o item sem alterar os dados e resume as unidades enviadas', () => {
    const props = renderizar();
    const alternar = container.querySelector('.item-pedido-alternar');
    expect(alternar.getAttribute('aria-expanded')).toBe('true');
    act(() => alternar.click());
    expect(container.querySelector('.item-pedido-unidades').hidden).toBe(true);
    expect(container.querySelector('.item-pedido-resumo').textContent).toMatch(/201: 10 un · R\$\s258,00 · 19,79%/);
    act(() => alternar.click());
    expect(container.querySelector('.item-pedido-unidades').hidden).toBe(false);
    expect(props.handleQuantidadeChange).not.toHaveBeenCalled();
    expect(props.aplicarPrecoUnitario).not.toHaveBeenCalled();
});
