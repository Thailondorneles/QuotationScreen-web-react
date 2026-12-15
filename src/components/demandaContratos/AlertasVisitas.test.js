import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { AlertasVisitas } from './AlertasVisitas';
import { carregarVisaoGeral } from '../../services/demandaContratos/contratos';

jest.mock('../../services/demandaContratos/contratos', () => ({ carregarVisaoGeral: jest.fn() }));
jest.mock('../../services/proposta/propostaDownloadService', () => ({ baixarBlob: jest.fn() }));

const item = { cod_cliente: 1, des_pessoa: 'Hospital teste', representante: 'Maria', cod_item: 10, des_item: 'Gaze', num_pedido: 37,
    cod_unidade: 201, dta_emissao: '2020-01-01', dta_carga: '2099-12-30', qtd_negociada: 100, vlr_uni_bruto: 2, txt_livre1: '' };
const ativo = { ...item, cod_cliente: 2, des_pessoa: 'Clínica ativa', cod_item: 11 };
let container, root, props;
beforeEach(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div'); document.body.appendChild(container);
    root = createRoot(container);
    carregarVisaoGeral.mockReset();
    const hoje = new Date();
    const mes = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
    ativo.txt_livre1 = `${String(mes.getMonth() + 1).padStart(2, '0')}/${mes.getFullYear()};5;`;
    props = { atividades: [], carteira: [{ cod_pessoa: 1, des_pessoa: 'Hospital teste', des_cidade: 'Canoas' }],
        onAbrirCliente: jest.fn(), onAbrirHistorico: jest.fn(), onContagem: jest.fn() };
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); delete global.IS_REACT_ACT_ENVIRONMENT; });
const montar = async (ativa = true) => act(async () => root.render(<AlertasVisitas ativa={ativa} {...props} />));
const botao = texto => [...container.querySelectorAll('button')].find(elemento => elemento.textContent === texto);

test('só consulta ao abrir, lista clientes com aviso e informa a contagem', async () => {
    carregarVisaoGeral.mockResolvedValue({ contratos: [item, ativo], reservas: [], erros: [] });
    await montar(false);
    expect(carregarVisaoGeral).not.toHaveBeenCalled();
    await montar();
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(container.querySelector('tbody').textContent).toContain('Visitar');
    expect(props.onContagem).toHaveBeenLastCalledWith(1);
    await act(async () => Simulate.change(container.querySelectorAll('select')[2], { target: { value: 'todos' } }));
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
});

test('abre os itens parados, registra visita pelo histórico e abre a consulta do cliente', async () => {
    carregarVisaoGeral.mockResolvedValue({ contratos: [item], reservas: [], erros: [] });
    await montar();
    await act(async () => container.querySelector('.demanda-geral-cliente').click());
    expect(container.querySelector('.demanda-visitas-detalhe').textContent).toContain('Gaze');
    expect(container.querySelector('.demanda-visitas-detalhe').textContent).toContain('Nunca');
    await act(async () => botao('Registrar visita').click());
    expect(props.onAbrirHistorico).toHaveBeenCalledWith(props.carteira[0], '');
    expect(container.querySelector('.demanda-visitas-detalhe')).not.toBeNull();
    await act(async () => botao('Abrir consulta do cliente').click());
    expect(props.onAbrirCliente).toHaveBeenCalledWith({ cod_pessoa: '1', des_pessoa: 'Hospital teste' });
});

test('mostra a visita registrada no período no lugar do aviso', async () => {
    carregarVisaoGeral.mockResolvedValue({ contratos: [item], reservas: [], erros: [] });
    const hoje = new Date();
    props.atividades = [{ codigoCliente: '1', tipo: 'VISITA', data: `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-01` }];
    await montar();
    expect(container.querySelector('.demanda-visitas-feita').textContent).toMatch(/^Visita feita em 01\//);
    expect(container.querySelector('.demanda-visitas-tag')).toBeNull();
});

test('com precarregar, consulta em segundo plano e informa a contagem sem abrir a aba', async () => {
    carregarVisaoGeral.mockResolvedValue({ contratos: [item], reservas: [], erros: [] });
    await act(async () => root.render(<AlertasVisitas ativa={false} precarregar {...props} />));
    expect(carregarVisaoGeral).toHaveBeenCalledTimes(1);
    expect(props.onContagem).toHaveBeenLastCalledWith(1);
});
