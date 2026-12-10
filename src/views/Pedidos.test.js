import { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { Pedidos } from './Pedidos';
import { buscarPedidos } from '../services/pedidosWeb';

const mockNavigate = jest.fn();
let mockLocation;
jest.mock('react-router-dom', () => ({
    useLocation: () => mockLocation, useNavigate: () => mockNavigate
}), { virtual: true });
jest.mock('../services/pedidosWeb', () => ({ buscarPedidos: jest.fn() }));

const periodo = { de: '2026-12-01', ate: '2026-12-31' };
const filtroSalvo = { consultaPedidos: { periodo, filtros: { codUf: 'rs' }, pagina: 0 } };
const pedido = {
    numSeqPedido: 12, codVersCotacao: 2, codCliente: 32, desPessoa: 'Clínica São José',
    desRepresentante: 'Maria', codUf: 'RS', desCidade: 'Porto Alegre', desConsultor: 'Ana',
    dtaEmissao: '2026-12-31T23:59:59', dtaUltAlt: '2027-01-01T10:00:00',
    numPedidoMatriz: '99/1', numPedidoFilial: '98/2', statusCotacao: 1
};

let container;
let root;
let modalOriginal;
let fecharOriginal;
const botao = (nome, escopo = container) => [...escopo.querySelectorAll('button')].find(item => item.textContent.trim() === nome);
const preencher = (input, valor) => { input.value = valor; Simulate.change(input); };

beforeEach(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    mockLocation = { search: '', key: 'lista', state: filtroSalvo };
    mockNavigate.mockReset();
    buscarPedidos.mockReset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    modalOriginal = HTMLDialogElement.prototype.showModal;
    fecharOriginal = HTMLDialogElement.prototype.close;
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    HTMLDialogElement.prototype.showModal = modalOriginal;
    HTMLDialogElement.prototype.close = fecharOriginal;
    delete global.IS_REACT_ACT_ENVIRONMENT;
});

test('restaura filtros, preserva as colunas, pagina e combina os dois filtros de emissão com os demais campos', async () => {
    const pedidos = [pedido, ...Array.from({ length: 13 }, (_, i) => ({ ...pedido, numSeqPedido: 30 + i, desPessoa: 'Outro' })),
        { ...pedido, numSeqPedido: 90, codUf: 'SC' }];
    buscarPedidos.mockResolvedValue(pedidos);
    await act(async () => root.render(<StrictMode><Pedidos /></StrictMode>));
    expect(buscarPedidos).toHaveBeenCalledTimes(1);
    expect(buscarPedidos).toHaveBeenLastCalledWith({ dtaInicio: periodo.de, dtaFim: periodo.ate }, expect.anything());
    expect(container.querySelector('tbody').rows[0].textContent).toBe('1232Clínica São JoséMariaRSPorto AlegreAna31/12/202699/198/2Integrado');
    expect(container.querySelector('tbody').rows).toHaveLength(13);
    await act(async () => preencher(container.querySelector('select'), '1'));
    expect(container.querySelector('tbody').rows).toHaveLength(1);

    await act(async () => container.querySelector('button[aria-label="Filtrar Descrição"]').click());
    await act(async () => preencher(document.querySelector('input[aria-label="Filtrar Descrição"]'), 'sao jose'));
    expect(container.querySelector('tbody').rows).toHaveLength(1);
    expect(buscarPedidos).toHaveBeenCalledTimes(1);

    await act(async () => container.querySelector('button[aria-label="Filtrar Emissão"]').click());
    await act(async () => preencher(document.querySelector('input[aria-label="Data inicial de Emissão"]'), '25122026'));
    expect(buscarPedidos).toHaveBeenCalledTimes(1);
    await act(async () => Simulate.submit(document.querySelector('[aria-label="Filtro de Emissão"] form')));
    expect(buscarPedidos).toHaveBeenLastCalledWith({ dtaInicio: '2026-12-25', dtaFim: '2026-12-31' }, expect.anything());
    expect(container.querySelector('tbody').rows).toHaveLength(1);

    await act(async () => botao('Limpar datas').click());
    expect(buscarPedidos).toHaveBeenLastCalledWith({ dtaInicio: undefined, dtaFim: undefined }, expect.anything());
    expect(container.querySelector('tbody').rows).toHaveLength(1);
    expect([...container.querySelectorAll('input[type="date"]')].map(input => input.value)).toEqual(['', '']);
    await act(async () => preencher(container.querySelector('input[type="date"]'), '2026-12-10'));
    await act(async () => Simulate.submit(container.querySelector('form')));
    expect(buscarPedidos).toHaveBeenLastCalledWith({ dtaInicio: '2026-12-10', dtaFim: undefined }, expect.anything());
    await act(async () => preencher(container.querySelectorAll('input[type="date"]')[1], '2026-12-01'));
    expect(botao('Buscar').disabled).toBe(true);
    expect(buscarPedidos).toHaveBeenCalledTimes(4);
});

test('histórico ignora o período, ordena versões e abre a chave composta com os filtros preservados', async () => {
    buscarPedidos.mockResolvedValueOnce([pedido]).mockResolvedValueOnce([
        { ...pedido, codVersCotacao: 1, dtaEmissao: '2025-01-01', statusCotacao: 0 }, pedido
    ]);
    await act(async () => root.render(<Pedidos />));
    await act(async () => container.querySelector('tbody tr').click());
    await act(async () => botao('Histórico de versões').click());
    expect(buscarPedidos).toHaveBeenLastCalledWith({ id: 12, todasVersoes: 1 }, expect.anything());
    const dialogo = container.querySelector('dialog');
    expect(dialogo.querySelector('tbody').rows[0].textContent).toContain('2 (mais recente)31/12/202601/01/2027Integrado99/198/2');
    expect(dialogo.querySelector('tbody').rows[1].textContent).toContain('101/01/2025');
    await act(async () => botao('1', dialogo).click());
    expect(mockNavigate).toHaveBeenCalledWith('/pedido/12/versoes/1', { state: filtroSalvo });
});
