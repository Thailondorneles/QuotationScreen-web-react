import { selecionarEnderecoPedido } from './enderecoPedidoWeb';

jest.mock('../config/apis', () => ({ unimedApi: {} }));

test('usa o endereço da composição e aceita uma versão sem endereço', () => {
    const endereco = { numSeqPedido: 755, codVersCotacao: 1, numCep: '93540090', codTipLogradouro: 208 };
    expect(selecionarEnderecoPedido([endereco])).toBe(endereco);
    expect(selecionarEnderecoPedido([])).toBeNull();
    expect(() => selecionarEnderecoPedido([endereco, endereco])).toThrow('mais de um endereço');
});
