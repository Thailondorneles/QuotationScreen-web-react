import { parametros } from "../../../config/parametrosAplicacao";
import { getRepresentantesByCliente, getRepresentantesByIdCliente } from "../../../services/representantes.js";
import { getClienteByFilter, getClienteDetalhado, getClientesHistorico } from "../../../services/clientes.js";

// Recebe os dados e callbacks do render atual; não mantém estado próprio.
export function criarAcoesClientes({
    cliente,
    codClienteDigitado,
    recalculoClienteId,
    limparEnderecoCep,
    setClienteDetalhado,
    setPrazoMedioVenda,
    setClienteConsumidor,
    setCreditoCliente,
    setFreteSelecionado,
    setUltimasComprasClienteMap,
    setCliente,
    itensPedido,
    mapComConcorrencia,
    carregarAcordosItem,
    setItensPedido,
    setModalErro,
    historicoCliente,
    dadosClienteCache,
    representanteClienteCache,
    setLoadingDadosCliente,
    codClienteTriangulacaoDigitado,
    clienteTriangulacao,
    setClienteTriangulacao,
    setCodClienteTriangulacaoDigitado,
    codRepresentanteDigitado,
    setRepresentante,
    historicoClienteCache,
    setHistoricoCliente
}) {
    function getCodigoPessoaCliente() {
        return String(cliente?.cod_pessoa ?? codClienteDigitado ?? '').trim();
    }

    async function atualizarCliente(cli) {
        const mudouCliente = String(cliente?.cod_pessoa ?? '') !== String(cli?.cod_pessoa ?? '');
        setCliente(cli);
        if (!mudouCliente) return;

        const id = ++recalculoClienteId.current;
        limparEnderecoCep();
        setClienteDetalhado(null);
        setPrazoMedioVenda(null);
        setClienteConsumidor(false);
        setCreditoCliente({ atingido: null, limiteMensal: null, titulosVencidos: null });
        setFreteSelecionado({ 201: null, 203: null });
        setUltimasComprasClienteMap({});
        setItensPedido(prev => prev.map(item => ({ ...item, acordosComerciais: [] })));

        if (!cli?.cod_pessoa || !itensPedido.length) return;
        const codigos = [...new Set(itensPedido.map(item => item.cod_item))];
        const resultados = await mapComConcorrencia(codigos, 6, codigo => carregarAcordosItem(codigo, cli.cod_pessoa));
        if (id !== recalculoClienteId.current) return;
        const acordosPorItem = new Map(codigos.map((codigo, indice) => [codigo, resultados[indice].value ?? []]));
        setItensPedido(prev => prev.map(item => ({
            ...item,
            acordosComerciais: acordosPorItem.get(item.cod_item) ?? item.acordosComerciais
        })));
    }

    function getStatusHistoricoCliente() {
        // A validade representa um dia civil, sem converter o horário da API.
        const validade = String(cliente?.dta_validade_alvara ?? '').slice(0, 10);
        const dataValidade = new Date(`${validade}T00:00:00`);
        const hoje = new Date();
        hoje.setHours(0, 0, 0, 0);
        if (/^\d{4}-\d{2}-\d{2}$/.test(validade)
            && !Number.isNaN(dataValidade.getTime()) && dataValidade < hoje) {
            return {
                classe: 'cliente-historico-vermelho',
                texto: 'Alvará vencido'
            };
        }

        const dias = Number(historicoCliente.ultimaCompra?.dias_da_ultima_compra);

        if (!historicoCliente.ultimaCompra || Number.isNaN(dias)) {
            return {
                classe: 'cliente-historico-vermelho',
                texto: 'Nunca comprado'
            };
        }

        if (dias <= parametros.CLIENTE_COMPRA_RECENTE_DIAS) {
            return {
                classe: 'cliente-historico-verde',
                texto: 'Compra recente'
            };
        }

        return {
            classe: 'cliente-historico-amarelo',
            texto: 'Compra antiga'
        };
    }

    async function buscarDetalhesClientePedido(cli) {
        const codCliente = String(cli?.cod_pessoa ?? '').trim();

        if (dadosClienteCache.current.has(codCliente)) {
            return dadosClienteCache.current.get(codCliente);
        }

        const requisicao = getClienteDetalhado({ codPessoa: cli.cod_pessoa })
            .then(response => response.data.items?.[0] || cli)
            .then(dadosCliente => {
                dadosClienteCache.current.set(codCliente, dadosCliente);
                return dadosCliente;
            })
            .catch(error => {
                dadosClienteCache.current.delete(codCliente);
                throw error;
            });

        // O recálculo e o preenchimento dos campos compartilham a mesma chamada.
        dadosClienteCache.current.set(codCliente, requisicao);
        return requisicao;
    }

    async function carregarRepresentanteCliente(codCliente) {
        const codigo = String(codCliente ?? '').trim();

        if (representanteClienteCache.current.has(codigo)) {
            return representanteClienteCache.current.get(codigo);
        }

        const response = await getRepresentantesByCliente({
            filtro: codigo,
            offset: 0,
            limit: 1
        });
        const representanteCliente = response.data.items?.[0] || null;

        representanteClienteCache.current.set(codigo, representanteCliente);

        return representanteCliente;
    }

    async function buscarClientePorCodigo() {
        const codigoCliente = String(codClienteDigitado ?? '').trim();

        if (!codigoCliente) {
            setLoadingDadosCliente(false);
            return;
        }

        if (String(cliente?.cod_pessoa ?? '').trim() === codigoCliente) {
            return;
        }

        setLoadingDadosCliente(true);

        try {
            const response = await getClienteByFilter({ filtro: codigoCliente });
            const cli = response.data.items?.[0];

            if (!cli) {
                setModalErro({
                    aberto: true,
                    mensagem: 'Cliente não encontrado com o código digitado!'
                });
                atualizarCliente(null);
                setLoadingDadosCliente(false);
                return;
            }

            atualizarCliente(cli);
        } catch (error) {
            setLoadingDadosCliente(false);
            alert('Erro ao buscar cliente');
        }
    }

    async function buscarClienteTriangulacaoPorCodigo() {
        const codigo = String(codClienteTriangulacaoDigitado ?? '').trim();
        if (!codigo || String(clienteTriangulacao?.cod_pessoa) === codigo) return;
        try {
            const response = await getClienteByFilter({ filtro: codigo });
            const cli = response.data.items?.[0];
            if (!cli) {
                setModalErro({
                    aberto: true,
                    mensagem: 'Cliente de triangulacao nao encontrado!'
                });
                setClienteTriangulacao(null);
                return;
            }
            setClienteTriangulacao(cli);
            setCodClienteTriangulacaoDigitado(cli.cod_pessoa);
        } catch (error) {
            alert('Erro ao buscar cliente de triangulacao');
        }
    }

    async function buscarRepresentantePorCodigo() {
        if (!codRepresentanteDigitado) return;
        try {
            const response = await getRepresentantesByIdCliente({
                representante: codRepresentanteDigitado,
                cliente: codClienteDigitado,
                offset: 0,
                limit: 1
            });
            const rep = response.data.items[0];
            if (!rep) {
                setModalErro({
                    aberto: true,
                    mensagem: 'Representante não encontrado!'
                });
                setRepresentante(null)
                return;
            }

            setRepresentante(rep);
        } catch (error) {
            alert('Erro ao buscar representante');
        }
    }

    async function carregarHistoricoCliente(codCliente) {
        const codigo = String(codCliente ?? '').trim();

        if (historicoClienteCache.current.has(codigo)) {
            setHistoricoCliente({
                loading: false,
                ultimaCompra: historicoClienteCache.current.get(codigo),
                erro: false
            });
            return;
        }

        setHistoricoCliente({
            loading: true,
            ultimaCompra: null,
            erro: false
        });

        try {
            const response = await getClientesHistorico({
                filtro: codCliente,
                offset: 0,
                limit: 1
            });

            const ultimaCompra = response.data.items?.[0] || null;
            historicoClienteCache.current.set(codigo, ultimaCompra);

            setHistoricoCliente({
                loading: false,
                ultimaCompra,
                erro: false
            });
        } catch (error) {
            setHistoricoCliente({
                loading: false,
                ultimaCompra: null,
                erro: true
            });
        }
    }

    return { getCodigoPessoaCliente, atualizarCliente, getStatusHistoricoCliente, buscarDetalhesClientePedido, carregarRepresentanteCliente, buscarClientePorCodigo, buscarClienteTriangulacaoPorCodigo, buscarRepresentantePorCodigo, carregarHistoricoCliente };
}
