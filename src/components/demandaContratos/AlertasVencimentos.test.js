import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { AlertasVencimentos } from './AlertasVencimentos';
import { carregarVisaoGeral } from '../../services/demandaContratos/contratos';

jest.mock('../../services/demandaContratos/contratos', () => ({ carregarVisaoGeral: jest.fn() }));
jest.mock('../../services/proposta/propostaDownloadService', () => ({ baixarBlob: jest.fn() }));

const iso = dias => { const data = new Date(); data.setDate(data.getDate() + dias); return data.toISOString().slice(0, 10); };
const item = { cod_cliente: 1, des_pessoa: 'Hospital teste', representante: 'Maria', cod_item: 10, num_pedido: 37, cod_unidade: 201,
    dta_emissao: '2026-01-01', qtd_negociada: 100, vlr_uni_bruto: 2, txt_livre1: '' };
let container, root, props;
beforeEach(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div'); document.body.appendChild(container);
    root = createRoot(container);
    carregarVisaoGeral.mockReset().mockResolvedValue({ contratos: [{ ...item, dta_carga: iso(20) }, { ...item, num_pedido: 38, dta_carga: iso(200) }], reservas: [], erros: [] });
    props = { onAbrirCliente: jest.fn(), onContagem: jest.fn() };
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); delete global.IS_REACT_ACT_ENVIRONMENT; });
const montar = async (ativa = true) => act(async () => root.render(<AlertasVencimentos ativa={ativa} {...props} />));

test('só consulta ao abrir, lista os pedidos a vencer e abre o cliente', async () => {
    await montar(false);
    expect(carregarVisaoGeral).not.toHaveBeenCalled();
    await montar();
    const linhas = container.querySelectorAll('tbody tr');
    expect(linhas).toHaveLength(1);
    expect(linhas[0].textContent).toContain('Sem pedido de reserva');
    expect(container.querySelector('.demanda-vencimentos-a-vencer').textContent).toMatch(/^Vence em (19|20) d$/);
    expect(props.onContagem).toHaveBeenLastCalledWith(1);
    await act(async () => linhas[0].click());
    expect(props.onAbrirCliente).toHaveBeenCalledWith({ cod_pessoa: '1', des_pessoa: 'Hospital teste' });
    await act(async () => Simulate.change(container.querySelectorAll('select')[1], { target: { value: 'todos' } }));
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(container.querySelector('.demanda-vencimentos-vigente').textContent).toBe('Vigente');
});

test('com precarregar, consulta em segundo plano e informa a contagem sem abrir a aba', async () => {
    await act(async () => root.render(<AlertasVencimentos ativa={false} precarregar {...props} />));
    expect(carregarVisaoGeral).toHaveBeenCalledTimes(1);
    expect(props.onContagem).toHaveBeenLastCalledWith(1);
});
