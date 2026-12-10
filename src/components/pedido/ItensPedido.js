import { formatarPrazoFrete } from '../../utils/prazoFrete';
import { useLayoutEffect, useRef, useState } from 'react';
import { parametros } from "../../config/parametrosAplicacao";
import { NotasItemCliente } from "../NotasItemCliente";
import LotesDisponiveisItem from "../LotesDisponiveisItem";
import { FaTrash, FaHourglassHalf, FaUpload } from "react-icons/fa";
import { ModalImportarItens } from "../ModalImportarItens";
import { LovItens } from "../LovItens.js";
import { IoInformationOutline } from "react-icons/io5";
import { format } from "../../utils/format.js";
import { maskMoneyBR, formatarMilharesBR } from "../../utils/maskMoney.js";
import LoadingOverlay from "../LoadingOverlay.js";

const MOTIVOS_IVA = {
    SEM_TRIBUTACAO: 'Item sem tributação',
    QUANTIDADE_OU_PRECO_ZERO: 'Quantidade ou preço zerado',
    INDICADORES_IVA_INCOMPLETOS: 'Indicadores fiscais incompletos',
    ALIQUOTAS_IVA_INCOMPLETAS: 'Alíquotas de IVA incompletas',
    ALIQUOTAS_INVALIDAS: 'Alíquotas de IVA inválidas',
    IVA_SEM_CONVERGENCIA_CENTAVOS: 'O Oracle não concluiu o arredondamento do IVA'
};

function composicoesOracle({ componentesBases: c, tributos, totalIva }) {
    if (!c) return [];
    const frete = 'Frete cobrado';
    const base = (nome, componentes) => ({ nome, componentes: componentes.filter(item => item.valor != null && (item.tipo === 'base' || item.valor !== 0)) });
    const parcela = (nome, valor, tipo = 'soma') => ({ nome, valor, tipo });
    const venda = parcela('Venda', c.venda, 'base');
    const substituicao = [parcela(frete, c.freteSubstituicao), parcela('IPI', c.ipiSubstituicao)];
    const origemSt = { LISTA_ST: 'Lista de ST', LISTA_ORIGINAL: 'Lista original', INDICE: 'Venda ajustada pelo índice', VENDA: 'Venda' };
    return [
        base('ICMS', [venda, parcela(frete, c.freteIcms), parcela('IPI', c.ipiIcms), parcela('IBS/CBS', c.ivaIcms)]),
        base('IPI', [venda, parcela(frete, c.freteIpi)]),
        base('PIS/Cofins', [venda, parcela(frete, c.fretePisCofins), parcela('IPI', c.ipiPisCofins), parcela('ICMS', c.icmsAbatidoPisCofins, 'abate')]),
        totalIva != null && base('IBS/CBS', [venda, parcela(frete, c.freteIva), parcela('ICMS', c.icmsAbatidoIva, 'abate'),
            parcela('PIS', c.pisAbatidoIva, 'abate'), parcela('Cofins', c.cofinsAbatidoIva, 'abate')]),
        c.origemBaseSt && base('ST', [parcela(origemSt[c.origemBaseSt] || c.origemBaseSt, c.baseStInicial, 'base'), ...substituicao]),
        !c.origemBaseSt && tributos.difal.baseCalculo > 0 && base('DIFAL', [venda, ...substituicao])
    ].filter(Boolean);
}

export function ItensPedido({
    seqEmSimulacao,
    statusTributacao,
    erroTributacao,
    loading,
    loadingDadosCliente,
    setImportacaoAberta,
    recalcularItensManualmente,
    itensPedido,
    importacaoAberta,
    importarItensExcel,
    itensAgrupadosOrdenados,
    itemPossuiAcordo,
    itemPossuiPrecoListaBloqueado,
    itemPossuiUltimaCompra,
    itemSemTributacao,
    lotesProximosMap,
    getDestaqueClassificacao,
    getClasseLinhaItem,
    removerItem,
    setMenuSelecaoItensOpen,
    menuSelecaoItensOpen,
    selecionarItensPorUnidade,
    calcularValoresItem,
    handleCheckboxChange,
    handleQuantidadeChange,
    validarMultiplo,
    navegarCamposItens,
    aplicarPrecoUnitario,
    handleSobraPercentualChange,
    aplicarSobraPercentual,
    cliente,
    setModalErro,
    operacao,
    CondPgto,
    setOpenLovItens,
    cotar,
    openLovItens,
    ultimasComprasClienteMap,
    notasCliente,
    adicionarItem,
    ordenacaoItens,
    alternarOrdenacaoItens,
    totaisPorUnidade,
    freteSelecionado,
    opcaoFrete,
    cobrancaCalculada,
    cotacoesFrete,
    selecionarTransportadora,
    formatarDataUltimaCompraItem,
    getPedidosAcordoTexto,
    getCodigoUnidadeCompra,
    formatarDataHistoricoCliente
}) {
    const tabelasRef = useRef(null);
    const [edicaoPreco, setEdicaoPreco] = useState(null);

    useLayoutEffect(() => {
        const layout = tabelasRef.current;
        if (!layout) return;
        let frame;
        const alinharLinhas = () => {
            const tabelas = Array.from(layout.querySelectorAll('.itens-grid'));
            // Mede a altura natural antes de compartilhar a maior altura de cada item.
            // Frete e totais ficam fora das tabelas e não participam da medição.
            const linhasPorTabela = tabelas.map(tabela => Array.from(tabela.rows));
            linhasPorTabela.flat().forEach(linha => { linha.style.height = ''; });
            if (window.matchMedia('(max-width: 1500px)').matches) return;
            const alturas = linhasPorTabela[0]?.map((_, indice) =>
                Math.max(...linhasPorTabela.map(linhas => linhas[indice]?.getBoundingClientRect().height || 0))
            ) || [];
            linhasPorTabela.forEach(linhas => linhas.forEach((linha, indice) => {
                linha.style.height = `${alturas[indice]}px`;
            }));
        };
        const agendarAlinhamento = () => {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(alinharLinhas);
        };
        alinharLinhas();
        const observer = new ResizeObserver(agendarAlinhamento);
        layout.querySelectorAll('.itens-grid').forEach(tabela => observer.observe(tabela));
        window.addEventListener('resize', agendarAlinhamento);
        return () => {
            observer.disconnect();
            cancelAnimationFrame(frame);
            window.removeEventListener('resize', agendarAlinhamento);
        };
    });

    function cabecalhoOrdenavelItens(coluna, texto) {
        const indicador = ordenacaoItens.coluna === coluna
            ? ordenacaoItens.direcao === 'asc' ? '↑' : '↓'
            : '';

        return (
            <button
                type="button"
                className="itens-sort-button"
                onClick={() => alternarOrdenacaoItens(coluna)}
            >
                <span>{texto}</span>
                <span className="itens-sort-indicator">{indicador}</span>
            </button>
        );
    }

    const recalculando = seqEmSimulacao != null || statusTributacao === 'calculando';
    const situacaoCalculo = statusTributacao === 'historico' ? '—' : recalculando ? 'Recalculando…' : statusTributacao === 'erro' ? 'Falha no cálculo' : 'Pendente';
    const moedaCalculada = valor => valor == null ? situacaoCalculo : format.moeda(valor);
    const percentualCalculado = (valor, casas) => valor == null ? '—' : format.percentual(valor, casas);

    function renderTotaisUnidade(unidade) {
        const possuiItensSelecionados = itensPedido.some(item => item.selecionado && Number(item.unidade) === unidade);
        const totais = totaisPorUnidade[unidade] || (possuiItensSelecionados
            ? {} : { valorVendaTotal: 0, freteCustoRateado: 0, sobraReal: 0, sobraPercentual: 0, fretePercentual: 0, freteCobradoNaNota: 0 });
        const { totalComIva, fretePercentual, sobraPercentual } = totais;
        const freteFoiCotado = Boolean(freteSelecionado[unidade]);

        return (
            <div className="unidade-totais" aria-label={`Totais da unidade ${unidade}`}>
                <div className="pedido-total-card pedido-total-venda">
                    <span className="pedido-total-label">Valor total</span>
                    <strong>{moedaCalculada(totais.valorVendaTotal)}</strong>
                    {possuiItensSelecionados && (
                        <>
                            {totais.totalIva != null && <small>IVA {format.moeda(totais.totalIva)}</small>}
                            <span className="pedido-total-label pedido-total-label-iva">Total + IVA</span>
                            <strong className={totalComIva == null ? 'pedido-total-pendente' : undefined}>
                                {moedaCalculada(totalComIva)}
                            </strong>
                        </>
                    )}
                </div>
                <div className="pedido-total-card pedido-total-frete">
                    <span className="pedido-total-label">Frete</span>
                    {opcaoFrete === 'COBRAR_NF' && <small>Cobrar do cliente: {moedaCalculada(totais.freteCobradoNaNota)}</small>}
                    {freteFoiCotado ? (
                        <>
                            <div className="frete-valor-row">
                                {!cobrancaCalculada.valorFixo && <div className="frete-valor">
                                    <strong>{percentualCalculado(fretePercentual)}</strong>
                                    <small>{moedaCalculada(totais.freteCustoRateado)}</small>
                                </div>}
                                <div className="lov-info-wrap frete-info-inline">
                                    <span className="lov-info-icon">i</span>
                                    <div className="lov-tooltip-info frete-tooltip">
                                        <strong style={{display: 'block', marginBottom: 8}}>Cotações de frete</strong>
                                        { (cotacoesFrete[unidade] || []).length === 0 ? (
                                            <div className="lov-tooltip-acordo">Nenhuma cotação disponível</div>
                                        ) : (
                                            (cotacoesFrete[unidade] || []).map((t, idx) => {
                                                const isSel = Boolean(freteSelecionado[unidade] && String(freteSelecionado[unidade].cnpj) === String(t.cnpj) && Number(freteSelecionado[unidade].valor) === Number(t.valor));
                                                return (
                                                    <div key={idx} className={['frete-tooltip-item', isSel ? 'frete-tooltip-item-selected' : ''].filter(Boolean).join(' ')} onClick={(e) => { e.stopPropagation(); selecionarTransportadora(unidade, t); }}>
                                                        <label className="frete-tooltip-row">
                                                            <input type="checkbox" className="frete-checkbox" checked={isSel} readOnly />
                                                            <div className="frete-tooltip-main">
                                                                <div className="tip-linha">
                                                                    <span className="tip-nome" style={{flex: '1 1 auto'}}>{t.nome}</span>
                                                                    <span className="tip-valor">{formatarPrazoFrete(t)}</span>
                                                                    <span className="tip-valor" style={{marginLeft: 12}}>{format.moeda(t.valor)}</span>
                                                                </div>
                                                            </div>
                                                        </label>
                                                    </div>
                                                );
                                            })
                                        )}
                                    </div>
                                </div>
                            </div>
                        </>
                    ) : (
                        <strong className="pedido-total-pendente">Não cotado</strong>
                    )}
                </div>
                <div className={`pedido-total-card ${totais.sobraReal == null ? '' : totais.sobraReal >= 0 ? 'pedido-total-sobra-positiva' : 'pedido-total-sobra-negativa'}`}>
                    <span className="pedido-total-label">Sobra</span>
                    <strong>{percentualCalculado(sobraPercentual)}</strong>
                    <small>{moedaCalculada(totais.sobraReal)}</small>
                </div>
            </div>
        );
    }

    function renderInfoItem(item, valores = {}) {
        if (!item) return '-';

        const freteItem = freteSelecionado[item.unidade];
        const possuiAcordo = itemPossuiAcordo(item);
        const possuiUltimaCompra = itemPossuiUltimaCompra(item);
        const tributos = [
            ['icms', valores.icmsProvisorio ? 'ICMS provisório' : 'ICMS'],
            ['difal', 'DIFAL'], ['st', 'ST'], ['pis', 'PIS', 4], ['cofins', 'Cofins', 4],
            ['cbs', 'CBS', 4], ['ibsUf', 'IBS estadual', 4], ['ibsMun', 'IBS municipal', 4],
            ['ipi', 'IPI'], ['fcp', 'FCP'], ['icmsDesonerado', 'ICMS deson (Funrural)']
        ];
        const composicoesBases = composicoesOracle(valores);

        return (
            <div className="info-cell-content">
                <IoInformationOutline className="icon info-icon" />
                <div className="tooltip-info">
                    <strong>Detalhes do Item</strong>
                    {statusTributacao === 'historico' && <div className="tip-linha">
                        <span className="tip-nome">Custo cotado:</span>
                        <span className="tip-valor">{moedaCalculada(item.vlrMedio)}</span>
                    </div>}
                    {valores.motivoIvaPendente && <div className="tip-linha">
                        <span className="tip-nome">IVA pendente</span>
                        <span className="tip-valor">{MOTIVOS_IVA[valores.motivoIvaPendente] || valores.motivoIvaPendente}</span>
                    </div>}
                    {tributos.map(([chave, nome, casas = 2]) => {
                        const tributo = valores.tributos?.[chave];
                        const aliquota = tributo?.aliquotaEfetiva ?? tributo?.aliquotaAplicada;
                        const nominal = tributo?.aliquotaNominal;
                        const base = tributo?.baseCalculo;
                        return (
                            <div className="tip-linha" key={chave}>
                                <span className="tip-nome" title={base != null ? `Base de cálculo ${format.moeda(base)}` : undefined}>{nome}:</span>
                                <span className="tip-valor">{moedaCalculada(tributo?.valor)}</span>
                                <span className="tip-percent" title={nominal != null ? 'Alíquota efetiva' : undefined}>
                                    {percentualCalculado(aliquota, casas)}
                                    {nominal != null && nominal !== aliquota && <small> ({format.percentual(nominal, casas)} nominal)</small>}
                                </span>
                            </div>
                        );
                    })}
                    <div className="tip-linha"><span className="tip-nome">Base IBS/CBS:</span><span className="tip-valor">{moedaCalculada(valores.tributos?.cbs?.baseCalculo)}</span></div>
                    <div className="tip-linha"><span className="tip-nome">Valor total:</span><span className="tip-valor">{moedaCalculada(valores.valorVendaTotal)}</span></div>
                    <div className="tip-linha"><span className="tip-nome">IVA (IBS + CBS):</span><span className="tip-valor">{moedaCalculada(valores.totalIva)}</span></div>
                    <div className="tip-linha"><strong className="tip-nome">Total + IVA:</strong><strong className="tip-valor">{moedaCalculada(valores.totalComIva)}</strong></div>
                    <details className="tip-bases">
                        <summary className="tip-bases-titulo">Composição das bases</summary>
                        <div className="tip-bases-conteudo">
                            {composicoesBases.map(base => (
                                <div className="tip-base-linha" key={base.nome}>
                                    <span className="tip-base-nome">{base.nome}</span>
                                    <div className="tip-base-componentes">
                                        {base.componentes.map((itemBase, index) => (
                                            <span className={`tip-base-chip tip-base-chip-${itemBase.tipo}`} key={`${itemBase.nome}-${index}`}>
                                                {itemBase.tipo === 'soma' ? '+ ' : itemBase.tipo === 'abate' ? '− ' : ''}{itemBase.nome}
                                                {itemBase.valor != null && ` ${format.moeda(itemBase.valor)}`}
                                            </span>
                                        ))}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </details>
                    <div className="tip-linha"><span className="tip-nome">Frete rateado:</span><span className="tip-valor">{moedaCalculada(valores.freteCustoRateado)}</span></div>
                    <div className="tip-linha"><span className="tip-nome">Sobra:</span><span className="tip-valor">{moedaCalculada(valores.sobraReal)}</span></div>
                    <div className="tip-linha"><span className="tip-nome">Transportadora:</span><span className="tip-valor">{freteItem?.nome || '-'}</span></div>
                    <div className="tip-linha"><span className="tip-nome">Frete cobrado:</span><span className="tip-valor">{moedaCalculada(valores.freteCobradoNaNota)}</span></div>
                    <div className="tip-linha"><span className="tip-nome">Prazo:</span><span className="tip-valor">{formatarPrazoFrete(freteItem)}</span></div>
                    <div className="tip-linha"><span className="tip-nome">Última compra:</span><span className="tip-valor">{formatarDataUltimaCompraItem(item)}</span></div>
                    <div className="tip-linha"><span className="tip-nome">Ticket médio:</span><span className="tip-valor">{item.ticktMedio != null ? format.moeda(item.ticktMedio) : '-'}</span></div>
                    {possuiAcordo && (
                        <div className="tooltip-acordo">
                            <strong>Item possui acordo comercial</strong>
                            <div className="tip-linha"><span className="tip-nome">Pedidos:</span><span className="tip-valor">{getPedidosAcordoTexto(item.acordosComerciais)}</span></div>
                        </div>
                    )}
                    {possuiUltimaCompra && (
                        <div className="tooltip-ultima-compra">
                            <strong>Últimas compras</strong>
                            {item.ultimaCompraItemDasUltimasCompras.slice(0, parametros.HISTORICO_COMPRAS_POR_ITEM).map((compra, index) => (
                                <div className="historico-compra-linha" key={`${compra.dta_emissao}-${compra.vlr_unitario}-${index}`}>
                                    {getCodigoUnidadeCompra(compra)} - {formatarDataHistoricoCliente(compra.dta_emissao)} - {format.moeda(compra.vlr_unitario)} - Qtd.: {compra.qtd_lancamento != null ? Number(compra.qtd_lancamento).toLocaleString('pt-BR', { maximumFractionDigits: 4 }) : '-'}
                                </div>
                            ))}
                        </div>
                    )}
                   <NotasItemCliente consulta={notasCliente} codCliente={cliente?.cod_pessoa} codItem={item.cod_item} />
                </div>
            </div>
        );
    }

    return (
        <div className="item-card">
                <div className="pedido-title item-card-title-actions">
                    <h2>Itens do Pedido</h2>
                    <div className="itens-acoes-botoes">
                    <button type="button" className="btn-recalcular-itens" title="Importar itens do Excel"
                        aria-label="Importar itens do Excel" disabled={loading || loadingDadosCliente}
                        onClick={() => setImportacaoAberta(true)}><FaUpload /></button>
                    <button
                        type="button"
                        className="btn-recalcular-itens"
                        onClick={recalcularItensManualmente}
                        disabled={loading || loadingDadosCliente || !itensPedido.length}
                    >
                        Recalcular itens
                    </button>
                    </div>
                </div>
                {recalculando && <small role="status" className="pedido-total-pendente">
                    {seqEmSimulacao != null ? 'Recalculando a sobra…' : 'Recalculando preços e impostos…'}
                </small>}
                {erroTributacao && <small role="alert">{erroTributacao}</small>}
                {importacaoAberta && <ModalImportarItens onClose={() => setImportacaoAberta(false)} onImportar={importarItensExcel} />}
                <div className="itens-table-wrapper">
                    <div className="tabelas-itens-layout" ref={tabelasRef}>
                        <section className="tabela-itens-bloco tabela-itens-principal">
                            <div className="tabela-bloco-cabecalho">
                                <div className="itens-legenda-titulo">
                                    <h3>Itens</h3>
                                    <div className="itens-legenda-info">
                                        <button type="button" className="itens-legenda-trigger" aria-label="Ver legenda dos itens">
                                            <IoInformationOutline />
                                        </button>
                                        <div className="itens-legenda-tooltip" role="tooltip">
                                            <strong>Legenda dos itens</strong>

                                            <div className="itens-legenda-secao">
                                                <span className="itens-legenda-subtitulo">Cores e símbolos</span>
                                                <div className="itens-legenda-linha"><span className="itens-legenda-cor legenda-cor-acordo" /><b>©</b><span>Acordo comercial</span></div>
                                                <div className="itens-legenda-linha"><span className="itens-legenda-cor legenda-cor-ultima-compra" /><b>✓</b><span>Item da última compra</span></div>
                                                <div className="itens-legenda-linha"><span className="itens-legenda-cor legenda-cor-preco-bloqueado" /><b>$</b><span>Preço promocional ou contrato</span></div>
                                                <div className="itens-legenda-linha"><span className="itens-legenda-cor legenda-cor-sem-tributacao" /><b>!</b><span>Item sem tributação</span></div>
                                                <div className="itens-legenda-linha"><span className="itens-legenda-cor legenda-cor-lote-proximo" /><FaHourglassHalf /><span>Lote com validade próxima</span></div>
                                            </div>

                                            <div className="itens-legenda-secao itens-legenda-margens">
                                                <span className="itens-legenda-subtitulo">Margens mínimas</span>
                                                <div><span className="itens-legenda-segmento">AC</span><strong>{parametros.SOBRA_MINIMA_AC_ITEM}%</strong></div>
                                                <div><span className="itens-legenda-segmento">MMT</span><strong>{parametros.SOBRA_MINIMA_MMT_ITEM}%</strong></div>
                                                <div><span className="itens-legenda-segmento">Total da unidade</span><strong>{parametros.SOBRA_MINIMA_TOTAL_GERAL}% (somente AC: {parametros.SOBRA_MINIMA_TOTAL_AC}%)</strong></div>
                                            </div>

                                            <small>Valores abaixo da margem seguem para aprovação em situação 70.</small>
                                        </div>
                                    </div>
                                </div>
                                <span>Dados do item</span>
                            </div>
                            <table className="itens-grid itens-grid-selecao">
                                <thead><tr><th>Seq.</th><th>Cód.</th><th>{cabecalhoOrdenavelItens('descricao', 'Item')}</th><th>{cabecalhoOrdenavelItens('principiosAtivos', 'Princ. ativo')}</th><th>{cabecalhoOrdenavelItens('marca', 'Marca')}</th><th></th></tr></thead>
                                <tbody>
                                    {itensAgrupadosOrdenados.map(grupo => {
                                        let itemBase = grupo[201] || grupo[203];
                                        const possuiAcordo = [grupo[201], grupo[203]].some(item => item && itemPossuiAcordo(item));
                                        const possuiPrecoBloqueado = [grupo[201], grupo[203]].some(item => item && itemPossuiPrecoListaBloqueado(item));
                                        const possuiUltimaCompra = [grupo[201], grupo[203]].some(item => item && itemPossuiUltimaCompra(item)) && !possuiAcordo && !possuiPrecoBloqueado;
                                        const semTributacao = [grupo[201], grupo[203]].some(item => item && itemSemTributacao(item));
                                        const loteProximo = lotesProximosMap[String(itemBase.cod_item)];
                                        const destaqueClassificacao = getDestaqueClassificacao(itemBase);
                                        if (destaqueClassificacao) {
                                            itemBase = {
                                                ...itemBase,
                                                descricao: `${itemBase.descricao}\n${destaqueClassificacao}`
                                            };
                                        }
                                        const classeLinha = getClasseLinhaItem({ loteProximo, semTributacao, possuiPrecoBloqueado, possuiAcordo, possuiUltimaCompra });
                                        return (
                                            <tr key={grupo.grupoId} className={classeLinha}>
                                                <td>{itemBase.numItem}</td>
                                                <td>{itemBase.cod_item}{loteProximo && <FaHourglassHalf className="item-lote-proximo-marca" title="Lote com validade próxima" aria-label="Lote com validade próxima" />}{possuiPrecoBloqueado && <span className="item-preco-bloqueado-marca" title="Preço de lista promocional ou contrato">$</span>}{possuiAcordo && <span className="item-acordo-marca">©</span>}{[grupo[201], grupo[203]].some(item => item && itemPossuiUltimaCompra(item)) && <span className="item-ultima-compra-marca">✓</span>}</td>
                                                <td><span className="item-cell-text">{itemBase.descricao}</span><LotesDisponiveisItem codItem={itemBase.cod_item} descricao={itemBase.descricao} />{semTributacao && <span className="item-sem-tributacao-marca">Item sem tributação</span>}</td>
                                                <td><span className="item-cell-text">{itemBase.principiosAtivos || '-'}</span></td>
                                                <td>{itemBase.marca || '-'}</td>
                                                <td><button type="button" className="btn-remover-item" onClick={() => removerItem(grupo.grupoId)} title="Remover item"><FaTrash /></button></td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </section>

                        {[{ unidade: 201, titulo: 'Unidade 201 (Matriz)' }, { unidade: 203, titulo: 'Unidade 203 (Filial)' }].map(config => (
                            <section className="tabela-itens-bloco tabela-unidade-resumo" data-unidade={config.unidade} key={config.unidade}>
                                <div className="tabela-bloco-cabecalho">
                                    <h3>{config.titulo}</h3>
                                    <div className="item-selection-menu">
                                        <button type="button" className="item-selection-trigger" onClick={() => setMenuSelecaoItensOpen(prev => prev === config.unidade ? null : config.unidade)}>Selecionar</button>
                                        {menuSelecaoItensOpen === config.unidade && (
                                            <div className="item-selection-dropdown">
                                                <button type="button" onClick={() => selecionarItensPorUnidade(config.unidade, true)}>Marcar todos</button>
                                                <button type="button" onClick={() => selecionarItensPorUnidade(config.unidade, false)}>Desmarcar todos</button>
                                            </div>
                                        )}
                                    </div>
                                </div>
                                <table className="itens-grid itens-grid-unidade">
                                    <thead><tr><th>Enviar</th><th>Qtd.</th><th>Estoque</th><th>Preço negociado</th><th>Vlr Total</th><th>Sobra %</th><th>Info</th></tr></thead>
                                    <tbody>
                                        {itensAgrupadosOrdenados.map(grupo => {
                                            const item = grupo[config.unidade];
                                            const possuiAcordo = item && itemPossuiAcordo(item);
                                            const possuiPrecoBloqueado = item && itemPossuiPrecoListaBloqueado(item);
                                            const possuiUltimaCompra = item && itemPossuiUltimaCompra(item) && !possuiAcordo && !possuiPrecoBloqueado;
                                            if (!item) return <tr key={grupo.grupoId}><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td></tr>;
                                            const simulandoItem = seqEmSimulacao === item.seq;
                                            const resultado = calcularValoresItem(item);
                                            const valores = simulandoItem ? undefined : resultado;
                                            const precoEfetivo = resultado?.precoUnitarioNegociado;
                                            const precoInformado = item.valorLista === '' ? item.precoOracle : item.valorLista ?? item.precoOracle;
                                            const precoExibido = edicaoPreco?.seq === item.seq
                                                ? edicaoPreco.valor
                                                : formatarMilharesBR(precoEfetivo ?? precoInformado);
                                            const semTributacao = itemSemTributacao(item);
                                            const loteProximo = lotesProximosMap[String(item.cod_item)];
                                            const classeLinha = getClasseLinhaItem({ loteProximo, semTributacao, possuiPrecoBloqueado, possuiAcordo, possuiUltimaCompra });
                                            return (
                                                <tr key={grupo.grupoId} className={classeLinha}>
                                                    <td><input type="checkbox" checked={Boolean(item.selecionado)} disabled={semTributacao} title={semTributacao ? 'Item sem tributação: envio ao ERP bloqueado' : undefined} onChange={(e) => handleCheckboxChange(item.seq, e.target.checked)} aria-label={`Enviar item ${item.cod_item} pela unidade ${item.unidade}`} /></td>
                                                    <td><input className="item-table-input" data-field="quantidade-unidade" data-unidade={item.unidade} data-seq={item.seq} value={item.quantidade} disabled={!item.selecionado || semTributacao} onChange={(e) => handleQuantidadeChange(item.seq, e.target.value)} onBlur={() => validarMultiplo(item.seq)} onKeyDown={navegarCamposItens} /></td>
                                                    <td>{item.estoque}</td>
                                                    <td>
                                                        <input
                                                            className="item-table-input item-table-money"
                                                            data-field="valor-lista"
                                                            data-unidade={item.unidade}
                                                            data-seq={item.seq}
                                                            value={precoExibido}
                                                            disabled={item.precoListaBloqueado || item.aguardandoListaPreco}
                                                            title={item.precoListaBloqueado ? 'Preço bloqueado por contrato' : item.precoListaPromocional ? 'Preço promocional: permitido somente aumentar' : undefined}
                                                            aria-label={`Preço negociado do item ${item.cod_item} na unidade ${item.unidade}`}
                                                            onFocus={evento => {
                                                                const valor = String(precoEfetivo ?? precoInformado ?? '').replace('.', ',');
                                                                setEdicaoPreco({ seq: item.seq, valor, alterado: false });
                                                                evento.target.select();
                                                            }}
                                                            onChange={evento => setEdicaoPreco({
                                                                seq: item.seq, valor: maskMoneyBR(evento.target.value, 4), alterado: true
                                                            })}
                                                            onBlur={() => {
                                                                if (edicaoPreco?.seq === item.seq && edicaoPreco.alterado) {
                                                                    aplicarPrecoUnitario(item.seq, edicaoPreco.valor);
                                                                }
                                                                setEdicaoPreco(null);
                                                            }}
                                                            onKeyDown={navegarCamposItens}
                                                        />
                                                    </td>
                                                    <td>
                                                        {moedaCalculada(valores?.valorVendaTotal)}
                                                        <span className="item-total-com-iva">
                                                            <small>Total + IVA</small>
                                                            <strong>{moedaCalculada(valores?.totalComIva)}</strong>
                                                        </span>
                                                    </td>
                                                    <td>
                                                        <input
                                                            type="text"
                                                            inputMode="decimal"
                                                            className="item-table-input item-table-percent"
                                                            data-field="sobra-percentual"
                                                            data-unidade={item.unidade}
                                                            data-seq={item.seq}
                                                            value={simulandoItem ? '' : (item.sobraDesejada ?? valores?.sobraPercentual?.toFixed(2) ?? '')}
                                                            placeholder={valores?.sobraPercentual == null ? situacaoCalculo : undefined}
                                                            disabled={item.precoListaBloqueado || item.aguardandoListaPreco || simulandoItem}
                                                            title={item.precoListaBloqueado ? 'Sobra bloqueada por contrato' : item.precoListaPromocional ? 'O preço resultante não pode ser menor que o promocional' : undefined}
                                                            onFocus={e => e.target.select()}
                                                            onChange={e => handleSobraPercentualChange(item.seq, e.target.value)}
                                                            onBlur={e => aplicarSobraPercentual(item, e.target.value)}
                                                            onKeyDown={navegarCamposItens}
                                                            style={{ color: valores?.sobraReal == null ? undefined : valores.sobraReal >= 0 ? 'green' : 'red', fontWeight: 'bold' }}
                                                            aria-label={`Sobra percentual do item ${item.cod_item} na unidade ${item.unidade}`}
                                                        />
                                                    </td>
                                                    <td className="info-cell">{renderInfoItem(item, valores)}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                                {renderTotaisUnidade(config.unidade)}
                            </section>
                        ))}
                    </div>
                </div>
                <div className="item-card-container">
                    <button className="btn-adicionar-item" onClick={() => {
                        if (!cliente) {
                            setModalErro({
                                aberto: true,
                                mensagem: `Selecione um cliente antes de adicionar item!`
                            });
                            return;
                        }
                        if (!operacao.cod_oper) {
                            setModalErro({
                                aberto: true,
                                mensagem: `Selecione uma operação antes de adicionar item!`
                            });
                            return;
                        }
                        if (!CondPgto.cod_cond_pgto) {
                            setModalErro({
                                aberto: true,
                                mensagem: `Selecione uma condição de pagamento antes de adicionar item!`
                            });
                            return;
                        }
                        setOpenLovItens(true)
                    }
                    }>+ Item</button>
                    <button className="btn-cotar-simfrete" onClick={cotar}>Cotar SimFrete</button>
                </div>

                <LovItens
                    isOpen={openLovItens}
                    setLovOpen={() => setOpenLovItens(!openLovItens)}
                    itensExistentes={itensPedido}
                    codCliente={cliente?.cod_pessoa}
                    codOper={operacao.cod_oper}
                    codCondPgto={CondPgto.cod_cond_pgto}
                    ultimasComprasMap={ultimasComprasClienteMap}
                    notasCliente={notasCliente}
                    onSelect={(item) => adicionarItem(item)}
                />
                <LoadingOverlay isOpen={loading || loadingDadosCliente} />

            </div>
    );
}
