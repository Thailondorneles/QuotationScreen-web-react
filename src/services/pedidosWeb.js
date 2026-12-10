import { unimedApi } from '../config/apis';

export function normalizarPedido(registro) {
    return Object.fromEntries(Object.entries(registro).map(([chave, valor]) => [
        chave.includes('_') ? chave.toLowerCase().replace(/_([a-z])/g, (_, letra) => letra.toUpperCase()) : chave,
        valor
    ]));
}

export function extrairRegistros(data) {
    return (Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : data ? [data] : [])
        .map(normalizarPedido);
}

async function consultarColecao({ id, ...params }, signal) {
    const recurso = id == null ? 'EsPePedidos' : `EsPePedidos/${encodeURIComponent(id)}`;
    const { data } = await unimedApi.get(recurso, { params, signal });
    if (!Array.isArray(data?.items) || data.hasMore) throw new Error('A API retornou uma consulta de pedidos incompleta.');
    return { items: extrairRegistros(data), secoes: data.secoes };
}

export async function buscarPedidos(filtros = {}, signal) {
    return (await consultarColecao(filtros, signal)).items;
}

async function consultarPedidoPorChave(id, versao, signal, incluirDados) {
    try {
        const { items: [pedido], secoes } = await consultarColecao(
            { id, versao, ...(incluirDados && { incluirDados: 1 }) }, signal
        );
        if (!pedido) throw new Error('Cotação ou versão não encontrada.');
        if (Number(pedido.numSeqPedido) !== Number(id) || (versao != null && Number(pedido.codVersCotacao) !== Number(versao))) {
            throw new Error('A API retornou dados de outra cotação ou versão.');
        }
        return { pedido, secoes };
    } catch (error) {
        if (error.response?.status === 404) throw new Error('Cotação ou versão não encontrada.');
        throw error;
    }
}

export async function consultarPedido(id, versao, signal) {
    return (await consultarPedidoPorChave(id, versao, signal)).pedido;
}

export async function consultarPedidoCompleto(id, versao, signal) {
    const { pedido, secoes } = await consultarPedidoPorChave(id, versao, signal, true);
    const registrosPorRecurso = Object.fromEntries(Object.entries(secoes ?? {}).map(([recurso, secao]) => {
        if (!Array.isArray(secao?.items)) return [recurso, { erro: secao?.erro || 'Dados da versão indisponíveis.' }];
        const registros = extrairRegistros(secao);
        if (registros.some(registro => Number(registro.numSeqPedido) !== Number(id) || Number(registro.codVersCotacao) !== Number(pedido.codVersCotacao))) {
            return [recurso, { erro: 'A API retornou dados de outra cotação ou versão.' }];
        }
        return [recurso, { registros }];
    }));
    return { pedido, secoes: registrosPorRecurso };
}

export async function salvarNovaVersaoPedido(id, dados) {
    const { data } = await unimedApi.post(`EsPePedidos/${encodeURIComponent(id)}/versoes`, dados);
    if (Number(data?.numSeqPedido) !== Number(id) || !Number.isSafeInteger(data?.versaoAtual)) {
        throw new Error('A API não confirmou a gravação da nova versão.');
    }
    return data;
}

export async function excluirPedido(id) {
    if (!['number', 'string'].includes(typeof id) || !/^\d+$/.test(String(id)) ||
        !Number.isSafeInteger(Number(id)) || Number(id) < 1) throw new Error('Informe um sequencial de pedido válido.');
    const { data, status } = await unimedApi.delete(`EsPePedidos/${encodeURIComponent(id)}`);
    if (typeof data === 'string' && /<!doctype|<html/i.test(data)) {
        throw new Error('A API retornou uma página HTML em vez da confirmação de exclusão.');
    }
    if (status !== 200 || data?.success !== true || data?.erro) {
        throw new Error(data?.erro || data?.mensagem || 'A API não confirmou a exclusão do pedido.');
    }
    return data;
}

export async function salvarCabecalhoPedido(payload) {
    try {
        const { data } = await unimedApi.post('EsPePedidosIns', payload);
        if (data?.success === false || data?.sucesso === false || data?.erro) throw new Error(data.erro || 'Não foi possível salvar a cotação.');
        if (typeof data === 'string' && /<!doctype|<html/i.test(data)) throw new Error('A API retornou uma página HTML em vez da confirmação de gravação.');
        return data;
    } catch (error) {
        if (error.response?.status === 404) {
            const origem = error.response.data?.origem === 'ORDS' ? 'no ORDS' : 'no endereço configurado da API';
            throw new Error(`POST EsPePedidosIns não encontrado ${origem} (404). Confira a publicação do endpoint e o caminho /ords/nl/unimed/EsPePedidosIns. O sequencial foi mantido para uma nova tentativa.`);
        }
        throw new Error(`Não foi possível salvar o cabeçalho: ${error.response?.data?.erro || error.message}`);
    }
}

export async function salvarIntegracaoPedido(payload) {
    try {
        for (const campo of ['numPedidoMatriz', 'numPedidoFilial']) {
            if (payload[campo] != null && !/^\d+\/\d+$/.test(String(payload[campo]))) {
                throw new Error(`${campo} inválido: esperado número/complemento. Nenhuma atualização foi enviada.`);
            }
        }

        const { data } = await unimedApi.post('EsPePedidos/integracao', payload);
        if (data?.success === false || data?.sucesso === false || data?.erro) {
            throw new Error(data.erro || 'Atualização recusada pela API.');
        }
        if (typeof data === 'string' && /<!doctype|<html/i.test(data)) {
            throw new Error('A API retornou uma página HTML.');
        }
        return data;
    } catch (error) {

        throw new Error(`O NL já retornou os pedidos, mas não foi possível registrar a integração da cotação ${payload.numSeqPedido}. Confira os pedidos antes de repetir o envio. ${error.response?.data?.erro || error.message}`);
    }
}
