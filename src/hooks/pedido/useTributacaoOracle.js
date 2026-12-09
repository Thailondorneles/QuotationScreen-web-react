import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { buscarPrecoPorSobraOracle, validarTributacaoErp } from '../../domain/pedido/tributacaoOracle';
import { consultarTributacaoOracle } from '../../services/tributacaoOracle';
import { mapComConcorrencia } from '../../utils/mapComConcorrencia';

const ESPERA_CALCULO_MS = 400;

export function useTributacaoOracle({ payload, idRota, carregandoDados, carregarLista }) {
    const [revisao, setRevisao] = useState(0);
    const [resposta, setResposta] = useState(null);
    const [seqEmSimulacao, setSeqEmSimulacao] = useState(null);
    const atual = useRef(null);
    const simulacao = useRef(null);
    const consultaPrioritaria = useRef(false);
    const contexto = payload ? JSON.stringify([idRota, payload.codCliente, payload.codOper, payload.codCondPgto]) : null;
    const json = payload ? JSON.stringify(payload) : null;
    const chave = json ? JSON.stringify([contexto, revisao, json]) : null;
    const respostaAtual = resposta?.chave === chave ? resposta : null;
    const resultado = respostaAtual?.resultado;
    const regras = resposta?.contexto === contexto ? resposta.resultado?.regras : null;
    const status = respostaAtual?.erro ? 'erro' : resultado ? 'calculado' : chave ? 'calculando' : 'aguardando';

    useLayoutEffect(() => {
        atual.current = { chave, resultado, payload, status };
    });

    useEffect(() => {
        if (!chave || carregandoDados || atual.current.resultado) return;
        const controller = new AbortController();
        const espera = consultaPrioritaria.current ? 0 : ESPERA_CALCULO_MS;
        consultaPrioritaria.current = false;
        const timer = setTimeout(async () => {
            try {
                const resultado = await consultarTributacaoOracle(JSON.parse(json), controller.signal);
                const linhas = [...resultado.itens.values()];
                const listas = await mapComConcorrencia(linhas, 6, async item => {
                    if (controller.signal.aborted || item.semTributacao || item.codListaPreco == null) return null;
                    return carregarLista(item.codListaPreco, item.codItem);
                });
                if (controller.signal.aborted || atual.current.chave !== chave) return;
                const falha = listas.find(lista => lista.status === 'rejected');
                if (falha) throw falha.reason;
                resultado.regras = new Map(linhas.map((item, indice) => [
                    item.seq, { item, lista: listas[indice].value }
                ]));
                setResposta({ chave, contexto, resultado });
            } catch (erro) {
                if (!controller.signal.aborted && atual.current.chave === chave) {
                    setResposta(anterior => ({
                        chave, contexto, erro: erro.message || 'Não foi possível calcular a tributação.',
                        regrasAnteriores: anterior?.contexto === contexto
                            ? anterior.resultado?.regras ?? anterior.regrasAnteriores : null
                    }));
                }
            }
        }, espera);
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [chave, contexto, json, carregandoDados, carregarLista]);

    useEffect(() => () => simulacao.current?.abort(), [chave]);

    function exigirAtual(unidades, chaveEsperada) {
        if (simulacao.current) throw new Error('Aguarde o Oracle confirmar o preço pela sobra desejada.');
        const calculo = atual.current;
        if (chaveEsperada !== undefined && chaveEsperada !== calculo.chave) {
            throw new Error('A cotação mudou após a validação tributária. Revise e finalize novamente.');
        }
        if (!calculo.resultado) {
            throw new Error(calculo.status === 'erro'
                ? 'O cálculo tributário falhou. Recalcule os itens antes de enviar ao ERP.'
                : 'Aguarde o cálculo tributário da cotação antes de enviar ao ERP.');
        }
        if (unidades) validarTributacaoErp(calculo.resultado, unidades.map(Number));
        return calculo.chave;
    }

    async function simularPrecoPorSobra(item, sobraDesejada) {
        const calculo = atual.current;
        const entrada = calculo.payload?.itens.find(linha => linha.seq === item.seq);
        if (!entrada || !calculo.resultado) throw new Error('Aguarde o cálculo tributário antes de alterar a sobra.');
        simulacao.current?.abort();
        const controller = new AbortController();
        simulacao.current = controller;
        setSeqEmSimulacao(item.seq);
        try {
            const inicial = calculo.resultado.itens.get(item.seq);
            const preco = await buscarPrecoPorSobraOracle({
                inicial,
                sobraDesejada,
                minimoPromocional: item.valorMinimoLista,
                simular: async precoUnitarioNegociado => {
                    // O rateio usa quantidade e peso. Simular o preço só altera esta linha.
                    const resposta = await consultarTributacaoOracle({
                        ...calculo.payload, itens: [{ ...entrada, precoUnitarioNegociado }]
                    }, controller.signal);
                    return resposta.itens.get(item.seq);
                }
            });
            return controller.signal.aborted || atual.current.chave !== calculo.chave
                || inicial.precoUnitarioNegociado === preco ? null : preco;
        } catch (erro) {
            if (controller.signal.aborted || atual.current.chave !== calculo.chave) return null;
            throw erro;
        } finally {
            if (simulacao.current === controller) {
                simulacao.current = null;
                setSeqEmSimulacao(null);
            }
        }
    }

    return {
        resultado,
        regras: regras ?? (resposta?.contexto === contexto ? resposta?.regrasAnteriores : null),
        status,
        erro: respostaAtual?.erro,
        seqEmSimulacao,
        priorizarConsulta: () => { consultaPrioritaria.current = true; },
        recalcular: () => {
            consultaPrioritaria.current = true;
            setRevisao(valor => valor + 1);
        },
        exigirAtual,
        simularPrecoPorSobra
    };
}
