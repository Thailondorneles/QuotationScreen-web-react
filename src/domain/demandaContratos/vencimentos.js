import { prepararConsultaCompartilhada, resumirConsulta } from './consultaCliente';
import { resumirValorContratado } from './visaoGeral';

export const DIAS_ALERTA_VENCIMENTO = 60;

export function situacaoVencimento(dias, alerta = DIAS_ALERTA_VENCIMENTO) {
    if (dias === null || dias === undefined) return { chave: 'sem-data', nome: 'Sem data final' };
    if (dias < 0) return { chave: 'vencido', nome: `Vencido há ${-dias} d` };
    if (dias <= alerta) return { chave: 'a-vencer', nome: `Vence em ${dias} d` };
    return { chave: 'vigente', nome: 'Vigente' };
}

const filtrosPeriodo = {
    alerta: pedido => pedido.situacao.chave === 'a-vencer',
    vencidos: pedido => pedido.situacao.chave === 'vencido',
    semData: pedido => pedido.situacao.chave === 'sem-data',
    todos: () => true
};

// Um pedido por linha: a reserva (14) ou o contrato (37) sem reserva, pela data final (data da carga).
export function montarVencimentos(contratos = [], reservas = [], filtros = {}, hoje = new Date()) {
    const todos = prepararConsultaCompartilhada(contratos, reservas, hoje);
    const unidades = [...new Set(todos.map(item => item.unidade).filter(Boolean))].sort();
    const grupos = new Map();
    todos.filter(item => !filtros.unidade || item.unidade === filtros.unidade).forEach(item => {
        const chave = `${item.cod_cliente}|${item.origem}|${item.num_pedido}`;
        if (!grupos.has(chave)) grupos.set(chave, []);
        grupos.get(chave).push(item);
    });
    const pedidos = [...grupos.entries()].map(([chave, itens]) => {
        const [primeiro] = itens;
        const fim = String(primeiro.dta_carga || '').slice(0, 10) || null;
        const dias = fim ? primeiro.diasRestantes : null;
        const resumo = resumirConsulta(itens, hoje);
        return { chave, itens, cliente: String(primeiro.cod_cliente), nome: itens.find(item => item.des_pessoa)?.des_pessoa || 'Cliente sem nome informado',
            representante: [...new Set(itens.map(item => item.representante).filter(Boolean))].join('; ') || 'Não informado',
            origem: primeiro.origem, pedido: String(primeiro.num_pedido), unidade: primeiro.unidade,
            pedidos37: primeiro.origem === '14' ? [...new Set(itens.map(item => item.pedido37).filter(pedido => pedido != null && String(pedido).trim() && String(pedido) !== '0').map(String))] : [],
            emissao: String(primeiro.dta_emissao || '').slice(0, 10) || null, fim, dias, situacao: situacaoVencimento(dias),
            quantidadeItens: itens.length, contratado: resumirValorContratado(itens).contratado,
            consumido: resumo.consumido, efetividade: resumo.efetividade };
    });
    const aVencer = pedidos.filter(filtrosPeriodo.alerta).length;
    const linhas = pedidos.filter(filtrosPeriodo[filtros.periodo] || filtrosPeriodo.alerta)
        .sort((a, b) => (a.dias ?? Infinity) - (b.dias ?? Infinity) || a.nome.localeCompare(b.nome, 'pt-BR'));
    return { unidades, linhas, aVencer };
}
