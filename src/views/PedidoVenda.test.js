import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { PedidoVenda } from './PedidoVenda';
import { ParametrosContext } from '../config/ParametrosContext';
import { consultarPedidoCompleto, salvarNovaVersaoPedido } from '../services/pedidosWeb';
import { useTributacaoOracle } from '../hooks/pedido/useTributacaoOracle';

const mockNavigate = jest.fn();
let mockLocation;
let mockParams;
jest.mock('react-router-dom', () => ({
    useLocation: () => mockLocation, useParams: () => mockParams, useNavigate: () => mockNavigate,
    useBlocker: () => ({ state: 'unblocked' })
}), { virtual: true });
jest.mock('../services/pedidosWeb', () => ({ consultarPedidoCompleto: jest.fn(), salvarNovaVersaoPedido: jest.fn() }));
jest.mock('../services/itens', () => ({
    getItens: async () => ({ data: { items: [{ cod_item: 40, des_item: 'Produto histórico' }] } }),
    getItensDetalhados: async () => ({ data: { items: [{ cod_item: 40 }] } })
}));
jest.mock('../services/clientes', () => ({
    getClienteByFilter: async () => ({ data: { items: [{ cod_pessoa: 50, des_pessoa: 'Cliente histórico' }] } })
}));
jest.mock('../services/operacoes', () => ({ getOperacoesByFilter: async () => ({ data: { items: [{ cod_oper: 10 }] } }) }));
jest.mock('../services/condPgto', () => ({ getCondPgtoByFilter: async () => ({ data: { items: [{ cod_cond_pgto: 11 }] } }) }));
jest.mock('../services/tipLogradouro', () => ({ getTodosTiposLogradouro: async () => [{ cod_tipo: 2, des_tipo: 'Rua' }] }));
jest.mock('../hooks/pedido/useConsultasItensPedido', () => ({ useConsultasItensPedido: () => {} }));
jest.mock('../hooks/pedido/useTributacaoOracle', () => ({ useTributacaoOracle: jest.fn(() => ({ status: 'aguardando' })) }));

function cotacao(versao) {
    return {
        pedido: { numSeqPedido: 12, codVersCotacao: versao, codCliente: 50, codOper: 10, codCondPgto: 11,
            codModalidade: 2, desNumOcCliente: `OC ${versao}`, vlrFrete: 25, statusCotacao: 1, numPedidoMatriz: '99/1' },
        secoes: {
            EsPeItens: { registros: [201, 203].map(codUnidade => ({ numSeqPedido: 12, codVersCotacao: versao,
                numItem: 1, codItem: 40, codUnidade, qtdNegociada: 5, vlrUnitario: 40, vlrCustoCotacao: 17, indSelecionado: 1 })) },
            EsPeObservacoes: { registros: [{ numSeqObs: 99, txtObs: 'Log interno' }, { numSeqObs: 1, txtObs: 'Observação salva', indPedido: 1 }] },
            EsPeEnderecos: { registros: [{ codTipLogradouro: 2, desLogradouro: 'Rua histórica' }] }
        }
    };
}

let container;
let root;
let matchMediaOriginal;
let resizeObserverOriginal;
let cryptoOriginal;
const botao = texto => [...container.querySelectorAll('button')].find(item => item.textContent.trim() === texto);
const renderizar = () => act(async () => root.render(<ParametrosContext.Provider value={true}><PedidoVenda /></ParametrosContext.Provider>));

beforeEach(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    mockLocation = { key: 'v1', search: '', state: { consultaPedidos: { filtros: { codUf: 'RS' } } } };
    mockParams = { numSeqPedido: '12', versao: '1' };
    mockNavigate.mockReset();
    consultarPedidoCompleto.mockReset();
    salvarNovaVersaoPedido.mockReset();
    useTributacaoOracle.mockReturnValue({ status: 'aguardando' });
    matchMediaOriginal = window.matchMedia;
    window.matchMedia = () => ({ matches: true });
    resizeObserverOriginal = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
        observe() {}
        disconnect() {}
    };
    cryptoOriginal = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { randomUUID: () => 'c1b2ed12-4439-4d88-ab13-c42f6a322d9d' } });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    window.matchMedia = matchMediaOriginal;
    globalThis.ResizeObserver = resizeObserverOriginal;
    if (cryptoOriginal) Object.defineProperty(globalThis, 'crypto', cryptoOriginal);
    else delete globalThis.crypto;
    delete global.IS_REACT_ACT_ENVIRONMENT;
});

test('abre o cadastro anterior bloqueado e salva a edição como nova versão do mesmo pedido', async () => {
    consultarPedidoCompleto.mockResolvedValueOnce(cotacao(1));
    salvarNovaVersaoPedido.mockResolvedValueOnce({ numSeqPedido: 12, versaoAtual: 3 });
    await renderizar();

    const campo = container.querySelector('[data-field="ordem-compra"]');
    expect(consultarPedidoCompleto).toHaveBeenCalledWith('12', '1', expect.anything());
    expect(campo.value).toBe('OC 1');
    expect(campo.matches(':disabled')).toBe(true);
    expect(container.textContent).toContain('Pedido de Venda');
    expect(container.textContent).toContain('Produto histórico');
    expect(container.textContent).toContain('Observação salva');
    expect(container.textContent).not.toContain('Log interno');
    expect([...container.querySelectorAll('input')].some(input => input.value === 'Rua histórica')).toBe(true);
    expect(botao('Excluir pedido')).toBeUndefined();
    expect(botao('Enviar pedido ao ERP')).toBeUndefined();

    await act(async () => botao('Criar nova versão').click());
    expect(campo.matches(':disabled')).toBe(false);
    expect(salvarNovaVersaoPedido).not.toHaveBeenCalled();
    await act(async () => { campo.value = 'OC 1 revisada'; Simulate.change(campo); });
    await act(async () => botao('Salvar nova versão').click());
    expect(container.querySelector('.modal-mensagem .modal-conteudo')?.textContent).toBeUndefined();
    expect(salvarNovaVersaoPedido).toHaveBeenCalledWith(12, expect.objectContaining({
        chave: expect.any(String), versaoOrigem: '1',
        cabecalho: expect.objectContaining({ numSeqPedido: 12, desNumOcCliente: 'OC 1 revisada', statusCotacao: 0, numPedidoMatriz: null }),
        itens: [201, 203].map(codUnidade => expect.objectContaining({ codUnidade, vlrUnitario: 40, vlrCustoCotacao: 17 })),
        observacoes: [expect.objectContaining({ txtObs: 'Observação salva' })],
        endereco: expect.objectContaining({ desLogradouro: 'Rua histórica' })
    }));
    expect(mockNavigate).toHaveBeenCalledWith('/pedido/12', { state: mockLocation.state });
    expect(useTributacaoOracle.mock.calls.every(([arg]) => arg.payload === null)).toBe(true);
});

test('ignora resposta antiga ao alternar de versão pelo histórico', async () => {
    let concluir;
    consultarPedidoCompleto.mockReturnValueOnce(new Promise(resolve => { concluir = resolve; })).mockResolvedValueOnce(cotacao(2));
    await renderizar();
    const sinal = consultarPedidoCompleto.mock.calls[0][2];
    mockLocation = { ...mockLocation, key: 'v2' };
    mockParams = { ...mockParams, versao: '2' };
    await renderizar();
    await act(async () => concluir(cotacao(1)));
    expect(sinal.aborted).toBe(true);
    expect(container.querySelector('[data-field="ordem-compra"]').value).toBe('OC 2');
});
