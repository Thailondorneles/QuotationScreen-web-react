import { criarAcoesItens } from './itens';
import { getItens, getItensDetalhados } from '../../../services/itens';
import { numeroDecimalBR } from '../../../domain/pedido/formatacao';

jest.mock('../../../services/itens', () => ({ getItens: jest.fn(), getItensDetalhados: jest.fn() }));

function preparar(semTributacao = false) {
    getItens.mockResolvedValue({ data: { items: [{ cod_item: 7084, qtd_multiplo: 5 }] } });
    getItensDetalhados.mockResolvedValue({ data: { items: [{ cod_item: 7084 }] } });
    const buscarDadosItem = jest.fn(async () => ({ vlrMedio: 8.1615 }));
    const validarImportacaoOracle = jest.fn(async () => {
        if (semTributacao) throw new Error('Linha 2: item sem tributação para a unidade 203.');
    });
    const setItensPedido = jest.fn();
    const acoes = criarAcoesItens({
        nextId: { current: 1 }, nextNumItem: { current: 1 },
        cliente: { cod_pessoa: 1 }, operacao: { cod_oper: 1 }, CondPgto: { cod_cond_pgto: 1 },
        itensPedido: [], buscarDadosItem, validarImportacaoOracle, setItensPedido, setFreteSelecionado: jest.fn()
    });
    return { ...acoes, buscarDadosItem, validarImportacaoOracle, setItensPedido };
}

test('valida a tributação da importação em lote e mantém o preço a cargo do Oracle', async () => {
    const { importarItensExcel, buscarDadosItem, validarImportacaoOracle, setItensPedido } = preparar();
    await importarItensExcel([{ codigo: 7084, quantidade: 50, linha: 2 }]);
    expect(buscarDadosItem).toHaveBeenCalledTimes(2);
    expect(validarImportacaoOracle).toHaveBeenCalledTimes(1);
    const itens = setItensPedido.mock.calls[0][0]([]);
    expect(itens).toEqual([
        expect.objectContaining({ unidade: 201, quantidade: 50, vlrMedio: 8.1615, valorLista: null, selecionado: true }),
        expect.objectContaining({ unidade: 203, quantidade: 50, vlrMedio: 8.1615, valorLista: null, selecionado: true })
    ]);
});

test('não altera o pedido se uma das unidades estiver sem tributação', async () => {
    const { importarItensExcel, setItensPedido } = preparar(true);
    await expect(importarItensExcel([{ codigo: 7084, quantidade: 50, linha: 2 }])).rejects.toThrow('unidade 203');
    expect(setItensPedido).not.toHaveBeenCalled();
});

test('rejeita quantidade fora do múltiplo antes de consultar preços', async () => {
    const { importarItensExcel, buscarDadosItem, setItensPedido } = preparar();
    await expect(importarItensExcel([{ codigo: 7084, quantidade: 51, linha: 2 }])).rejects.toThrow('múltipla de 5');
    expect(buscarDadosItem).not.toHaveBeenCalled();
    expect(setItensPedido).not.toHaveBeenCalled();
});

test('prioriza a consulta só quando o preço confirmado mudou', () => {
    const itensPedido = [{ seq: 1, valorLista: '12,30', sobraDesejada: '5' }];
    const setItensPedido = jest.fn();
    const priorizarConsulta = jest.fn();
    const acoes = criarAcoesItens({ itensPedido, setItensPedido, priorizarConsulta, numeroDecimalBR });

    acoes.aplicarPrecoUnitario(1, '12,3000');
    expect(priorizarConsulta).not.toHaveBeenCalled();
    expect(setItensPedido).not.toHaveBeenCalled();

    acoes.aplicarPrecoUnitario(1, '12,35');
    expect(priorizarConsulta).toHaveBeenCalledTimes(1);
    expect(setItensPedido.mock.calls[0][0](itensPedido)).toEqual([{ seq: 1, valorLista: 12.35, sobraDesejada: null }]);
});
