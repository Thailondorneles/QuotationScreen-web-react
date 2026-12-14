import { assinaturaCotacao } from '../../domain/pedido/assinaturaCotacao';
import { useConfirmarSaida } from './useConfirmarSaida';
import { useCarregarCotacao } from './useCarregarCotacao';
import { useConsultasItensPedido } from './useConsultasItensPedido';
import { useDadosClientePedido } from './useDadosClientePedido';
import { useEstadoPedido } from './useEstadoPedido';
import { useTributacaoOracle } from './useTributacaoOracle';

import { useLocation, useNavigate, useParams } from 'react-router-dom';

import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { calcularCobrancaFrete } from "../../utils/cobrancaFrete.js";

import { montarPayloadTributacao } from '../../domain/pedido/tributacaoOracle';
import { ParametrosContext } from '../../config/ParametrosContext';
import { listaPrecoEhPromocional, listaPrecoEhContrato, itemPossuiAcordo, itemPossuiUltimaCompra, itemPossuiPrecoListaBloqueado, itemSemTributacao, getDestaqueClassificacao, getClasseLinhaItem, getCodigoUnidadeCompra, getPedidosAcordoTexto, formatarDataUltimaCompraItem, formatarDataHistoricoCliente } from '../../domain/pedido/regrasItens';
import { dataAtualErp, apenasNumeros, limparCamposVazios, numeroDecimalBR, valorDecimalErp } from '../../domain/pedido/formatacao';
import { criarValidacoesPedido } from '../../domain/pedido/validacoes';
import { criarMapeadoresPedido } from '../../domain/pedido/mapeadores';
import { criarAcoesPersistencia } from './acoes/persistencia';
import { criarAcoesClientes } from './acoes/clientes';
import { criarAcoesOperacoes } from './acoes/operacoes';
import { carregarAcordosItem, consultarInfoListaPreco, criarAcoesPrecificacao } from './acoes/precificacao';
import { criarAcoesItens } from './acoes/itens';
import { criarAcoesEnderecos } from './acoes/enderecos';
import { criarAcoesFrete } from './acoes/frete';
import { criarAcoesObservacoes } from './acoes/observacoes';
import { criarAcoesIntegracao } from './acoes/integracao';
import { criarAcoesProposta } from './acoes/proposta';
import { mapComConcorrencia } from '../../utils/mapComConcorrencia';
import { consultarTributacaoOracle } from '../../services/tributacaoOracle';

export function usePedidoVenda() {
    const navigate = useNavigate();
    const location = useLocation();
    const { numSeqPedido: idRota, versao: versaoRota } = useParams();
    const estado = useEstadoPedido(idRota);
    const [criandoVersao, setCriandoVersao] = useState(false);
    const [calculoSolicitado, setCalculoSolicitado] = useState(false);
    const payloadBaseVersao = useRef(null);
    const novaVersaoPendente = useRef(null);
    const somenteLeitura = versaoRota != null && !criandoVersao;
    const parametrosProntos = useContext(ParametrosContext);
    const assinaturaAtual = assinaturaCotacao(estado);
    useConfirmarSaida({ ...estado, idRota, assinaturaAtual });
    const {
        itensPedido,
        freteSelecionado,
        opcaoFrete,
        cobrancaFrete,
        setItensPedido,
        ordenacaoItens,
        creditoCliente,
        prazoMedioVenda
    } = estado;

    const cobrancaCalculada = calcularCobrancaFrete(itensPedido, freteSelecionado, opcaoFrete, cobrancaFrete);
    const cacheListaPreco = estado.listaPrecoInfoCache;
    const carregarLista = useCallback((lista, item) => consultarInfoListaPreco(cacheListaPreco.current, lista, item), [cacheListaPreco]);
    const payloadTributacao = montarPayloadTributacao({ ...estado, cobrancaCalculada });
    const usarValoresSalvos = somenteLeitura || (criandoVersao && !calculoSolicitado &&
        payloadBaseVersao.current === JSON.stringify(payloadTributacao));
    const tributacao = useTributacaoOracle({
        payload: usarValoresSalvos ? null : payloadTributacao,
        idRota,
        carregandoDados: !parametrosProntos || estado.carregandoPedido || estado.loadingDadosCliente || estado.loading,
        carregarLista
    });
    const resultadoOracle = tributacao.resultado;
    const itensComRegras = usarValoresSalvos ? itensPedido : itensPedido.map(item => {
        const regra = tributacao.regras?.get(item.seq);
        if (!regra || regra.item.codItem !== Number(item.cod_item) || regra.item.codUnidade !== Number(item.unidade)) {
            return { ...item, aguardandoListaPreco: true };
        }
        const promocional = listaPrecoEhPromocional(regra.lista);
        return {
            ...item,
            semTributacao: regra.item.semTributacao,
            precoOracle: regra.item.precoUnitarioOriginal,
            precoListaPromocional: promocional,
            precoListaBloqueado: listaPrecoEhContrato(regra.lista),
            valorMinimoLista: promocional ? regra.item.precoUnitarioOriginal : null
        };
    });
    const itensParaSaida = resultadoOracle ? itensComRegras.map(item => {
        const valores = resultadoOracle.itens.get(item.seq);
        return {
            ...item,
            valorLista: valores.precoUnitarioNegociado,
            valorListaOriginal: item.valorListaOriginal ?? valores.precoUnitarioOriginal,
            codListaPreco: valores.codListaPreco,
            vlrMedio: valores.custoUnitarioMedio
        };
    }) : itensComRegras;

    useEffect(() => {
        if (!resultadoOracle) return;
        setItensPedido(anteriores => {
            let alterou = false;
            const atualizados = anteriores.map(item => {
                const regra = resultadoOracle.regras.get(item.seq);
                if (!regra || regra.item.codItem !== Number(item.cod_item) || regra.item.codUnidade !== Number(item.unidade)) return item;
                if (item.selecionado && regra.item.semTributacao) {
                    alterou = true;
                    return { ...item, selecionado: false };
                }
                if (listaPrecoEhContrato(regra.lista) && regra.item.precoUnitarioOriginal != null
                    && regra.item.precoUnitarioOriginal !== regra.item.precoUnitarioNegociado) {
                    alterou = true;
                    return { ...item, valorLista: null, sobraDesejada: null };
                }
                return item;
            });
            return alterou ? atualizados : anteriores;
        });
    }, [resultadoOracle, setItensPedido]);

    const chaveRateioFrete = JSON.stringify(itensPedido.map(item => [item.seq, item.unidade, item.selecionado, item.quantidade, item.pesoBruto, item.qtdM3]));
    const validacoesPedido = criarValidacoesPedido({
        ...estado,
        itensPedido: itensComRegras,
        itemSemTributacao
    });

    const mapeadoresPedido = criarMapeadoresPedido({
        ...estado,
        itensPedido: itensParaSaida,
        tributacao: resultadoOracle,
        limparCamposVazios,
        getCodigoTipoLogradouro,
        apenasNumeros,
        dataAtualErp,
        valorDecimalErp,
        validarPedidoErp
    });

    const acoesPersistencia = criarAcoesPersistencia({
        ...estado,
        itensPedido: itensParaSaida,
        getCodigoTipoLogradouro,
        assinaturaAtual,
        navigate,
        location,
        limparEnderecoCep,
        versaoRota,
        criandoVersao,
        novaVersaoPendente
    });

    const acoesClientes = criarAcoesClientes({
        ...estado,
        limparEnderecoCep,
        mapComConcorrencia,
        carregarAcordosItem
    });

    const acoesOperacoes = criarAcoesOperacoes(estado);

    const acoesPrecificacao = criarAcoesPrecificacao(estado);

    const acoesItens = criarAcoesItens({
        ...estado,
        itensPedido: itensComRegras,
        validarImportacaoOracle,
        simularPrecoPorSobra: tributacao.simularPrecoPorSobra,
        priorizarConsulta: tributacao.priorizarConsulta,
        buscarDadosItem,
        mapComConcorrencia,
        numeroDecimalBR,
        itemSemTributacao
    });

    const acoesEnderecos = criarAcoesEnderecos({
        ...estado,
        getCodigoPessoaCliente
    });

    const acoesFrete = criarAcoesFrete({
        ...estado,
        itensPedido: itensParaSaida,
        temEnderecoEntrega,
        apenasNumeros,
        buscarDetalhesClientePedido
    });

    const acoesObservacoes = criarAcoesObservacoes(estado);

    const acoesIntegracao = criarAcoesIntegracao({
        ...estado,
        exigirTributacaoAtual,
        obterPayloadTributacao: () => tributacao.payloadAtual(),
        obterSobraUnidade: unidade => resultadoOracle?.totais.get(unidade)?.sobraPercentual,
        obterItensSelecionadosPorUnidades,
        calcularValoresItem,
        getPercentualMinimoSobraPorClassificacao,
        getNomeClassificacaoSobra,
        validarPedidoErp,
        persistirPedido,
        montarPayloadsPedidoErp
    });

    const acoesProposta = criarAcoesProposta({
        ...estado,
        exigirTributacaoAtual,
        obterDadosPropostaTela
    });

    useEffect(() => {
        if (!somenteLeitura) aplicarRateioFrete(freteSelecionado);
    }, [chaveRateioFrete, freteSelecionado, somenteLeitura]);
    useEffect(() => {
        setItensPedido(prev => prev.some(item => item.sobraDesejada != null)
            ? prev.map(item => ({ ...item, sobraDesejada: null })) : prev);
    }, [opcaoFrete, cobrancaFrete, freteSelecionado]);

    useCarregarCotacao({ ...estado, idRota, versaoRota, parametrosProntos, buscarDadosItem });

    async function persistirPedido(...args) { return acoesPersistencia.persistirPedido(...args); }

    async function salvarCotacao(...args) { return acoesPersistencia.salvarCotacao(...args); }

    function novaCotacao(...args) { return acoesPersistencia.novaCotacao(...args); }

    const codigosItensPedido = useMemo(
        () => [...new Set(itensPedido.map(item => String(item.cod_item)).filter(Boolean))].sort().join(','),
        [itensPedido]
    );

    useConsultasItensPedido({ ...estado, codigosItensPedido, somenteLeitura });

    function validarOrdemCompra(...args) { return acoesObservacoes.validarOrdemCompra(...args); }

    function getDescricaoUf(...args) { return acoesEnderecos.getDescricaoUf(...args); }

    function getCodigoTipoLogradouro(...args) { return acoesEnderecos.getCodigoTipoLogradouro(...args); }

    function getCodigoPessoaCliente(...args) { return acoesClientes.getCodigoPessoaCliente(...args); }

    function limparEnderecoCep(...args) { return acoesEnderecos.limparEnderecoCep(...args); }

    function limparTelaPedidoVenda(...args) { return acoesPersistencia.limparTelaPedidoVenda(...args); }

    async function atualizarCliente(...args) { return acoesClientes.atualizarCliente(...args); }

    function iniciarNovaVersao() {
        estado.assinaturaSalva.current = assinaturaAtual;
        payloadBaseVersao.current = JSON.stringify(payloadTributacao);
        setCriandoVersao(true);
    }

    function recalcularItensManualmente() {
        if (!payloadTributacao) {
            estado.setModalErro({
                aberto: true,
                mensagem: itensPedido.length
                    ? 'Informe cliente, operação e condição de pagamento antes de recalcular os itens.'
                    : 'Não há itens para recalcular.'
            });
            return;
        }
        cacheListaPreco.current.clear();
        if (criandoVersao) setCalculoSolicitado(true);
        tributacao.recalcular();
    }

    async function carregarTiposLogradouro(...args) { return acoesEnderecos.carregarTiposLogradouro(...args); }

    async function buscarDadosItem(...args) { return acoesPrecificacao.buscarDadosItem(...args); }

    async function importarItensExcel(...args) { return acoesItens.importarItensExcel(...args); }

    async function validarImportacaoOracle(itensImportados, linhas) {
        const payload = montarPayloadTributacao({
            ...estado,
            itensPedido: itensImportados,
            opcaoFrete: 'CIF',
            cobrancaCalculada: { porItem: {} }
        });
        if (!payload) throw new Error('Informe cliente, operação e condição de pagamento antes de importar.');
        const { itens } = await consultarTributacaoOracle(payload);
        const item = [...itens.values()].find(linha => linha.semTributacao);
        if (item) {
            const linha = linhas.find(registro => registro.codigo === item.codItem);
            throw new Error(`Linha ${linha?.linha ?? item.codItem}: item sem tributação para a unidade ${item.codUnidade}.`);
        }
    }

    async function adicionarItem(...args) { return acoesItens.adicionarItem(...args); }

    function removerItem(...args) { return acoesItens.removerItem(...args); }

    function handleQuantidadeChange(...args) { return acoesItens.handleQuantidadeChange(...args); }

    function navegarCamposItens(...args) { return acoesItens.navegarCamposItens(...args); }

    function aplicarPrecoUnitario(...args) { return acoesItens.aplicarPrecoUnitario(...args); }

    function handleSobraPercentualChange(...args) { return acoesItens.handleSobraPercentualChange(...args); }

    function aplicarSobraPercentual(...args) { return acoesItens.aplicarSobraPercentual(...args); }

    function validarMultiplo(...args) { return acoesItens.validarMultiplo(...args); }

    function handleCheckboxChange(...args) { return acoesItens.handleCheckboxChange(...args); }

    function selecionarItensPorUnidade(...args) { return acoesItens.selecionarItensPorUnidade(...args); }

    function calcularValoresItem(item) {
        if (usarValoresSalvos) {
            const preco = item.valorLista === '' || item.valorLista == null ? null : numeroDecimalBR(item.valorLista);
            return preco == null ? undefined : { precoUnitarioNegociado: preco, valorVendaTotal: preco * numeroDecimalBR(item.quantidade) };
        }
        return resultadoOracle?.itens.get(item.seq);
    }

    // Só para a tabela: durante o recálculo, mostra o resultado anterior das linhas cujas entradas não mudaram.
    function valoresExibicaoItem(item) {
        const valores = calcularValoresItem(item);
        if (valores || usarValoresSalvos) return { valores, provisorio: false };
        const anteriores = tributacao.valoresAnteriores(payloadTributacao?.itens.find(linha => linha.seq === item.seq));
        return { valores: anteriores, provisorio: Boolean(anteriores) };
    }

    function getStatusHistoricoCliente(...args) { return acoesClientes.getStatusHistoricoCliente(...args); }

    async function buscarDetalhesClientePedido(...args) { return acoesClientes.buscarDetalhesClientePedido(...args); }

    async function carregarRepresentanteCliente(...args) { return acoesClientes.carregarRepresentanteCliente(...args); }

    async function buscarClientePorCodigo(...args) { return acoesClientes.buscarClientePorCodigo(...args); }

    async function buscarClienteTriangulacaoPorCodigo(...args) { return acoesClientes.buscarClienteTriangulacaoPorCodigo(...args); }

    async function buscarRepresentantePorCodigo(...args) { return acoesClientes.buscarRepresentantePorCodigo(...args); }

    async function buscarOperacaoPorCodigo(...args) { return acoesOperacoes.buscarOperacaoPorCodigo(...args); }

    async function atualizarOperacao(...args) { return acoesOperacoes.atualizarOperacao(...args); }

    async function buscarOperacaoTriangulacaoPorCodigo(...args) { return acoesOperacoes.buscarOperacaoTriangulacaoPorCodigo(...args); }

    async function buscarCondPgtoPorCodigo(...args) { return acoesOperacoes.buscarCondPgtoPorCodigo(...args); }

    async function aplicarCep(...args) { return acoesEnderecos.aplicarCep(...args); }

    async function aplicarEnderecoEntrega(...args) { return acoesEnderecos.aplicarEnderecoEntrega(...args); }

    function abrirLovEnderecos(...args) { return acoesEnderecos.abrirLovEnderecos(...args); }

    async function carregarEnderecoPadraoCliente(...args) { return acoesEnderecos.carregarEnderecoPadraoCliente(...args); }

    async function buscarCepPorCodigo(...args) { return acoesEnderecos.buscarCepPorCodigo(...args); }

    async function buscarCidadePorCodigo(...args) { return acoesEnderecos.buscarCidadePorCodigo(...args); }

    async function carregarUfPorCodigo(...args) { return acoesEnderecos.carregarUfPorCodigo(...args); }

    async function buscarUfPorCodigo(...args) { return acoesEnderecos.buscarUfPorCodigo(...args); }

    async function cotar(...args) { return acoesFrete.cotar(...args); }

    function aplicarRateioFrete(...args) { return acoesFrete.aplicarRateioFrete(...args); }

    function selecionarTransportadora(...args) { return acoesFrete.selecionarTransportadora(...args); }

    function abrirNovaObs(...args) { return acoesObservacoes.abrirNovaObs(...args); }

    function editarObs(...args) { return acoesObservacoes.editarObs(...args); }

    function salvarObs(...args) { return acoesObservacoes.salvarObs(...args); }

    function removerObs(...args) { return acoesObservacoes.removerObs(...args); }

    function validarPedidoErp(...args) { return validacoesPedido.validarPedidoErp(...args); }

    function exigirTributacaoAtual(unidades, chaveEsperada) {
        const chave = tributacao.exigirAtual(unidades, chaveEsperada);
        if (unidades) {
            const linhas = itensParaSaida.filter(item => item.selecionado && unidades.map(Number).includes(Number(item.unidade)));
            const precoInvalido = linhas.find(item => (item.precoListaPromocional && item.valorLista < item.valorMinimoLista)
                || (item.precoListaBloqueado && item.valorLista !== item.precoOracle));
            if (precoInvalido) throw new Error(`Revise o preço de lista do item ${precoInvalido.cod_item} antes de enviar ao ERP.`);
        }
        return chave;
    }

    function obterItensSelecionadosPorUnidades(...args) { return mapeadoresPedido.obterItensSelecionadosPorUnidades(...args); }

    function getPercentualMinimoSobraPorClassificacao(...args) { return validacoesPedido.getPercentualMinimoSobraPorClassificacao(...args); }

    function getNomeClassificacaoSobra(...args) { return validacoesPedido.getNomeClassificacaoSobra(...args); }

    function temEnderecoEntrega(...args) { return mapeadoresPedido.temEnderecoEntrega(...args); }

    function montarPayloadsPedidoErp(...args) { return mapeadoresPedido.montarPayloadsPedidoErp(...args); }

    function abrirSelecaoUnidadesPedido(...args) { return acoesIntegracao.abrirSelecaoUnidadesPedido(...args); }

    async function finalizarPedidoErp(...args) { return acoesIntegracao.finalizarPedidoErp(...args); }

    function cancelarEnvioPedidoErp(...args) { return acoesIntegracao.cancelarEnvioPedidoErp(...args); }

    function confirmarEnvioPedidoErp(...args) { return acoesIntegracao.confirmarEnvioPedidoErp(...args); }

    function obterDadosPropostaTela(...args) { return mapeadoresPedido.obterDadosPropostaTela(...args); }

    function abrirEmissaoProposta(...args) { return acoesProposta.abrirEmissaoProposta(...args); }

    async function emitirProposta(...args) { return acoesProposta.emitirProposta(...args); }

    async function carregarObservacoesCliente(...args) { return acoesObservacoes.carregarObservacoesCliente(...args); }

    async function carregarHistoricoCliente(...args) { return acoesClientes.carregarHistoricoCliente(...args); }

    useDadosClientePedido({ ...estado, carregarRepresentanteCliente, buscarDetalhesClientePedido, carregarObservacoesCliente, carregarHistoricoCliente });

    const itensAgrupados = Array.from(
        itensComRegras.reduce((grupos, item) => {
            if (!grupos.has(item.grupoId)) {
                grupos.set(item.grupoId, { grupoId: item.grupoId });
            }

            const grupo = grupos.get(item.grupoId);
            grupo[item.unidade] = item;
            return grupos;
        }, new Map()).values()
    );

    const itensAgrupadosOrdenados = !ordenacaoItens.coluna || !ordenacaoItens.direcao
        ? itensAgrupados
        : [...itensAgrupados].sort((grupoA, grupoB) => {
            const itemA = grupoA[201] || grupoA[203];
            const itemB = grupoB[201] || grupoB[203];
            const resultado = String(itemA?.[ordenacaoItens.coluna] ?? '').localeCompare(
                String(itemB?.[ordenacaoItens.coluna] ?? ''),
                'pt-BR',
                { numeric: true, sensitivity: 'base' }
            );

            return ordenacaoItens.direcao === 'asc' ? resultado : -resultado;
        });

    function alternarOrdenacaoItens(...args) { return acoesItens.alternarOrdenacaoItens(...args); }

    const unidadesComItensSelecionados = [...new Set(
        itensPedido.filter(item => item.selecionado).map(item => Number(item.unidade))
    )].sort((a, b) => a - b);
    const totaisPorUnidade = usarValoresSalvos ? Object.fromEntries(unidadesComItensSelecionados.map(unidade => {
        const valores = itensPedido.filter(item => item.unidade === unidade && item.selecionado).map(calcularValoresItem);
        const valorVendaTotal = valores.every(Boolean) ? valores.reduce((total, item) => total + item.valorVendaTotal, 0) : null;
        return [unidade, { valorVendaTotal }];
    })) : Object.fromEntries(resultadoOracle?.totais ?? []);
    const statusHistoricoCliente = getStatusHistoricoCliente();
    const limiteCreditoRuim = creditoCliente.atingido !== null
        && (creditoCliente.atingido < 0 || creditoCliente.atingido > 100);
    const possuiTitulosVencidos = Number(creditoCliente.titulosVencidos || 0) > 0;
    const statusCreditoCliente = limiteCreditoRuim && possuiTitulosVencidos
        ? { classe: 'cliente-historico-vermelho', texto: 'Limite atingido e títulos vencidos' }
        : limiteCreditoRuim || possuiTitulosVencidos
            ? { classe: 'cliente-historico-amarelo', texto: 'Atenção à situação financeira' }
            : { classe: 'cliente-historico-verde', texto: 'Situação financeira regular' };
    const possuiDadosFinanceiros = prazoMedioVenda !== null
        || Object.values(creditoCliente).some(valor => valor !== null);

    return {
        ...estado,
        versaoRota,
        criandoVersao,
        somenteLeitura,
        iniciandoGravacaoVersao: Boolean(novaVersaoPendente.current),
        iniciarNovaVersao,
        seqEmSimulacao: tributacao.seqEmSimulacao,
        statusTributacao: usarValoresSalvos ? 'historico' : tributacao.status,
        erroTributacao: tributacao.erro,
        buscarClientePorCodigo,
        statusHistoricoCliente,
        formatarDataHistoricoCliente,
        atualizarCliente,
        buscarRepresentantePorCodigo,
        buscarOperacaoPorCodigo,
        atualizarOperacao,
        buscarCondPgtoPorCodigo,
        possuiDadosFinanceiros,
        statusCreditoCliente,
        limiteCreditoRuim,
        possuiTitulosVencidos,
        numeroDecimalBR,
        cobrancaCalculada,
        recalcularItensManualmente,
        importarItensExcel,
        itensAgrupadosOrdenados,
        itemPossuiAcordo,
        itemPossuiPrecoListaBloqueado,
        itemPossuiUltimaCompra,
        itemSemTributacao,
        getDestaqueClassificacao,
        getClasseLinhaItem,
        removerItem,
        selecionarItensPorUnidade,
        calcularValoresItem,
        valoresExibicaoItem,
        handleCheckboxChange,
        handleQuantidadeChange,
        validarMultiplo,
        navegarCamposItens,
        aplicarPrecoUnitario,
        handleSobraPercentualChange,
        aplicarSobraPercentual,
        cotar,
        adicionarItem,
        alternarOrdenacaoItens,
        totaisPorUnidade,
        selecionarTransportadora,
        formatarDataUltimaCompraItem,
        getPedidosAcordoTexto,
        getCodigoUnidadeCompra,
        editarObs,
        removerObs,
        salvarObs,
        abrirNovaObs,
        validarOrdemCompra,
        buscarClienteTriangulacaoPorCodigo,
        buscarOperacaoTriangulacaoPorCodigo,
        carregarTiposLogradouro,
        carregarEnderecoPadraoCliente,
        abrirLovEnderecos,
        buscarCepPorCodigo,
        aplicarCep,
        getCodigoPessoaCliente,
        aplicarEnderecoEntrega,
        buscarUfPorCodigo,
        getDescricaoUf,
        limparEnderecoCep,
        buscarCidadePorCodigo,
        carregarUfPorCodigo,
        abrirEmissaoProposta,
        abrirSelecaoUnidadesPedido,
        salvarCotacao,
        excluirCotacao: acoesPersistencia.excluirCotacao,
        novaCotacao,
        navigate,
        location,
        limparTelaPedidoVenda,
        finalizarPedidoErp,
        unidadesComItensSelecionados,
        confirmarEnvioPedidoErp,
        cancelarEnvioPedidoErp,
        emitirProposta
    };
}
