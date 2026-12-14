import { useEffect, useMemo, useState } from 'react';
import { carregarVisaoGeral } from '../../services/demandaContratos/contratos';
import { invalidarConsultas } from '../../services/consultaCache';
import { DIAS_ALERTA_VENCIMENTO, montarVencimentos } from '../../domain/demandaContratos/vencimentos';
import { BarraEfetividade } from './ContratosCliente';
import { TabelaOrdenavel } from './TabelaOrdenavel';
import { baixarBlob } from '../../services/proposta/propostaDownloadService';

const moeda = valor => valor == null ? '—' : Number(valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const data = valor => valor ? String(valor).slice(0, 10).split('-').reverse().join('/') : '—';
const colunas = ['Fim', 'Situação', 'Cliente', 'Representante', 'Pedidos', 'Emissão', 'Itens', 'Contratado (R$)', 'Consumido (R$)', 'Efetividade'];
const periodos = [['alerta', 'A vencer no período de alerta'], ['vencidos', 'Vencidos'], ['todos', 'Todos'], ['semData', 'Sem data final']];

function Pedidos({ linha }) {
    const unidade = linha.unidade && <span className="demanda-vencimentos-unidade">{linha.unidade}</span>;
    if (linha.origem === '37') return <><span className="demanda-vencimentos-origem">37:</span> <strong>{linha.pedido}</strong> {unidade}<small>Sem pedido de reserva</small></>;
    return <><span className="demanda-vencimentos-origem">14:</span> <strong>{linha.pedido}</strong> {unidade}
        <small>37: {linha.pedidos37.length ? linha.pedidos37.join(', ') : 'sem contrato 37'}</small></>;
}

export function AlertasVencimentos({ ativa, precarregar = false, onAbrirCliente, onContagem }) {
    const [resultado, setResultado] = useState(null);
    const [carregando, setCarregando] = useState(false);
    const [erro, setErro] = useState('');
    const [revisao, setRevisao] = useState(0);
    const [exportando, setExportando] = useState(false);
    const [filtros, setFiltros] = useState({ unidade: '', periodo: 'alerta' });
    // Com precarregar, a consulta começa assim que a tela abre, para o contador aparecer sem entrar na aba.
    const [iniciado, setIniciado] = useState(ativa || precarregar);
    useEffect(() => { if (ativa || precarregar) setIniciado(true); }, [ativa, precarregar]);
    useEffect(() => {
        if (!iniciado) return;
        let atual = true;
        setCarregando(true); setErro('');
        carregarVisaoGeral().then(dados => { if (atual) setResultado(dados); })
            .catch(() => { if (atual) { setResultado(null); setErro('Não foi possível carregar os contratos. Tente novamente.'); } })
            .finally(() => { if (atual) setCarregando(false); });
        return () => { atual = false; };
    }, [iniciado, revisao]);
    const { linhas, unidades, aVencer } = useMemo(() => montarVencimentos(resultado?.contratos || [], resultado?.reservas || [], filtros),
        [resultado, filtros]);
    const contagem = resultado ? aVencer : null;
    useEffect(() => { onContagem?.(contagem); }, [contagem, onContagem]);
    const alterar = (campo, valor) => setFiltros(atual => ({ ...atual, [campo]: valor }));
    const abrirCliente = linha => onAbrirCliente({ cod_pessoa: linha.cliente, des_pessoa: linha.nome });
    function atualizar() { invalidarConsultas('demandaContratos|'); setRevisao(valor => valor + 1); }

    async function exportar() {
        setExportando(true); setErro('');
        try {
            const { default: ExcelJS } = await import('exceljs');
            const livro = new ExcelJS.Workbook();
            const folha = livro.addWorksheet('Vencimentos');
            folha.addRow(['Fim', 'Situação', 'Cód cliente', 'Cliente', 'Representante', 'Pedido', 'Origem', 'Unidade', 'Contratos 37', 'Emissão', 'Itens', 'Contratado R$', 'Consumido R$', 'Efetividade %']);
            linhas.forEach(linha => folha.addRow([data(linha.fim), linha.situacao.nome, linha.cliente, linha.nome, linha.representante, linha.pedido,
                linha.origem, linha.unidade, linha.pedidos37.join(', '), data(linha.emissao), linha.quantidadeItens, linha.contratado, linha.consumido, linha.efetividade]));
            folha.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
            folha.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2E7D32' } };
            folha.columns.forEach((coluna, i) => { coluna.width = i === 3 ? 60 : i === 4 ? 35 : 18; });
            [12, 13].forEach(coluna => { folha.getColumn(coluna).numFmt = '"R$" #,##0.00'; });
            folha.getColumn(14).numFmt = '0.00"%"';
            folha.views = [{ state: 'frozen', ySplit: 1 }];
            folha.autoFilter = { from: 'A1', to: 'N1' };
            baixarBlob(new Blob([await livro.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'Vencimento_contratos.xlsx');
        } catch { setErro('Não foi possível exportar os vencimentos. Tente novamente.'); }
        finally { setExportando(false); }
    }

    return <section className="pedido-card demanda-visao-geral demanda-vencimentos">
        <h2 className="pedido-title">Vencimento dos contratos</h2>
        <p className="demanda-orientacao">Pedidos de reserva pela data final (data da carga), com a efetividade de cada um para apoiar a renovação. Período de alerta: {DIAS_ALERTA_VENCIMENTO} dias.</p>
        <div className="demanda-consulta-filtros">
            <label>Unidade<select value={filtros.unidade} onChange={evento => alterar('unidade', evento.target.value)}><option value="">Todas as unidades</option>{unidades.map(unidade => <option key={unidade}>{unidade}</option>)}</select></label>
            <label>Período<select value={filtros.periodo} onChange={evento => alterar('periodo', evento.target.value)}>{periodos.map(([valor, nome]) => <option key={valor} value={valor}>{nome}</option>)}</select></label>
            <button type="button" className="btn-recalcular-itens" disabled={carregando} onClick={atualizar}>Atualizar</button>
            <button type="button" className="btn-recalcular-itens" disabled={carregando || exportando || !linhas.length} onClick={exportar}>{exportando ? 'Exportando...' : 'Exportar Excel'}</button>
        </div>
        {carregando && <p role="status">Carregando contratos dos clientes...</p>}
        {erro && <p className="demanda-erro" role="alert">{erro}</p>}
        {resultado?.erros.map(aviso => <p className="demanda-erro" role="alert" key={aviso}>{aviso}</p>)}
        {!carregando && resultado && <>
            <div className="demanda-tabela-scroll demanda-geral-rolagem" tabIndex={0} aria-label="Vencimento dos contratos com rolagem vertical">
                <TabelaOrdenavel key={filtros.periodo} className="demanda-tabela demanda-geral-tabela demanda-vencimentos-tabela"
                    ordemInicial={{ coluna: 'Fim', direcao: filtros.periodo === 'vencidos' ? 'desc' : 'asc' }}>
                    <colgroup>{[8, 9, 22, 15, 10, 8, 5, 8, 7, 8].map((largura, i) => <col key={i} style={{ width: `${largura}%` }} />)}</colgroup>
                    <thead><tr>{colunas.map(coluna => <th key={coluna}>{coluna}</th>)}</tr></thead>
                    <tbody>{linhas.map(linha => <tr key={linha.chave} onClick={() => abrirCliente(linha)}>
                        <td data-ordem={linha.fim || ''}>{data(linha.fim)}</td>
                        <td data-ordem={linha.dias ?? ''}><span className={`demanda-vencimentos-situacao demanda-vencimentos-${linha.situacao.chave}`}>{linha.situacao.nome}</span></td>
                        <td data-ordem={linha.nome}><button type="button" className="demanda-geral-cliente">{linha.cliente} {linha.nome}</button></td>
                        <td>{linha.representante}</td>
                        <td data-ordem={Number(linha.pedido)}><Pedidos linha={linha} /></td>
                        <td data-ordem={linha.emissao || ''}>{data(linha.emissao)}</td>
                        <td>{linha.quantidadeItens}</td>
                        <td data-ordem={linha.contratado ?? ''}>{moeda(linha.contratado)}</td>
                        <td data-ordem={linha.consumido}>{moeda(linha.consumido)}</td>
                        <td data-ordem={linha.efetividade ?? ''}><BarraEfetividade itens={linha.itens} valor={linha.efetividade} /></td>
                    </tr>)}</tbody>
                </TabelaOrdenavel>
            </div>
            {!linhas.length && <p role="status">Nenhum pedido encontrado para o período e a unidade selecionados.</p>}
            <p className="demanda-orientacao">Contratado = quantidade mensal × meses de vigência × preço. Consumido = quantidade total consumida × preço. Clique em um pedido para abrir a consulta do cliente.</p>
        </>}
    </section>;
}
