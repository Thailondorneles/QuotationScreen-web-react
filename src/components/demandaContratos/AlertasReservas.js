import { useEffect, useMemo, useState } from 'react';
import { carregarVisaoGeral } from '../../services/demandaContratos/contratos';
import { invalidarConsultas } from '../../services/consultaCache';
import { montarReservasPendentes } from '../../domain/demandaContratos/reservasPendentes';
import { TabelaOrdenavel } from './TabelaOrdenavel';
import { baixarBlob } from '../../services/proposta/propostaDownloadService';

const numero = valor => valor == null ? '—' : Number(valor).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const data = valor => valor ? String(valor).slice(0, 10).split('-').reverse().join('/') : '—';
const colunas = ['Cliente', 'Representante', 'Pedido 14', 'Vigência', 'Cód', 'Item', 'Combinado', 'Reservado', 'Falta reservar', 'Estoque livre'];
const opcoesMostrar = [['todas', 'Toda reserva abaixo do combinado'], ['zerada', 'Só reserva zerada'], ['semEstoque', 'Só itens sem estoque para completar']];

export function AlertasReservas({ ativa, precarregar = false, onAbrirCliente, onContagem }) {
    const [resultado, setResultado] = useState(null);
    const [carregando, setCarregando] = useState(false);
    const [erro, setErro] = useState('');
    const [revisao, setRevisao] = useState(0);
    const [exportando, setExportando] = useState(false);
    const [filtros, setFiltros] = useState({ unidade: '', mostrar: 'todas', busca: '' });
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
    const { linhas, unidades } = useMemo(() => montarReservasPendentes(resultado?.contratos || [], resultado?.reservas || [], filtros),
        [resultado, filtros]);
    // O contador considera todas as reservas pendentes, sem os filtros da tela.
    const { total } = useMemo(() => montarReservasPendentes(resultado?.contratos || [], resultado?.reservas || []), [resultado]);
    const contagem = resultado ? total : null;
    useEffect(() => { onContagem?.(contagem); }, [contagem, onContagem]);
    const alterar = (campo, valor) => setFiltros(atual => ({ ...atual, [campo]: valor }));
    const abrirCliente = linha => onAbrirCliente({ cod_pessoa: linha.cliente, des_pessoa: linha.nome });
    function atualizar() { invalidarConsultas('demandaContratos|'); setRevisao(valor => valor + 1); }

    async function exportar() {
        setExportando(true); setErro('');
        try {
            const { default: ExcelJS } = await import('exceljs');
            const livro = new ExcelJS.Workbook();
            const folha = livro.addWorksheet('Reservas pendentes');
            folha.addRow(['Cód cliente', 'Cliente', 'Representante', 'Pedido 14', 'Unidade', 'Contrato 37', 'Fim da vigência', 'Situação', 'Cód item', 'Item',
                'Combinado', 'Reservado', 'Falta reservar', 'Estoque livre']);
            linhas.forEach(linha => folha.addRow([linha.cliente, linha.nome, linha.representante, linha.pedido, linha.unidade, linha.pedido37 || '',
                data(linha.fim), linha.situacao.nome, linha.item, linha.descricao, linha.combinado, linha.reservado, linha.falta, linha.disponivel ?? '']));
            folha.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
            folha.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2E7D32' } };
            folha.columns.forEach((coluna, i) => { coluna.width = i === 1 || i === 9 ? 50 : i === 2 ? 35 : 16; });
            folha.views = [{ state: 'frozen', ySplit: 1 }];
            folha.autoFilter = { from: 'A1', to: 'N1' };
            baixarBlob(new Blob([await livro.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'Reservas_pendentes.xlsx');
        } catch { setErro('Não foi possível exportar as reservas pendentes. Tente novamente.'); }
        finally { setExportando(false); }
    }

    return <section className="pedido-card demanda-visao-geral demanda-reservas">
        <h2 className="pedido-title">Reservas pendentes nos contratos</h2>
        <p className="demanda-orientacao">Itens de contratos vigentes em que a quantidade reservada no NL está abaixo da quantidade combinada no pedido de reserva (14).</p>
        <div className="demanda-consulta-filtros">
            <label>Cliente ou item<input value={filtros.busca} placeholder="Código, nome ou descrição" onChange={evento => alterar('busca', evento.target.value)} /></label>
            <label>Unidade<select value={filtros.unidade} onChange={evento => alterar('unidade', evento.target.value)}><option value="">Todas as unidades</option>{unidades.map(unidade => <option key={unidade}>{unidade}</option>)}</select></label>
            <label>Mostrar<select value={filtros.mostrar} onChange={evento => alterar('mostrar', evento.target.value)}>{opcoesMostrar.map(([valor, nome]) => <option key={valor} value={valor}>{nome}</option>)}</select></label>
            <button type="button" className="btn-recalcular-itens" disabled={carregando} onClick={atualizar}>Atualizar</button>
            <button type="button" className="btn-recalcular-itens" disabled={carregando || exportando || !linhas.length} onClick={exportar}>{exportando ? 'Exportando...' : 'Exportar Excel'}</button>
        </div>
        {carregando && <p role="status">Carregando contratos e reservas...</p>}
        {erro && <p className="demanda-erro" role="alert">{erro}</p>}
        {resultado?.erros.map(aviso => <p className="demanda-erro" role="alert" key={aviso}>{aviso}</p>)}
        {!carregando && resultado && <>
            <div className="demanda-tabela-scroll demanda-geral-rolagem" tabIndex={0} aria-label="Reservas pendentes com rolagem vertical">
                <TabelaOrdenavel className="demanda-tabela demanda-geral-tabela demanda-vencimentos-tabela demanda-reservas-tabela"
                    ordemInicial={{ coluna: 'Falta reservar', direcao: 'desc' }}>
                    <colgroup>{[18, 12, 9, 9, 5, 19, 7, 7, 7, 7].map((largura, i) => <col key={i} style={{ width: `${largura}%` }} />)}</colgroup>
                    <thead><tr>{colunas.map(coluna => <th key={coluna}>{coluna}</th>)}</tr></thead>
                    <tbody>{linhas.map(linha => <tr key={linha.chave} onClick={() => abrirCliente(linha)}>
                        <td data-ordem={linha.nome}><button type="button" className="demanda-geral-cliente">{linha.cliente} {linha.nome}</button></td>
                        <td>{linha.representante}</td>
                        <td data-ordem={Number(linha.pedido)}><strong>{linha.pedido}</strong>
                            {linha.unidade && <span className="demanda-vencimentos-unidade">{linha.unidade}</span>}
                            <small>37: {linha.pedido37 || 'sem contrato 37'}</small></td>
                        <td data-ordem={linha.fim || ''}>{data(linha.fim)}<small><span className={`demanda-vencimentos-situacao demanda-vencimentos-${linha.situacao.chave}`}>{linha.situacao.nome}</span></small></td>
                        <td data-ordem={Number(linha.item)}>{linha.item}</td>
                        <td>{linha.descricao}</td>
                        <td data-ordem={linha.combinado}>{numero(linha.combinado)}</td>
                        <td data-ordem={linha.reservado}>{linha.reservado === 0 ? <strong className="demanda-reservas-zero">0</strong> : numero(linha.reservado)}</td>
                        <td data-ordem={linha.falta}><strong className="demanda-reservas-falta">{numero(linha.falta)}</strong></td>
                        <td data-ordem={linha.disponivel ?? ''}>{numero(linha.disponivel)}
                            {linha.completa !== null && <small className={linha.completa ? 'demanda-reservas-completa' : 'demanda-reservas-nao-completa'}>
                                {linha.completa ? 'dá para reservar' : 'não completa'}</small>}</td>
                    </tr>)}</tbody>
                </TabelaOrdenavel>
            </div>
            {!linhas.length && <p role="status">Nenhuma reserva pendente para os filtros selecionados.</p>}
            <p className="demanda-orientacao">Falta reservar = combinado no pedido 14 − reservado no NL. Estoque livre = estoque do item na unidade, já descontadas as reservas de todos os clientes. Clique em uma linha para abrir a consulta do cliente.</p>
        </>}
    </section>;
}
