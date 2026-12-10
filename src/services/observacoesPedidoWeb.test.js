import { mapearObservacoesPedido } from './observacoesPedidoWeb';

jest.mock('../config/apis', () => ({ unimedApi: {} }));

test('ordena e restaura os indicadores das observações da versão, excluindo o registro 99', () => {
    expect(mapearObservacoesPedido([
        { numSeqObs: 2, txtObs: 'Segunda', indPedido: 0, indNf: 1, indRegistro: 0, indCr: 1 },
        { numSeqObs: 99, txtObs: '753' },
        { numSeqObs: 1, txtObs: 'Primeira', indPedido: '1', indNf: '0', indRegistro: '1', indCr: '0' }
    ])).toEqual([
        { num_seq: 1, descricao: 'Primeira', pedido: true, nota: false, registro: true, financeiro: false },
        { num_seq: 2, descricao: 'Segunda', pedido: false, nota: true, registro: false, financeiro: true }
    ]);
});
