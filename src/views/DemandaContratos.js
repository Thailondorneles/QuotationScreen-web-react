import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertasReservas } from '../components/demandaContratos/AlertasReservas';
import { AlertasVencimentos } from '../components/demandaContratos/AlertasVencimentos';
import { AlertasVisitas } from '../components/demandaContratos/AlertasVisitas';
import { useCarteiraAtividades } from '../hooks/demandaContratos/useCarteiraAtividades';
import { useInformacoesCliente } from '../hooks/demandaContratos/useInformacoesCliente';
import { ConsultaPorCliente } from '../components/demandaContratos/ConsultaPorCliente';
import { HistoricoPainel } from '../components/demandaContratos/HistoricoPainel';
import { InformacoesCliente } from '../components/demandaContratos/InformacoesCliente';
import { MeuPainel } from '../components/demandaContratos/MeuPainel';
import { NegociacoesEmAndamento } from '../components/demandaContratos/NegociacoesEmAndamento';
import { ContratosFechados, NegociacoesInformacoes } from '../components/demandaContratos/NegociacoesInformacoes';
import { PropostasAguardandoCliente } from '../components/demandaContratos/PropostasAguardandoCliente';
import { VisaoGeral } from '../components/demandaContratos/VisaoGeral';
import { agruparContratosFechados } from '../domain/demandaContratos/negociacoes';
import { carregarContratosFechadosDaCarteira } from '../services/demandaContratos/contratos';
import { carregarPropostasAguardando } from '../services/demandaContratos/propostasAguardando';
import '../style/pedidoVenda.css';
import '../style/demandaContratos.css';
import '../style/meuPainel.css';

export function DemandaContratos() {
    const [area, setArea] = useState('painel');
    const [aba, setAba] = useState('informacoes');
    const [abaNegociacoes, setAbaNegociacoes] = useState('informacoes');
    const [historico, setHistorico] = useState(null);
    const [estadoContratos, setEstadoContratos] = useState('ocioso');
    const [itensContratos, setItensContratos] = useState(null);
    // As consultas dos contadores (Negociações e Alertas) começam ao abrir a tela, em segundo plano.
    const [consultaPropostas, setConsultaPropostas] = useState({ estado: 'carregando' });
    const [abaAlertas, setAbaAlertas] = useState('visitas');
    const [alertasVisitas, setAlertasVisitas] = useState(null);
    const [alertasVencimentos, setAlertasVencimentos] = useState(null);
    const contarVisitas = useCallback(total => setAlertasVisitas(total), []);
    const [alertasReservas, setAlertasReservas] = useState(null);
    const contarVencimentos = useCallback(total => setAlertasVencimentos(total), []);
    const contarReservas = useCallback(total => setAlertasReservas(total), []);
    const totalAlertas = (alertasVisitas || 0) + (alertasVencimentos || 0) + (alertasReservas || 0);
    const consulta = useInformacoesCliente();
    const dadosCarteira = useCarteiraAtividades();
    const contratos = useMemo(() => itensContratos && agruparContratosFechados(itensContratos), [itensContratos]);
    const clientesAtivo = area === 'clientes';
    const negociacoesAtivo = area === 'negociacoes';
    const painelAtivo = area === 'painel';
    const alertasAtivo = area === 'alertas';
    const codigoHistorico = String(historico?.cliente.cod_pessoa ?? '');
    const totalPropostas = consultaPropostas.dados?.propostas.length;

    useEffect(() => {
        if (estadoContratos !== 'carregando') return;
        let atual = true;
        carregarContratosFechadosDaCarteira().then(itens => {
            if (!atual) return;
            setItensContratos(itens);
            setEstadoContratos('pronto');
        }).catch(() => { if (atual) setEstadoContratos('erro'); });
        return () => { atual = false; };
    }, [estadoContratos]);

    useEffect(() => {
        if (consultaPropostas.estado !== 'carregando') return;
        let atual = true;
        carregarPropostasAguardando().then(dados => {
            if (atual) setConsultaPropostas({ estado: 'pronto', dados });
        }).catch(erro => {
            if (atual) setConsultaPropostas({ estado: erro.response?.status === 404 ? 'indisponivel' : 'erro' });
        });
        return () => { atual = false; };
    }, [consultaPropostas.estado]);

    function abrirNegociacoes() {
        if (estadoContratos === 'ocioso') setEstadoContratos('carregando');
        if (consultaPropostas.estado === 'ocioso') recarregarPropostas();
        setArea('negociacoes');
    }

    const abrirHistorico = (cliente, unidade) => setHistorico({ cliente, unidade });
    const abrirConsultaCliente = cliente => { consulta.consultar(cliente); setArea('clientes'); setAba('consulta'); };
    const recarregarContratos = () => setEstadoContratos('carregando');
    const recarregarPropostas = () => setConsultaPropostas({ estado: 'carregando' });

    function abrirPropostas() {
        if (consultaPropostas.estado === 'ocioso') recarregarPropostas();
        setAbaNegociacoes('aguardando');
    }

    return <main className="pedido-venda-container demanda-contratos">
        <section className="pedido-card demanda-cabecalho" aria-labelledby="demanda-titulo">
            <h1 className="pedido-title" id="demanda-titulo">Demanda contratos</h1>
            <nav className="demanda-abas" aria-label="Áreas de Demanda contratos">
                <button type="button" aria-current={painelAtivo ? 'page' : undefined} onClick={() => setArea('painel')}>Meu painel</button>
                <button type="button" aria-current={clientesAtivo ? 'page' : undefined} onClick={() => setArea('clientes')}>Clientes</button>
                <button type="button" aria-current={negociacoesAtivo ? 'page' : undefined} onClick={abrirNegociacoes}>
                    Negociações{!!totalPropostas && <span className="demanda-subaba-contagem demanda-contagem-alerta">{totalPropostas}</span>}
                </button>
                <button type="button" aria-current={alertasAtivo ? 'page' : undefined} onClick={() => setArea('alertas')}>
                    Alertas{!!totalAlertas && <span className="demanda-subaba-contagem demanda-contagem-alerta">{totalAlertas}</span>}
                </button>
            </nav>
            {clientesAtivo && <nav className="demanda-subabas" aria-label="Consultas de clientes">
                { [['informacoes', 'Informações de Clientes'], ['consulta', 'Manutenção do Contrato'], ['geral', 'Visão geral']].map(([id, nome]) => <button key={id} type="button" aria-current={aba === id ? 'page' : undefined} onClick={() => setAba(id)}>{nome}</button>) }
            </nav>}
            {negociacoesAtivo && <nav className="demanda-subabas" aria-label="Consultas de negociações">
                <button type="button" aria-current={abaNegociacoes === 'informacoes' ? 'page' : undefined}
                    onClick={() => setAbaNegociacoes('informacoes')}>Informações</button>
                <button type="button" aria-current={abaNegociacoes === 'andamento' ? 'page' : undefined}
                    onClick={() => setAbaNegociacoes('andamento')}>Em andamento</button>
                <button type="button" aria-current={abaNegociacoes === 'aguardando' ? 'page' : undefined} onClick={abrirPropostas}>
                    Aguardando cliente{!!totalPropostas && <span className="demanda-subaba-contagem demanda-contagem-alerta">{totalPropostas}</span>}
                </button>
            </nav>}
            {alertasAtivo && <nav className="demanda-subabas" aria-label="Alertas">
                {[['visitas', 'Visitas', alertasVisitas], ['vencimentos', 'Vencimentos', alertasVencimentos], ['reservas', 'Reservas pendentes', alertasReservas]].map(([id, nome, total]) =>
                    <button key={id} type="button" aria-current={abaAlertas === id ? 'page' : undefined} onClick={() => setAbaAlertas(id)}>
                        {nome}{!!total && <span className="demanda-subaba-contagem demanda-contagem-alerta">{total}</span>}
                    </button>)}
            </nav>}
        </section>
        <div className="demanda-conteudo-aba" hidden={!clientesAtivo || aba !== 'informacoes'}><InformacoesCliente consulta={consulta} /></div>
        <div className="demanda-conteudo-aba" hidden={!clientesAtivo || aba !== 'consulta'}><ConsultaPorCliente consulta={consulta} ativa={clientesAtivo && aba === 'consulta'} /></div>
        <div className="demanda-conteudo-aba" hidden={!clientesAtivo || aba !== 'geral'}><VisaoGeral ativa={clientesAtivo && aba === 'geral'} onAbrirCliente={cliente => { consulta.consultar(cliente); setAba('consulta'); }} /></div>
        <div className="demanda-conteudo-aba" hidden={!alertasAtivo || abaAlertas !== 'visitas'}>
            <AlertasVisitas ativa={alertasAtivo} precarregar atividades={dadosCarteira.atividades} carteira={dadosCarteira.carteira}
                onContagem={contarVisitas} onAbrirHistorico={abrirHistorico} onAbrirCliente={abrirConsultaCliente} />
        </div>
        <div className="demanda-conteudo-aba" hidden={!alertasAtivo || abaAlertas !== 'vencimentos'}>
            <AlertasVencimentos ativa={alertasAtivo} precarregar onContagem={contarVencimentos} onAbrirCliente={abrirConsultaCliente} />
        </div>
        <div className="demanda-conteudo-aba" hidden={!alertasAtivo || abaAlertas !== 'reservas'}>
            <AlertasReservas ativa={alertasAtivo} precarregar onContagem={contarReservas} onAbrirCliente={abrirConsultaCliente} />
        </div>
        <div className="demanda-conteudo-aba" hidden={!painelAtivo}>
            <MeuPainel ativa={painelAtivo} dadosCarteira={dadosCarteira} onAbrirHistorico={abrirHistorico} />
        </div>
        {estadoContratos !== 'ocioso' && <>
            <div className="demanda-conteudo-aba" hidden={!negociacoesAtivo || abaNegociacoes !== 'informacoes'}>
                <NegociacoesInformacoes dadosCarteira={dadosCarteira} contratos={contratos} estadoContratos={estadoContratos}
                    onRecarregarContratos={recarregarContratos} onAbrirHistorico={abrirHistorico} />
            </div>
            <div className="demanda-conteudo-aba" hidden={!negociacoesAtivo || abaNegociacoes !== 'andamento'}>
                <NegociacoesEmAndamento dadosCarteira={dadosCarteira} onAbrirHistorico={abrirHistorico} />
            </div>
        </>}
        {consultaPropostas.estado !== 'ocioso' && <div className="demanda-conteudo-aba" hidden={!negociacoesAtivo || abaNegociacoes !== 'aguardando'}>
            <PropostasAguardandoCliente consulta={consultaPropostas} onRecarregar={recarregarPropostas} />
        </div>}
        {historico && <HistoricoPainel cliente={historico.cliente} unidade={historico.unidade}
            estadoAtividades={dadosCarteira.estadoAtividades} onRecarregarAtividades={dadosCarteira.recarregarAtividades}
            representante={dadosCarteira.representante}
            atividades={dadosCarteira.atividades.filter(atividade => atividade.codigoCliente === codigoHistorico)}
            onFechar={() => setHistorico(null)}
            onRegistrar={dados => dadosCarteira.registrar(codigoHistorico, dados)}
            onEditar={(id, dados) => dadosCarteira.editar(codigoHistorico, id, dados)}
            onExcluir={id => dadosCarteira.excluir(codigoHistorico, id)}>
            {negociacoesAtivo && <ContratosFechados contratos={contratos?.get(codigoHistorico) || []}
                estado={estadoContratos} onRecarregar={recarregarContratos} />}
        </HistoricoPainel>}
    </main>;
}
