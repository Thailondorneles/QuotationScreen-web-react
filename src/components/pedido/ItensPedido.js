import { formatarPrazoFrete } from '../../utils/prazoFrete';
import { useState } from 'react';
import { parametros } from "../../config/parametrosAplicacao";
import { NotasItemCliente } from "../NotasItemCliente";
import LotesDisponiveisItem from "../LotesDisponiveisItem";
import { FaTrash, FaHourglassHalf, FaUpload, FaChevronDown, FaChevronRight } from "react-icons/fa";
import { ModalImportarItens } from "../ModalImportarItens";
import { LovItens } from "../LovItens.js";
import { IoInformationOutline } from "react-icons/io5";
import { format } from "../../utils/format.js";
import { maskMoneyBR, formatarMilharesBR } from "../../utils/maskMoney.js";
import LoadingOverlay from "../LoadingOverlay.js";

const UNIDADES = [{ unidade: 201, nome: 'Matriz' }, { unidade: 203, nome: 'Filial' }];

// Mínimo de sobra exibido no item; a avaliação da situação no envio continua em acoes/integracao.js.
function classificacaoSobra(item) {
    const classificacao = String(item?.classificacao ?? '').trim().toUpperCase();
    if (parametros.SOBRA_CLASSES_MMT.includes(classificacao)) return { nome: 'MMT', minimo: parametros.SOBRA_MINIMA_MMT_ITEM };
    if (parametros.SOBRA_CLASSES_AC.includes(classificacao)) return { nome: 'AC', minimo: parametros.SOBRA_MINIMA_AC_ITEM };
    return null;
}

const MOTIVOS_IVA = {
    SEM_TRIBUTACAO: 'Item sem tributação',
    SEM_PRECO: 'Item sem preço na lista desta unidade',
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
    valoresExibicaoItem,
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
    const [edicaoPreco, setEdicaoPreco] = useState(null);
    // Apenas visual: itens recolhidos escondem as linhas das unidades, sem alterar dados.
    const [recolhidos, setRecolhidos] = useState(() => new Set());
    const alternarItem = grupoId => setRecolhidos(anteriores => {
        const proximos = new Set(anteriores);
        if (proximos.has(grupoId)) proximos.delete(grupoId);
        else proximos.add(grupoId);
        return proximos;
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

    function exibicaoUnidade(item) {
        if (!item) return null;
        const simulandoItem = seqEmSimulacao === item.seq;
        const resultado = calcularValoresItem(item);
        // Linha sem alteração mantém os valores anteriores (em cinza) até o novo cálculo chegar.
        const exibicao = valoresExibicaoItem ? valoresExibicaoItem(item) : { valores: resultado, provisorio: false };
        return {
            simulandoItem,
            resultado,
            valores: simulandoItem ? undefined : exibicao.valores,
            provisorio: !simulandoItem && exibicao.provisorio
        };
    }

    function renderSituacaoUnidade(item, valores, classificacao, maiorSobra) {
        if (valores?.sobraPercentual == null) return <span className="item-situacao-vazia">—</span>;
        const chips = [];
        if (item.precoListaBloqueado) {
            chips.push(<span key="regra" className="item-situacao-chip item-situacao-neutra" title="Itens de contrato não seguem a sobra mínima por item">Contrato</span>);
        } else if (classificacao) {
            const acima = valores.sobraPercentual >= classificacao.minimo;
            chips.push(<span key="regra" className={`item-situacao-chip ${acima ? 'item-situacao-ok' : 'item-situacao-alerta'}`}
                title={`Sobra mínima do item: ${classificacao.minimo}%`}>{acima ? 'Acima do mín.' : 'Abaixo do mín.'}</span>);
        } else {
            chips.push(<span key="regra" className="item-situacao-chip item-situacao-neutra">Sem mínimo</span>);
        }
        if (maiorSobra) chips.push(<span key="maior" className="item-situacao-chip item-situacao-destaque">★ Maior sobra</span>);
        return chips;
    }

    function renderLinhaUnidade(item, config, exibicao, classificacao, maiorSobra) {
        const nomeUnidade = <span className={`item-unidade-badge item-unidade-badge-${config.unidade}`}>{config.nome} {config.unidade}</span>;
        if (!item) {
            return <tr key={config.unidade}><td>-</td><td className="item-unidade-nome">{nomeUnidade}</td><td colSpan={11}>Unidade não incluída neste item</td></tr>;
        }
        const possuiAcordo = itemPossuiAcordo(item);
        const possuiPrecoBloqueado = itemPossuiPrecoListaBloqueado(item);
        const possuiUltimaCompra = itemPossuiUltimaCompra(item) && !possuiAcordo && !possuiPrecoBloqueado;
        const { simulandoItem, resultado, valores, provisorio } = exibicao;
        const tituloProvisorio = provisorio ? 'Valor do cálculo anterior; aguardando o novo cálculo' : undefined;
        const classeProvisorio = provisorio ? 'item-valor-provisorio' : undefined;
        const precoEfetivo = resultado?.precoUnitarioNegociado;
        const precoInformado = item.valorLista === '' ? item.precoOracle : item.valorLista ?? item.precoOracle;
        const precoExibido = edicaoPreco?.seq === item.seq
            ? edicaoPreco.valor
            : formatarMilharesBR(precoEfetivo ?? precoInformado);
        const semTributacao = itemSemTributacao(item);
        const loteProximo = lotesProximosMap[String(item.cod_item)];
        const classeLinha = getClasseLinhaItem({ loteProximo, semTributacao, possuiPrecoBloqueado, possuiAcordo, possuiUltimaCompra });
        // Valores por unidade de produto apenas para exibição, a partir dos totais devolvidos pelo Oracle.
        const quantidade = valores?.quantidade;
        const porUnidade = valor => valor != null && quantidade > 0 ? valor / quantidade : null;
        const ivaUnitario = porUnidade(valores?.totalIva);
        const percentualIva = valores?.totalIva != null && valores.valorVendaTotal > 0
            ? valores.totalIva / valores.valorVendaTotal * 100 : null;
        const celulaCalculada = (conteudo, classe) => (
            <td className={[classe, classeProvisorio].filter(Boolean).join(' ') || undefined} title={tituloProvisorio}>{conteudo}</td>
        );
        return (
            <tr key={config.unidade} className={[classeLinha, item.selecionado ? '' : 'item-unidade-nao-enviada'].filter(Boolean).join(' ') || undefined}>
                <td><input type="checkbox" checked={Boolean(item.selecionado)} disabled={semTributacao} title={semTributacao ? 'Item sem tributação: envio ao ERP bloqueado' : undefined} onChange={(e) => handleCheckboxChange(item.seq, e.target.checked)} aria-label={`Enviar item ${item.cod_item} pela unidade ${item.unidade}`} /></td>
                <td className="item-unidade-nome">{nomeUnidade}</td>
                <td>{item.estoque}</td>
                <td><input className="item-table-input" data-field="quantidade-unidade" data-unidade={item.unidade} data-seq={item.seq} value={item.quantidade} disabled={!item.selecionado || semTributacao} onChange={(e) => handleQuantidadeChange(item.seq, e.target.value)} onBlur={() => validarMultiplo(item.seq)} onKeyDown={navegarCamposItens} aria-label={`Quantidade do item ${item.cod_item} na unidade ${item.unidade}`} /></td>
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
                {celulaCalculada(<>
                    {moedaCalculada(ivaUnitario)}
                    {percentualIva != null && <small className="item-valor-secundario">{format.percentual(percentualIva)}</small>}
                </>, 'item-coluna-iva')}
                {celulaCalculada(moedaCalculada(porUnidade(valores?.totalComIva)))}
                {celulaCalculada(<strong>{moedaCalculada(valores?.valorVendaTotal)}</strong>)}
                {celulaCalculada(moedaCalculada(valores?.totalIva), 'item-coluna-iva')}
                {celulaCalculada(<strong>{moedaCalculada(valores?.totalComIva)}</strong>)}
                <td className={['item-coluna-sobra', classeProvisorio].filter(Boolean).join(' ')}>
                    <input
                        type="text"
                        inputMode="decimal"
                        className="item-table-input item-table-percent"
                        data-field="sobra-percentual"
                        data-unidade={item.unidade}
                        data-seq={item.seq}
                        value={simulandoItem ? '' : (item.sobraDesejada ?? (provisorio ? '' : valores?.sobraPercentual?.toFixed(2)) ?? '')}
                        placeholder={valores?.sobraPercentual == null ? situacaoCalculo : provisorio ? valores.sobraPercentual.toFixed(2) : undefined}
                        disabled={item.precoListaBloqueado || item.aguardandoListaPreco || simulandoItem}
                        title={item.precoListaBloqueado ? 'Sobra bloqueada por contrato' : item.precoListaPromocional ? 'O preço resultante não pode ser menor que o promocional' : tituloProvisorio}
                        onFocus={e => e.target.select()}
                        onChange={e => handleSobraPercentualChange(item.seq, e.target.value)}
                        onBlur={e => aplicarSobraPercentual(item, e.target.value)}
                        onKeyDown={navegarCamposItens}
                        style={{ color: provisorio || valores?.sobraReal == null ? undefined : valores.sobraReal >= 0 ? 'green' : 'red', fontWeight: 'bold' }}
                        aria-label={`Sobra percentual do item ${item.cod_item} na unidade ${item.unidade}`}
                    />
                    {valores?.sobraReal != null && <small className="item-valor-secundario" title={tituloProvisorio}>{format.moeda(valores.sobraReal)}</small>}
                </td>
                <td className={['item-coluna-situacao', classeProvisorio].filter(Boolean).join(' ')} title={tituloProvisorio}>
                    {renderSituacaoUnidade(item, valores, classificacao, maiorSobra)}
                </td>
                <td className="info-cell">{renderInfoItem(item, valores)}</td>
            </tr>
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
                    <div className="itens-cards-toolbar">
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
                        <div className="itens-cards-ordenacao">
                            <span>Ordenar por</span>
                            {cabecalhoOrdenavelItens('descricao', 'Item')}
                            {cabecalhoOrdenavelItens('principiosAtivos', 'Princ. ativo')}
                            {cabecalhoOrdenavelItens('marca', 'Marca')}
                        </div>
                        <div className="itens-cards-acoes">
                            {UNIDADES.map(config => (
                                <div className="item-selection-menu" key={config.unidade}>
                                    <button type="button" className="item-selection-trigger" aria-expanded={menuSelecaoItensOpen === config.unidade}
                                        onClick={() => setMenuSelecaoItensOpen(prev => prev === config.unidade ? null : config.unidade)}>
                                        Selecionar {config.unidade} ▾
                                    </button>
                                    {menuSelecaoItensOpen === config.unidade && (
                                        <div className="item-selection-dropdown">
                                            <button type="button" onClick={() => selecionarItensPorUnidade(config.unidade, true)}>Marcar todos</button>
                                            <button type="button" onClick={() => selecionarItensPorUnidade(config.unidade, false)}>Desmarcar todos</button>
                                        </div>
                                    )}
                                </div>
                            ))}
                            <button type="button" className="item-selection-trigger" onClick={() => setRecolhidos(new Set())}>Expandir todos</button>
                            <button type="button" className="item-selection-trigger"
                                onClick={() => setRecolhidos(new Set(itensAgrupadosOrdenados.map(grupo => grupo.grupoId)))}>Recolher todos</button>
                        </div>
                    </div>

                    <div className="itens-cards-lista">
                        {itensAgrupadosOrdenados.map(grupo => {
                            const itemBase = grupo[201] || grupo[203];
                            const itensGrupo = [grupo[201], grupo[203]].filter(Boolean);
                            const possuiAcordo = itensGrupo.some(item => itemPossuiAcordo(item));
                            const possuiPrecoBloqueado = itensGrupo.some(item => itemPossuiPrecoListaBloqueado(item));
                            const possuiUltimaCompra = itensGrupo.some(item => itemPossuiUltimaCompra(item)) && !possuiAcordo && !possuiPrecoBloqueado;
                            const semTributacao = itensGrupo.some(item => itemSemTributacao(item));
                            const loteProximo = lotesProximosMap[String(itemBase.cod_item)];
                            const destaqueClassificacao = getDestaqueClassificacao(itemBase);
                            const classificacao = classificacaoSobra(itemBase);
                            const classeGrupo = getClasseLinhaItem({ loteProximo, semTributacao, possuiPrecoBloqueado, possuiAcordo, possuiUltimaCompra });
                            const aberto = !recolhidos.has(grupo.grupoId);
                            const exibicoes = Object.fromEntries(UNIDADES.map(({ unidade }) => [unidade, exibicaoUnidade(grupo[unidade])]));
                            const sobras = UNIDADES.map(({ unidade }) => exibicoes[unidade]?.valores?.sobraPercentual);
                            const unidadeMaiorSobra = sobras.every(Number.isFinite) && sobras[0] !== sobras[1]
                                ? (sobras[0] > sobras[1] ? 201 : 203) : null;
                            const idUnidades = `item-unidades-${grupo.grupoId}`;
                            return (
                                <article key={grupo.grupoId} className={['item-pedido-card', classeGrupo].filter(Boolean).join(' ')}
                                    aria-label={`Item ${itemBase.cod_item} - ${itemBase.descricao}`}>
                                    <header className="item-pedido-cabecalho">
                                        <button type="button" className="item-pedido-alternar" aria-expanded={aberto} aria-controls={idUnidades}
                                            aria-label={`${aberto ? 'Recolher' : 'Expandir'} o item ${itemBase.cod_item}`}
                                            onClick={() => alternarItem(grupo.grupoId)}>
                                            {aberto ? <FaChevronDown /> : <FaChevronRight />}
                                        </button>
                                        <span className="item-pedido-meta">Seq. <b>{itemBase.numItem}</b></span>
                                        <span className="item-pedido-meta">
                                            Cód. <b>{itemBase.cod_item}</b>
                                            {loteProximo && <FaHourglassHalf className="item-lote-proximo-marca" title="Lote com validade próxima" aria-label="Lote com validade próxima" />}
                                            {possuiPrecoBloqueado && <span className="item-preco-bloqueado-marca" title="Preço de lista promocional ou contrato">$</span>}
                                            {possuiAcordo && <span className="item-acordo-marca">©</span>}
                                            {itensGrupo.some(item => itemPossuiUltimaCompra(item)) && <span className="item-ultima-compra-marca">✓</span>}
                                        </span>
                                        <span className="item-pedido-descricao">
                                            <strong>{itemBase.descricao}{destaqueClassificacao && ` ${destaqueClassificacao}`}</strong>
                                            <LotesDisponiveisItem codItem={itemBase.cod_item} descricao={itemBase.descricao} />
                                            {semTributacao && <span className="item-sem-tributacao-marca">Item sem tributação</span>}
                                        </span>
                                        <span className="item-pedido-meta">Marca <b>{itemBase.marca || '—'}</b></span>
                                        <span className="item-pedido-meta item-pedido-principio">Princ. ativo <b>{itemBase.principiosAtivos || '—'}</b></span>
                                        {classificacao && <span className="item-pedido-chip">{classificacao.nome} · mín. {classificacao.minimo}%</span>}
                                        {!aberto && <span className="item-pedido-resumo">
                                            {UNIDADES.filter(({ unidade }) => grupo[unidade]?.selecionado).map(({ unidade }) => {
                                                const valores = exibicoes[unidade]?.valores;
                                                return <span key={unidade}>
                                                    {unidade}: {grupo[unidade].quantidade || 0} un · {moedaCalculada(valores?.valorVendaTotal)}
                                                    {valores?.sobraPercentual != null && ` · ${format.percentual(valores.sobraPercentual)}`}
                                                </span>;
                                            })}
                                        </span>}
                                        <button type="button" className="btn-remover-item item-pedido-remover" onClick={() => removerItem(grupo.grupoId)}
                                            title="Remover item" aria-label={`Remover o item ${itemBase.cod_item}`}><FaTrash /></button>
                                    </header>
                                    <div id={idUnidades} className="item-pedido-unidades" hidden={!aberto}>
                                        <table className="item-unidades-grid">
                                            <thead><tr>
                                                <th>Enviar</th><th>Unidade</th><th>Estoque</th><th>Qtd.</th><th>Preço un. S/IVA</th><th>IVA un.</th>
                                                <th>Preço un. C/IVA</th><th>Total S/IVA</th><th>IVA total</th><th>Total C/IVA</th><th>Sobra</th>
                                                <th>Situação</th><th>Info</th>
                                            </tr></thead>
                                            <tbody>
                                                {UNIDADES.map(config => renderLinhaUnidade(grupo[config.unidade], config, exibicoes[config.unidade],
                                                    classificacao, unidadeMaiorSobra === config.unidade))}
                                            </tbody>
                                        </table>
                                    </div>
                                </article>
                            );
                        })}
                    </div>

                    <div className="itens-totais-unidades">
                        {UNIDADES.map(config => (
                            <section key={config.unidade}>
                                <h3>Unidade {config.unidade} ({config.nome})</h3>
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
