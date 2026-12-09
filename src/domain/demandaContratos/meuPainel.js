export const tiposAtividade = {
    VISITA: '1 - Visita',
    VIDEOCONFERENCIA: '1 - Videoconferência',
    INFORMACAO: '2 - Informações relevantes',
    CONSULTORIA_TECNICA: '3 - Consultoria técnica',
    NEGOCIACAO: '4 - Negociação',
    PROPOSTA: '5 - Proposta',
    TREINAMENTO: '6 - Treinamento'
};

const desfechos = [
    ['FECHADO', 'Negociado / fechado'],
    ['PERDIDO', 'Não avançou / perdido']
];
export const andamentosPorTipo = {
    NEGOCIACAO: [['EM_ANDAMENTO', 'Em andamento'], ...desfechos],
    PROPOSTA: [['APRESENTADO', 'Apresentado'], ...desfechos]
};

export const andamentoAtual = atividade => atividade.transicoes.at(-1)?.status || andamentosPorTipo[atividade.tipo]?.[0][0] || '';

export function dataIso(data = new Date()) {
    return [data.getFullYear(), String(data.getMonth() + 1).padStart(2, '0'),
        String(data.getDate()).padStart(2, '0')].join('-');
}

export const formatarDataPainel = data => data ? data.split('-').reverse().join('/') : '—';
export const formatarHorasPainel = minutos => `${(minutos / 60).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} h`;

export function periodoPainel(preset, datas, hoje = new Date()) {
    const ate = dataIso(hoje);
    if (preset === 'custom') return datas;
    if (preset === 'tudo') return { de: '', ate: '' };
    if (preset === 'mes') return { de: `${ate.slice(0, 7)}-01`, ate };
    if (preset === 'ano') return { de: `${ate.slice(0, 4)}-01-01`, ate };
    const de = new Date(hoje);
    de.setDate(de.getDate() - (Number(preset) - 1));
    return { de: dataIso(de), ate };
}

export function resumirPainel(carteira, atividades, { de, ate }, unidade) {
    const clientes = new Map(carteira.map(cliente => [String(cliente.cod_pessoa), {
        cliente, visitas: 0, videos: 0, treinamentos: 0, minutos: 0, anotacoes: 0, ultimoRegistro: ''
    }]));
    const meses = new Map();
    const contatos = new Set();
    const tipos = {};
    const totais = { visitas: 0, videos: 0, treinamentos: 0, minutos: 0, atendidos: 0, anotacoes: 0 };
    const registros = atividades.filter(atividade => clientes.has(atividade.codigoCliente) &&
        (!unidade || atividade.unidade === unidade) &&
        (!de || atividade.data >= de) && (!ate || atividade.data <= ate));

    for (const atividade of registros) {
        const { codigoCliente, data, tipo, minutos } = atividade;
        const linha = clientes.get(codigoCliente);
        const mes = data.slice(0, 7);
        if (!meses.has(mes)) meses.set(mes, { mes, visitas: 0, treinamentos: 0, minutos: 0 });
        const mensal = meses.get(mes);
        if (linha.anotacoes === 0) totais.atendidos += 1;
        linha.anotacoes += 1;
        totais.anotacoes += 1;
        linha.ultimoRegistro = data > linha.ultimoRegistro ? data : linha.ultimoRegistro;
        tipos[tipo] = (tipos[tipo] || 0) + 1;

        if (tipo === 'VISITA' || tipo === 'VIDEOCONFERENCIA') {
            const contato = `${tipo}|${codigoCliente}|${data}`;
            if (contatos.has(contato)) continue;
            contatos.add(contato);
            const campo = tipo === 'VISITA' ? 'visitas' : 'videos';
            linha[campo] += 1;
            totais[campo] += 1;
            if (campo === 'visitas') mensal.visitas += 1;
        }
        if (tipo === 'TREINAMENTO') {
            for (const resumo of [linha, mensal, totais]) {
                resumo.treinamentos += 1;
                resumo.minutos += minutos;
            }
        }
    }
    const linhas = [...clientes.values()].filter(linha => !unidade || linha.anotacoes ||
        String(linha.cliente.cod_unidade ?? '') === unidade);
    return { linhas, totais, tipos, registros, meses: [...meses.values()].sort((a, b) => a.mes.localeCompare(b.mes)) };
}
