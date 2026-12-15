import { prepararConsultaCompartilhada, resumirConsulta } from './consultaCliente';

const MESES = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
const normalizar = valor => String(valor ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const indiceMes = chave => /^\d{4}-\d{2}/.test(chave || '') ? Number(chave.slice(0, 4)) * 12 + Number(chave.slice(5, 7)) - 1 : null;
const chaveMes = indice => `${Math.floor(indice / 12)}-${String(indice % 12 + 1).padStart(2, '0')}`;

export const rotuloMes = chave => chave ? `${MESES[Number(chave.slice(5, 7)) - 1]}/${chave.slice(2, 4)}` : null;

// Item parado: vigente, com pelo menos N meses de vigência e sem consumo nos últimos N meses fechados.
export function itensParados(itens, meses, hoje = new Date()) {
    const referencia = hoje.getFullYear() * 12 + hoje.getMonth() - 1;
    return itens.flatMap(item => {
        const inicio = indiceMes(String(item.dta_emissao || ''));
        if (item.vencido || inicio === null || referencia - inicio + 1 < meses) return [];
        const consumos = item.consumos || {};
        for (let mes = referencia - meses + 1; mes <= referencia; mes += 1) {
            if ((consumos[chaveMes(mes)] || 0) > 0) return [];
        }
        let semConsumo = 0;
        for (let mes = referencia; mes >= inicio && !((consumos[chaveMes(mes)] || 0) > 0); mes -= 1) semConsumo += 1;
        const ultimoConsumo = Object.keys(consumos).filter(chave => consumos[chave] > 0).sort().pop() || null;
        const base = item.quantidadeContratada ?? item.reservaMensal ?? 0;
        return [{ item, semConsumo, ultimoConsumo, valorMensal: base * (Number(item.vlr_uni_bruto) || 0) }];
    }).sort((a, b) => b.semConsumo - a.semConsumo);
}

// Considera feita a visita registrada desde o início do período sem consumo analisado.
export function ultimaVisita(atividades, codigo, meses, hoje = new Date()) {
    const inicio = `${chaveMes(hoje.getFullYear() * 12 + hoje.getMonth() - meses)}-01`;
    return atividades.filter(atividade => atividade.codigoCliente === codigo && atividade.tipo === 'VISITA' && atividade.data >= inicio)
        .map(atividade => atividade.data).sort().pop() || null;
}

export function montarVisitas(contratos = [], reservas = [], atividades = [], filtros = {}, hoje = new Date()) {
    const meses = Number(filtros.meses) || 3;
    const todos = prepararConsultaCompartilhada(contratos, reservas, hoje);
    const unidades = [...new Set(todos.map(item => item.unidade).filter(Boolean))].sort();
    // Agrupa as visitas por cliente uma vez, em vez de percorrer todas as atividades para cada cliente.
    const visitasPorCliente = new Map();
    atividades.forEach(atividade => {
        if (atividade.tipo !== 'VISITA') return;
        if (!visitasPorCliente.has(atividade.codigoCliente)) visitasPorCliente.set(atividade.codigoCliente, []);
        visitasPorCliente.get(atividade.codigoCliente).push(atividade);
    });
    const porCliente = new Map();
    todos.filter(item => !item.vencido && (!filtros.unidade || item.unidade === filtros.unidade)).forEach(item => {
        const chave = String(item.cod_cliente);
        if (!porCliente.has(chave)) porCliente.set(chave, []);
        porCliente.get(chave).push(item);
    });
    const clientes = [...porCliente.entries()].map(([codigo, itens]) => {
        const parados = itensParados(itens, meses, hoje);
        return { ...resumirConsulta(itens, hoje), codigo, itens, quantidadeItens: itens.length, parados,
            nome: itens.find(item => item.des_pessoa)?.des_pessoa || 'Cliente sem nome informado',
            representante: [...new Set(itens.map(item => item.representante).filter(Boolean))].join('; ') || 'Não informado',
            valorParado: parados.reduce((soma, parado) => soma + parado.valorMensal, 0),
            maiorSemConsumo: parados.reduce((maior, parado) => Math.max(maior, parado.semConsumo), 0),
            visita: parados.length ? ultimaVisita(visitasPorCliente.get(codigo) || [], codigo, meses, hoje) : null };
    }).sort((a, b) => b.parados.length - a.parados.length || a.nome.localeCompare(b.nome, 'pt-BR'));
    const comAviso = clientes.filter(cliente => cliente.parados.length);
    const busca = normalizar(filtros.busca).trim();
    const linhas = (filtros.mostrar === 'todos' ? clientes : comAviso)
        .filter(cliente => !busca || cliente.codigo.startsWith(busca) || normalizar(cliente.nome).includes(busca));
    const vigentes = clientes.flatMap(cliente => cliente.itens);
    return { unidades, linhas, meses, itens: vigentes, resumo: { ...resumirConsulta(vigentes, hoje), clientes: clientes.length,
        comAviso: comAviso.length, parados: comAviso.reduce((soma, cliente) => soma + cliente.parados.length, 0) } };
}
