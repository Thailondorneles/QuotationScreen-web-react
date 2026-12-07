import { unimedApi } from '../../config/apis';
import { consultarComCache } from '../consultaCache';

export function carregarAtividadesDaCarteira(representante) {
    return consultarComCache(`demanda|atividades|${representante ?? ''}`, listarAtividades, 0);
}

async function listarAtividades() {
    const atividades = [];
    let offset = 0;
    let mais;
    do {
        const { data } = await unimedApi.get('atividades', {
            params: { offset, limit: 500 }
        });
        if (!Array.isArray(data?.items) ||
            (data.hasMore === true && (!Number.isSafeInteger(data.proximoOffset) || data.proximoOffset <= offset))) {
            throw new Error('Resposta inválida na consulta de atividades.');
        }
        atividades.push(...data.items);
        mais = data.hasMore === true;
        offset = data.proximoOffset;
    } while (mais);

    return atividades.map(item => {
        const marcas = typeof item.marcas_json === 'string' ? JSON.parse(item.marcas_json) : item.marcas_json;
        const data = item.dta_atividade.slice(0, 10);
        return {
            id: Number(item.seq_atividade),
            codigoCliente: String(item.cod_cliente),
            data,
            unidade: String(item.cod_unidade ?? ''),
            tipo: item.tip_atividade,
            texto: item.txt_anotacao ?? '',
            marcas: Array.isArray(marcas) ? marcas.filter(marca => typeof marca === 'string') : [],
            minutos: Number(item.duracao_minutos ?? 0),
            transicoes: item.sta_andamento ? [{ status: item.sta_andamento, data: item.dta_andamento?.slice(0, 10) }] : []
        };
    });
}

export async function salvarAtividade(codigoCliente, atividade, id) {
    const dados = {
        dta_atividade: atividade.data,
        cod_unidade: atividade.unidade ? Number(atividade.unidade) : undefined,
        txt_anotacao: atividade.texto || undefined,
        marcas_json: atividade.marcas,
        duracao_minutos: atividade.tipo === 'TREINAMENTO' ? atividade.minutos : undefined
    };
    const config = { params: { cod_cliente: codigoCliente } };
    if (id !== undefined) {
        if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Identificador da atividade inválido.');
        const { data } = await unimedApi.put('atividades', { ...dados, seq_atividade: id }, config);
        if (Number(data?.seq_atividade) !== id) throw new Error('O ORDS não confirmou a edição da atividade selecionada.');
        return id;
    }
    const andamento = atividade.transicoes[0]?.status;
    const criacao = { ...dados, tip_atividade: atividade.tipo };
    // Uma proposta criada sem andamento é apresentada também no ORDS anterior à migração.
    if (andamento && !(atividade.tipo === 'PROPOSTA' && andamento === 'APRESENTADO')) {
        criacao.sta_andamento = andamento;
    }
    const { data } = await unimedApi.post('atividades', criacao, config);
    const criado = Number(data?.seq_atividade);
    if (!Number.isSafeInteger(criado) || criado <= 0) throw new Error('O ORDS não retornou o ID da atividade.');
    return criado;
}

export async function excluirAtividade(codigoCliente, id) {
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Identificador da atividade inválido.');
    await unimedApi.delete('atividades', {
        params: { cod_cliente: codigoCliente, seq_atividade: id },
        headers: { 'Content-Type': null }
    });
}

export async function alterarAndamentoAtividade(codigoCliente, id, anterior, status) {
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Identificador da atividade inválido.');
    const { data } = await unimedApi.put('atividades', {
        seq_atividade: id,
        sta_andamento_anterior: anterior,
        sta_andamento: status
    }, { params: { cod_cliente: codigoCliente } });
    const dataAndamento = data?.dta_andamento;
    if (Number(data?.seq_atividade) !== id || data?.sta_andamento !== status || !/^\d{4}-\d{2}-\d{2}$/.test(dataAndamento)) {
        throw new Error('O ORDS não confirmou o andamento da atividade.');
    }
    return { status, data: dataAndamento };
}
