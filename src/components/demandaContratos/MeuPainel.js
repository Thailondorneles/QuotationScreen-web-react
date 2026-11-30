import { useContext, useEffect, useMemo, useState } from 'react';
import { FaBuilding, FaChalkboardTeacher, FaFileExcel, FaShoePrints, FaRegStickyNote, FaRegClock, FaVideo } from 'react-icons/fa';
import { SessaoContext } from '../../config/SessaoContext';
import { dataIso, formatarDataPainel, formatarHorasPainel, periodoPainel, resumirPainel, tiposAtividade } from '../../domain/demandaContratos/meuPainel';
import { getClientesDaCarteira } from '../../services/demandaContratos/carteira';
import { carregarAtividadesDaCarteira, excluirAtividade, salvarAtividade } from '../../services/demandaContratos/atividades';
import { exportarRelatorioMeuPainel } from '../../services/demandaContratos/relatorioMeuPainel';
import { HistoricoPainel } from './HistoricoPainel';
import { TabelaOrdenavel } from './TabelaOrdenavel';

const normalizar = valor => String(valor ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const numero = valor => valor.toLocaleString('pt-BR');
const colunas = ['Código', 'Cliente', 'Visitas', 'Videoconferências', 'Treinamentos', 'Horas de treinamento', 'Anotações', 'Último registro'];
const indicadores = [
    ['visitas', 'Visitas realizadas', FaShoePrints],
    ['videos', 'Videoconferências', FaVideo],
    ['treinamentos', 'Treinamentos', FaChalkboardTeacher],
    ['minutos', 'Horas de treinamento', FaRegClock, formatarHorasPainel],
    ['atendidos', 'Clientes atendidos', FaBuilding],
    ['anotacoes', 'Anotações registradas', FaRegStickyNote]
];

function GraficoPainel({ titulo, linhas, series }) {
    const maximos = series.map(({ campo }) => Math.max(1, ...linhas.map(linha => linha[campo])));
    return <section className={series.length > 1 ? 'demanda-painel-grafico demanda-painel-grafico-mensal' : 'demanda-painel-grafico'}>
        <h4>{titulo}</h4>
        {!linhas.length ? <p className="demanda-orientacao">Sem registros no período.</p> : <ul>
            {linhas.map(linha => <li key={linha.id}>
                <span>{linha.rotulo}</span>
                <div>{series.map(({ campo, nome, formato = numero }, indice) => <div key={campo} className="demanda-painel-barra" data-serie={campo}>
                    {nome && <span>{nome}</span>}
                    <span className="demanda-painel-trilho" aria-hidden="true"><span style={{ width: `${linha[campo] * 100 / maximos[indice]}%` }} /></span>
                    <strong>{formato(linha[campo])}</strong>
                </div>)}</div>
            </li>)}
        </ul>}
    </section>;
}

function GraficosPainel({ painel }) {
    function ranking(campo) {
        return painel.linhas.filter(linha => linha[campo] > 0).sort((a, b) => b[campo] - a[campo]).slice(0, 10).map(linha =>
            ({ id: linha.cliente.cod_pessoa, rotulo: linha.cliente.des_pessoa, [campo]: linha[campo] }));
    }

    return <section className="demanda-painel-analise" aria-labelledby="demanda-painel-analise-titulo">
        <h3 id="demanda-painel-analise-titulo">Atividades no período</h3>
        <div className="demanda-painel-graficos">
            <GraficoPainel titulo="Visitas e horas de treinamento por mês"
                linhas={painel.meses.filter(mes => mes.visitas || mes.minutos)
                    .map(mes => ({ ...mes, id: mes.mes, rotulo: mes.mes.split('-').reverse().join('/') }))}
                series={[{ campo: 'visitas', nome: 'Visitas' }, { campo: 'minutos', nome: 'Horas', formato: formatarHorasPainel }]} />
            <GraficoPainel titulo="Anotações por situação"
                linhas={Object.entries(tiposAtividade).filter(([id]) => painel.tipos[id])
                    .map(([id, rotulo]) => ({ id, rotulo: rotulo.replace(/^\d+ - /, ''), quantidade: painel.tipos[id] }))}
                series={[{ campo: 'quantidade' }]} />
            <GraficoPainel titulo="Clientes que mais visitei" linhas={ranking('visitas')} series={[{ campo: 'visitas' }]} />
            <GraficoPainel titulo="Horas de treinamento por cliente" linhas={ranking('minutos')} series={[{ campo: 'minutos', formato: formatarHorasPainel }]} />
        </div>
    </section>;
}

export function MeuPainel({ ativa }) {
    const sessao = useContext(SessaoContext);
    const representante = sessao?.usuario?.codigoPessoa;
    const [carteira, setCarteira] = useState(null);
    const [falhouCarteira, setFalhouCarteira] = useState(false);
    const [revisao, setRevisao] = useState(0);
    const [estadoAtividades, setEstadoAtividades] = useState('carregando');
    const [atividades, setAtividades] = useState([]);
    const [clienteAberto, setClienteAberto] = useState(null);
    const [preset, setPreset] = useState('90');
    const [datas, setDatas] = useState(() => periodoPainel('30'));
    const [unidade, setUnidade] = useState('');
    const [busca, setBusca] = useState('');
    const [exportando, setExportando] = useState(false);
    const [erroExportacao, setErroExportacao] = useState('');
    const hoje = dataIso();

    useEffect(() => {
        if (carteira) return;
        let atual = true;
        setFalhouCarteira(false);
        getClientesDaCarteira()
            .then(clientes => { if (atual) setCarteira(clientes); })
            .catch(() => { if (atual) setFalhouCarteira(true); });
        return () => { atual = false; };
    }, [carteira, revisao]);

    useEffect(() => {
        if (estadoAtividades !== 'carregando') return;
        let atual = true;
        carregarAtividadesDaCarteira(representante)
            .then(registros => {
                if (!atual) return;
                setAtividades(registros);
                setEstadoAtividades('pronto');
            })
            .catch(() => { if (atual) setEstadoAtividades('erro'); });
        return () => { atual = false; };
    }, [estadoAtividades, representante]);

    const atividadesProntas = estadoAtividades === 'pronto';
    const { de, ate } = periodoPainel(preset, datas);
    const periodoValido = preset !== 'custom' || Boolean(de && ate && de <= ate && ate <= hoje);
    const painel = useMemo(() => resumirPainel(carteira || [], atividades, { de, ate }, unidade), [carteira, atividades, de, ate, unidade]);
    const unidades = [...new Set([
        unidade,
        ...(carteira || []).map(cliente => String(cliente.cod_unidade ?? '')),
        ...atividades.map(atividade => atividade.unidade)
    ].filter(Boolean))].sort((a, b) => Number(a) - Number(b));
    const termo = normalizar(busca);
    const linhas = painel.linhas.filter(({ cliente }) => String(cliente.cod_pessoa).startsWith(termo) || normalizar(cliente.des_pessoa).includes(termo));
    const codigoCliente = String(clienteAberto?.cod_pessoa ?? '');

    async function exportar() {
        setExportando(true);
        setErroExportacao('');
        try {
            await exportarRelatorioMeuPainel(painel, { de, ate }, unidade);
        } catch {
            setErroExportacao('Não foi possível exportar o relatório. Tente novamente.');
        } finally {
            setExportando(false);
        }
    }

    return <section className="pedido-card demanda-painel">
        <h2 className="pedido-title">Meu painel</h2>
        <div className="demanda-consulta-filtros demanda-painel-filtros">
            <label>Unidade<select value={unidade} onChange={evento => setUnidade(evento.target.value)}>
                <option value="">Todas as unidades</option>
                {unidades.map(codigo => <option key={codigo} value={codigo}>Unidade {codigo}</option>)}
            </select></label>
            <label>Período<select value={preset} onChange={evento => setPreset(evento.target.value)}>
                <option value="mes">Mês atual</option><option value="30">Últimos 30 dias</option><option value="90">Últimos 90 dias</option>
                <option value="ano">Ano atual</option><option value="tudo">Todo o período</option><option value="custom">Escolher datas</option>
            </select></label>
            {preset === 'custom' && <>
                <label>De<input type="date" value={datas.de} max={datas.ate || hoje} onChange={evento => setDatas({ ...datas, de: evento.target.value })} /></label>
                <label>Até<input type="date" value={datas.ate} min={datas.de} max={hoje} onChange={evento => setDatas({ ...datas, ate: evento.target.value })} /></label>
            </>}
            <button type="button" className="btn-recalcular-itens demanda-painel-exportar"
                disabled={exportando || !atividadesProntas || !periodoValido || !painel.linhas.length} onClick={exportar}>
                <FaFileExcel aria-hidden="true" /> {exportando ? 'Exportando...' : 'Exportar relatório'}
            </button>
        </div>
        {erroExportacao && <p className="demanda-erro" role="alert">{erroExportacao}</p>}
        {falhouCarteira ? <div role="alert">
            <p className="demanda-erro">Não foi possível carregar sua carteira de clientes.</p>
            <button type="button" className="btn-recalcular-itens" onClick={() => setRevisao(atual => atual + 1)}>Tentar novamente</button>
        </div> : !carteira && ativa && <p role="status">Carregando sua carteira de clientes...</p>}
        {carteira && estadoAtividades === 'carregando' && <p role="status">Carregando atividades...</p>}
        {carteira && estadoAtividades === 'erro' && <div role="alert">
            <p className="demanda-erro">Não foi possível consultar as atividades no ORDS.</p>
            <button type="button" className="btn-recalcular-itens" onClick={() => setEstadoAtividades('carregando')}>
                Tentar carregar atividades novamente
            </button>
        </div>}
        {!periodoValido && <p className="demanda-erro" role="alert">Informe um período válido até a data de hoje.</p>}
        {carteira && periodoValido && <>
            <dl className="demanda-indicadores demanda-painel-indicadores">
                {indicadores.map(([campo, titulo, Icone, formato = numero]) => <div key={campo}>
                    <dt>{titulo}</dt><dd><Icone aria-hidden="true" /> {atividadesProntas ? formato(painel.totais[campo]) : '—'}</dd>
                </div>)}
            </dl>
            {atividadesProntas && <GraficosPainel painel={painel} />}
            <section className="demanda-painel-carteira" aria-labelledby="demanda-painel-carteira-titulo">
                <div className="demanda-painel-historico-topo demanda-painel-carteira-topo">
                    <div>
                        <h3 id="demanda-painel-carteira-titulo">Minha carteira de clientes</h3>
                        <p className="demanda-orientacao">{numero(painel.linhas.length)} clientes{atividadesProntas && ` · ${numero(painel.totais.atendidos)} com registro no período`}</p>
                    </div>
                    <div className="demanda-consulta-filtros demanda-painel-busca">
                        <label>Buscar cliente<input type="search" placeholder="Código ou nome" value={busca} onChange={evento => setBusca(evento.target.value)} /></label>
                    </div>
                </div>
                {linhas.length > 0 ? <div className="demanda-tabela-scroll demanda-painel-rolagem" tabIndex={0} aria-label="Clientes da carteira">
                    <TabelaOrdenavel className="demanda-tabela demanda-painel-tabela" ordemInicial={{ coluna: 'Visitas', direcao: 'desc' }}>
                        <thead><tr>{colunas.map(coluna => <th key={coluna} scope="col">{coluna}</th>)}</tr></thead>
                        <tbody>{linhas.map(({ cliente, visitas, videos, treinamentos, minutos, anotacoes, ultimoRegistro }) =>
                            <tr key={cliente.cod_pessoa} onClick={() => setClienteAberto(cliente)}>
                                <td>{cliente.cod_pessoa}</td>
                                <td><button type="button" className="demanda-painel-cliente">{cliente.des_pessoa}</button>
                                    <small>{[cliente.des_cidade, cliente.cod_uf].filter(Boolean).join(' / ')}</small></td>
                                <td>{atividadesProntas ? visitas : '—'}</td><td>{atividadesProntas ? videos : '—'}</td><td>{atividadesProntas ? treinamentos : '—'}</td>
                                <td data-ordem={minutos}>{minutos ? formatarHorasPainel(minutos) : '—'}</td><td>{atividadesProntas ? anotacoes : '—'}</td>
                                <td data-ordem={atividadesProntas ? ultimoRegistro : ''}>
                                    {atividadesProntas ? (ultimoRegistro ? formatarDataPainel(ultimoRegistro) : 'Sem registro') : '—'}</td>
                            </tr>)}</tbody>
                    </TabelaOrdenavel>
                </div> : <p className="demanda-orientacao demanda-painel-carteira-vazia">{carteira.length ? 'Nenhum cliente para os filtros selecionados.' : 'Nenhum cliente na sua carteira.'}</p>}
            </section>
        </>}
        {ativa && clienteAberto && <HistoricoPainel cliente={clienteAberto} unidade={unidade}
            estadoAtividades={estadoAtividades}
            onRecarregarAtividades={() => setEstadoAtividades('carregando')}
            representante={sessao?.usuario?.nome || sessao?.usuario?.codigoPessoa}
            atividades={atividades.filter(atividade => atividade.codigoCliente === codigoCliente)}
            onFechar={() => setClienteAberto(null)}
            onRegistrar={async dados => {
                const id = await salvarAtividade(codigoCliente, dados);
                setAtividades(atual => [...atual, { id, codigoCliente, ...dados }]);
            }}
            onEditar={async (id, dados) => {
                await salvarAtividade(codigoCliente, dados, id);
                setAtividades(atual => atual.map(atividade => atividade.id === id ? { ...atividade, ...dados } : atividade));
            }}
            onExcluir={async id => {
                await excluirAtividade(codigoCliente, id);
                setAtividades(atual => atual.filter(atividade => atividade.id !== id));
            }} />}
    </section>;
}
