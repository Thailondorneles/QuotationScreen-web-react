import { buscarPedidos, consultarPedido, consultarPedidoCompleto, extrairRegistros, excluirPedido } from './pedidosWeb';
import { unimedApi } from '../config/apis';

jest.mock('../config/apis', () => ({ unimedApi: { get: jest.fn(), delete: jest.fn() } }));

test('exclusão usa DELETE no handler do pedido', async () => {
    unimedApi.delete.mockResolvedValue({ status: 200, data: { success: true } });
    await excluirPedido(753);
    expect(unimedApi.delete).toHaveBeenCalledWith('EsPePedidos/753');
});

test('exclusão sem sequencial não chama o Express', async () => {
    unimedApi.delete.mockClear();
    await expect(excluirPedido()).rejects.toThrow('sequencial');
    expect(unimedApi.delete).not.toHaveBeenCalled();
});

test('exclusão informa recusa retornada pelo handler', async () => {
    unimedApi.delete.mockResolvedValue({ status: 200, data: { success: false, erro: 'Pedido integrado' } });
    await expect(excluirPedido(753)).rejects.toThrow('Pedido integrado');
});

test.each([
    { status: 200, data: {} },
    { status: 200, data: { success: 'true' } },
    { status: 204, data: { success: true } }
])('exclusão rejeita resposta sem confirmação explícita: %j', async resposta => {
    unimedApi.delete.mockResolvedValue(resposta);
    await expect(excluirPedido(753)).rejects.toThrow('A API não confirmou a exclusão do pedido.');
});

test('consulta preserva o consultor do pedido e normaliza o nome do campo', () => {
    expect(extrairRegistros({ items: [
        { num_seq_pedido: 753, des_consultor: 'MARILIA KRENZ DE PINHO' },
        { num_seq_pedido: 754, des_consultor: null }
    ] })).toEqual([
        { numSeqPedido: 753, desConsultor: 'MARILIA KRENZ DE PINHO' },
        { numSeqPedido: 754, desConsultor: null }
    ]);
});

test('busca cotação específica, preserva todas as colunas e trata ausência ou página incompleta', async () => {
    const signal = new AbortController().signal;
    unimedApi.get.mockResolvedValueOnce({ data: { items: [{ num_seq_pedido: 753, cod_vers_cotacao: 2, dta_ult_alt: '2026-12-10', vlr_frete: 5 }] } })
        .mockRejectedValueOnce({ response: { status: 404 } })
        .mockResolvedValueOnce({ data: { items: [], hasMore: true } });
    await expect(consultarPedido(753, 2, signal)).resolves.toEqual({ numSeqPedido: 753, codVersCotacao: 2, dtaUltAlt: '2026-12-10', vlrFrete: 5 });
    expect(unimedApi.get).toHaveBeenCalledWith('EsPePedidos/753', { params: { versao: 2 }, signal });
    await expect(consultarPedido(753, 9)).rejects.toThrow('não encontrada');
    await expect(buscarPedidos()).rejects.toThrow('incompleta');
});

test('rejeita itens, observações ou endereços de outra versão', async () => {
    const incorreto = { items: [{ num_seq_pedido: 753, cod_vers_cotacao: 1 }] };
    unimedApi.get.mockResolvedValueOnce({ data: {
        items: [{ num_seq_pedido: 753, cod_vers_cotacao: 2 }],
        secoes: { EsPeItens: incorreto, EsPeObservacoes: incorreto, EsPeEnderecos: incorreto }
    } });
    const { pedido, secoes } = await consultarPedidoCompleto(753, 2);
    expect(pedido.codVersCotacao).toBe(2);
    expect(Object.values(secoes)).toEqual(Array(3).fill({ erro: 'A API retornou dados de outra cotação ou versão.' }));
    expect(unimedApi.get).toHaveBeenLastCalledWith('EsPePedidos/753', { params: { versao: 2, incluirDados: 1 }, signal: undefined });
});
