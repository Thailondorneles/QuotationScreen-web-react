import { useEffect, useMemo, useRef, useState } from 'react';
import FiltroColunaPedidos from '../components/FiltroColunaPedidos';
import { useLocation, useNavigate } from 'react-router-dom';
import { buscarPedidos } from '../services/pedidosWeb';
import { HistoricoVersoesPedido } from '../components/pedido/HistoricoVersoesPedido';
import { formatarDataEmissao, formatarStatusCotacao } from '../domain/pedido/formatacao';
import '../style/pedidoVenda.css';
import '../style/pedidos.css';

const PEDIDOS_POR_PAGINA = 13;
function periodoPadrao() {
    const hoje = new Date();
    const inicio = new Date(hoje);
    inicio.setDate(inicio.getDate() - 30);
    const isoLocal = data => `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, '0')}-${String(data.getDate()).padStart(2, '0')}`;
    return { de: isoLocal(inicio), ate: isoLocal(hoje) };
}
const COLUNAS = [
    ['numSeqPedido', 'Sequencial'], ['codCliente', 'Cliente'], ['desPessoa', 'Descrição'],
    ['desRepresentante', 'Representante'], ['codUf', 'UF'], ['desCidade', 'Cidade'],
    ['desConsultor', 'Consultor'], ['dtaEmissao', 'Emissão'], ['numPedidoMatriz', 'Matriz'],
    ['numPedidoFilial', 'Filial'], ['statusCotacao', 'Status']
];
const normalizarTexto = valor => String(valor).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
function valorColuna(pedido, campo) {
    if (campo === 'statusCotacao') return formatarStatusCotacao(pedido[campo]);
    if (campo === 'dtaEmissao') return formatarDataEmissao(pedido[campo]);
    return String(pedido[campo] ?? '').trim() || '—';
}

export function Pedidos() {
    const navigate = useNavigate();
    const { search, state } = useLocation();
    const consultaSalva = state?.consultaPedidos;
    const [pagina, setPagina] = useState(consultaSalva?.pagina ?? 0);
    const [atualizacao, setAtualizacao] = useState(0);
    const [periodo, setPeriodo] = useState(() => consultaSalva?.periodo ?? periodoPadrao());
    const [periodoConsulta, setPeriodoConsulta] = useState(periodo);
    const [pedidos, setPedidos] = useState([]);
    const [filtros, setFiltros] = useState(consultaSalva?.filtros ?? {});
    const valoresColunas = useMemo(() => Object.fromEntries(COLUNAS
        .filter(([campo]) => campo !== 'dtaEmissao')
        .map(([campo]) => [campo, [...new Set(pedidos.map(pedido => valorColuna(pedido, campo)))]
            .sort((a, b) => a.localeCompare(b, 'pt-BR', { numeric: true }))])), [pedidos]);
    const pedidosFiltrados = useMemo(() => pedidos.filter(pedido => COLUNAS.every(([campo]) =>
        campo === 'dtaEmissao' || normalizarTexto(valorColuna(pedido, campo)).includes(normalizarTexto(filtros[campo] || ''))
    )), [pedidos, filtros]);
    const dtaInicio = [periodoConsulta.de, filtros.dtaEmissao?.de].filter(Boolean).sort().pop();
    const dtaFim = [periodoConsulta.ate, filtros.dtaEmissao?.ate].filter(Boolean).sort()[0];
    const totalPaginas = Math.ceil(pedidosFiltrados.length / PEDIDOS_POR_PAGINA);
    const inicio = pagina * PEDIDOS_POR_PAGINA;
    const pedidosPagina = pedidosFiltrados.slice(inicio, inicio + PEDIDOS_POR_PAGINA);
    const [carregando, setCarregando] = useState(true);
    useEffect(() => {
        if (!carregando) setPagina(v => Math.min(v, Math.max(0, totalPaginas - 1)));
    }, [carregando, totalPaginas]);
    const [erro, setErro] = useState('');
    const [menu, setMenu] = useState(null);
    const [historico, setHistorico] = useState(null);
    const menuRef = useRef(null);
    const linhaRef = useRef(null);
    useEffect(() => {
        if (!menu) return;
        menuRef.current?.querySelector('button')?.focus();
        const fechar = event => {
            if (!menuRef.current?.contains(event.target)) setMenu(null);
        };
        const teclado = event => {
            if (event.key === 'Escape') {
                setMenu(null);
                linhaRef.current?.focus();
            }
        };
        const reposicionar = () => setMenu(null);
        document.addEventListener('pointerdown', fechar);
        document.addEventListener('keydown', teclado);
        window.addEventListener('resize', reposicionar);
        window.addEventListener('scroll', reposicionar, true);
        return () => {
            document.removeEventListener('pointerdown', fechar);
            document.removeEventListener('keydown', teclado);
            window.removeEventListener('resize', reposicionar);
            window.removeEventListener('scroll', reposicionar, true);
        };
    }, [menu]);
    function abrirMenu(event, pedido) {
        linhaRef.current = event.currentTarget;
        const rect = event.currentTarget.getBoundingClientRect();
        setMenu({ pedido,
            x: Math.max(8, Math.min(event.clientX || rect.left, window.innerWidth - 208)),
            y: Math.max(8, Math.min(event.clientY || rect.bottom, window.innerHeight - 80))
        });
    }
    useEffect(() => {
        const controller = new AbortController();
        setCarregando(true);
        setMenu(null);
        setErro('');
        async function carregar() {
            try {
                if (controller.signal.aborted) return;
                const resultado = dtaInicio && dtaFim && dtaInicio > dtaFim ? [] :
                    await buscarPedidos({ dtaInicio, dtaFim }, controller.signal);
                if (!controller.signal.aborted) setPedidos(resultado);
            } catch (error) {
                if (!controller.signal.aborted) setErro(error.response?.data?.erro || 'Não foi possível carregar os pedidos.');
            } finally {
                if (!controller.signal.aborted) setCarregando(false);
            }
        }
        Promise.resolve().then(carregar);
        return () => controller.abort();
    }, [atualizacao, dtaInicio, dtaFim]);

    const periodoInvalido = periodo.de && periodo.ate && periodo.de > periodo.ate;
    function abrirCadastro(id, versao) {
        const caminho = id == null ? '/pedido' : `/pedido/${id}${versao == null ? '' : `/versoes/${versao}`}`;
        navigate(`${caminho}${search}`, { state: { ...state, consultaPedidos: { periodo: periodoConsulta, filtros, pagina } } });
    }
    return <div className="pedido-venda-container"><div className="pedido-card">
        <h2 className="pedido-title">Pedidos</h2>
        <form className="pedidos-periodo" onSubmit={event => {
            event.preventDefault();
            if (periodoInvalido) return;
            setPagina(0);
            setPeriodoConsulta({ ...periodo });
        }}>
            <label>Data inicial
                <input type="date" value={periodo.de} max={periodo.ate || undefined}
                    onChange={event => setPeriodo(anterior => ({ ...anterior, de: event.target.value }))} />
            </label>
            <label>Data final
                <input type="date" value={periodo.ate} min={periodo.de || undefined}
                    onChange={event => setPeriodo(anterior => ({ ...anterior, ate: event.target.value }))} />
            </label>
            <button type="submit" className="btn-adicionar" disabled={carregando || !!periodoInvalido}>Buscar</button>
            <button type="button" className="btn-adicionar" onClick={() => {
                const vazio = { de: '', ate: '' };
                setPeriodo(vazio);
                setPeriodoConsulta(vazio);
                setFiltros(anteriores => ({ ...anteriores, dtaEmissao: undefined }));
                setPagina(0);
            }}>Limpar datas</button>
        </form>
        {periodoInvalido && <p role="alert">A data inicial deve ser anterior ou igual à data final.</p>}
        <div className="pedidos-toolbar">
        <div className="obs-footer pedidos-acoes">
            <button className="btn-adicionar" onClick={() => abrirCadastro()}>Nova cotação</button>
            <button className="btn-adicionar" disabled={carregando} onClick={() => setAtualizacao(v => v + 1)}>Atualizar</button>
        </div>
        <div className="pedidos-paginacao">
            <select aria-label="Página de pedidos" value={pagina} disabled={carregando || !!erro || !pedidosFiltrados.length}
                onChange={event => { setMenu(null); setPagina(Number(event.target.value)); }}>
                {!pedidosFiltrados.length && <option value={0}>0-0 de 0</option>}
                {Array.from({ length: totalPaginas }, (_, indice) => <option key={indice} value={indice}>
                    {indice * PEDIDOS_POR_PAGINA + 1}-{Math.min((indice + 1) * PEDIDOS_POR_PAGINA, pedidosFiltrados.length)} de {pedidosFiltrados.length}
                </option>)}
            </select>
        </div>
        </div>
        {erro && <p role="alert">{erro}</p>}
        {carregando ? <p>Carregando pedidos...</p> : !erro && <div className="itens-table-wrapper pedidos-tabela-scroll">
            <table className="itens-grid pedidos-grid"><thead><tr>
                {COLUNAS.map(([campo, titulo]) => <th key={campo}>
                    <FiltroColunaPedidos titulo={titulo} filtro={filtros[campo] || ''} intervaloData={campo === 'dtaEmissao'}
                        valores={valoresColunas[campo]?.filter(valor => normalizarTexto(valor).includes(normalizarTexto(filtros[campo] || '')))}
                        onChange={valor => {
                            setFiltros(anteriores => ({ ...anteriores, [campo]: valor }));
                            setPagina(0);
                            setMenu(null);
                        }} />
                </th>)}
            </tr></thead><tbody>{pedidosPagina.map(pedido => <tr key={pedido.numSeqPedido}
                className="pedidos-linha" tabIndex={0} aria-haspopup="menu"
                aria-expanded={menu?.pedido.numSeqPedido === pedido.numSeqPedido}
                aria-label={`Opções da cotação ${pedido.numSeqPedido}`}
                onClick={event => abrirMenu(event, pedido)}
                onKeyDown={event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        abrirMenu(event, pedido);
                    }
                }}>
                {COLUNAS.map(([campo]) => <td key={campo}>{valorColuna(pedido, campo)}</td>)}
            </tr>)}</tbody></table>
            {!pedidosFiltrados.length && <p>Nenhum pedido encontrado.</p>}
        </div>}
        {menu && <div ref={menuRef} role="menu" aria-label={`Cotação ${menu.pedido.numSeqPedido}`}
            className="pedidos-menu" style={{ left: menu.x, top: menu.y }}
            onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setMenu(null); }}>
            <button type="button" role="menuitem" onClick={() => abrirCadastro(menu.pedido.numSeqPedido)}>Cadastro</button>
            <button type="button" role="menuitem" onClick={() => {
                setHistorico(menu.pedido.numSeqPedido);
                setMenu(null);
            }}>Histórico de versões</button>
        </div>}
        {historico != null && <HistoricoVersoesPedido id={historico}
            onSelecionar={versao => abrirCadastro(historico, versao)}
            onFechar={() => { setHistorico(null); requestAnimationFrame(() => linhaRef.current?.focus()); }} />}

    </div></div>;
}
