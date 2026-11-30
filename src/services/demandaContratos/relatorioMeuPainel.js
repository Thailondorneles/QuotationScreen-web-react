import { baixarBlob } from '../proposta/propostaDownloadService';
import { andamentosPorTipo, formatarDataPainel, tiposAtividade } from '../../domain/demandaContratos/meuPainel';

export async function exportarRelatorioMeuPainel({ linhas, totais, meses, registros }, { de, ate }, unidade) {
    const { default: ExcelJS } = await import('exceljs');
    const livro = new ExcelJS.Workbook();

    function adicionarFolha(nome, cabecalho, valores) {
        const folha = livro.addWorksheet(nome);
        folha.addRow(cabecalho);
        folha.addRows(valores);
        folha.getRow(1).font = { bold: true };
        folha.views = [{ state: 'frozen', ySplit: 1 }];
        folha.columns.forEach((coluna, indice) => { coluna.width = Math.max(18, cabecalho[indice].length + 4); });
        folha.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cabecalho.length } };
        return folha;
    }

    adicionarFolha('Resumo', ['De', 'Até', 'Unidade', 'Visitas', 'Videoconferências', 'Treinamentos', 'Horas de treinamento', 'Clientes atendidos', 'Anotações'],
        [[formatarDataPainel(de), formatarDataPainel(ate), unidade || 'Todas', totais.visitas, totais.videos, totais.treinamentos,
            totais.minutos / 60, totais.atendidos, totais.anotacoes]]);
    const porCliente = adicionarFolha('Por cliente', ['Código', 'Cliente', 'Cidade / UF', 'Visitas', 'Videoconferências', 'Treinamentos', 'Horas de treinamento', 'Anotações', 'Último registro'],
        linhas.map(({ cliente, visitas, videos, treinamentos, minutos, anotacoes, ultimoRegistro }) =>
            [cliente.cod_pessoa, cliente.des_pessoa, [cliente.des_cidade, cliente.cod_uf].filter(Boolean).join(' / '),
                visitas, videos, treinamentos, minutos / 60, anotacoes, formatarDataPainel(ultimoRegistro)]));
    porCliente.getColumn(2).width = 55;
    adicionarFolha('Por mês', ['Mês', 'Visitas', 'Treinamentos', 'Horas de treinamento'],
        meses.map(({ mes, visitas, treinamentos, minutos }) => [mes, visitas, treinamentos, minutos / 60]));

    const nomes = new Map(linhas.map(({ cliente }) => [String(cliente.cod_pessoa), cliente.des_pessoa]));
    const anotacoes = adicionarFolha('Anotações', ['Data', 'Código', 'Cliente', 'Unidade', 'Marcas', 'Situação', 'Andamento', 'Horas de treinamento', 'Anotação'],
        registros.map(({ data, codigoCliente, unidade, marcas, tipo, transicoes, minutos, texto }) => [
            formatarDataPainel(data), codigoCliente, nomes.get(codigoCliente), unidade, marcas.join(', '), tiposAtividade[tipo],
            andamentosPorTipo[tipo]?.find(([status]) => status === transicoes.at(-1)?.status)?.[1] || '',
            tipo === 'TREINAMENTO' ? minutos / 60 : '', texto
        ]));
    anotacoes.getColumn(3).width = 55;
    anotacoes.getColumn(9).width = 70;
    const buffer = await livro.xlsx.writeBuffer();
    baixarBlob(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'Meu_painel.xlsx');
}
