import { useMemo, useRef, useState } from 'react';
import { andamentosPorTipo, formatarDataPainel, tiposAtividade } from '../../domain/demandaContratos/meuPainel';
import { montarFunil, rotuloSituacao } from '../../domain/demandaContratos/negociacoes';
import { AvisoConsulta } from './NegociacoesInformacoes';

const periodos = [['30', 'Últimos 30 dias'], ['90', 'Últimos 90 dias'], ['365', 'Últimos 12 meses'], ['tudo', 'Todo o período']];
const cores = { EM_ANDAMENTO: 'aberto', APRESENTADO: 'aberto', FECHADO: 'fechado', PERDIDO: 'perdido' };
const nomeTipo = tipo => tiposAtividade[tipo].slice(4);

function Funil({ etapas, selecao, onSelecionar, ocupado }) {
    return <section className="demanda-funil" aria-labelledby="demanda-funil-titulo">
        <h3 id="demanda-funil-titulo">Funil</h3>
        {etapas.map(({ tipo, situacoes }) => {
            const [, fechados, perdidos] = situacoes.map(item => item.registros.length);
            const decididos = fechados + perdidos;
            return <div key={tipo} className="demanda-funil-etapa">
                <h4>{tiposAtividade[tipo]}</h4>
                {situacoes.map(({ status, rotulo, aberto, registros }) => <button type="button" key={status}
                    className={`demanda-funil-cartao demanda-funil-${cores[status]}`}
                    aria-label={`${nomeTipo(tipo)} · ${rotulo} · ${registros.length}`}
                    aria-pressed={selecao?.tipo === tipo && selecao.status === status} aria-controls="demanda-funil-registros"
                    onClick={() => onSelecionar(tipo, status)} disabled={ocupado}>
                    <strong>{registros.length}</strong>
                    <span>{rotulo}</span>
                    <small>{aberto ? 'Em aberto' : 'No período'}</small>
                </button>)}
                <span className="demanda-funil-seta" aria-hidden="true">→</span>
                <div className="demanda-funil-cartao demanda-funil-conversao">
                    <strong>{decididos ? `${Math.round(fechados * 100 / decididos)}%` : '—'}</strong>
                    <span>Conversão</span>
                    <small>Fechados ÷ decididos</small>
                </div>
            </div>;
        })}
    </section>;
}

export function NegociacoesEmAndamento({ dadosCarteira, onAbrirHistorico }) {
    const { carteira, atividades, estadoCarteira, estadoAtividades, recarregarCarteira, recarregarAtividades, alterarAndamento } = dadosCarteira;
    const [unidade, setUnidade] = useState('');
    const [periodo, setPeriodo] = useState('90');
    const [tipoAberto, setTipoAberto] = useState('');
    const [selecao, setSelecao] = useState(null);
    const [edicao, setEdicao] = useState(null);
    const [salvando, setSalvando] = useState(false);
    const [mensagem, setMensagem] = useState('');
    const [erro, setErro] = useState('');
    const tituloLista = useRef(null);
    const pronto = estadoCarteira === 'pronto' && estadoAtividades === 'pronto';
    const { etapas, unidades } = useMemo(() => montarFunil(carteira || [], atividades, unidade, periodo), [carteira, atividades, unidade, periodo]);
    const situacao = etapas.find(etapa => etapa.tipo === selecao?.tipo)?.situacoes.find(item => item.status === selecao.status);
    const registros = (situacao?.registros || etapas.filter(etapa => !tipoAberto || tipoAberto === etapa.tipo)
        .flatMap(etapa => etapa.situacoes[0].registros)).slice().sort((a, b) => (b.dias ?? -1) - (a.dias ?? -1) || b.id - a.id);
    const decidido = situacao && !situacao.aberto;
    const titulo = situacao ? `${nomeTipo(selecao.tipo)} · ${situacao.rotulo}` : 'Em aberto';

    function fecharEdicao() {
        setEdicao(null);
        setErro('');
    }

    function selecionar(tipo, status) {
        setSelecao(selecao?.tipo === tipo && selecao.status === status ? null : { tipo, status });
        fecharEdicao();
        tituloLista.current?.scrollIntoView?.({ block: 'nearest' });
    }

    async function salvar(evento, registro) {
        evento.preventDefault();
        if (salvando || edicao.status === registro.status) return;
        setSalvando(true);
        setErro('');
        setMensagem('');
        try {
            await alterarAndamento(registro, edicao.status);
            setEdicao(null);
            setMensagem('Situação atualizada.');
        } catch (falha) {
            if (falha.response?.status === 409) {
                setEdicao(null);
                recarregarAtividades();
                setErro('A situação mudou desde a consulta. Confira os registros atualizados.');
            } else {
                setErro('Não foi possível alterar a situação. Tente novamente.');
            }
        } finally {
            setSalvando(false);
        }
    }

    return <section className="pedido-card demanda-andamento" aria-labelledby="demanda-andamento-titulo">
        <div className="demanda-consulta-filtros demanda-negociacoes-unidade demanda-andamento-unidade">
            <label>Unidade<select value={unidade} disabled={!pronto || salvando} onChange={evento => { setUnidade(evento.target.value); fecharEdicao(); }}>
                <option value="">Todas as unidades</option>
                {unidades.map(codigo => <option key={codigo} value={codigo}>Unidade {codigo}</option>)}
            </select></label>
        </div>
        <h2 className="pedido-title" id="demanda-andamento-titulo">Negociações e propostas em andamento</h2>
        <p className="demanda-orientacao demanda-andamento-descricao">Acompanhe as anotações de Negociação e Proposta da aba Informações. Use “Alterar situação” quando o cliente der o retorno.</p>
        <AvisoConsulta estado={estadoCarteira} descricao="a carteira de clientes" onRecarregar={recarregarCarteira} />
        <AvisoConsulta estado={estadoAtividades} descricao="as atividades" onRecarregar={recarregarAtividades} />
        {erro && <p role="alert" className="demanda-erro">{erro}</p>}
        {pronto && <>
            <div className="demanda-consulta-filtros demanda-andamento-periodo">
                <label>Fechados e perdidos no período<select value={periodo} disabled={salvando} onChange={evento => { setPeriodo(evento.target.value); fecharEdicao(); }}>
                    {periodos.map(([valor, rotulo]) => <option key={valor} value={valor}>{rotulo}</option>)}
                </select></label>
            </div>
            <Funil etapas={etapas} selecao={selecao} onSelecionar={selecionar} ocupado={salvando} />
            <section id="demanda-funil-registros" aria-labelledby="demanda-funil-lista-titulo">
                <div className="demanda-andamento-lista-topo">
                    <h3 id="demanda-funil-lista-titulo" ref={tituloLista}>{titulo} · {registros.length}</h3>
                    {selecao ? <button type="button" className="demanda-painel-cliente" disabled={salvando}
                        onClick={() => { setSelecao(null); setTipoAberto(''); fecharEdicao(); }}>Voltar para todos em aberto</button> :
                        <div className="demanda-consulta-filtros">
                            <label>Mostrar<select value={tipoAberto} disabled={salvando} onChange={evento => { setTipoAberto(evento.target.value); fecharEdicao(); }}>
                                <option value="">Negociações e propostas</option>
                                <option value="NEGOCIACAO">Só negociações em andamento</option>
                                <option value="PROPOSTA">Só propostas apresentadas</option>
                            </select></label>
                        </div>}
                </div>
                {mensagem && <p role="status" className="demanda-orientacao demanda-andamento-mensagem">{mensagem}</p>}
                {registros.length ? <>
                    <div className="demanda-tabela-scroll demanda-andamento-rolagem" tabIndex={0} aria-label="Tabela de negociações e propostas">
                        <table className="demanda-tabela demanda-andamento-tabela">
                            <thead><tr><th scope="col">{decidido ? 'Decidido há' : 'Parado há'}</th><th scope="col">Registro</th><th scope="col">Cliente</th>
                                <th scope="col">Marca(s)</th><th scope="col">Situação</th><th scope="col">Anotação</th><th scope="col">Ações</th></tr></thead>
                            <tbody>{registros.map(registro => {
                                const { cliente, id, dias, data, dataSituacao, status, tipo, marcas, texto } = registro;
                                const alerta = !decidido && (dias > 60 ? 'perdido' : dias > 30 ? 'aberto' : '');
                                return <tr key={id}>
                                    <td><strong className={alerta ? `demanda-andamento-prazo demanda-funil-${alerta}` : undefined}>
                                        {dias == null ? '—' : `${dias} ${dias === 1 ? 'dia' : 'dias'}`}
                                    </strong></td>
                                    <td>{formatarDataPainel(data)}{dataSituacao && dataSituacao !== data && <small>Alterado em {formatarDataPainel(dataSituacao)}</small>}</td>
                                    <td><button type="button" className="demanda-painel-cliente" onClick={() => onAbrirHistorico(cliente, registro.unidade)}>
                                        {cliente.cod_pessoa} {cliente.des_pessoa}
                                    </button></td>
                                    <td>{marcas.join(', ') || '—'}</td>
                                    <td><span className={`demanda-andamento-situacao demanda-funil-${cores[status]}`}>{rotuloSituacao(registro)}</span></td>
                                    <td className="demanda-negociacoes-texto">{texto || '—'}</td>
                                    <td>{edicao?.id === id ? <form className="demanda-andamento-edicao" onSubmit={evento => salvar(evento, registro)}>
                                        <select aria-label="Nova situação" value={edicao.status} disabled={salvando} onChange={evento => setEdicao({ id, status: evento.target.value })}>
                                            {andamentosPorTipo[tipo].map(([codigo, rotulo]) => <option key={codigo} value={codigo}>{rotulo}</option>)}
                                        </select>
                                        <button type="submit" className="btn-adicionar" disabled={salvando || edicao.status === status}>
                                            {salvando ? 'Salvando...' : 'Salvar'}
                                        </button>
                                        <button type="button" className="demanda-painel-cliente" disabled={salvando} onClick={fecharEdicao}>Cancelar</button>
                                    </form> : <button type="button" className="btn-adicionar" disabled={salvando}
                                        onClick={() => { setEdicao({ id, status }); setErro(''); setMensagem(''); }}>Alterar situação</button>}</td>
                                </tr>;
                            })}</tbody>
                        </table>
                    </div>
                    {!decidido && <p className="demanda-orientacao demanda-andamento-prazos">“Parado há” conta desde a última mudança de situação ou desde o registro. Laranja indica mais de 30 dias e vermelho, mais de 60.</p>}
                </> : <p className="demanda-orientacao demanda-andamento-vazio">{selecao
                    ? `Nenhuma anotação nesta situação${decidido ? ' no período escolhido' : ''}.`
                    : 'Nenhuma negociação em andamento ou proposta apresentada para os filtros selecionados.'}</p>}
            </section>
        </>}
    </section>;
}
