import { reservarSequenciaPedido } from '../../../services/sequenciaPedido';
import { dataCargaParaIso } from "../../../utils/dataCarga";
import { salvarCabecalhoPedido, salvarNovaVersaoPedido, excluirPedido } from "../../../services/pedidosWeb";
import { salvarItensPedido } from '../../../services/itensPedidoWeb';
import { montarItensPersistencia } from '../../../domain/pedido/itensPersistencia';
import { salvarObservacoesPedido } from '../../../services/observacoesPedidoWeb';
import { montarObservacoesPersistencia } from '../../../domain/pedido/observacoesPersistencia';
import { montarEnderecoPersistencia } from '../../../domain/pedido/enderecoPersistencia';
import { salvarEnderecoPedido } from '../../../services/enderecoPedidoWeb';

function gerarChaveVersao() {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    const hexadecimal = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return [8, 12, 16, 20, 32].map((fim, indice) => hexadecimal.slice([0, 8, 12, 16, 20][indice], fim)).join('-');
}

// Recebe os dados e callbacks do render atual; não mantém estado próprio.
export function criarAcoesPersistencia({
    itensPedido,
    observacoes,
    codCepDigitado,
    codUfDigitado,
    codCidadeDigitado,
    tipoLogradouroSelecionado,
    logradouroDigitado,
    numeroEnderecoDigitado,
    complementoEnderecoDigitado,
    bairroDigitado,
    referenciaEnderecoDigitado,
    getCodigoTipoLogradouro,
    cliente,
    clienteDetalhado,
    operacao,
    CondPgto,
    cobrancaFrete,
    dataCargaDigitada,
    sequenciaPedido,
    cabecalhoSalvo,
    assinaturaSalva,
    assinaturaAtual,
    representante,
    clienteConsumidor,
    modalidadeIntegracao,
    opcaoFrete,
    ordemCompra,
    clienteTriangulacao,
    operacaoTriangulacao,
    operacaoPersistencia,
    setLoading,
    navigate,
    location,
    setModalErro,
    clienteRestaurado,
    setCotacoesFrete,
    setDataCargaDigitada,
    setOpenLovItens,
    setOpenLovPessoas,
    setOpenLovTriangulacao,
    setOpenLovRepresentantes,
    setOpenLovOperacoes,
    setOpenLovOperacoesTriangulacao,
    setOpenLovCondPgto,
    setOpenLovCidades,
    setOpenLovUf,
    setOpenLovCep,
    setOpenLovEnderecos,
    setCliente,
    setClienteDetalhado,
    setClienteTriangulacao,
    setRepresentante,
    setOperacao,
    setOperacaoTriangulacao,
    setCondPgto,
    setPrazoMedioVenda,
    setClienteConsumidor,
    setModalidadeIntegracao,
    setMenuModalidadeIntegracaoOpen,
    setOpcaoFrete,
    setCobrancaFrete,
    setMenuOpcaoFreteOpen,
    setCreditoCliente,
    setCodClienteDigitado,
    setCodClienteTriangulacaoDigitado,
    setCodRepresentanteDigitado,
    setCodOperacaoDigitado,
    setCodOperacaoTriangulacaoDigitado,
    setCodCondPgtoDigitado,
    setItensPedido,
    setFreteSelecionado,
    setObservacoes,
    setHistoricoCliente,
    setLoadingDadosCliente,
    setOpenObsModal,
    setObsEditando,
    setOrdemCompra,
    setMenuSelecaoItensOpen,
    setModalEmitirProposta,
    setGerandoProposta,
    setModalSucesso,
    nextId,
    nextNumItem,
    limparEnderecoCep,
    versaoRota,
    criandoVersao,
    novaVersaoPendente
}) {
    function montarCabecalho(alteracoes = {}) {
        if (!cliente?.cod_pessoa || !operacao?.cod_oper || !CondPgto?.cod_cond_pgto) {
            throw new Error('Informe cliente, operação e condição de pagamento para salvar.');
        }
        const numero = valor => valor === '' || valor == null ? null : Number(valor);
        const textoFrete = String(cobrancaFrete.valor);
        const valorFrete = Number(textoFrete.includes(',') ? textoFrete.replace(/\./g, '').replace(',', '.') : textoFrete);
        if (!Number.isFinite(valorFrete) || valorFrete < 0) throw new Error('Informe uma cobrança de frete válida.');
        if (dataCargaDigitada && !dataCargaParaIso(dataCargaDigitada)) throw new Error('Informe uma data da carga válida no formato dd/mm/aaaa.');
        const anterior = cabecalhoSalvo.current || {};
        return {
            numSeqPedido: sequenciaPedido.current,
            numPedidoMatriz: null,
            numPedidoFilial: null,
            codCliente: numero(cliente.cod_pessoa), codRep: numero(representante?.cod_pessoa_rep),
            desConsultor: clienteDetalhado?.des_consultor || null,
            codOper: numero(operacao.cod_oper), codCondPgto: numero(CondPgto.cod_cond_pgto),
            indConsumidor: clienteConsumidor ? 1 : 0, codModalidade: Number(modalidadeIntegracao),
            tipFrete: opcaoFrete === 'COBRAR_NF' ? 1 : 0,
            indDestaqueFrete: cobrancaFrete.tipo === 'VALOR' ? 1 : 0, vlrFrete: valorFrete,
            desNumOcCliente: ordemCompra || null,
            codClienteRemessa: numero(clienteTriangulacao?.cod_pessoa),
            codOperRemessa: numero(operacaoTriangulacao?.cod_oper),
            statusCotacao: 0, dtaCarga: dataCargaParaIso(dataCargaDigitada),
            codPortadorMatriz: anterior.codPortadorMatriz ?? 161,
            codPortadorFilial: anterior.codPortadorFilial ?? 203,
            codPosicaoMatriz: anterior.codPosicaoMatriz ?? 22,
            codPosicaoFilial: anterior.codPosicaoFilial ?? 22,
            ...alteracoes
        };
    }

    async function persistirCabecalho(alteracoes) {
        if (versaoRota != null) throw new Error('Abra o cadastro atual para salvar diretamente a cotação.');
        const payload = montarCabecalho(alteracoes);
        if (!sequenciaPedido.current) sequenciaPedido.current = await reservarSequenciaPedido();
        payload.numSeqPedido = sequenciaPedido.current;
        await salvarCabecalhoPedido(payload);
        cabecalhoSalvo.current = payload;
        return payload.numSeqPedido;
    }

    function montarComposicao() {
        const itens = montarItensPersistencia(itensPedido);
        const endereco = montarEnderecoPersistencia({
            codCepDigitado, codUfDigitado, codCidadeDigitado, tipoLogradouroSelecionado,
            logradouroDigitado, numeroEnderecoDigitado, complementoEnderecoDigitado,
            bairroDigitado, referenciaEnderecoDigitado
        }, getCodigoTipoLogradouro);
        return {
            itens,
            observacoes: montarObservacoesPersistencia(observacoes),
            endereco: Object.values(endereco).some(valor => valor != null) ? endereco : null
        };
    }

    async function persistirPedido() {
        if (versaoRota != null) throw new Error('Abra o cadastro atual antes de enviar o pedido ao ERP.');
        if (sequenciaPedido.current && assinaturaSalva.current === assinaturaAtual) {
            return sequenciaPedido.current;
        }
        const { itens, observacoes, endereco } = montarComposicao();
        const numSeqPedido = await persistirCabecalho();
        await salvarItensPedido({ numSeqPedido, itens });
        await salvarObservacoesPedido({ numSeqPedido, observacoes });
        if (endereco) {
            await salvarEnderecoPedido({ numSeqPedido, endereco });
        }
        assinaturaSalva.current = assinaturaAtual;
        return numSeqPedido;
    }

    async function salvarCotacao() {
        if (operacaoPersistencia.current || (versaoRota != null && !criandoVersao)) return;
        operacaoPersistencia.current = true;
        setLoading(true);
        try {
            if (criandoVersao) {
                const id = sequenciaPedido.current;
                novaVersaoPendente.current ??= {
                    chave: gerarChaveVersao(), versaoOrigem: versaoRota, cabecalho: montarCabecalho(), ...montarComposicao()
                };
                await salvarNovaVersaoPedido(id, novaVersaoPendente.current);
                novaVersaoPendente.current = null;
                assinaturaSalva.current = assinaturaAtual;
                navigate(`/pedido/${id}${location.search}`, { state: location.state });
            } else {
                await persistirPedido();
                navigate(`/pedidos${location.search}`, { state: location.state });
            }
        } catch (error) {
            if (criandoVersao && [400, 401, 403, 404].includes(error.response?.status)) novaVersaoPendente.current = null;
            setModalErro({ aberto: true, mensagem: error.response?.data?.erro || error.message });
        } finally {
            operacaoPersistencia.current = false;
            setLoading(false);
        }
    }

    function novaCotacao() {
        navigate(`/pedidos${location.search}`, { state: location.state });
    }

    async function excluirCotacao() {
        const id = sequenciaPedido.current;
        if (!id || versaoRota != null || operacaoPersistencia.current) return;
        if (!window.confirm(`Deseja excluir o pedido ${id} e todas as suas versões? Esta ação não pode ser desfeita.`)) return;
        operacaoPersistencia.current = true;
        setLoading(true);
        try {
            await excluirPedido(id);
            assinaturaSalva.current = assinaturaAtual;
            navigate(`/pedidos${location.search}`, { state: location.state });
        } catch (error) {
            setModalErro({
                aberto: true,
                mensagem: 'Não foi possível excluir o pedido.',
                detalhes: error.response?.data?.detalhes || error.response?.data || error.message
            });
        } finally {
            operacaoPersistencia.current = false;
            setLoading(false);
        }
    }

    function limparTelaPedidoVenda() {
        sequenciaPedido.current = null;
        cabecalhoSalvo.current = null;
        assinaturaSalva.current = null;
        clienteRestaurado.current = null;
        setCotacoesFrete({ 201: [], 203: [] });
        setDataCargaDigitada('');
        setOpenLovItens(false);
        setOpenLovPessoas(false);
        setOpenLovTriangulacao(false);
        setOpenLovRepresentantes(false);
        setOpenLovOperacoes(false);
        setOpenLovOperacoesTriangulacao(false);
        setOpenLovCondPgto(false);
        setOpenLovCidades(false);
        setOpenLovUf(false);
        setOpenLovCep(false);
        setOpenLovEnderecos(false);
        setCliente(null);
        setClienteDetalhado(null);
        setClienteTriangulacao(null);
        setRepresentante(null);
        setOperacao({ cod_oper: null, des_oper: null });
        setOperacaoTriangulacao({ cod_oper: null, des_oper: null });
        setCondPgto({ cod_cond_pgto: null, des_cond_pgto: null });
        setPrazoMedioVenda(null);
        setClienteConsumidor(false);
        setModalidadeIntegracao(2);
        setMenuModalidadeIntegracaoOpen(false);
        setOpcaoFrete('CIF');
        setCobrancaFrete({ tipo: 'PERCENTUAL', valor: '100' });
        setMenuOpcaoFreteOpen(false);
        setCreditoCliente({ atingido: null, limiteMensal: null, titulosVencidos: null });
        setCodClienteDigitado('');
        setCodClienteTriangulacaoDigitado('');
        setCodRepresentanteDigitado('');
        setCodOperacaoDigitado('');
        setCodOperacaoTriangulacaoDigitado('');
        setCodCondPgtoDigitado('');
        setItensPedido([]);
        setFreteSelecionado({ 201: null, 203: null });
        setObservacoes([]);
        setHistoricoCliente({ loading: false, ultimaCompra: null, erro: false });
        setLoadingDadosCliente(false);
        setOpenObsModal(false);
        setObsEditando(null);
        setOrdemCompra('');
        setMenuSelecaoItensOpen(null);
        setModalEmitirProposta(false);
        setGerandoProposta(false);
        setModalErro({
            aberto: false,
            mensagem: '',
            seqItem: null,
            focusSelector: null
        });
        setModalSucesso({
            aberto: false,
            mensagem: '',
            limparAoFechar: false
        });
        nextId.current = 1;
        nextNumItem.current = 1;
        limparEnderecoCep();
    }

    return { persistirCabecalho, persistirPedido, salvarCotacao, excluirCotacao, novaCotacao, limparTelaPedidoVenda };
}
