import { useMemo, useState } from 'react';
import { FaFileExcel } from 'react-icons/fa';
import { andamentosPorTipo, formatarDataPainel, formatarHorasPainel, tiposAtividade } from '../../domain/demandaContratos/meuPainel';
import { filtrarInformacoes, indexarInformacoes, rotuloSituacao } from '../../domain/demandaContratos/negociacoes';
import { colunasAnotacoes, colunasClientes, exportarInformacoesNegociacoes } from '../../services/demandaContratos/relatorioNegociacoes';
import { TabelaOrdenavel } from './TabelaOrdenavel';

const filtrosIniciais = { unidade: '', busca: '', marca: '', situacao: '' };

export function AvisoConsulta({ estado, descricao, onRecarregar }) {
    if (estado === 'carregando') return <p role="status">Carregando {descricao}...</p>;
    if (estado !== 'erro') return null;
    return <div className="demanda-negociacoes-aviso" role="alert">
        <p className="demanda-erro">Não foi possível carregar {descricao}.</p>
        <button type="button" className="btn-recalcular-itens" onClick={onRecarregar}>Tentar novamente</button>
    </div>;
}

function NomeCliente({ cliente }) {
    return <>
        <button type="button" className="demanda-painel-cliente">{cliente.des_pessoa}</button>
        <small>{[cliente.des_cidade, cliente.cod_uf].filter(Boolean).join(' / ')}</small>
    </>;
}

export function ContratosFechados({ contratos, estado, onRecarregar }) {
    return <section className="demanda-negociacoes-contratos" aria-label="Contratos fechados">
        <h3>Contratos fechados <small>(situação 37)</small></h3>
        <AvisoConsulta estado={estado} descricao="os contratos fechados" onRecarregar={onRecarregar} />
        {estado === 'pronto' && (contratos.length ? <div className="demanda-tabela-scroll demanda-negociacoes-contratos-lista" tabIndex={0} aria-label="Pedidos na situação 37">
            <table className="demanda-tabela">
                <thead><tr><th scope="col">Pedido</th><th scope="col">Unidade</th><th scope="col">Emissão</th><th scope="col">Fim da vigência</th></tr></thead>
                <tbody>{contratos.map(({ pedido, unidades, inicio, fim }) => <tr key={pedido}>
                    <td>{pedido}</td><td>{[...unidades].join(', ') || '—'}</td>
                    <td>{formatarDataPainel(inicio)}</td><td>{formatarDataPainel(fim)}</td>
                </tr>)}</tbody>
            </table>
        </div> : <p className="demanda-orientacao">Nenhum contrato na situação 37 para este cliente.</p>)}
    </section>;
}

export function NegociacoesInformacoes({ dadosCarteira, contratos, estadoContratos, onRecarregarContratos, onAbrirHistorico }) {
    const { carteira, estadoCarteira, atividades, estadoAtividades, representante, recarregarCarteira, recarregarAtividades } = dadosCarteira;
    const [modo, setModo] = useState('clientes');
    const [filtros, setFiltros] = useState(filtrosIniciais);
    const [exportando, setExportando] = useState(false);
    const [erroExportacao, setErroExportacao] = useState('');
    const { clientes, unidades, marcas } = useMemo(() => indexarInformacoes(carteira || [], atividades, contratos, representante),
        [carteira, atividades, contratos, representante]);
    const { linhas, anotacoes } = useMemo(() => filtrarInformacoes(clientes, filtros), [clientes, filtros]);
    const porCliente = modo === 'clientes';
    const atividadesProntas = estadoAtividades === 'pronto';
    const contratosProntos = estadoContratos === 'pronto';
    const temLinhas = porCliente ? linhas.length > 0 : anotacoes.length > 0;
    const alterar = campo => ({ target: { value } }) => setFiltros(atuais => ({ ...atuais, [campo]: value }));

    async function exportar() {
        setExportando(true);
        setErroExportacao('');
        try {
            await exportarInformacoesNegociacoes({ modo, linhas, anotacoes });
        } catch {
            setErroExportacao('Não foi possível exportar as informações. Tente novamente.');
        } finally {
            setExportando(false);
        }
    }

    return <section className="pedido-card demanda-negociacoes" aria-labelledby="demanda-negociacoes-titulo">
        <div className="demanda-consulta-filtros demanda-negociacoes-unidade">
            <label>Unidade<select value={filtros.unidade} onChange={alterar('unidade')}>
                <option value="">Todas as unidades</option>
                {unidades.map(unidade => <option key={unidade} value={unidade}>Unidade {unidade}</option>)}
            </select></label>
        </div>
        <h2 className="pedido-title" id="demanda-negociacoes-titulo">Informações por cliente</h2>
        <p className="demanda-orientacao">Selecione um cliente para consultar os contratos fechados e registrar ou editar anotações.</p>
        <div className="demanda-consulta-filtros demanda-negociacoes-filtros">
            <label>Ver<select value={modo} onChange={evento => setModo(evento.target.value)}>
                <option value="clientes">Lista de clientes</option><option value="anotacoes">Todas as anotações</option>
            </select></label>
            <label>Cliente ou texto<input type="search" placeholder="Código, nome ou palavra da anotação" value={filtros.busca} onChange={alterar('busca')} /></label>
            <label>Marca<select value={filtros.marca} onChange={alterar('marca')} disabled={!atividadesProntas}>
                <option value="">Todas as marcas</option>
                {marcas.map(marca => <option key={marca} value={marca}>{marca}</option>)}
            </select></label>
            <label>Situação<select value={filtros.situacao} onChange={alterar('situacao')} disabled={!atividadesProntas}>
                <option value="">Todas as situações</option>
                {Object.entries(tiposAtividade).map(([codigo, nome]) => <optgroup key={codigo} label={nome}>
                    <option value={codigo}>{nome}</option>
                    {andamentosPorTipo[codigo]?.map(([status, rotulo]) => <option key={status} value={`${codigo}|${status}`}>{rotulo}</option>)}
                </optgroup>)}
            </select></label>
            <button type="button" className="btn-recalcular-itens demanda-painel-exportar" onClick={exportar}
                disabled={exportando || !atividadesProntas || (porCliente && !contratosProntos) || !temLinhas}>
                <FaFileExcel aria-hidden="true" /> {exportando ? 'Exportando...' : 'Exportar Excel'}
            </button>
        </div>
        {erroExportacao && <p role="alert" className="demanda-erro">{erroExportacao}</p>}
        <AvisoConsulta estado={estadoCarteira} descricao="a carteira de clientes" onRecarregar={recarregarCarteira} />
        <AvisoConsulta estado={estadoAtividades} descricao="as atividades" onRecarregar={recarregarAtividades} />
        {porCliente && <AvisoConsulta estado={estadoContratos} descricao="os contratos fechados" onRecarregar={onRecarregarContratos} />}
        {carteira && (porCliente || atividadesProntas) && (temLinhas ? <div className="demanda-tabela-scroll demanda-painel-rolagem" tabIndex={0}
            aria-label={porCliente ? 'Informações por cliente' : 'Anotações dos clientes'}>
            <TabelaOrdenavel key={modo} className={`demanda-tabela demanda-painel-tabela demanda-negociacoes-tabela demanda-negociacoes-${modo}`}
                ordemInicial={{ coluna: porCliente ? 'Última anotação' : 'Data', direcao: 'desc' }}>
                <thead><tr>{(porCliente ? colunasClientes : colunasAnotacoes).map(coluna => <th key={coluna} scope="col">{coluna}</th>)}</tr></thead>
                <tbody>{porCliente ? linhas.map(linha => <tr key={linha.cliente.cod_pessoa} onClick={() => onAbrirHistorico(linha.cliente, filtros.unidade)}>
                    <td>{linha.cliente.cod_pessoa}</td><td data-ordem={linha.cliente.des_pessoa}><NomeCliente cliente={linha.cliente} /></td>
                    <td>{linha.representante || '—'}</td><td>{linha.consultor || '—'}</td>
                    <td>{contratosProntos ? linha.contratos.length : '—'}</td><td>{atividadesProntas ? linha.anotacoes : '—'}</td>
                    <td data-ordem={linha.ultima?.data || ''}>{formatarDataPainel(linha.ultima?.data)}
                        {linha.ultima && <small>{[linha.ultima.marcas.join(', '), linha.autor].filter(Boolean).join(' · ')}</small>}</td>
                    <td data-ordem={linha.minutos}>{linha.minutos ? formatarHorasPainel(linha.minutos) : '—'}</td><td>{linha.marcas.join(', ') || '—'}</td>
                </tr>) : anotacoes.map(atividade => <tr key={atividade.id} onClick={() => onAbrirHistorico(atividade.cliente, filtros.unidade)}>
                    <td data-ordem={atividade.data}>{formatarDataPainel(atividade.data)}</td><td>{atividade.codigoCliente}</td>
                    <td data-ordem={atividade.cliente.des_pessoa}><NomeCliente cliente={atividade.cliente} /></td>
                    <td>{atividade.marcas.join(', ') || '—'}</td><td>{rotuloSituacao(atividade)}</td>
                    <td data-ordem={atividade.minutos}>{atividade.minutos ? formatarHorasPainel(atividade.minutos) : '—'}</td>
                    <td className="demanda-negociacoes-texto">{atividade.texto || '—'}</td><td>{atividade.autor || '—'}</td>
                </tr>)}</tbody>
            </TabelaOrdenavel>
        </div> : <p className="demanda-orientacao">{porCliente ? 'Nenhum cliente para os filtros selecionados.' : 'Nenhuma anotação para os filtros selecionados.'}</p>)}
    </section>;
}
