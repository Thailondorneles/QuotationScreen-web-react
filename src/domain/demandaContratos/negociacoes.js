import { andamentoAtual, andamentosPorTipo, dataIso, periodoPainel, tiposAtividade } from './meuPainel';

const normalizar = valor => String(valor ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const porData = (a, b) => (b?.data ?? '').localeCompare(a?.data ?? '') || (b?.id ?? 0) - (a?.id ?? 0);

export function diasDesde(data, hoje = new Date()) {
    const dias = (Date.parse(dataIso(hoje)) - Date.parse(data)) / 86400000;
    return Number.isFinite(dias) ? Math.max(0, dias) : null;
}

export function prepararPropostasAguardando(registros) {
    return registros.map(registro => {
        const cliente = String(registro.cod_cliente ?? '').trim();
        const pedido = String(registro.num_proposta ?? '').trim();
        const unidade = String(registro.cod_unidade ?? '').trim();
        const valorMensal = Number(registro.vlr_mensal ?? NaN);
        const dias = Number(registro.dias_aguardando ?? NaN);
        if (!cliente || !pedido || !Array.isArray(registro.itens) || !Number.isFinite(valorMensal)) {
            throw new Error('Proposta inválida na consulta de propostas aguardando o cliente.');
        }
        return {
            chave: JSON.stringify([cliente, unidade, pedido]), cliente, pedido, unidade,
            nome: registro.des_cliente, representante: registro.des_representante, consultor: registro.des_consultor,
            emissao: registro.dta_emissao?.slice(0, 10), qtdItens: registro.qtd_itens ?? registro.itens.length,
            diasAguardando: Number.isInteger(dias) && dias >= 0 ? dias : null,
            valorMensal,
            itens: registro.itens.map(item => ({
                codigo: item.cod_item, descricao: item.des_item, quantidade: item.qtd_negociada,
                preco: item.vlr_uni_bruto, valorTotal: item.vlr_total
            }))
        };
    }).sort((a, b) => (a.emissao || '9999').localeCompare(b.emissao || '9999') ||
        a.pedido.localeCompare(b.pedido, 'pt-BR', { numeric: true }));
}

export function filtrarPropostasAguardando(propostas, unidade, busca) {
    const termo = normalizar(busca);
    const visiveis = propostas.filter(proposta => (!unidade || proposta.unidade === unidade) &&
        (proposta.cliente.startsWith(termo) || normalizar(proposta.nome).includes(termo)));
    return {
        visiveis,
        clientes: new Set(visiveis.map(proposta => proposta.cliente)).size,
        valorMensal: visiveis.reduce((total, proposta) => total + proposta.valorMensal, 0)
    };
}

export function montarFunil(carteira, atividades, unidade, periodo, hoje = new Date()) {
    const clientes = new Map(carteira.map(cliente => [String(cliente.cod_pessoa), cliente]));
    const unidades = new Set(carteira.map(cliente => String(cliente.cod_unidade ?? '')).filter(Boolean));
    const etapas = Object.entries(andamentosPorTipo).map(([tipo, andamentos]) => ({
        tipo,
        situacoes: andamentos.map(([status, rotulo], indice) => ({ status, rotulo, aberto: indice === 0, registros: [] }))
    }));
    const etapasPorTipo = new Map(etapas.map(etapa => [etapa.tipo, etapa.situacoes]));
    const { de, ate } = periodoPainel(periodo, {}, hoje);

    for (const atividade of atividades) {
        const cliente = clientes.get(atividade.codigoCliente);
        const situacoes = etapasPorTipo.get(atividade.tipo);
        if (!cliente || !situacoes) continue;
        if (atividade.unidade) unidades.add(atividade.unidade);
        if (unidade && atividade.unidade !== unidade) continue;

        const transicao = atividade.transicoes.at(-1);
        const status = andamentoAtual(atividade);
        const situacao = situacoes.find(item => item.status === status);
        const dataSituacao = transicao?.data || atividade.data;
        if (!situacao || (!situacao.aberto && de && (!dataSituacao || dataSituacao < de || dataSituacao > ate))) continue;
        situacao.registros.push({ ...atividade, cliente, status, dataSituacao, dias: diasDesde(dataSituacao, hoje) });
    }

    return { etapas, unidades: [...unidades].sort((a, b) => Number(a) - Number(b)) };
}

export function agruparContratosFechados(itens) {
    const clientes = new Map();
    for (const item of itens) {
        if (item.cod_situacao != null && Number(item.cod_situacao) !== 37) continue;
        const cliente = String(item.cod_cliente ?? '').trim();
        const pedido = String(item.num_pedido ?? '').trim();
        if (!cliente || !pedido) continue;
        if (!clientes.has(cliente)) clientes.set(cliente, new Map());
        const contratos = clientes.get(cliente);
        if (!contratos.has(pedido)) contratos.set(pedido, {
            pedido, unidades: new Set(), representante: '', consultor: '', inicio: '', fim: ''
        });
        const contrato = contratos.get(pedido);
        const unidade = String(item.cod_unidade ?? '').trim();
        if (unidade) contrato.unidades.add(unidade);
        contrato.inicio ||= String(item.dta_emissao ?? '').slice(0, 10);
        contrato.fim ||= String(item.dta_carga ?? '').slice(0, 10);
        contrato.representante ||= item.representante;
        contrato.consultor ||= item.des_consultor;
    }
    return new Map([...clientes].map(([codigo, contratos]) => [codigo, [...contratos.values()]
        .sort((a, b) => b.inicio.localeCompare(a.inicio) || a.pedido.localeCompare(b.pedido, 'pt-BR', { numeric: true }))]));
}

export function rotuloSituacao(atividade) {
    const status = andamentoAtual(atividade);
    const andamento = andamentosPorTipo[atividade.tipo]?.find(([codigo]) => codigo === status)?.[1];
    return [tiposAtividade[atividade.tipo] || atividade.tipo, andamento].filter(Boolean).join(' · ');
}

export function indexarInformacoes(carteira, atividades, contratosFechados, representanteSessao) {
    const clientes = new Map();
    const unidades = new Set();
    const marcas = new Set();
    for (const cliente of carteira) {
        const codigo = String(cliente.cod_pessoa);
        if (!clientes.has(codigo)) {
            const contratos = contratosFechados?.get(codigo) || [];
            clientes.set(codigo, {
                cliente,
                representante: cliente.des_representante || contratos.find(contrato => contrato.representante)?.representante || representanteSessao,
                consultor: cliente.des_consultor || contratos.find(contrato => contrato.consultor)?.consultor, autor: representanteSessao,
                unidades: new Set(contratos.flatMap(contrato => [...contrato.unidades])), contratos, atividades: []
            });
        }
        const unidade = String(cliente.cod_unidade ?? '').trim();
        if (unidade) clientes.get(codigo).unidades.add(unidade);
    }
    for (const atividade of atividades) {
        const linha = clientes.get(atividade.codigoCliente);
        if (!linha) continue;
        linha.atividades.push(atividade);
        if (atividade.unidade) linha.unidades.add(atividade.unidade);
        atividade.marcas.forEach(marca => marcas.add(marca));
    }
    for (const linha of clientes.values()) {
        linha.unidades.forEach(unidade => unidades.add(unidade));
        linha.atividades.sort(porData);
    }
    return { clientes, unidades: [...unidades].sort((a, b) => Number(a) - Number(b)),
        marcas: [...marcas].sort((a, b) => a.localeCompare(b, 'pt-BR')) };
}

export function filtrarInformacoes(clientes, { unidade, busca, marca, situacao }) {
    const termo = normalizar(busca);
    const [tipo, andamento] = situacao.split('|');
    const linhas = [];
    const anotacoes = [];

    for (const [codigo, linha] of clientes) {
        if (unidade && !linha.unidades.has(unidade)) continue;
        const clienteEncontrado = !termo || codigo.startsWith(termo) || normalizar(linha.cliente.des_pessoa).includes(termo);
        const historico = unidade ? linha.atividades.filter(atividade => atividade.unidade === unidade) : linha.atividades;
        const notas = historico.filter(atividade => (!marca || atividade.marcas.includes(marca)) &&
            (!tipo || atividade.tipo === tipo) && (!andamento || andamentoAtual(atividade) === andamento) &&
            (clienteEncontrado || normalizar(atividade.texto).includes(termo)));
        if ((!clienteEncontrado || marca || tipo) && !notas.length) continue;

        linhas.push({ ...linha, anotacoes: historico.length, ultima: historico[0],
            contratos: unidade ? linha.contratos.filter(contrato => contrato.unidades.has(unidade)) : linha.contratos,
            minutos: historico.reduce((total, atividade) => total + (atividade.tipo === 'TREINAMENTO' ? atividade.minutos : 0), 0),
            marcas: [...new Set(historico.flatMap(atividade => atividade.marcas))] });
        notas.forEach(atividade => anotacoes.push({ ...atividade, cliente: linha.cliente, autor: linha.autor }));
    }

    return { linhas: linhas.sort((a, b) => porData(a.ultima, b.ultima) ||
        a.cliente.des_pessoa.localeCompare(b.cliente.des_pessoa, 'pt-BR')), anotacoes: anotacoes.sort(porData) };
}
