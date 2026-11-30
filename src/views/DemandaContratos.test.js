import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { DemandaContratos } from './DemandaContratos';
import { carregarContratosCliente, carregarVisaoGeral } from '../services/demandaContratos/contratos';
import { getClientesDaCarteira } from '../services/demandaContratos/carteira';
import { carregarAtividadesDaCarteira, excluirAtividade, salvarAtividade } from '../services/demandaContratos/atividades';

const mockConsulta = { codigo: '2484', consultar: jest.fn() };
jest.mock('../hooks/demandaContratos/useInformacoesCliente', () => ({ useInformacoesCliente: () => mockConsulta }));
jest.mock('../components/demandaContratos/InformacoesCliente', () => ({ InformacoesCliente: ({ consulta }) => <p>Informações: {consulta.codigo}</p> }));
jest.mock('../services/demandaContratos/contratos', () => ({ carregarContratosCliente: jest.fn(), carregarVisaoGeral: jest.fn() }));
jest.mock('../services/demandaContratos/carteira', () => ({ getClientesDaCarteira: jest.fn() }));
jest.mock('../services/demandaContratos/atividades', () => ({
    carregarAtividadesDaCarteira: jest.fn(),
    salvarAtividade: jest.fn(),
    excluirAtividade: jest.fn()
}));
jest.mock('../components/LovClientes', () => ({ LovClientes: () => null }));

beforeEach(() => {
    getClientesDaCarteira.mockClear().mockResolvedValue([]);
    carregarAtividadesDaCarteira.mockClear().mockResolvedValue([]);
});

async function abrirClientes(container) {
    await act(async () => [...container.querySelectorAll('button')].find(botao => botao.textContent === 'Clientes').click());
}

test('alterna consultas mantendo o mesmo cliente e a aba anterior montada', async () => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement('div');
    const root = createRoot(container);
    try {
        await act(async () => root.render(<DemandaContratos />));
        await abrirClientes(container);
        const partes = container.querySelectorAll('.demanda-conteudo-aba');
        expect(partes[0].hidden).toBe(false);
        expect(partes[1].hidden).toBe(true);
        await act(async () => [...container.querySelectorAll('button')].find(botao => botao.textContent === 'Manutenção do Contrato').click());
        expect(partes[0].hidden).toBe(true);
        expect(partes[1].hidden).toBe(false);
        expect(partes[1].querySelector('#consulta-cliente-codigo').value).toBe('2484');
        expect(carregarContratosCliente).not.toHaveBeenCalled();
    } finally {
        await act(async () => root.unmount());
        delete global.IS_REACT_ACT_ENVIRONMENT;
    }
});

test('abre a consulta por cliente ao selecionar uma linha da visão geral', async () => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    carregarVisaoGeral.mockResolvedValue({ contratos: [{ cod_cliente: 10, des_pessoa: 'Hospital da visão geral', num_pedido: 37, cod_item: 1, qtd_negociada: 10 }], reservas: [], erros: [] });
    const container = document.createElement('div');
    const root = createRoot(container);
    try {
        await act(async () => root.render(<DemandaContratos />));
        await abrirClientes(container);
        await act(async () => [...container.querySelectorAll('.demanda-subabas button')].find(botao => botao.textContent === 'Visão geral').click());
        expect(container.querySelector('.demanda-visao-geral').closest('[hidden]')).toBeNull();
        await act(async () => container.querySelector('.demanda-geral-cliente').click());
        expect(mockConsulta.consultar).toHaveBeenCalledWith({ cod_pessoa: '10', des_pessoa: 'Hospital da visão geral' });
        expect(container.querySelector('#consulta-cliente-codigo').closest('[hidden]')).toBeNull();
        expect(container.querySelector('.demanda-visao-geral').closest('[hidden]')).not.toBeNull();
    } finally {
        await act(async () => root.unmount());
        delete global.IS_REACT_ACT_ENVIRONMENT;
    }
});

test('Meu painel começa a buscar atividades enquanto a carteira ainda carrega', async () => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    let concluirCarteira;
    getClientesDaCarteira.mockReturnValueOnce(new Promise(resolve => { concluirCarteira = resolve; }));
    const container = document.createElement('div');
    const root = createRoot(container);
    try {
        await act(async () => root.render(<DemandaContratos />));
        expect(carregarAtividadesDaCarteira).toHaveBeenCalledTimes(1);
        expect(container.querySelector('.demanda-painel-carteira')).toBeNull();
        await act(async () => concluirCarteira([{ cod_pessoa: 10, des_pessoa: 'Hospital da carteira' }]));
        expect(container.querySelector('.demanda-painel-cliente').textContent).toBe('Hospital da carteira');
    } finally {
        await act(async () => root.unmount());
        delete global.IS_REACT_ACT_ENVIRONMENT;
    }
});

test('Meu painel mantém os clientes visíveis quando o GET de atividades falha e permite tentar novamente', async () => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    getClientesDaCarteira.mockResolvedValue([{ cod_pessoa: 10, des_pessoa: 'Hospital da carteira' }]);
    carregarAtividadesDaCarteira.mockRejectedValueOnce(new Error('ORDS indisponível'));
    const container = document.createElement('div');
    const root = createRoot(container);
    try {
        await act(async () => root.render(<DemandaContratos />));
        expect(container.querySelector('.demanda-painel-cliente').textContent).toBe('Hospital da carteira');
        expect(container.querySelector('[role="alert"]').textContent).toContain('Não foi possível consultar as atividades');
        expect([...container.querySelectorAll('.demanda-painel-indicadores dd')].map(item => item.textContent.trim()))
            .toEqual(['—', '—', '—', '—', '—', '—']);

        const tentarNovamente = [...container.querySelectorAll('button')].find(botao =>
            botao.textContent.trim() === 'Tentar carregar atividades novamente');
        await act(async () => tentarNovamente.click());
        expect(getClientesDaCarteira).toHaveBeenCalledTimes(1);
        expect(carregarAtividadesDaCarteira).toHaveBeenCalledTimes(2);
        expect([...container.querySelectorAll('.demanda-painel-indicadores dd')].map(item => item.textContent.trim()))
            .toEqual(['0', '0', '0', '0 h', '0', '0']);
    } finally {
        await act(async () => root.unmount());
        delete global.IS_REACT_ACT_ENVIRONMENT;
    }
});

test('Meu painel carrega atividades e atualiza o histórico e os indicadores após salvar e excluir', async () => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    getClientesDaCarteira.mockResolvedValue([
        { cod_pessoa: 10, des_pessoa: 'Hospital da carteira' },
        { cod_pessoa: 20, des_pessoa: 'Clínica sem registros' }
    ]);
    carregarAtividadesDaCarteira.mockResolvedValue([{
        id: 41, codigoCliente: '10', data: '2024-01-01', unidade: '',
        tipo: 'VISITA', texto: 'Registro do banco', marcas: [], minutos: 0, transicoes: []
    }]);
    salvarAtividade.mockResolvedValueOnce(42).mockResolvedValueOnce(43).mockResolvedValueOnce(44)
        .mockResolvedValueOnce(44).mockResolvedValueOnce(45);
    const dialogo = Object.getPrototypeOf(document.createElement('dialog'));
    const showModal = dialogo.showModal;
    const close = dialogo.close;
    dialogo.showModal = function () { this.setAttribute('open', ''); };
    dialogo.close = function () { this.removeAttribute('open'); };
    const container = document.createElement('div');
    const root = createRoot(container);
    const botao = (texto, escopo = container) => [...escopo.querySelectorAll('button')].find(elemento => elemento.textContent.trim() === texto);
    const preencher = (campo, valor) => {
        campo.value = valor;
        Simulate.change(campo);
    };
    try {
        await act(async () => root.render(<DemandaContratos />));
        expect(botao('Meu painel').getAttribute('aria-current')).toBe('page');
        expect(getClientesDaCarteira).toHaveBeenCalledTimes(1);
        expect(container.querySelectorAll('.demanda-painel-tabela tbody tr')).toHaveLength(2);
        await act(async () => botao('Hospital da carteira').click());
        const modal = container.querySelector('dialog');
        const formulario = modal.querySelector('form');
        expect(modal.hasAttribute('open')).toBe(true);
        expect(modal.textContent).toContain('Registro do banco');
        async function registrar(texto) {
            await act(async () => preencher(formulario.querySelector('textarea'), texto));
            await act(async () => Simulate.submit(formulario));
        }
        await registrar('Primeira visita');
        expect(formulario.querySelector('textarea').required).toBe(false);
        await registrar('');
        expect(modal.querySelectorAll('article')).toHaveLength(3);
        expect(salvarAtividade).toHaveBeenCalledWith('10', expect.objectContaining({ texto: '' }));
        await act(async () => preencher(formulario.querySelector('select'), 'NEGOCIACAO'));
        expect(formulario.querySelectorAll('select')[1].value).toBe('EM_ANDAMENTO');
        await registrar('Negociação no hospital');
        const negociacao = [...modal.querySelectorAll('article')].find(item => item.textContent.includes('Negociação no hospital'));
        await act(async () => botao('Editar', negociacao).click());
        const edicao = negociacao.querySelector('form');
        await act(async () => preencher(edicao.querySelector('textarea'), 'Negociação editada'));
        await act(async () => Simulate.submit(edicao));
        expect(salvarAtividade).toHaveBeenCalledWith('10', expect.objectContaining({ texto: 'Negociação editada' }), 44);
        expect(negociacao.textContent).toContain('Negociação editada');
        const registroImportado = [...modal.querySelectorAll('article')].find(item => item.textContent.includes('Registro do banco'));
        await act(async () => botao('Excluir', registroImportado).click());
        await act(async () => botao('Confirmar exclusão', registroImportado).click());
        expect(excluirAtividade).toHaveBeenCalledWith('10', 41);
        expect(modal.textContent).not.toContain('Registro do banco');
        await act(async () => preencher(formulario.querySelector('select'), 'TREINAMENTO'));
        await act(async () => preencher(formulario.querySelector('input[placeholder="Ex.: 2"]'), '1.5'));
        await registrar('Treinamento da equipe');
        await act(async () => botao('Fechar', modal).click());
        expect([...container.querySelectorAll('.demanda-painel-indicadores dd')].map(item => item.textContent.trim()))
            .toEqual(['1', '0', '1', '1,5 h', '1', '4']);
        await act(async () => botao('Clientes').click());
        expect(container.querySelector('.demanda-subabas').textContent).toContain('Informações de Clientes');
        await act(async () => botao('Meu painel').click());
        expect(container.querySelector('.demanda-painel-indicadores dd').textContent.trim()).toBe('1');
    } finally {
        await act(async () => root.unmount());
        dialogo.showModal = showModal;
        dialogo.close = close;
        delete global.IS_REACT_ACT_ENVIRONMENT;
    }
});
