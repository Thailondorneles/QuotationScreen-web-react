import { criarAcoesPersistencia } from './persistencia';
import { criarAcoesIntegracao } from './integracao';
import { reservarSequenciaPedido } from '../../../services/sequenciaPedido';
import { salvarCabecalhoPedido, excluirPedido } from '../../../services/pedidosWeb';
import { salvarItensPedido } from '../../../services/itensPedidoWeb';
import { salvarObservacoesPedido } from '../../../services/observacoesPedidoWeb';
import { enviarPedidoErp } from '../../../services/pedidosErp';

jest.mock('../../../services/sequenciaPedido', () => ({ reservarSequenciaPedido: jest.fn() }));
jest.mock('../../../services/pedidosWeb', () => ({ salvarCabecalhoPedido: jest.fn(), excluirPedido: jest.fn() }));
jest.mock('../../../services/itensPedidoWeb', () => ({ salvarItensPedido: jest.fn() }));
jest.mock('../../../services/observacoesPedidoWeb', () => ({ salvarObservacoesPedido: jest.fn() }));
jest.mock('../../../services/enderecoPedidoWeb', () => ({ salvarEnderecoPedido: jest.fn() }));
jest.mock('../../../services/pedidosErp', () => ({ enviarPedidoErp: jest.fn() }));
jest.mock('../../../services/itens', () => ({}));
jest.mock('../../../domain/pedido/itensPersistencia', () => ({ montarItensPersistencia: () => [] }));

test('excluir exige confirmação e só navega após sucesso', async () => {
    const confirmar = jest.spyOn(window, 'confirm').mockReturnValue(false);
    const navigate = jest.fn();
    const assinaturaSalva = { current: 'anterior' };
    const setModalErro = jest.fn();
    const { excluirCotacao } = criarAcoesPersistencia({
        sequenciaPedido: { current: 753 }, operacaoPersistencia: { current: false },
        assinaturaSalva, assinaturaAtual: 'atual', setLoading: jest.fn(), setModalErro,
        navigate, location: { search: '?usuario=1', state: { consultaPedidos: { periodo: { de: '2026-12-01' }, filtros: { desPessoa: 'Hospital' } } } }
    });
    await excluirCotacao();
    expect(excluirPedido).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    confirmar.mockReturnValue(true);
    excluirPedido.mockRejectedValueOnce(new Error('Pedido integrado'));
    await excluirCotacao();
    expect(navigate).not.toHaveBeenCalled();
    expect(setModalErro).toHaveBeenCalledWith({
        aberto: true, mensagem: 'Não foi possível excluir o pedido.', detalhes: 'Pedido integrado'
    });
    expect(assinaturaSalva.current).toBe('anterior');
    excluirPedido.mockResolvedValueOnce({ sucesso: true });
    await excluirCotacao();
    expect(excluirPedido).toHaveBeenLastCalledWith(753);
    expect(assinaturaSalva.current).toBe('atual');
    expect(confirmar).toHaveBeenLastCalledWith(expect.stringContaining('todas as suas versões'));
    expect(navigate).toHaveBeenCalledWith('/pedidos?usuario=1', { state: { consultaPedidos: {
        periodo: { de: '2026-12-01' }, filtros: { desPessoa: 'Hospital' }
    } } });
    confirmar.mockRestore();
});

test('integrar sem salvar aguarda as observações e bloqueia o ERP se a gravação falhar', async () => {
    const etapas = [];
    reservarSequenciaPedido.mockResolvedValue(753);
    salvarCabecalhoPedido.mockImplementation(async () => etapas.push('cabecalho'));
    salvarItensPedido.mockImplementation(async () => etapas.push('itens'));
    let rejeitar;
    let avisarGravacao;
    const gravacaoIniciada = new Promise(resolve => { avisarGravacao = resolve; });
    salvarObservacoesPedido.mockImplementation(() => {
        etapas.push('observacoes');
        return new Promise((resolve, reject) => {
            rejeitar = reject;
            avisarGravacao();
        });
    });
    const assinaturaSalva = { current: null };
    const { persistirPedido } = criarAcoesPersistencia({
        itensPedido: [], observacoes: [{ descricao: 'Entrega', pedido: true }],
        cliente: { cod_pessoa: 1 }, clienteDetalhado: { des_consultor: 'MARILIA KRENZ DE PINHO' },
        operacao: { cod_oper: 1 }, CondPgto: { cod_cond_pgto: 1 },
        cobrancaFrete: { valor: '0' }, sequenciaPedido: { current: null },
        cabecalhoSalvo: { current: null }, assinaturaSalva, assinaturaAtual: 'atual'
    });
    const montarPayloadsPedidoErp = jest.fn();
    const setModalErro = jest.fn();
    const integracao = criarAcoesIntegracao({
        persistirPedido, montarPayloadsPedidoErp, setModalErro,
        exigirTributacaoAtual: jest.fn(),
        operacaoPersistencia: { current: false }, setLoading: jest.fn()
    });
    const envio = integracao.enviarPedidosAoErp([201], {});
    // Aguarda a entrada na gravação das observações, ainda pendente.
    await gravacaoIniciada;
    expect(etapas).toEqual(['cabecalho', 'itens', 'observacoes']);
    expect(salvarCabecalhoPedido).toHaveBeenCalledWith(expect.objectContaining({
        desConsultor: 'MARILIA KRENZ DE PINHO'
    }));
    expect(salvarObservacoesPedido).toHaveBeenCalledWith({ numSeqPedido: 753, observacoes: [
        { numSeqObs: 1, txtObs: 'Entrega', indPedido: 1, indNf: 0, indRegistro: 0, indCr: 0 }
    ] });
    expect(montarPayloadsPedidoErp).not.toHaveBeenCalled();
    expect(enviarPedidoErp).not.toHaveBeenCalled();
    rejeitar(new Error('Falha nas observações'));
    await envio;
    expect(enviarPedidoErp).not.toHaveBeenCalled();
    expect(assinaturaSalva.current).toBeNull();
    expect(setModalErro).toHaveBeenCalledWith(expect.objectContaining({ mensagem: 'Falha nas observações' }));
});
