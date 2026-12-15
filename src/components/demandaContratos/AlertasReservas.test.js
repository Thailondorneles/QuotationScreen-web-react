import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { AlertasReservas } from './AlertasReservas';
import { carregarVisaoGeral } from '../../services/demandaContratos/contratos';

jest.mock('../../services/demandaContratos/contratos', () => ({ carregarVisaoGeral: jest.fn() }));
jest.mock('../../services/proposta/propostaDownloadService', () => ({ baixarBlob: jest.fn() }));

const iso = dias => { const data = new Date(); data.setDate(data.getDate() + dias); return data.toISOString().slice(0, 10); };
const contrato = { cod_cliente: 1, des_pessoa: 'Hospital teste', representante: 'Maria', num_pedido: 37, vlr_uni_bruto: 2,
    dta_emissao: '2026-01-01', dta_carga: iso(200), qtd_negociada: 100, txt_livre1: '', des_item: 'Gaze' };
const reserva = { cod_cliente: 1, num_pedido: 14, cod_unidade: 201, qtd_negociada: 10 };
let container, root, props;
beforeEach(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div'); document.body.appendChild(container);
    root = createRoot(container);
    carregarVisaoGeral.mockReset().mockResolvedValue({ contratos: [{ ...contrato, cod_item: 10 }, { ...contrato, cod_item: 11, des_item: 'Luva' }],
        reservas: [{ ...reserva, cod_item: 10, qtd_reservada: 0, qtd_disponivel: 4 }, { ...reserva, cod_item: 11, qtd_reservada: 6, qtd_disponivel: 80 }], erros: [] });
    props = { onAbrirCliente: jest.fn(), onContagem: jest.fn() };
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); delete global.IS_REACT_ACT_ENVIRONMENT; });

test('lista as reservas abaixo do combinado, filtra e abre o cliente', async () => {
    await act(async () => root.render(<AlertasReservas ativa={false} {...props} />));
    expect(carregarVisaoGeral).not.toHaveBeenCalled();
    await act(async () => root.render(<AlertasReservas ativa {...props} />));
    const linhas = container.querySelectorAll('tbody tr');
    expect(linhas).toHaveLength(2);
    expect(linhas[0].textContent).toContain('Gaze');
    expect(linhas[0].querySelector('.demanda-reservas-zero').textContent).toBe('0');
    expect(linhas[0].textContent).toContain('não completa');
    expect(linhas[0].textContent).toContain('37: 37');
    expect(linhas[1].textContent).toContain('dá para reservar');
    expect(props.onContagem).toHaveBeenLastCalledWith(2);
    await act(async () => Simulate.change(container.querySelectorAll('select')[1], { target: { value: 'zerada' } }));
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(props.onContagem).toHaveBeenLastCalledWith(2);
    await act(async () => container.querySelector('tbody tr').click());
    expect(props.onAbrirCliente).toHaveBeenCalledWith({ cod_pessoa: '1', des_pessoa: 'Hospital teste' });
});

test('com precarregar, consulta em segundo plano e informa a contagem sem abrir a aba', async () => {
    await act(async () => root.render(<AlertasReservas ativa={false} precarregar {...props} />));
    expect(carregarVisaoGeral).toHaveBeenCalledTimes(1);
    expect(props.onContagem).toHaveBeenLastCalledWith(2);
});
