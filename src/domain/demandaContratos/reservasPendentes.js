import { prepararConsultaCompartilhada } from './consultaCliente';
import { situacaoVencimento } from './vencimentos';

const normalizar = texto => String(texto ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const numeroOuNulo = valor => valor === null || valor === undefined || valor === '' || Number.isNaN(Number(valor)) ? null : Number(valor);

const filtrosMostrar = {
    todas: () => true,
    zerada: linha => linha.reservado === 0,
    semEstoque: linha => linha.disponivel !== null && linha.disponivel < linha.falta
};

// Itens de pedidos de reserva (14) com contrato vigente em que a quantidade reservada no NL
// está abaixo da combinada no pedido (qtd_negociada da 14).
export function montarReservasPendentes(contratos = [], reservas = [], filtros = {}, hoje = new Date()) {
    const pendentes = prepararConsultaCompartilhada(contratos, reservas, hoje)
        .filter(item => item.origem === '14' && !item.vencido && numeroOuNulo(item.qtd_reservada) !== null)
        .map(item => {
            const combinado = item.reservaMensal ?? 0;
            const reservado = numeroOuNulo(item.qtd_reservada);
            const disponivel = numeroOuNulo(item.qtd_disponivel);
            const falta = combinado - reservado;
            const fim = String(item.dta_carga || '').slice(0, 10) || null;
            const dias = fim ? item.diasRestantes : null;
            return { chave: item.chave, cliente: String(item.cod_cliente), nome: item.des_pessoa || 'Cliente sem nome informado',
                representante: item.representante || 'Não informado', pedido: String(item.num_pedido),
                pedido37: item.pedido37 == null || String(item.pedido37).trim() === '' || String(item.pedido37) === '0' ? null : String(item.pedido37),
                unidade: item.unidade, fim, dias, situacao: situacaoVencimento(dias), item: String(item.cod_item),
                descricao: item.des_item || '', combinado, reservado, falta, disponivel,
                completa: disponivel === null ? null : disponivel >= falta };
        })
        .filter(linha => linha.falta > 0);
    const unidades = [...new Set(pendentes.map(linha => linha.unidade).filter(Boolean))].sort();
    const daUnidade = pendentes.filter(linha => !filtros.unidade || linha.unidade === filtros.unidade);
    const busca = normalizar(filtros.busca);
    const linhas = daUnidade
        .filter(filtrosMostrar[filtros.mostrar] || filtrosMostrar.todas)
        .filter(linha => !busca || linha.cliente.startsWith(busca) || linha.item.startsWith(busca)
            || normalizar(linha.nome).includes(busca) || normalizar(linha.descricao).includes(busca))
        .sort((a, b) => b.falta - a.falta || a.nome.localeCompare(b.nome, 'pt-BR'));
    return { unidades, linhas, total: daUnidade.length };
}
