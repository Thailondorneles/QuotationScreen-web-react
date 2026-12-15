import { Fragment, useEffect, useMemo, useState } from 'react';
import { carregarVisaoGeral } from '../../services/demandaContratos/contratos';
import { invalidarConsultas } from '../../services/consultaCache';
import { montarVisitas, rotuloMes } from '../../domain/demandaContratos/visitas';
import { BarraEfetividade } from './ContratosCliente';
import { TabelaOrdenavel } from './TabelaOrdenavel';
import { baixarBlob } from '../../services/proposta/propostaDownloadService';

const numero = valor => valor == null ? '—' : Number(valor).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const moeda = valor => valor == null ? '—' : Number(valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const data = valor => valor ? String(valor).slice(0, 10).split('-').reverse().join('/') : '—';
const colunas = ['Cód', 'Cliente', 'Representante responsável', 'Contratos vigentes', 'Itens', 'Efetividade', 'Itens parados', 'Contratado parado (R$/mês)', 'Próx. vencimento', 'Visita'];

function DetalheParados({ linha, onAbrirCliente, onRegistrarVisita }) {
    return <div className="demanda-visitas-detalhe">
        {linha.parados.length ? <table className="demanda-tabela">
            <thead><tr><th>Pedido</th><th>Cód</th><th>Item</th><th>Contratado/mês</th><th>Reserva/mês</th><th>Sem consumo há</th><th>Último consumo</th><th>Vigência</th></tr></thead>
            <tbody>{linha.parados.map(({ item, semConsumo, ultimoConsumo }) => <tr key={item.chave}>
                <td>{item.origem}: {item.num_pedido}</td><td>{item.cod_item}</td><td>{item.des_item}</td>
                <td>{numero(item.quantidadeContratada)}</td><td>{item.reservaMensal === null ? 'Sem pedido' : numero(item.reservaMensal)}</td>
                <td><strong>{semConsumo} meses</strong></td><td>{rotuloMes(ultimoConsumo) || 'Nunca'}</td>
                <td>{data(item.dta_emissao)} a {data(item.dta_carga)}</td>
            </tr>)}</tbody>
        </table> : <p className="demanda-orientacao">Nenhum item parado neste cliente.</p>}
        <div className="demanda-visitas-detalhe-acoes">
            <button type="button" className="btn-recalcular-itens" onClick={onAbrirCliente}>Abrir consulta do cliente</button>
            {!!linha.parados.length && <button type="button" className="btn-recalcular-itens" onClick={onRegistrarVisita}>Registrar visita</button>}
        </div>
    </div>;
}

export function AlertasVisitas({ ativa, precarregar = false, atividades, carteira, onAbrirCliente, onAbrirHistorico, onContagem }) {
    const [resultado, setResultado] = useState(null);
    const [carregando, setCarregando] = useState(false);
    const [erro, setErro] = useState('');
    const [revisao, setRevisao] = useState(0);
    const [exportando, setExportando] = useState(false);
    const [abertos, setAbertos] = useState(() => new Set());
    const [filtros, setFiltros] = useState({ unidade: '', busca: '', meses: '3', mostrar: 'visita' });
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
    const visao = useMemo(() => montarVisitas(resultado?.contratos || [], resultado?.reservas || [], atividades, filtros),
        [resultado, atividades, filtros]);
    const { resumo, linhas, unidades, itens, meses } = visao;
    const contagem = resultado ? resumo.comAviso : null;
    useEffect(() => { onContagem?.(contagem); }, [contagem, onContagem]);
    const alterar = (campo, valor) => setFiltros(atual => ({ ...atual, [campo]: valor }));
    const alternar = codigo => setAbertos(atual => {
        const novo = new Set(atual);
        if (novo.has(codigo)) novo.delete(codigo); else novo.add(codigo);
        return novo;
    });
    const clienteDe = linha => carteira?.find(cliente => String(cliente.cod_pessoa) === linha.codigo) || { cod_pessoa: linha.codigo, des_pessoa: linha.nome };
    const registrarVisita = linha => onAbrirHistorico(clienteDe(linha), filtros.unidade);
    const abrirCliente = linha => onAbrirCliente({ cod_pessoa: linha.codigo, des_pessoa: linha.nome });
    function atualizar() { invalidarConsultas('demandaContratos|'); setRevisao(valor => valor + 1); }

    async function exportar() {
        setExportando(true); setErro('');
        try {
            const { default: ExcelJS } = await import('exceljs');
            const livro = new ExcelJS.Workbook();
            const folha = livro.addWorksheet('Visitas');
            folha.addRow(['Cód cliente', 'Cliente', 'Representante', 'Contratos vigentes', 'Itens', 'Efetividade %', 'Itens parados', 'Maior tempo sem consumo (meses)', 'Contratado parado R$/mês', 'Próximo vencimento', 'Visita']);
            linhas.forEach(linha => folha.addRow([linha.codigo, linha.nome, linha.representante, linha.contratos, linha.quantidadeItens,
                linha.efetividade, linha.parados.length, linha.maiorSemConsumo, linha.valorParado, data(linha.vencimento),
                !linha.parados.length ? '' : linha.visita ? `Visita feita em ${data(linha.visita)}` : 'Visitar']));
            folha.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
            folha.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2E7D32' } };
            folha.columns.forEach((coluna, i) => { coluna.width = i === 1 ? 60 : i === 2 ? 35 : 22; });
            folha.getColumn(6).numFmt = '0.00"%"';
            folha.getColumn(9).numFmt = '"R$" #,##0.00';
            folha.views = [{ state: 'frozen', ySplit: 1 }];
            folha.autoFilter = { from: 'A1', to: 'K1' };
            baixarBlob(new Blob([await livro.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'Visitas_clientes.xlsx');
        } catch { setErro('Não foi possível exportar as visitas. Tente novamente.'); }
        finally { setExportando(false); }
    }

    return <section className="pedido-card demanda-visao-geral demanda-visitas">
        <h2 className="pedido-title">Clientes da consultoria e avisos de visita</h2>
        <p className="demanda-orientacao">Visão geral dos clientes atendidos, com o representante responsável. Em destaque, os clientes que contrataram itens e não consomem há {meses} meses ou mais: candidatos a uma visita.</p>
        <div className="demanda-consulta-filtros">
            <label>Unidade<select value={filtros.unidade} onChange={evento => alterar('unidade', evento.target.value)}><option value="">Todas as unidades</option>{unidades.map(unidade => <option key={unidade}>{unidade}</option>)}</select></label>
            <label>Cliente<input placeholder="Código ou nome" value={filtros.busca} onChange={evento => alterar('busca', evento.target.value)} /></label>
            <label>Sem consumo há<select value={filtros.meses} onChange={evento => alterar('meses', evento.target.value)}>{['3', '4', '6'].map(valor => <option key={valor} value={valor}>{valor} meses ou mais</option>)}</select></label>
            <label>Mostrar<select value={filtros.mostrar} onChange={evento => alterar('mostrar', evento.target.value)}><option value="visita">Só clientes com aviso de visita</option><option value="todos">Todos os clientes</option></select></label>
            <button type="button" className="btn-recalcular-itens" disabled={carregando} onClick={atualizar}>Atualizar</button>
            <button type="button" className="btn-recalcular-itens" disabled={carregando || exportando || !linhas.length} onClick={exportar}>{exportando ? 'Exportando...' : 'Exportar Excel'}</button>
        </div>
        {carregando && <p role="status">Carregando contratos dos clientes...</p>}
        {erro && <p className="demanda-erro" role="alert">{erro}</p>}
        {resultado?.erros.map(aviso => <p className="demanda-erro" role="alert" key={aviso}>{aviso}</p>)}
        {!carregando && resultado && <>
            <dl className="demanda-indicadores demanda-visitas-indicadores">
                <div><dt>Clientes com contrato vigente</dt><dd>{numero(resumo.clientes)}</dd></div>
                <div><dt>Contratos vigentes</dt><dd>{numero(resumo.contratos)}</dd></div>
                <div><dt>Itens</dt><dd>{numero(resumo.itens)}</dd></div>
                <div><dt>Efetividade por consumo</dt><dd><BarraEfetividade itens={itens} valor={resumo.efetividade} /></dd></div>
                <div className={resumo.comAviso ? 'demanda-indicador-alerta' : undefined}><dt>Clientes com aviso de visita</dt><dd>{numero(resumo.comAviso)}</dd></div>
                <div><dt>Itens parados há {meses}+ meses</dt><dd>{numero(resumo.parados)}</dd></div>
            </dl>
            <div className="demanda-tabela-scroll demanda-geral-rolagem" tabIndex={0} aria-label="Clientes e avisos de visita com rolagem vertical"><TabelaOrdenavel className="demanda-tabela demanda-geral-tabela demanda-visitas-tabela" ordemInicial={{ coluna: 'Itens parados', direcao: 'desc' }}>
                <colgroup>{[5, 22, 17, 6, 5, 10, 8, 9, 8, 10].map((largura, i) => <col key={i} style={{ width: `${largura}%` }} />)}</colgroup>
                <thead><tr>{colunas.map(coluna => <th key={coluna}>{coluna}</th>)}</tr></thead>
                <tbody>{linhas.map(linha => {
                    const aberto = abertos.has(linha.codigo);
                    return <Fragment key={linha.codigo}>
                        <tr className={aberto ? 'demanda-visitas-aberta' : undefined} aria-expanded={aberto} onClick={() => alternar(linha.codigo)}>
                            <td data-ordem={Number(linha.codigo)}>{linha.codigo}</td>
                            <td><button type="button" className="demanda-geral-cliente" aria-expanded={aberto}>{linha.nome}</button></td>
                            <td>{linha.representante}</td>
                            <td>{linha.contratos}</td>
                            <td>{linha.quantidadeItens}</td>
                            <td data-ordem={linha.efetividade ?? ''}><BarraEfetividade itens={linha.itens} valor={linha.efetividade} /></td>
                            <td data-ordem={linha.parados.length}>{linha.parados.length
                                ? <><strong className="demanda-visitas-parados">{linha.parados.length}</strong><small>até {linha.maiorSemConsumo} meses</small></>
                                : <span className="demanda-visitas-neutro">0</span>}</td>
                            <td data-ordem={linha.valorParado}>{linha.valorParado ? moeda(linha.valorParado) : '—'}</td>
                            <td data-ordem={linha.vencimento || ''}>{data(linha.vencimento)}{linha.dias !== null && <small>{linha.dias} dias</small>}</td>
                            <td data-ordem={linha.parados.length ? linha.visita || '0' : ''}>{!linha.parados.length ? '—' : <>
                                {linha.visita ? <span className="demanda-visitas-feita">Visita feita em {data(linha.visita)}</span>
                                    : <span className="demanda-visitas-tag">Visitar</span>}
                                <button type="button" className="btn-recalcular-itens demanda-visitas-botao"
                                    onClick={evento => { evento.stopPropagation(); registrarVisita(linha); }}>Registrar visita</button>
                            </>}</td>
                        </tr>
                        {aberto && <tr className="demanda-visitas-linha-detalhe"><td colSpan={colunas.length}>
                            <DetalheParados linha={linha} onAbrirCliente={() => abrirCliente(linha)} onRegistrarVisita={() => registrarVisita(linha)} />
                        </td></tr>}
                    </Fragment>;
                })}</tbody>
            </TabelaOrdenavel></div>
            {!linhas.length && <p role="status">{filtros.mostrar === 'visita' && !filtros.busca ? `Nenhum cliente com itens parados há ${meses} meses ou mais.` : 'Nenhum cliente encontrado para os filtros selecionados.'}</p>}
            <p className="demanda-orientacao">Item parado = item de contrato vigente, com pelo menos {meses} meses de vigência, sem nenhum consumo nos últimos {meses} meses fechados. A visita conta como feita quando há uma anotação “1 - Visita” do cliente a partir do início desse período. Clique no cliente para ver os itens parados.</p>
        </>}
    </section>;
}
