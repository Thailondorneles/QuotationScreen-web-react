import { formatarDataPainel } from '../../domain/demandaContratos/meuPainel';
import { rotuloSituacao } from '../../domain/demandaContratos/negociacoes';
import { baixarBlob } from '../proposta/propostaDownloadService';

export const colunasClientes = ['Código', 'Cliente', 'Representante', 'Consultor', 'Contratos fechados',
    'Anotações', 'Última anotação', 'Horas de treinamento', 'Marcas tratadas'];
export const colunasAnotacoes = ['Data', 'Código', 'Cliente', 'Marca(s)', 'Situação', 'Horas de treinamento', 'Anotação', 'Registrado por'];

export async function exportarInformacoesNegociacoes({ modo, linhas, anotacoes }) {
    const { default: ExcelJS } = await import('exceljs');
    const livro = new ExcelJS.Workbook();
    const porCliente = modo === 'clientes';
    const colunas = porCliente ? colunasClientes : colunasAnotacoes;
    const folha = livro.addWorksheet(porCliente ? 'Clientes' : 'Anotações');
    folha.columns = colunas.map(header => ({ header, width: header === 'Cliente' || header === 'Anotação' ? 55 : Math.max(18, header.length + 4) }));
    folha.getRow(1).font = { bold: true };
    folha.views = [{ state: 'frozen', ySplit: 1 }];
    folha.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: colunas.length } };

    if (porCliente) {
        folha.addRows(linhas.map(linha => [linha.cliente.cod_pessoa, linha.cliente.des_pessoa, linha.representante, linha.consultor,
            linha.contratos.length, linha.anotacoes, linha.ultima ? formatarDataPainel(linha.ultima.data) : '', linha.minutos / 60, linha.marcas.join(', ')]));
    } else {
        folha.addRows(anotacoes.map(atividade => [formatarDataPainel(atividade.data), atividade.codigoCliente, atividade.cliente.des_pessoa,
            atividade.marcas.join(', '), rotuloSituacao(atividade), atividade.tipo === 'TREINAMENTO' ? atividade.minutos / 60 : '',
            atividade.texto, atividade.autor]));
    }
    const buffer = await livro.xlsx.writeBuffer();
    baixarBlob(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'Informacoes_negociacoes.xlsx');
}
