import { unimedApi } from '../../config/apis';
import { prepararPropostasAguardando } from '../../domain/demandaContratos/negociacoes';

export async function carregarPropostasAguardando() {
    const registros = [];
    let relatorio;
    let params;
    do {
        const { data } = await unimedApi.get('carteira/propostasAguardandoCliente', { params });
        if (!Array.isArray(data?.items) || (data.hasMore === true && !data.items.length)) {
            throw new Error('Resposta inválida na consulta de propostas aguardando o cliente.');
        }
        registros.push(...data.items);
        relatorio ??= data.relatorio;
        params = data.hasMore === true ? { offset: registros.length, limit: data.limit || undefined } : undefined;
    } while (params);

    const propostas = prepararPropostasAguardando(registros);
    const unidades = [...new Set(propostas.map(proposta => proposta.unidade).filter(Boolean))].sort((a, b) => Number(a) - Number(b));
    return { propostas, unidades, relatorio };
}
