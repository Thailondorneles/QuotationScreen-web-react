import { useId, useState } from 'react';
import { dataIso, formatarDataPainel } from '../../domain/demandaContratos/meuPainel';
import { diasDesde, filtrarPropostasAguardando } from '../../domain/demandaContratos/negociacoes';
import { AvisoConsulta } from './NegociacoesInformacoes';

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const numero = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });
const dataHora = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const prazoAtencao = 15;
const rotuloDias = dias => dias === 1 ? '1 dia' : `${dias} dias`;

function RelatorioSituacao({ relatorio }) {
    const atualizado = relatorio?.atualizado_em && new Date(relatorio.atualizado_em);
    if (!atualizado || !Number.isFinite(+atualizado)) return null;

    const dias = diasDesde(dataIso(atualizado));
    const detalhes = [relatorio.nome, relatorio.total_linhas != null && `${numero.format(relatorio.total_linhas)} linhas`].filter(Boolean);
    return <div className={`demanda-propostas-relatorio${dias >= 2 ? ' demanda-propostas-relatorio-antigo' : ''}`}>
        <p>Relatório da situação 35</p>
        <strong><time dateTime={relatorio.atualizado_em}>{dataHora.format(atualizado)}</time> · {dias ? `há ${rotuloDias(dias)}` : 'Hoje'}</strong>
        {detalhes.length > 0 && <small>{detalhes.join(' · ')}</small>}
    </div>;
}

function LinhaProposta({ proposta }) {
    const [aberta, setAberta] = useState(false);
    const idItens = useId();
    const dias = proposta.diasAguardando ?? diasDesde(proposta.emissao);
    const temItens = proposta.itens.length > 0;
    const rotuloProposta = `Itens da proposta ${proposta.pedido}${proposta.unidade ? `, unidade ${proposta.unidade}` : ''}`;
    return <>
        <tr className={`demanda-propostas-linha${aberta ? ' demanda-contrato-aberto' : ''}`} onClick={() => setAberta(atual => !atual)}>
            <td className="demanda-propostas-cliente"><small>{proposta.cliente}</small> {proposta.nome}</td>
            <td>{proposta.representante || '—'}</td>
            <td>{proposta.consultor || '—'}</td>
            <td><button type="button" className="demanda-pedido-expandir" aria-expanded={aberta} aria-controls={idItens} aria-label={rotuloProposta}>
                <span aria-hidden="true">{aberta ? '▾' : '▸'}</span> <strong>{proposta.pedido}</strong>
            </button></td>
            <td>{formatarDataPainel(proposta.emissao)}</td>
            <td className="demanda-propostas-numero"><strong className={dias > prazoAtencao ? 'demanda-propostas-atraso' : undefined}>
                {dias == null ? '—' : rotuloDias(dias)}
            </strong></td>
            <td className="demanda-propostas-numero">{numero.format(proposta.qtdItens)}</td>
            <td className="demanda-propostas-numero"><strong>{moeda.format(proposta.valorMensal)}</strong></td>
        </tr>
        <tr id={idItens} hidden={!aberta} className="demanda-propostas-detalhe">
            <td colSpan={3}></td>
            <td colSpan={5}>
                {aberta && (temItens ? <table className="demanda-propostas-itens" aria-label={rotuloProposta}>
                    <thead><tr><th scope="col">Código</th><th scope="col">Descrição</th>
                        <th scope="col" className="demanda-propostas-numero">Qtd. mensal</th>
                        <th scope="col" className="demanda-propostas-numero">Vlr. unit.</th>
                        <th scope="col" className="demanda-propostas-numero">Vlr. total</th></tr></thead>
                    <tbody>{proposta.itens.map(({ codigo, descricao, quantidade, preco, valorTotal }, indice) => <tr key={`${codigo}-${indice}`}>
                        <td>{codigo}</td><td>{descricao || '—'}</td>
                        <td className="demanda-propostas-numero">{numero.format(quantidade)}</td>
                        <td className="demanda-propostas-numero">{moeda.format(preco)}</td>
                        <td className="demanda-propostas-numero"><strong>{moeda.format(valorTotal)}</strong></td>
                    </tr>)}</tbody>
                </table> : <p className="demanda-orientacao">Nenhum item nesta proposta.</p>)}
            </td>
        </tr>
    </>;
}

export function PropostasAguardandoCliente({ consulta, onRecarregar }) {
    const [unidade, setUnidade] = useState('');
    const [busca, setBusca] = useState('');
    const { estado, dados } = consulta;
    const propostas = dados?.propostas || [];
    const unidades = dados?.unidades || [];
    const unidadeSelecionada = unidades.includes(unidade) ? unidade : '';
    const { visiveis, clientes, valorMensal } = filtrarPropostasAguardando(propostas, unidadeSelecionada, busca);
    const pronto = estado === 'pronto';

    return <section className="pedido-card demanda-propostas" aria-labelledby="demanda-propostas-titulo">
        <div className="demanda-consulta-filtros demanda-negociacoes-unidade demanda-propostas-unidade">
            <label>Unidade<select value={unidadeSelecionada} disabled={!pronto || !unidades.length} onChange={evento => setUnidade(evento.target.value)}>
                <option value="">Todas as unidades</option>
                {unidades.map(codigo => <option value={codigo} key={codigo}>Unidade {codigo}</option>)}
            </select></label>
            {pronto && propostas.length > 0 && !unidades.length && <p className="demanda-orientacao">O filtro fica disponível quando a consulta inclui a unidade.</p>}
        </div>
        <h2 className="pedido-title" id="demanda-propostas-titulo">Propostas aguardando o cliente</h2>
        <p className="demanda-orientacao demanda-propostas-descricao">Propostas na situação 35, aguardando assinatura do cliente, da mais antiga para a mais nova.</p>
        <div className="demanda-consulta-filtros demanda-propostas-busca">
            <label>Cliente<input type="search" placeholder="Código ou nome" value={busca} disabled={!pronto} onChange={evento => setBusca(evento.target.value)} /></label>
        </div>
        <RelatorioSituacao relatorio={dados?.relatorio} />
        <dl className="demanda-indicadores demanda-propostas-indicadores" aria-label="Resumo das propostas">
            <div><dt>Clientes com proposta aguardando</dt><dd>{pronto ? numero.format(clientes) : '—'}</dd></div>
            <div><dt>Propostas aguardando</dt><dd>{pronto ? numero.format(visiveis.length) : '—'}</dd></div>
            <div><dt>Valor mensal das propostas</dt><dd>{pronto ? moeda.format(valorMensal) : '—'}</dd></div>
        </dl>
        <div className="demanda-tabela-scroll demanda-propostas-rolagem" tabIndex={0} aria-label="Propostas aguardando assinatura">
            <table className="demanda-propostas-tabela">
                <thead><tr><th scope="col">Cliente</th><th scope="col">Representante</th><th scope="col">Consultor</th>
                    <th scope="col">Proposta</th><th scope="col">Emissão</th><th scope="col" className="demanda-propostas-numero">Aguardando</th>
                    <th scope="col" className="demanda-propostas-numero">Itens</th><th scope="col" className="demanda-propostas-numero">Valor mensal</th></tr></thead>
                <tbody>{visiveis.length ? visiveis.map(proposta => <LinhaProposta proposta={proposta} key={proposta.chave} />) :
                    <tr><td colSpan={8} className="demanda-propostas-sem-resultados">
                        <AvisoConsulta estado={estado} descricao="as propostas aguardando o cliente" onRecarregar={onRecarregar} />
                        {estado === 'indisponivel' && <div className="demanda-negociacoes-aviso" role="status">
                            <p className="demanda-orientacao">A consulta de propostas na situação 35 ainda está indisponível.</p>
                            <button type="button" className="btn-recalcular-itens" onClick={onRecarregar}>Tentar novamente</button>
                        </div>}
                        {pronto && <p className="demanda-orientacao" role="status">Nenhuma proposta aguardando o cliente para os filtros selecionados.</p>}
                    </td></tr>}
                </tbody>
            </table>
        </div>
        {visiveis.length > 0 && <p className="demanda-orientacao demanda-propostas-legenda">Clique na linha da proposta para ver os itens. Em vermelho, propostas aguardando há mais de {prazoAtencao} dias.</p>}
    </section>;
}
