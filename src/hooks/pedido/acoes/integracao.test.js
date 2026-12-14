import { criarAcoesIntegracao } from './integracao';
import { getItensClassificacao } from '../../../services/itens';
import { consultarPedidosExistentes, consultarPedidosPorSequencia, enviarPedidoErp } from '../../../services/pedidosErp';

jest.mock('../../../services/itens');
jest.mock('../../../services/pedidosErp');
jest.mock('../../../services/pedidosWeb');

function preparar(variacoes = {}) {
    const item = { seq: 1, unidade: 201, cod_item: 11028 };
    const deps = {
        obterItensSelecionadosPorUnidades: () => [item],
        calcularValoresItem: () => ({ sobraPercentual: 26 }),
        obterSobraUnidade: () => 30,
        modalidadeIntegracao: 1,
        exigirTributacaoAtual: jest.fn(() => 'cotacao-atual'),
        obterPayloadTributacao: () => ({ codCliente: 1975, itens: [] }),
        getPercentualMinimoSobraPorClassificacao: () => null,
        validarPedidoErp: () => null,
        setModalErro: jest.fn(),
        setOpenLovUnidadesPedido: jest.fn(),
        operacaoPersistencia: { current: false },
        setLoading: jest.fn(),
        persistirPedido: jest.fn(async () => 1975),
        montarPayloadsPedidoErp: jest.fn(() => [{ pePedidos: { codUnidade: 201, codSituacao: 6 } }]),
        cabecalhoSalvo: { current: {} },
        setModalSucesso: jest.fn(),
        setModalConfirmacaoErp: jest.fn(),
        ...variacoes
    };
    return { deps, acoes: criarAcoesIntegracao(deps) };
}

beforeEach(() => {
    jest.clearAllMocks();
    getItensClassificacao.mockResolvedValue({ data: { items: [] } });
    consultarPedidosExistentes.mockResolvedValue([]);
    enviarPedidoErp.mockResolvedValue({ data: {} });
    consultarPedidosPorSequencia.mockResolvedValue([{ cod_unidade: 201, num_pedido: 123, cod_compl: 0 }]);
});

test('usa a sobra total do Oracle para aprovação sem reconstruir o percentual com os itens', async () => {
    const { acoes } = preparar({
        calcularValoresItem: () => { throw new Error('percurso inesperado para a sobra da unidade'); }
    });
    const avaliacao = await acoes.avaliarSituacoesPedidoErp([201]);
    expect(avaliacao).toEqual({ situacoesPorUnidade: { 201: 6 }, mensagens: [] });
});

test('envia a cotação somente após conferir o cálculo antes e depois da persistência', async () => {
    const { deps, acoes } = preparar();
    await acoes.finalizarPedidoErp([201]);
    expect(deps.exigirTributacaoAtual).toHaveBeenCalledWith([201], 'cotacao-atual');
    // O backend refaz o cálculo com as mesmas entradas que a tela conferiu.
    expect(enviarPedidoErp).toHaveBeenCalledWith({
        numSeqPedido: 1975, pePedidos: { codUnidade: 201, codSituacao: 6 }, tributacao: { codCliente: 1975, itens: [] }
    });
    expect(deps.setModalSucesso).toHaveBeenCalled();
});

test('bloqueia a integração se o cálculo mudar durante a consulta que precede o envio', async () => {
    const exigirTributacaoAtual = jest.fn().mockReturnValue('cotacao-atual');
    consultarPedidosExistentes.mockImplementationOnce(async () => {
        exigirTributacaoAtual.mockImplementation(() => { throw new Error('A cotação mudou.'); });
        return [];
    });
    const { deps, acoes } = preparar({ exigirTributacaoAtual });
    await acoes.finalizarPedidoErp([201]);
    expect(enviarPedidoErp).not.toHaveBeenCalled();
    expect(deps.setModalErro).toHaveBeenCalledWith(expect.objectContaining({ mensagem: 'A cotação mudou.' }));
});

test('confirmação de aprovação usa a mesma chave e bloqueia resultado alterado ou provisório', async () => {
    const { deps, acoes } = preparar({
        modalConfirmacaoErp: { unidadesSelecionadas: [201], situacoesPorUnidade: { 201: 70 }, chaveTributacao: 'chave-anterior' },
        exigirTributacaoAtual: jest.fn(() => { throw new Error('Tributação pendente.'); })
    });
    acoes.confirmarEnvioPedidoErp();
    expect(deps.exigirTributacaoAtual).toHaveBeenCalledWith([201], 'chave-anterior');
    expect(deps.persistirPedido).not.toHaveBeenCalled();
    expect(enviarPedidoErp).not.toHaveBeenCalled();
});
