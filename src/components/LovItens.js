import { NotasItemCliente } from './NotasItemCliente';
import LotesDisponiveisItem from './LotesDisponiveisItem';
import { parametros } from '../config/parametrosAplicacao';
import '../style/lovStyle.css';
import { FaX, FaChevronLeft, FaChevronRight } from "react-icons/fa6";
import { FaStar, FaHourglassHalf } from "react-icons/fa";
import { useEffect, useMemo, useRef, useState } from 'react';
import { consultarPrecosCatalogoOracle } from '../services/tributacaoOracle';
import { getItens, getItensAcordos, getItensLotesCached } from '../services/itens';

const ITENS_POR_PAGINA = 25;
const CACHE_TTL = 5 * 60 * 1000;
const FILTRO_PADRAO = 'POLIMAX';
let cacheItens = null;
let requisicaoItens = null;

function normalizarTextoBusca(valor) {
    return String(valor ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toUpperCase();
}

function normalizarFiltroItem(valor) {
    return String(valor ?? '').trim();
}

function correspondeAoLike(valor, filtro) {
    const texto = normalizarTextoBusca(valor);
    const termos = normalizarTextoBusca(filtro)
        .split(/[\s%]+/)
        .filter(Boolean);

    return termos.every(termo => texto.includes(termo));
}

function formatarMoeda(valor) {
    if (valor == null) return '-';
    const numero = Number(valor);
    if (!Number.isFinite(numero)) return '-';

    return numero.toLocaleString('pt-BR', {
        style: 'currency',
        currency: 'BRL'
    });
}

function formatarData(valor) {
    if (!valor) return '-';

    const data = new Date(valor);
    return Number.isNaN(data.getTime())
        ? '-'
        : data.toLocaleDateString('pt-BR', { timeZone: 'UTC' });
}

function obterTimestampUltimaCompra(compras) {
    const data = Array.isArray(compras) ? compras[0]?.dta_emissao : null;
    const timestamp = new Date(data).getTime();
    return Number.isNaN(timestamp) ? null : timestamp;
}

async function mapComConcorrencia(itens, limite, processar, estaAtivo = () => true) {
    const resultados = Array(itens.length);
    let proximoIndice = 0;

    async function worker() {
        while (estaAtivo() && proximoIndice < itens.length) {
            const indice = proximoIndice++;
            resultados[indice] = await processar(itens[indice]);
        }
    }

    await Promise.all(Array.from({ length: Math.min(limite, itens.length) }, worker));
    return resultados;
}

export function LovItens({ isOpen, setLovOpen, onSelect, itensExistentes = [], codCliente = null, codOper = null, codCondPgto = null, ultimasComprasMap = {}, notasCliente = null }) {
    const [filtro, setFiltro] = useState(FILTRO_PADRAO);
    const [itensSelecionados, setItensSelecionados] = useState({});
    const [quantidades, setQuantidades] = useState({});
    const inicioCliqueItem = useRef(null);
    const [erroQuantidade, setErroQuantidade] = useState('');
    const [menuSelecionarOpen, setMenuSelecionarOpen] = useState(false);
    const [ordenacao, setOrdenacao] = useState({ coluna: null, direcao: null });
    const [todosItens, setTodosItens] = useState([]);
    const [filtroAplicado, setFiltroAplicado] = useState(FILTRO_PADRAO);
    const [offset, setOffset] = useState(0);
    const [loading, setLoading] = useState(false);
    const [erroBusca, setErroBusca] = useState('');
    const [acordosMap, setAcordosMap] = useState({});
    const [precosLista, setPrecosLista] = useState({});
    const [erroPrecos, setErroPrecos] = useState('');
    const cachePrecos = useRef({ contexto: null, itens: new Map() });
    const [loadingValores, setLoadingValores] = useState(false);
    const [atualizadoEm, setAtualizadoEm] = useState(0);
    const [lotesProximosMap, setLotesProximosMap] = useState({});
    const ultimaRequisicao = useRef(0);
    const proximaOrdemSelecao = useRef(1);

    const itensExistentesCodigos = useMemo(
        () => new Set(itensExistentes.map(item => item.cod_item)),
        [itensExistentes]
    );

    async function carregarTodosItens() {
        if (cacheItens && cacheItens.expiraEm > Date.now()) {
            return cacheItens.itens;
        }

        if (requisicaoItens) {
            return requisicaoItens;
        }

        requisicaoItens = getItens()
            .then(response => {
                const resposta = response.data || {};
                const itens = Array.isArray(resposta) ? resposta : (resposta.items || []);

                cacheItens = {
                    itens,
                    expiraEm: Date.now() + CACHE_TTL
                };

                return itens;
            })
            .finally(() => {
                requisicaoItens = null;
            });

        return requisicaoItens;
    }

    useEffect(() => {
        // Antecipa somente o catálogo enquanto o vendedor preenche o pedido.
        // A abertura da LOV compartilha esta requisição e o cache de cinco minutos.
        carregarTodosItens().catch(() => {});
        // eslint-disable-next-line
    }, []);

    async function buscar({ filtro: valorFiltro, novoOffset = 0 }) {
        const filtroBusca = normalizarFiltroItem(valorFiltro);
        const idRequisicao = ultimaRequisicao.current + 1;
        ultimaRequisicao.current = idRequisicao;
        setLoading(true);
        setErroBusca('');

        try {
            const itens = await carregarTodosItens();

            if (idRequisicao === ultimaRequisicao.current) {
                setTodosItens(itens);
                setFiltroAplicado(filtroBusca);
                setOffset(novoOffset);
                setAtualizadoEm(Date.now());
            }
        } catch (erro) {
            if (idRequisicao === ultimaRequisicao.current) {
                setTodosItens(cacheItens?.itens || []);
                setErroBusca(erro.code === 'ECONNABORTED'
                    ? 'A consulta de itens demorou demais. Tente buscar novamente.'
                    : 'Não foi possível carregar os itens. Verifique a conexão com o servidor e tente buscar novamente.');
            }
        } finally {
            if (idRequisicao === ultimaRequisicao.current) {
                setLoading(false);
            }
        }
    }

    const todosItensAgrupados = useMemo(() => Object.values(
        todosItens.reduce((acc, item) => {
            if (!acc[item.cod_item]) {
                acc[item.cod_item] = {
                    cod_item: item.cod_item,
                    cod_completo: item.cod_completo,
                    des_item: item.des_item,
                    cod_um: item.cod_um,
                    qtd_multiplo: item.qtd_multiplo,
                    principios_ativos: item.principios_ativos,
                    estoque_matriz: Number(item.qtd_estoque_matriz ?? 0),
                    estoque_filial: Number(item.qtd_estoque_filial ?? 0),
                    txt_observacao: item.txt_observacao || null
                };
            }

            if (!acc[item.cod_item].cod_completo && item.cod_completo) {
                acc[item.cod_item].cod_completo = item.cod_completo;
            }

            if (!acc[item.cod_item].cod_um && item.cod_um) {
                acc[item.cod_item].cod_um = item.cod_um;
            }

            if (!acc[item.cod_item].principios_ativos && item.principios_ativos) {
                acc[item.cod_item].principios_ativos = item.principios_ativos;
            }

            if (!acc[item.cod_item].txt_observacao && item.txt_observacao) {
                acc[item.cod_item].txt_observacao = item.txt_observacao;
            }

            return acc;
        }, {})
    ), [todosItens]);

    const itensAgrupados = useMemo(() => {
        const termo = normalizarTextoBusca(filtroAplicado);
        if (!termo) return todosItensAgrupados;
        const usaBuscaPorPartes = termo.includes('%') || /\s/.test(termo);

        return todosItensAgrupados.filter(item => {
            const camposPesquisaveis = [
                item.cod_item,
                item.des_item,
                item.principios_ativos,
                item.cod_completo
            ];

            if (usaBuscaPorPartes) {
                return camposPesquisaveis.some(campo => correspondeAoLike(campo, termo));
            }

            return normalizarTextoBusca(camposPesquisaveis.join(' ')).includes(termo);
        });
    }, [todosItensAgrupados, filtroAplicado]);

    const itensOrdenados = useMemo(() => {
        if (!ordenacao.coluna || !ordenacao.direcao) {
            return itensAgrupados;
        }

        return [...itensAgrupados].sort((a, b) => {
            if (ordenacao.coluna === 'ultima_compra') {
                const dataA = obterTimestampUltimaCompra(ultimasComprasMap[a.cod_item]);
                const dataB = obterTimestampUltimaCompra(ultimasComprasMap[b.cod_item]);

                if (dataA === null || dataB === null) {
                    if (dataA === dataB) return 0;
                    return dataA === null ? 1 : -1;
                }

                const resultadoData = dataA - dataB;
                return ordenacao.direcao === 'asc' ? resultadoData : -resultadoData;
            }

            const valorA = a[ordenacao.coluna];
            const valorB = b[ordenacao.coluna];
            const numeroA = Number(valorA);
            const numeroB = Number(valorB);
            const ambosNumericos = valorA !== null && valorA !== undefined
                && valorB !== null && valorB !== undefined
                && !Number.isNaN(numeroA)
                && !Number.isNaN(numeroB);
            const resultado = ambosNumericos
                ? numeroA - numeroB
                : String(valorA ?? '').localeCompare(String(valorB ?? ''), 'pt-BR', { numeric: true, sensitivity: 'base' });

            return ordenacao.direcao === 'asc' ? resultado : -resultado;
        });
    }, [itensAgrupados, ordenacao, ultimasComprasMap]);

    const itensPaginados = useMemo(
        () => itensOrdenados.slice(offset, offset + ITENS_POR_PAGINA),
        [itensOrdenados, offset]
    );

    const podeVoltar = offset > 0;
    const podeAvancar = offset + ITENS_POR_PAGINA < itensOrdenados.length;
    const precisaAtualizar = Date.now() - atualizadoEm >= CACHE_TTL;

    useEffect(() => {
        if (!isOpen) return;

        getItensLotesCached()
            .then(itens => setLotesProximosMap((itens || []).reduce((acc, item) => {
                const codItem = String(item.cod_item ?? '');
                if (codItem) acc[codItem] = item;
                return acc;
            }, {})))
            .catch(() => setLotesProximosMap({}));
    }, [isOpen]);

    useEffect(() => {
        if (isOpen) {
            setItensSelecionados({});
            setQuantidades({});
            setErroQuantidade('');
            proximaOrdemSelecao.current = 1;
            setMenuSelecionarOpen(false);
            if (precisaAtualizar) {
                buscar({ filtro, novoOffset: offset }).catch(() => {});
            }
            // limpar acordos quando abrir sem cliente
            setAcordosMap({});
        }
    }, [isOpen]);

    useEffect(() => {
        // quando a página de itens ou cliente mudar, buscar acordos para os itens mostrados
        if (!isOpen) return;
        if (!codCliente) {
            setAcordosMap({});
            return;
        }

        let ativo = true;

        (async () => {
            const map = {};
            const itensParaBuscar = itensPaginados.map(i => i.cod_item);

            // marca como loading inicialmente
            itensParaBuscar.forEach(cod => { map[cod] = null; });
            setAcordosMap(map);

            const buscarAcordo = async codItem => {
                const acordos = await getItensAcordos({ codItem, codCliente, offset: 0, limit: 25 })
                    .then(resp => resp.data.items || [])
                    .catch(() => []);

                return { codItem, acordos };
            };

            const resultados = await mapComConcorrencia(itensParaBuscar, 2, buscarAcordo, () => ativo);

            if (!ativo) return;

            resultados.forEach(r => { map[r.codItem] = r.acordos; });

            setAcordosMap({ ...map });
        })();

        return () => { ativo = false; };
    }, [isOpen, itensPaginados, codCliente]);

    useEffect(() => {
        setErroPrecos('');
        if (!isOpen || !itensPaginados.length) {
            setLoadingValores(false);
            return;
        }
        if (!codCliente || !codOper || !codCondPgto) {
            setPrecosLista({});
            setLoadingValores(false);
            return;
        }

        const contexto = JSON.stringify([codCliente, codOper, codCondPgto]);
        if (cachePrecos.current.contexto !== contexto) {
            cachePrecos.current = { contexto, itens: new Map() };
        }
        const cache = cachePrecos.current.itens;
        const precosDisponiveis = {};
        const codigosPendentes = [];
        const agora = Date.now();
        for (const { cod_item: codigo } of itensPaginados) {
            const entrada = cache.get(String(codigo));
            if (entrada?.expiraEm > agora) {
                precosDisponiveis[codigo] = entrada.precos;
            } else {
                codigosPendentes.push(codigo);
            }
        }
        setPrecosLista(precosDisponiveis);
        setLoadingValores(codigosPendentes.length > 0);
        if (!codigosPendentes.length) return;

        const controller = new AbortController();
        consultarPrecosCatalogoOracle({ codCliente, codOper, codCondPgto, codigos: codigosPendentes }, controller.signal)
            .then(precos => {
                if (controller.signal.aborted) return;
                const expiraEm = Date.now() + CACHE_TTL;
                for (const [codigo, valor] of Object.entries(precos)) {
                    cache.set(codigo, { precos: valor, expiraEm });
                }
                setPrecosLista({ ...precosDisponiveis, ...precos });
            })
            .catch(erro => {
                if (!controller.signal.aborted) setErroPrecos(erro.message);
            })
            .finally(() => {
                if (!controller.signal.aborted) setLoadingValores(false);
            });
        return () => controller.abort();
    }, [isOpen, itensPaginados, codCliente, codOper, codCondPgto]);

    if (!isOpen) return null;

    function itemEstaSelecionado(codItem) {
        return Boolean(itensSelecionados[codItem]);
    }

    function itemJaExiste(codItem) {
        return itensExistentesCodigos.has(codItem);
    }

    function alternarItem(codItem, item) {
        if (itemJaExiste(codItem)) return;

        setItensSelecionados(prev => {
            if (prev[codItem]) {
                const next = { ...prev };
                delete next[codItem];
                return next;
            }

            return {
                ...prev,
                [codItem]: {
                    ...item,
                    ordemSelecao: proximaOrdemSelecao.current++
                }
            };
        });
    }

    function marcarTodos() {
        setItensSelecionados(prev => {
            const next = { ...prev };
            itensPaginados.forEach(item => {
                if (!itemJaExiste(item.cod_item)) {
                    next[item.cod_item] = next[item.cod_item] || {
                        ...item,
                        ordemSelecao: proximaOrdemSelecao.current++
                    };
                }
            });
            return next;
        });
        setMenuSelecionarOpen(false);
    }

    function desmarcarTodos() {
        setItensSelecionados({});
        setMenuSelecionarOpen(false);
    }

    function adicionarSelecionados() {
        const selecionados = Object.values(itensSelecionados)
            .filter(item => !itemJaExiste(item.cod_item))
            .sort((a, b) => Number(a.ordemSelecao || 0) - Number(b.ordemSelecao || 0))
            .map(({ ordemSelecao, ...item }) => item);

        if (!selecionados.length) return;

        const itensComQuantidade = [];
        for (const item of selecionados) {
            const multiplo = obterMultiplo(item);
            const quantidade = Number(String(quantidades[item.cod_item] ?? multiplo).replace(',', '.'));
            const razao = quantidade / multiplo;
            if (!Number.isFinite(quantidade) || quantidade <= 0 || Math.abs(razao - Math.round(razao)) > 1e-8) {
                setErroQuantidade(`Informe uma quantidade positiva e múltipla de ${multiplo.toLocaleString('pt-BR')} para o item ${item.cod_item}.`);
                return;
            }
            itensComQuantidade.push({ ...item, quantidade });
        }

        onSelect(itensComQuantidade);
        setLovOpen(false);
        setItensSelecionados({});
        setMenuSelecionarOpen(false);
    }

    function obterMultiplo(item) {
        const valor = Number(item.qtd_multiplo);
        return Number.isFinite(valor) && valor > 0 ? valor : 1;
    }

    function alternarOrdenacao(coluna) {
        setOffset(0);
        setOrdenacao(prev => {
            if (prev.coluna !== coluna) {
                return { coluna, direcao: 'desc' };
            }

            if (prev.direcao === 'desc') {
                return { coluna, direcao: 'asc' };
            }

            return { coluna: null, direcao: null };
        });
    }

    function indicadorOrdenacao(coluna) {
        if (ordenacao.coluna !== coluna) return '';
        return ordenacao.direcao === 'desc' ? '↓' : '↑';
    }

    function cabecalhoOrdenavel(coluna, texto) {
        return (
            <button
                type="button"
                className="lov-sort-button"
                onClick={() => alternarOrdenacao(coluna)}
            >
                <span>{texto}</span>
                <span className="lov-sort-indicator">{indicadorOrdenacao(coluna)}</span>
            </button>
        );
    }

    function itemEhMarcaPropria(item) {
        return String(item.cod_completo ?? '').trim().toUpperCase() === FILTRO_PADRAO;
    }

    return (
        <div className="lov-overlay">
            <div className="lov-modal">
                <div className="lov-header">
                    <span>Seleção de itens</span>
                    <FaX className="lov-close" onClick={() => setLovOpen(false)} />
                </div>
                <div className="lov-search">
                    <label>Localizar:</label>
                    <input
                        value={filtro}
                        onChange={e => setFiltro(e.target.value)}
                        onKeyDown={e => {
                            if (e.key === 'Enter' || e.key === 'Tab') {
                                e.preventDefault();
                                buscar({ filtro, novoOffset: 0 }).catch(() => {});
                            }
                        }}
                    />
                    <button
                        onClick={() => buscar({ filtro, novoOffset: 0 }).catch(() => {})}
                        disabled={loading}
                    >
                        {loading && <span className="lov-spinner lov-spinner-button"></span>}
                        BUSCAR
                    </button>
                </div>
                <div className="lov-actions">
                    <div className="lov-select-menu">
                        <button
                            type="button"
                            className="lov-select-trigger"
                            onClick={() => setMenuSelecionarOpen(prev => !prev)}
                        >
                            Selecionar
                        </button>
                        {menuSelecionarOpen && (
                            <div className="lov-select-dropdown">
                                <button type="button" onClick={marcarTodos}>Marcar todos</button>
                                <button type="button" onClick={desmarcarTodos}>Desmarcar todos</button>
                            </div>
                        )}
                    </div>
                    <span className="lov-selected-count">
                        {Object.keys(itensSelecionados).length} selecionado(s)
                    </span>
                    <button
                        type="button"
                        className="lov-primary-button"
                        disabled={!Object.keys(itensSelecionados).length}
                        onClick={adicionarSelecionados}
                    >
                        Adicionar selecionados
                    </button>
                </div>
                {erroQuantidade && <div role="alert" className="lov-quantidade-erro">{erroQuantidade}</div>}
                {erroBusca && <div role="alert" className="lov-quantidade-erro">{erroBusca}</div>}
                {erroPrecos && <div role="alert" className="lov-quantidade-erro">{erroPrecos}</div>}
                <div className="lov-list-frame">
                    {loading && (
                        <div className="lov-loading">
                            <span className="lov-spinner"></span>
                        </div>
                    )}
                    <div className="lov-list">
                        <table>
                        <thead>
                                <tr>
                                    
                                <th className="lov-check-col"></th>
                                <th>{cabecalhoOrdenavel('cod_item', 'Código')}</th>
                                <th>{cabecalhoOrdenavel('des_item', 'Descrição')}</th>
                                <th className="lov-um-col" title="Unidade de medida">UM</th>
                                <th>{cabecalhoOrdenavel('principios_ativos', 'Princípio ativo')}</th>
                                <th>{cabecalhoOrdenavel('cod_completo', 'Marca')}</th>
                                 <th>{cabecalhoOrdenavel('estoque_matriz', 'Estoque Matriz')}</th>
                                 <th>{cabecalhoOrdenavel('estoque_filial', 'Estoque Filial')}</th>
                                 <th className="lov-quantidade-col">Quantidade</th>
                                 <th className="lov-value-col">Lista 201</th>
                                 <th className="lov-value-col">Lista 203</th>
                                  <th className="lov-date-col">{cabecalhoOrdenavel('ultima_compra', 'Últ. compra')}</th>
                                 <th style={{width: '38px', textAlign: 'center'}}>Info</th>
                            </tr>
                        </thead>
                        <tbody>
                            {!loading && !erroBusca && itensPaginados.length === 0 && (
                                <tr><td colSpan={14}>Nenhum item encontrado. Altere ou limpe o filtro e busque novamente.</td></tr>
                            )}
                            {itensPaginados.map(item => {
                                const existe = itemJaExiste(item.cod_item);
                                const selecionado = itemEstaSelecionado(item.cod_item);
                                const marcaPropria = itemEhMarcaPropria(item);
                                const temAcordos = Array.isArray(acordosMap[item.cod_item]) && acordosMap[item.cod_item].length;
                                const comprasItem = Array.isArray(ultimasComprasMap[item.cod_item])
                                    ? ultimasComprasMap[item.cod_item].slice(0, parametros.HISTORICO_COMPRAS_POR_ITEM)
                                    : [];
                                const temUltimaCompra = comprasItem.length > 0;
                                const loteProximo = lotesProximosMap[String(item.cod_item)];
                                const precoItem = precosLista[item.cod_item];
                                const loadingPreco = loadingValores && !precoItem;

                                return (
                                    <tr
                                                key={item.cod_item}
                                                onPointerDownCapture={event => {
                                                    inicioCliqueItem.current = {
                                                        quantidade: Boolean(event.target.closest('.lov-quantidade-col')),
                                                        x: event.clientX,
                                                        y: event.clientY
                                                    };
                                                }}
                                                className={[
                                                    existe ? 'lov-row-disabled' : selecionado ? 'lov-row-selected' : '',
                                                    marcaPropria ? 'lov-row-marca-propria' : '',
                                                    temAcordos ? 'lov-row-acordo' : '',
                                                    temUltimaCompra && !temAcordos ? 'lov-row-ultima-compra' : '',
                                                    loteProximo ? 'lov-row-lote-proximo' : ''
                                                ].filter(Boolean).join(' ')}
                                                onClick={event => {
                                                    if (event.target.closest('.lov-quantidade-col')) return;
                                                    const inicio = inicioCliqueItem.current;
                                                    // Ao soltar fora do input, o navegador pode enviar o clique à linha.
                                                    if (event.detail > 0 && inicio && (inicio.quantidade ||
                                                        Math.hypot(event.clientX - inicio.x, event.clientY - inicio.y) > 5)) return;
                                                    if (!existe) alternarItem(item.cod_item, item);
                                                }}
                                            >
                                            <td className="lov-check-col">
                                                    <input
                                                        type="checkbox"
                                                        checked={selecionado}
                                                        disabled={existe}
                                                        onChange={() => !existe && alternarItem(item.cod_item, item)}
                                                        onClick={e => e.stopPropagation()}
                                                    />
                                                </td>                                                                                              
                                                <td>{item.cod_item}{loteProximo && <FaHourglassHalf className="lov-lote-proximo-marca" title={`Lote com validade próxima: ${formatarData(loteProximo.dta_validade)}`} aria-label="Lote com validade próxima" />}</td>
                                                <td>{item.des_item}<LotesDisponiveisItem codItem={item.cod_item} descricao={item.des_item} /></td>
                                                <td className="lov-um-col">{item.cod_um || '-'}</td>
                                        <td>{item.principios_ativos || '-'}</td>
                                        <td>
                                            {marcaPropria && (
                                                <FaStar
                                                    className="lov-brand-star"
                                                    title="Marca própria"
                                                    aria-label="Marca própria"
                                                />
                                            )}
                                            {item.cod_completo || '-'}
                                        </td>
                                         <td>{item.estoque_matriz}</td>
                                         <td>{item.estoque_filial}</td>
                                         <td className="lov-quantidade-col" onClick={event => event.stopPropagation()}>
                                             <input
                                                 type="text"
                                                 inputMode="decimal"
                                                 onClick={event => event.stopPropagation()}
                                                 aria-label={`Quantidade do item ${item.cod_item}`}
                                                 disabled={existe}
                                                 title={`Múltiplo: ${obterMultiplo(item)}`}
                                                 value={quantidades[item.cod_item] ?? String(obterMultiplo(item)).replace('.', ',')}
                                                 onChange={event => {
                                                     const valor = event.target.value;
                                                     if (!/^\d*(?:[.,]\d*)?$/.test(valor)) return;
                                                     setQuantidades(prev => ({ ...prev, [item.cod_item]: valor }));
                                                     setErroQuantidade('');
                                                 }}
                                             />
                                         </td>
                                         <td className="lov-value-col">
                                            {loadingPreco ? (
                                                <span className="lov-spinner" style={{ width: 16, height: 16, borderWidth: 2 }}></span>
                                            ) : (
                                                formatarMoeda(precoItem?.lista201)
                                            )}
                                         </td>
                                         <td className="lov-value-col">
                                            {loadingPreco ? (
                                                <span className="lov-spinner" style={{ width: 16, height: 16, borderWidth: 2 }}></span>
                                            ) : (
                                                formatarMoeda(precoItem?.lista203)
                                            )}
                                         </td>
                                         <td className="lov-date-col">{formatarData(comprasItem[0]?.dta_emissao)}</td>
                                         <td className="lov-info-cell">
                                            {acordosMap[item.cod_item] === null ? (
                                                <span className="lov-spinner" style={{width:16, height:16, borderWidth:2}}></span>
                                            ) : temAcordos || temUltimaCompra || item.txt_observacao ? (
                                                <div className="lov-info-wrap">
                                                    <span className={[
                                                        'lov-info-icon',
                                                        temAcordos ? 'lov-info-icon-acordo' : temUltimaCompra ? 'lov-info-icon-ultima-compra' : ''
                                                    ].filter(Boolean).join(' ')}>i</span>
                                                    <div className="lov-tooltip-info">
                                                        {item.txt_observacao ? (
                                                            <div className="lov-tooltip-acordo">
                                                                <div className="tip-linha"><span className="tip-nome">Observação:</span><span className="tip-valor">{item.txt_observacao}</span></div>
                                                            </div>
                                                        ) : null}
                                                        {Array.isArray(acordosMap[item.cod_item]) && acordosMap[item.cod_item].length ? (
                                                            <> 
                                                                <strong>Acordo(s) comercial(is)</strong>
                                                                {acordosMap[item.cod_item].map((ac, idx) => (
                                                                    <div key={idx} className="lov-tooltip-acordo">
                                                                        <div className="tip-linha"><span className="tip-nome">Pedido:</span><span className="tip-valor">{ac.num_pedido || '-'}</span></div>
                                                                    </div>
                                                                ))}
                                                            </>
                                                        ) : null}
                                                        {temUltimaCompra ? (
                                                            <>
                                                                <strong>Última(s) compra(s)</strong>
                                                                <div className="lov-tooltip-ultima-compra">
                                                                    {comprasItem.map((compra, index) => (
                                                                        <div className="lov-historico-compra-linha" key={`${compra.dta_emissao}-${compra.vlr_unitario}-${index}`}>
                                                                            {compra.cod_unidade ?? '-'} - {formatarData(compra.dta_emissao)} - {formatarMoeda(compra.vlr_unitario)} - Qtd.: {compra.qtd_lancamento != null ? Number(compra.qtd_lancamento).toLocaleString('pt-BR', { maximumFractionDigits: 4 }) : '-'}
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            </>
                                                        ) : null}
                                                        <NotasItemCliente consulta={notasCliente} codCliente={codCliente} codItem={item.cod_item} />
                                                    </div>
                                                </div>
                                            ) : null}
                                        </td>
                                        
                                    </tr>
                                )
                            })}
                        </tbody>
                        </table>
                    </div>
                </div>
                <div className="lov-footer">
                    <button disabled={!podeVoltar} onClick={() => setOffset(offset - ITENS_POR_PAGINA)}>
                        <FaChevronLeft />
                    </button>
                    <span>
                        {itensOrdenados.length ? offset + 1 : 0}-{Math.min(offset + ITENS_POR_PAGINA, itensOrdenados.length)} de {itensOrdenados.length}
                    </span>
                    <button disabled={!podeAvancar} onClick={() => setOffset(offset + ITENS_POR_PAGINA)}>
                        <FaChevronRight />
                    </button>
                </div>
            </div>
        </div>
    );
}
