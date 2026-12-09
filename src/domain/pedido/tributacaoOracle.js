import { numeroDecimalBR } from './formatacao';

export function montarPayloadTributacao({ cliente, operacao, CondPgto, itensPedido, opcaoFrete, cobrancaCalculada }) {
    const codCliente = Number(cliente?.cod_pessoa);
    const codOper = Number(operacao?.cod_oper);
    const codCondPgto = Number(CondPgto?.cod_cond_pgto);
    if (![codCliente, codOper, codCondPgto].every(codigo => Number.isSafeInteger(codigo) && codigo > 0) || !itensPedido.length) {
        return null;
    }

    const tipoCobranca = opcaoFrete !== 'COBRAR_NF' ? 'CIF' : cobrancaCalculada.valorFixo ? 'FIXO' : 'PERCENTUAL';
    return {
        codCliente,
        codOper,
        codCondPgto,
        itens: itensPedido.map(item => {
            const freteCobradoNaNota = cobrancaCalculada.porItem[item.seq] ?? 0;
            return {
                seq: Number(item.seq),
                codItem: Number(item.cod_item),
                codUnidade: Number(item.unidade),
                quantidade: numeroDecimalBR(item.quantidade),
                selecionado: item.selecionado ? 1 : 0,
                precoUnitarioNegociado: item.valorLista == null || String(item.valorLista).trim() === ''
                    ? null : numeroDecimalBR(item.valorLista),
                custoUnitarioMedio: numeroDecimalBR(item.vlrMedio),
                freteCustoRateado: numeroDecimalBR(item.valorFrete),
                freteCobradoNaNota,
                tipoCobranca,
                ...(tipoCobranca === 'FIXO' ? { freteFixoRateado: freteCobradoNaNota } : {})
            };
        })
    };
}

const CHAVES_TRIBUTOS = [
    'icms', 'ipi', 'fcp', 'difal', 'st', 'pis', 'cofins', 'icmsDesonerado', 'cbs', 'ibsUf', 'ibsMun'
];
const numeroOuNulo = valor => valor === null || Number.isFinite(valor);
const statusIvaValido = status => status === 'CALCULADO' || status === 'PENDENTE';

export function mapearTributacaoOracle(resposta, payload) {
    if (resposta?.status === 'ERRO') throw new Error(resposta.erro || 'O Oracle rejeitou o cálculo tributário.');
    const invalida = () => new Error('O Oracle retornou um cálculo tributário incompleto ou incompatível com a cotação.');
    if (resposta?.status !== 'OK' || !Array.isArray(resposta.items) || !Array.isArray(resposta.totaisUnidade)) {
        throw invalida();
    }

    const entradas = new Map(payload.itens.map(item => [item.seq, item]));
    const itens = new Map();
    for (const item of resposta.items) {
        const entrada = entradas.get(item?.seq);
        if (!entrada || itens.has(item.seq) || item.codItem !== entrada.codItem || item.codUnidade !== entrada.codUnidade
            || item.quantidade !== entrada.quantidade || item.selecionado !== Boolean(entrada.selecionado)
            || typeof item.semTributacao !== 'boolean' || typeof item.icmsProvisorio !== 'boolean'
            || !statusIvaValido(item.statusIva) || !item.componentesBases
            || ![item.valorVendaTotal, item.sobraReal, item.sobraPercentual, item.totalIva, item.totalComIva].every(numeroOuNulo)
            || !CHAVES_TRIBUTOS.every(chave => item.tributos?.[chave] && numeroOuNulo(item.tributos[chave].valor))) {
            throw invalida();
        }
        itens.set(item.seq, item);
    }

    const unidadesSelecionadas = new Set(payload.itens.filter(item => item.selecionado).map(item => item.codUnidade));
    const totais = new Map();
    for (const total of resposta.totaisUnidade) {
        if (!unidadesSelecionadas.has(total?.codUnidade) || totais.has(total.codUnidade)
            || !statusIvaValido(total.statusIva)
            || ![total.valorVendaTotal, total.totalIva, total.totalComIva, total.freteCustoRateado, total.freteCobradoNaNota,
                total.fretePercentual, total.sobraReal, total.sobraPercentual].every(numeroOuNulo)) {
            throw invalida();
        }
        totais.set(total.codUnidade, {
            ...total,
            fretePercentual: total.fretePercentual ?? (total.valorVendaTotal > 0
                ? total.freteCustoRateado / total.valorVendaTotal * 100 : 0)
        });
    }
    if (itens.size !== payload.itens.length || totais.size !== unidadesSelecionadas.size) throw invalida();
    return { itens, totais };
}

export function tributacaoDefinitiva(item) {
    return Boolean(item && !item.semTributacao && !item.icmsProvisorio && item.statusIva === 'CALCULADO'
        && Number.isFinite(item.totalIva) && Number.isFinite(item.sobraPercentual));
}

export function validarTributacaoErp(resultado, unidades) {
    const selecionados = [...resultado.itens.values()].filter(item => item.selecionado && unidades.includes(item.codUnidade));
    const pendente = selecionados.find(item => !tributacaoDefinitiva(item));
    if (pendente) {
        throw new Error(
            `Tributação pendente para o item ${pendente.codItem} da unidade ${pendente.codUnidade}. ` +
            (pendente.motivoIvaPendente || 'Aguarde um cálculo definitivo antes de enviar ao ERP.')
        );
    }
    if (unidades.some(unidade => !Number.isFinite(resultado.totais.get(unidade)?.sobraPercentual))) {
        throw new Error('O Oracle ainda não retornou a sobra definitiva de todas as unidades escolhidas.');
    }
}

export async function buscarPrecoPorSobraOracle({ inicial, sobraDesejada, minimoPromocional, simular }) {
    if (!tributacaoDefinitiva(inicial) || !(inicial.precoUnitarioNegociado > 0)) {
        throw new Error('Aguarde o cálculo definitivo do item antes de informar a sobra desejada.');
    }
    const atingiu = ponto => Math.abs(ponto.sobraPercentual - sobraDesejada) < 0.005;
    const margem = sobraDesejada / 100;
    const saldo = ponto => ponto.sobraReal - ponto.valorVendaTotal * margem;
    const venda = inicial.valorVendaTotal;
    const impostos = inicial.impostosSobreSobra;
    const divisor = 1 - impostos / venda - margem;
    // Estima o primeiro preço com os valores do Oracle. Cada candidato é confirmado pela API.
    const estimativa = inicial.precoUnitarioNegociado
        * (venda - inicial.sobraReal - impostos) / (venda * divisor);
    let atual = inicial;
    let anterior;
    for (let tentativa = 0; tentativa < 5; tentativa += 1) {
        if (atingiu(atual)) return atual.precoUnitarioNegociado;

        const precoAtual = atual.precoUnitarioNegociado;
        let candidato = divisor > 0 && Number.isFinite(estimativa) && estimativa > 0
            ? estimativa : precoAtual * 1.02 + 0.01;
        if (anterior) {
            const variacao = saldo(atual) - saldo(anterior);
            const inclinacao = variacao / (precoAtual - anterior.precoUnitarioNegociado);
            if (!(inclinacao > 0)) break;
            candidato = precoAtual - saldo(atual) / inclinacao;
        }
        let preco = Number(candidato.toFixed(4));
        if (minimoPromocional != null && preco < minimoPromocional) {
            preco = Math.ceil(minimoPromocional * 10000) / 10000;
            if (preco === precoAtual || preco === anterior?.precoUnitarioNegociado) {
                throw new Error('O preço calculado para essa sobra é menor que o preço mínimo promocional.');
            }
        }
        if (!Number.isFinite(preco) || preco <= 0 || preco === precoAtual || preco === anterior?.precoUnitarioNegociado) break;
        anterior = atual;
        atual = await simular(preco);
        if (!tributacaoDefinitiva(atual)) break;
    }
    if (tributacaoDefinitiva(atual) && atingiu(atual)) return atual.precoUnitarioNegociado;
    throw new Error('O Oracle não confirmou um preço para a sobra desejada. Confira o percentual informado.');
}
