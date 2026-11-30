import { useEffect, useId, useRef, useState } from 'react';
import { FaPlus, FaSpinner, FaTimes } from 'react-icons/fa';
import { andamentosPorTipo, dataIso, formatarDataPainel, formatarHorasPainel, tiposAtividade } from '../../domain/demandaContratos/meuPainel';

const ultimoAndamento = atividade => atividade.transicoes.at(-1)?.status || '';
const nomeAndamento = (tipo, andamento) => andamentosPorTipo[tipo]?.find(([codigo]) => codigo === andamento)?.[1];

function iniciarFormulario(atividade, unidade) {
    return {
        data: atividade?.data || dataIso(),
        unidade: atividade?.unidade ?? unidade,
        tipo: atividade?.tipo || 'VISITA',
        andamento: atividade ? ultimoAndamento(atividade) : '',
        horas: atividade?.minutos ? atividade.minutos / 60 : '',
        texto: atividade?.texto || '',
        marcas: atividade?.marcas || []
    };
}

function FormularioAtividade({ atividade, unidade, sugestoes, ocupado, salvando = false, onSalvar, onCancelar }) {
    const [formulario, setFormulario] = useState(() => iniciarFormulario(atividade, unidade));
    const [marca, setMarca] = useState('');
    const listaMarcas = useId();
    const inputMarca = useRef(null);
    const { tipo, marcas } = formulario;
    const opcoesAndamento = !atividade && tipo === 'NEGOCIACAO' ? andamentosPorTipo[tipo] : null;

    function alterar(campo, valor) {
        setFormulario(anterior => ({ ...anterior, [campo]: valor }));
    }

    function marcasComDigitada() {
        const digitada = marca.trim().toLocaleUpperCase('pt-BR');
        return digitada && !marcas.includes(digitada) ? [...marcas, digitada] : marcas;
    }

    function adicionarMarca() {
        alterar('marcas', marcasComDigitada());
        setMarca('');
        inputMarca.current?.focus();
    }

    async function salvar(evento) {
        evento.preventDefault();
        const texto = formulario.texto.trim();
        const andamento = opcoesAndamento ? formulario.andamento || opcoesAndamento[0][0] : '';
        const transicoes = atividade?.transicoes || (andamento ? [{ status: andamento, data: formulario.data }] : []);
        const salvo = await onSalvar({
            data: formulario.data,
            unidade: formulario.unidade,
            tipo,
            texto,
            marcas: marcasComDigitada(),
            minutos: tipo === 'TREINAMENTO' ? Math.round(Number(formulario.horas) * 60) : 0,
            transicoes
        });
        if (!salvo) return;
        setMarca('');
        if (!atividade) setFormulario(iniciarFormulario(null, unidade));
    }

    return <form className="demanda-painel-form" onSubmit={salvar}>
        <label>Data<input type="date" required max={dataIso()} value={formulario.data} onChange={evento => alterar('data', evento.target.value)} /></label>
        <label>Unidade<input type="number" min="1" step="1" placeholder="Opcional" value={formulario.unidade} onChange={evento => alterar('unidade', evento.target.value)} /></label>
        <div>
            <label htmlFor={`${listaMarcas}-marca`}>Marca(s)</label>
            <div className="demanda-painel-inline demanda-painel-marca">
                <input id={`${listaMarcas}-marca`} ref={inputMarca} list={listaMarcas} maxLength={100} placeholder="Escolha ou digite uma marca" value={marca}
                    onChange={evento => setMarca(evento.target.value)}
                    onKeyDown={evento => { if (evento.key === 'Enter') { evento.preventDefault(); adicionarMarca(); } }} />
                <button type="button" className="btn-recalcular-itens" onClick={adicionarMarca}><FaPlus aria-hidden="true" /> Marca</button>
            </div>
            <datalist id={listaMarcas}>{sugestoes.map(nome => <option key={nome} value={nome} />)}</datalist>
            {!!marcas.length && <div className="demanda-painel-marcas">
                {marcas.map(nome => <span key={nome}>{nome}
                    <button type="button" className="demanda-icone" aria-label={`Remover marca ${nome}`} onClick={() => alterar('marcas', marcas.filter(item => item !== nome))}>
                        <FaTimes aria-hidden="true" />
                    </button>
                </span>)}
            </div>}
        </div>
        <div className="demanda-painel-campos">
            <label>Situação<select value={tipo} disabled={!!atividade} onChange={evento => {
                const novoTipo = evento.target.value;
                setFormulario(atual => ({ ...atual, tipo: novoTipo, andamento: '' }));
            }}>
                {Object.entries(tiposAtividade).map(([codigo, nome]) => <option key={codigo} value={codigo}>{nome}</option>)}
            </select></label>
            {opcoesAndamento && <label>Andamento<select value={formulario.andamento || opcoesAndamento[0][0]} onChange={evento => alterar('andamento', evento.target.value)}>
                {opcoesAndamento.map(([codigo, nome]) => <option key={codigo} value={codigo}>{nome}</option>)}
            </select></label>}
            {tipo === 'TREINAMENTO' && <label>Horas de treinamento<input type="number" min="0.5" step="0.5" required
                value={formulario.horas} onChange={evento => alterar('horas', evento.target.value)} placeholder="Ex.: 2" /></label>}
        </div>
        <label className="demanda-painel-anotacao">Anotação (opcional)<textarea rows={3} maxLength={2000} value={formulario.texto}
            placeholder="Descreva o atendimento ou os próximos passos." onChange={evento => alterar('texto', evento.target.value)} /></label>
        <div className="demanda-painel-form-acoes">
            {onCancelar && <button type="button" className="btn-recalcular-itens" disabled={ocupado} onClick={onCancelar}>Cancelar</button>}
            <button type="submit" className="btn-adicionar" disabled={ocupado} aria-busy={salvando}>
                {salvando && <FaSpinner className="demanda-painel-spinner" aria-hidden="true" />}
                {atividade ? 'Salvar alteração' : 'Registrar anotação'}
            </button>
        </div>
    </form>;
}

export function HistoricoPainel({
    cliente, representante, unidade, atividades, estadoAtividades, onRecarregarAtividades, onFechar, onRegistrar, onEditar, onExcluir
}) {
    const dialogo = useRef(null);
    const [situacao, setSituacao] = useState('');
    const [marca, setMarca] = useState('');
    const [acao, setAcao] = useState(null);
    const [mensagem, setMensagem] = useState('');
    const [erro, setErro] = useState('');
    const [operacaoAtual, setOperacaoAtual] = useState(null);
    const ocupado = operacaoAtual !== null;
    const emOperacao = useRef(false);
    const titulo = useId();
    const marcas = [...new Set(atividades.flatMap(atividade => atividade.marcas))].sort();
    const [tipoFiltro, statusFiltro] = situacao.split('|');
    const visiveis = atividades.filter(atividade => (!tipoFiltro || atividade.tipo === tipoFiltro) &&
        (!statusFiltro || ultimoAndamento(atividade) === statusFiltro) && (!marca || atividade.marcas.includes(marca)))
        .sort((a, b) => b.data.localeCompare(a.data) || b.id - a.id);
    useEffect(() => {
        const elemento = dialogo.current;
        elemento.showModal();
        return () => elemento.close();
    }, []);

    async function executar(tipo, operacao, sucesso) {
        if (emOperacao.current) return false;
        emOperacao.current = true;
        setOperacaoAtual(tipo);
        setErro('');
        setMensagem('');
        try {
            await operacao();
            setAcao(null);
            setMensagem(sucesso);
            return true;
        } catch (falha) {
            const detalhe = tipo === 'excluir' && falha.response?.data?.erro;
            setErro(typeof detalhe === 'string' ? detalhe :
                'Não foi possível concluir a operação. Consulte o histórico antes de tentar novamente.');
            return false;
        } finally {
            emOperacao.current = false;
            setOperacaoAtual(null);
        }
    }

    return <dialog ref={dialogo} className="demanda-painel-dialogo" aria-labelledby={titulo}
        onCancel={evento => { evento.preventDefault(); if (!ocupado) onFechar(); }}>
        <header className="demanda-painel-dialogo-topo">
            <div>
                <h2 className="demanda-cliente-nome" id={titulo}><span>{cliente.cod_pessoa}</span>{cliente.des_pessoa}</h2>
                <p className="demanda-orientacao">{[
                    [cliente.des_cidade, cliente.cod_uf].filter(Boolean).join(' / '),
                    representante && `Representante: ${representante}`,
                    cliente.des_consultor && `Consultor: ${cliente.des_consultor}`
                ].filter(Boolean).join(' · ')}</p>
            </div>
            <button type="button" className="btn-recalcular-itens" disabled={ocupado} onClick={onFechar}>Fechar <FaTimes aria-hidden="true" /></button>
        </header>
        {estadoAtividades === 'carregando' && <p role="status">Carregando atividades...</p>}
        {estadoAtividades === 'erro' && <div role="alert">
            <p className="demanda-erro">Não foi possível consultar as atividades no ORDS.</p>
            <button type="button" className="btn-recalcular-itens" onClick={onRecarregarAtividades}>
                Tentar carregar atividades novamente
            </button>
        </div>}
        {estadoAtividades === 'pronto' && <>
        <FormularioAtividade unidade={unidade} sugestoes={marcas} ocupado={ocupado}
            salvando={operacaoAtual === 'registrar'} onSalvar={async dados => {
            const salvo = await executar('registrar', () => onRegistrar(dados), 'Anotação registrada.');
            if (salvo) {
                setSituacao('');
                setMarca('');
            }
            return salvo;
        }} />
        {mensagem && <p className="demanda-orientacao" role="status">{mensagem}</p>}
        {erro && <p className="demanda-erro" role="alert">{erro}</p>}
        <div className="demanda-painel-historico-topo">
            <h3>Histórico do cliente</h3>
            <div className="demanda-painel-inline">
                <select aria-label="Filtrar histórico por situação" value={situacao} disabled={ocupado} onChange={evento => setSituacao(evento.target.value)}>
                    <option value="">Todas as situações</option>
                    {Object.entries(tiposAtividade).map(([codigo, nome]) => <optgroup key={codigo} label={nome}>
                        <option value={codigo}>{nome}</option>
                        {andamentosPorTipo[codigo]?.map(([status, rotulo]) => <option key={status} value={`${codigo}|${status}`}>{rotulo}</option>)}
                    </optgroup>)}
                </select>
                <select aria-label="Filtrar histórico por marca" value={marca} disabled={ocupado} onChange={evento => setMarca(evento.target.value)}>
                    <option value="">Todas as marcas</option>
                    {marcas.map(nome => <option key={nome}>{nome}</option>)}
                </select>
            </div>
        </div>
        {!visiveis.length && <p className="demanda-orientacao">{situacao || marca ? 'Nenhuma anotação para os filtros selecionados.' : 'Nenhuma anotação registrada.'}</p>}
        {visiveis.map(atividade => {
            const editando = acao?.id === atividade.id && acao.tipo === 'editar';
            const excluindo = acao?.id === atividade.id && acao.tipo === 'excluir';
            return <article className="demanda-painel-registro" key={atividade.id}>
                <div className="demanda-painel-registro-topo">
                    <strong>{formatarDataPainel(atividade.data)}</strong>
                    <span>{tiposAtividade[atividade.tipo]}{atividade.transicoes.length > 0 && ` · ${nomeAndamento(atividade.tipo, ultimoAndamento(atividade))}`}</span>
                    {atividade.minutos > 0 && <span>{formatarHorasPainel(atividade.minutos)}</span>}
                    {atividade.unidade && <span>Unidade {atividade.unidade}</span>}
                    <div className="demanda-painel-inline">
                        <button type="button" className="btn-recalcular-itens" disabled={ocupado} onClick={() => setAcao({ id: atividade.id, tipo: 'editar' })}>Editar</button>
                        <button type="button" className="btn-recalcular-itens" disabled={ocupado} onClick={() => setAcao({ id: atividade.id, tipo: 'excluir' })}>Excluir</button>
                    </div>
                </div>
                {editando ? <FormularioAtividade atividade={atividade} sugestoes={marcas} ocupado={ocupado} onCancelar={() => setAcao(null)}
                    salvando={operacaoAtual === 'editar'}
                    onSalvar={dados => executar('editar', () => onEditar(atividade.id, dados), 'Anotação alterada.')} /> : <>
                    {!!atividade.marcas.length && <div className="demanda-painel-marcas">{atividade.marcas.map(nome => <span key={nome}>{nome}</span>)}</div>}
                    {atividade.texto && <p className="demanda-painel-texto">{atividade.texto}</p>}
                </>}
                {excluindo && <div className="demanda-painel-inline">
                    <span>Excluir esta anotação?</span>
                    <button type="button" className="btn-recalcular-itens demanda-painel-confirmar-exclusao"
                        disabled={ocupado} aria-busy={operacaoAtual === 'excluir'} onClick={async () => {
                            if (await executar('excluir', () => onExcluir(atividade.id), 'Anotação excluída.')) setMarca('');
                        }}>
                        {operacaoAtual === 'excluir' && <FaSpinner className="demanda-painel-spinner" aria-hidden="true" />}
                        Confirmar exclusão
                    </button>
                    <button type="button" className="btn-recalcular-itens" disabled={ocupado} onClick={() => setAcao(null)}>Cancelar</button>
                </div>}
                {atividade.transicoes.length > 1 && <details>
                    <summary>Histórico de andamento</summary>
                    <ol>{atividade.transicoes.map(({ status, data }, indice) => <li key={indice}>{formatarDataPainel(data)} · {nomeAndamento(atividade.tipo, status)}</li>)}</ol>
                </details>}
            </article>;
        })}
        </>}
    </dialog>;
}
