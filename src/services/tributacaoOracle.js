import { unimedApi } from '../config/apis';
import { mapearTributacaoOracle, montarPayloadTributacao } from '../domain/pedido/tributacaoOracle';

export async function consultarTributacaoOracle(payload, signal) {
    if (payload.itens.length > 500) {
        throw new Error('O cálculo tributário aceita até 500 linhas por cotação, contando as duas unidades.');
    }

    let resposta;
    try {
        resposta = await unimedApi.post('calcularTributacao', payload, { signal, timeout: 60000 });
    } catch (erro) {
        if (signal?.aborted) throw erro;
        throw new Error(erro.response?.data?.erro || 'Não foi possível comunicar com o serviço de tributação.');
    }
    return mapearTributacaoOracle(resposta.data, payload);
}

export async function consultarPrecosCatalogoOracle({ codCliente, codOper, codCondPgto, codigos }, signal) {
    const itensPedido = [...new Set(codigos.map(Number))].flatMap((codigo, indice) =>
        [201, 203].map((unidade, posicao) => ({
            cod_item: codigo, unidade, seq: indice * 2 + posicao + 1, quantidade: 0, selecionado: false
        })));
    const payload = montarPayloadTributacao({
        cliente: { cod_pessoa: codCliente },
        operacao: { cod_oper: codOper },
        CondPgto: { cod_cond_pgto: codCondPgto },
        itensPedido,
        opcaoFrete: 'CIF',
        cobrancaCalculada: { porItem: {} }
    });
    if (!payload) return {};
    const { itens } = await consultarTributacaoOracle(payload, signal);
    const precos = {};
    for (const { codItem, codUnidade, precoUnitarioOriginal } of itens.values()) {
        precos[codItem] ??= {};
        precos[codItem][`lista${codUnidade}`] = precoUnitarioOriginal;
    }
    return precos;
}
