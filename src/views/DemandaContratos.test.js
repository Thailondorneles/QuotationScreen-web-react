import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { DemandaContratos } from './DemandaContratos';
import { dataIso } from '../domain/demandaContratos/meuPainel';
import { carregarContratosCliente, carregarContratosFechadosDaCarteira, carregarVisaoGeral } from '../services/demandaContratos/contratos';
import { getClientesDaCarteira } from '../services/demandaContratos/carteira';
import { carregarPropostasAguardando } from '../services/demandaContratos/propostasAguardando';
import { alterarAndamentoAtividade, carregarAtividadesDaCarteira, excluirAtividade, salvarAtividade } from '../services/demandaContratos/atividades';

const mockConsulta = { codigo: '2484', consultar: jest.fn() };
jest.mock('../hooks/demandaContratos/useInformacoesCliente', () => ({ useInformacoesCliente: () => mockConsulta }));
jest.mock('../components/demandaContratos/InformacoesCliente', () => ({ InformacoesCliente: ({ consulta }) => <p>Informações: {consulta.codigo}</p> }));
jest.mock('../services/demandaContratos/contratos', () => ({
    carregarContratosCliente: jest.fn(), carregarVisaoGeral: jest.fn(), carregarContratosFechadosDaCarteira: jest.fn()
}));
jest.mock('../services/demandaContratos/carteira', () => ({ getClientesDaCarteira: jest.fn() }));
jest.mock('../services/demandaContratos/propostasAguardando', () => ({ carregarPropostasAguardando: jest.fn() }));
jest.mock('../services/demandaContratos/atividades', () => ({
    alterarAndamentoAtividade: jest.fn(),
    carregarAtividadesDaCarteira: jest.fn(),
    salvarAtividade: jest.fn(),
    excluirAtividade: jest.fn()
}));
jest.mock('../components/LovClientes', () => ({ LovClientes: () => null }));

beforeEach(() => {
    getClientesDaCarteira.mockClear().mockResolvedValue([]);
    carregarAtividadesDaCarteira.mockClear().mockResolvedValue([]);
    carregarContratosFechadosDaCarteira.mockClear().mockResolvedValue([]);
    carregarPropostasAguardando.mockReset().mockResolvedValue({ propostas: [], unidades: [] });
    carregarVisaoGeral.mockReset().mockResolvedValue({ contratos: [], reservas: [], erros: [] });
});

test('Aguardando cliente carrega ao abrir, permite tentar novamente e recalcula o resumo ao filtrar', async () => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const item = { codigo: '1', descricao: 'Gaze estéril', quantidade: 2, preco: 12.5, valorTotal: 25 };
    const base = { valorMensal: 25, qtdItens: 1, itens: [item], emissao: dataIso() };
    carregarPropostasAguardando.mockRejectedValueOnce({ response: { status: 404 } }).mockResolvedValueOnce({
        unidades: ['201', '203'],
        relatorio: { atualizado_em: '2024-01-01T09:00:00Z', nome: 'rel35.xlsx', total_linhas: 3 },
        propostas: [
            { ...base, chave: '1', cliente: '10', nome: 'Clínica São José', unidade: '201', pedido: '100', diasAguardando: 16 },
            { ...base, chave: '2', cliente: '10', nome: 'Clínica São José', unidade: '203', pedido: '101' },
            { ...base, chave: '3', cliente: '20', nome: 'Hospital', unidade: '203', pedido: '102', qtdItens: 0, valorMensal: 0, itens: [] }
        ]
    });
    const container = document.createElement('div');
    const root = createRoot(container);
    const botao = (nome, escopo = container) => [...escopo.querySelectorAll('button')].find(item => item.textContent.trim() === nome);
    const preencher = (campo, valor) => { campo.value = valor; Simulate.change(campo); };
    try {
        await act(async () => root.render(<DemandaContratos />));
        expect(carregarPropostasAguardando).toHaveBeenCalledTimes(1);
        expect(carregarVisaoGeral).toHaveBeenCalled();
        await act(async () => botao('Negociações').click());
        expect(carregarPropostasAguardando).toHaveBeenCalledTimes(1);
        const aba = botao('Aguardando cliente');
        await act(async () => aba.click());
        expect(carregarPropostasAguardando).toHaveBeenCalledTimes(1);
        expect(aba.getAttribute('aria-current')).toBe('page');
        const tela = container.querySelector('.demanda-propostas');
        expect(tela.textContent).toContain('ainda está indisponível');
        expect(tela.querySelector('.demanda-propostas-tabela thead').textContent).toContain('Valor mensal');

        await act(async () => botao('Tentar novamente', tela).click());
        expect(tela.querySelector('.demanda-propostas-relatorio-antigo').textContent).toContain('rel35.xlsx');
        expect([...container.querySelectorAll('.demanda-abas .demanda-contagem-alerta')].map(selo => selo.textContent)).toEqual(['3']);
        expect(aba.querySelector('.demanda-contagem-alerta').textContent).toBe('3');
        const totais = () => [...tela.querySelectorAll('dd')].map(elemento => elemento.textContent.replace(/\s+/g, ' '));
        expect(totais()).toEqual(['2', '3', 'R$ 50,00']);
        expect(tela.querySelectorAll('.demanda-propostas-atraso')).toHaveLength(1);
        const [pedido, , pedidoSemItens] = tela.querySelectorAll('button[aria-controls]');
        await act(async () => pedido.closest('tr').cells[0].click());
        expect(pedido.getAttribute('aria-expanded')).toBe('true');
        expect(tela.querySelector('.demanda-propostas-itens tbody').textContent).toContain('Gaze estéril');
        await act(async () => pedido.click());
        expect(pedido.getAttribute('aria-expanded')).toBe('false');
        await act(async () => pedidoSemItens.closest('tr').cells[7].click());
        expect(pedidoSemItens.closest('tr').nextElementSibling.textContent).toContain('Nenhum item nesta proposta.');

        await act(async () => preencher(tela.querySelector('select'), '203'));
        expect(totais()).toEqual(['2', '2', 'R$ 25,00']);
        await act(async () => preencher(tela.querySelector('input'), 'sao jose'));
        expect(totais()).toEqual(['1', '1', 'R$ 25,00']);
        await act(async () => preencher(tela.querySelector('input'), '999'));
        expect(tela.textContent).toContain('Nenhuma proposta aguardando o cliente');
        expect(carregarPropostasAguardando).toHaveBeenCalledTimes(2);
    } finally {
        await act(async () => root.unmount());
        delete global.IS_REACT_ACT_ENVIRONMENT;
    }
});

test('Em andamento filtra por unidade e data da decisão e move a anotação depois de salvar a situação', async () => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    function dia(diasAtras) {
        const data = new Date();
        data.setDate(data.getDate() - diasAtras);
        return dataIso(data);
    }
    getClientesDaCarteira.mockResolvedValue([{ cod_pessoa: 10, des_pessoa: 'Hospital da carteira' }]);
    const base = { codigoCliente: '10', tipo: 'NEGOCIACAO', data: dia(120), unidade: '201', marcas: ['MARCA A'], minutos: 0 };
    carregarAtividadesDaCarteira.mockResolvedValue([
        { ...base, id: 41, texto: 'Aguardando retorno', transicoes: [{ status: 'EM_ANDAMENTO' }] },
        { ...base, id: 42, tipo: 'PROPOSTA', unidade: '203', texto: 'Proposta anterior', transicoes: [] },
        { ...base, id: 43, texto: 'Fechada recentemente', transicoes: [{ status: 'FECHADO', data: dia(31) }] },
        { ...base, id: 44, texto: 'Perdida recentemente', transicoes: [{ status: 'PERDIDO', data: dia(4) }] },
        { ...base, id: 45, texto: 'Fechada no ano passado', transicoes: [{ status: 'FECHADO' }] }
    ]);
    alterarAndamentoAtividade.mockReset()
        .mockRejectedValueOnce(new Error('Falha temporária'))
        .mockResolvedValueOnce({ status: 'FECHADO', data: dia(0) });

    const container = document.createElement('div');
    const root = createRoot(container);
    const botao = (texto, escopo = container) => [...escopo.querySelectorAll('button')].find(item => item.textContent.trim() === texto);
    const preencher = (campo, valor) => { campo.value = valor; Simulate.change(campo); };
    try {
        await act(async () => root.render(<DemandaContratos />));
        await act(async () => botao('Negociações').click());
        await act(async () => botao('Em andamento').click());
        expect(botao('Em andamento').getAttribute('aria-current')).toBe('page');

        const andamento = container.querySelector('.demanda-andamento');
        const tabela = () => andamento.querySelector('table');
        const fechado = () => andamento.querySelector('button[aria-label^="Negociação · Negociado / fechado"]');
        const [unidade, periodo, mostrar] = andamento.querySelectorAll('select');
        expect(periodo.value).toBe('90');
        expect(andamento.querySelector('.demanda-funil-conversao strong').textContent).toBe('50%');
        expect(tabela().tBodies[0].rows).toHaveLength(2);
        expect(tabela().textContent).toContain('Aguardando retorno');
        expect(tabela().textContent).toContain('Proposta anterior');
        expect(tabela().querySelector('.demanda-andamento-prazo').textContent).toBe('120 dias');

        await act(async () => preencher(mostrar, 'PROPOSTA'));
        expect(tabela().tBodies[0].rows).toHaveLength(1);
        expect(tabela().textContent).toContain('Proposta anterior');
        await act(async () => fechado().click());
        expect(fechado().getAttribute('aria-pressed')).toBe('true');
        expect(tabela().textContent).toContain('Decidido há');
        expect(tabela().textContent).toContain('Fechada recentemente');
        expect(tabela().tBodies[0].rows).toHaveLength(1);
        await act(async () => preencher(periodo, '30'));
        expect(andamento.textContent).toContain('Nenhuma anotação nesta situação no período escolhido.');

        await act(async () => botao('Voltar para todos em aberto', andamento).click());
        await act(async () => preencher(unidade, '201'));
        expect(tabela().tBodies[0].rows).toHaveLength(1);
        expect(tabela().textContent).toContain('Aguardando retorno');
        await act(async () => botao('Alterar situação', andamento).click());
        const formulario = andamento.querySelector('form');
        await act(async () => preencher(formulario.querySelector('select'), 'FECHADO'));
        await act(async () => Simulate.submit(formulario));
        expect(andamento.querySelector('[role="alert"]').textContent).toContain('Não foi possível alterar a situação');
        expect(tabela().textContent).toContain('Aguardando retorno');
        await act(async () => Simulate.submit(formulario));
        expect(alterarAndamentoAtividade).toHaveBeenLastCalledWith('10', 41, 'EM_ANDAMENTO', 'FECHADO');
        expect(andamento.textContent).toContain('Situação atualizada.');
        expect(tabela()).toBeNull();
        await act(async () => fechado().click());
        expect(tabela().tBodies[0].rows).toHaveLength(1);
        expect(tabela().textContent).toContain('Aguardando retorno');

        await act(async () => botao('Informações').click());
        const informacoes = container.querySelector('.demanda-negociacoes');
        await act(async () => preencher(informacoes.querySelectorAll('select')[1], 'anotacoes'));
        expect([...informacoes.querySelectorAll('tbody tr')].find(linha => linha.textContent.includes('Aguardando retorno')).textContent)
            .toContain('Negociado / fechado');
    } finally {
        await act(async () => root.unmount());
        delete global.IS_REACT_ACT_ENVIRONMENT;
    }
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

test('Meu painel mostra os quatro gráficos e inclui os meses sem registros no gráfico mensal', async () => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    getClientesDaCarteira.mockResolvedValue([{ cod_pessoa: 10, des_pessoa: 'Hospital da carteira' }]);
    const atividade = { codigoCliente: '10', unidade: '201', texto: '', marcas: [], transicoes: [] };
    carregarAtividadesDaCarteira.mockResolvedValue([
        { ...atividade, id: 40, data: '2021-01-18', tipo: 'VISITA', minutos: 0 },
        { ...atividade, id: 41, data: '2024-01-18', tipo: 'VISITA', minutos: 0 },
        { ...atividade, id: 42, data: '2024-03-14', tipo: 'TREINAMENTO', minutos: 90 }
    ]);
    const container = document.createElement('div');
    const root = createRoot(container);
    const preencher = (campo, valor) => { campo.value = valor; Simulate.change(campo); };
    try {
        await act(async () => root.render(<DemandaContratos />));
        const painel = container.querySelector('.demanda-painel');
        await act(async () => preencher(painel.querySelectorAll('select')[1], 'custom'));
        const [de, ate] = painel.querySelectorAll('input[type="date"]');
        await act(async () => preencher(de, '2024-01-15'));
        await act(async () => preencher(ate, '2024-04-10'));

        const graficos = painel.querySelector('.demanda-painel-graficos');
        expect([...graficos.querySelectorAll('h3')].map(titulo => titulo.textContent)).toEqual([
            'Minhas visitas e horas de treinamento por mês', 'Clientes que mais visitei',
            'Horas de treinamento por cliente', 'Anotações por situação'
        ]);
        const meses = [...graficos.querySelectorAll('.demanda-painel-mensal-pontos > li')];
        expect(meses.map(mes => mes.querySelector('.demanda-painel-mensal-rotulo').textContent))
            .toEqual(['JAN/24', 'FEV/24', 'MAR/24', 'ABR/24']);
        expect(meses.map(mes => mes.style.getPropertyValue('--visitas'))).toEqual(['25%', '0%', '0%', '0%']);
        expect(meses.map(mes => mes.style.getPropertyValue('--horas'))).toEqual(['0%', '0%', '75%', '0%']);
        expect(graficos.querySelector('.demanda-painel-mensal-linha polyline').getAttribute('points')).toBe('12.5,100 37.5,100 62.5,25 87.5,100');
        expect(graficos.querySelector('section[data-serie="horas"] li').textContent).toContain('1,5 h');

        await act(async () => preencher(de, '2021-01-01'));
        expect([...graficos.querySelectorAll('.demanda-painel-mensal-rotulo')].map(mes => mes.textContent))
            .toEqual(['JAN/21', 'JAN/24', 'MAR/24']);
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

test('Negociações conta pedidos da situação 37 e compartilha a edição do histórico com Meu painel', async () => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    getClientesDaCarteira.mockResolvedValue([
        { cod_pessoa: 10, des_pessoa: 'Hospital da carteira', cod_unidade: 201, des_consultor: 'Consultora da carteira' },
        { cod_pessoa: 20, des_pessoa: 'Clínica sem registros', cod_unidade: 203 }
    ]);
    carregarAtividadesDaCarteira.mockResolvedValue([{
        id: 41, codigoCliente: '10', data: '2024-01-01', unidade: '201', tipo: 'TREINAMENTO',
        texto: 'Capacitação da equipe', marcas: ['MARCA A'], minutos: 90, transicoes: []
    }, {
        id: 42, codigoCliente: '10', data: '2024-01-02', unidade: '203', tipo: 'NEGOCIACAO',
        texto: 'Aguardando retorno', marcas: ['MARCA B'], minutos: 0, transicoes: [{ status: 'EM_ANDAMENTO', data: '2024-01-02' }]
    }]);
    carregarContratosFechadosDaCarteira.mockResolvedValue([
        { cod_cliente: 10, num_pedido: 101, cod_situacao: 37, cod_unidade: 201, cod_item: 1, dta_carga: '2020-01-01' },
        { cod_cliente: 10, num_pedido: 101, cod_situacao: 37, cod_unidade: 201, cod_item: 2 },
        { cod_cliente: 10, num_pedido: 102, cod_situacao: 37, cod_unidade: 203 },
        { cod_cliente: 10, num_pedido: 103, cod_situacao: 14, cod_unidade: 203 },
        { cod_cliente: 30, num_pedido: 104, cod_situacao: 37, cod_unidade: 201 }
    ]);
    const dialogo = Object.getPrototypeOf(document.createElement('dialog'));
    const { showModal, close } = dialogo;
    dialogo.showModal = function () { this.setAttribute('open', ''); };
    dialogo.close = function () { this.removeAttribute('open'); };
    const container = document.createElement('div');
    const root = createRoot(container);
    const botao = (texto, escopo = container) => [...escopo.querySelectorAll('button')].find(elemento => elemento.textContent.trim() === texto);
    const preencher = (campo, valor) => { campo.value = valor; Simulate.change(campo); };

    try {
        await act(async () => root.render(<DemandaContratos />));
        expect(carregarContratosFechadosDaCarteira).not.toHaveBeenCalled();
        await act(async () => botao('Negociações').click());
        expect(botao('Informações').getAttribute('aria-current')).toBe('page');
        expect(container.querySelector('.demanda-painel').closest('[hidden]')).not.toBeNull();
        const informacoes = container.querySelector('.demanda-negociacoes');
        const tabela = () => informacoes.querySelector('table');
        const registros = () => [...tabela().tBodies[0].rows];
        expect(registros()).toHaveLength(2);
        expect([...registros()[0].cells].map(celula => celula.textContent)).toEqual([
            '10', 'Hospital da carteira', '—', 'Consultora da carteira', '2', '2', '02/01/2024MARCA B', '1,5 h', 'MARCA B, MARCA A'
        ]);
        expect(registros()[1].cells[4].textContent).toBe('0');

        const [unidade, modo, marca, situacao] = informacoes.querySelectorAll('select');
        await act(async () => preencher(unidade, '201'));
        expect(registros()).toHaveLength(1);
        expect(registros()[0].cells[4].textContent).toBe('1');
        await act(async () => {
            preencher(modo, 'anotacoes');
            preencher(marca, 'MARCA A');
            preencher(situacao, 'TREINAMENTO');
            preencher(informacoes.querySelector('input[type="search"]'), 'capacitacao');
        });
        expect(registros()).toHaveLength(1);
        expect(registros()[0].textContent).toContain('Capacitação da equipe');
        await act(async () => botao('Hospital da carteira', informacoes).click());
        const modal = container.querySelector('dialog');
        expect([...modal.querySelectorAll('.demanda-negociacoes-contratos tbody tr')].map(linha => linha.cells[0].textContent))
            .toEqual(['101', '102']);
        const treinamento = [...modal.querySelectorAll('article')].find(item => item.textContent.includes('Capacitação da equipe'));
        salvarAtividade.mockClear().mockResolvedValueOnce(41);
        await act(async () => botao('Editar', treinamento).click());
        const edicao = treinamento.querySelector('form');
        await act(async () => preencher(edicao.querySelector('textarea'), 'Capacitação atualizada'));
        await act(async () => Simulate.submit(edicao));
        expect(salvarAtividade).toHaveBeenCalledWith('10', expect.objectContaining({ texto: 'Capacitação atualizada' }), 41);
        await act(async () => botao('Fechar', modal).click());
        expect(registros()[0].textContent).toContain('Capacitação atualizada');

        await act(async () => botao('Meu painel').click());
        await act(async () => botao('Hospital da carteira', container.querySelector('.demanda-painel')).click());
        expect(container.querySelector('dialog').textContent).toContain('Capacitação atualizada');
        expect(getClientesDaCarteira).toHaveBeenCalledTimes(1);
        expect(carregarAtividadesDaCarteira).toHaveBeenCalledTimes(1);
        expect(carregarContratosFechadosDaCarteira).toHaveBeenCalledTimes(1);
    } finally {
        await act(async () => root.unmount());
        dialogo.showModal = showModal;
        dialogo.close = close;
        delete global.IS_REACT_ACT_ENVIRONMENT;
    }
});
