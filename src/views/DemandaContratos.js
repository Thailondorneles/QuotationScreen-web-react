import { useState } from 'react';
import { useInformacoesCliente } from '../hooks/demandaContratos/useInformacoesCliente';
import { ConsultaPorCliente } from '../components/demandaContratos/ConsultaPorCliente';
import { InformacoesCliente } from '../components/demandaContratos/InformacoesCliente';
import { MeuPainel } from '../components/demandaContratos/MeuPainel';
import { VisaoGeral } from '../components/demandaContratos/VisaoGeral';
import '../style/pedidoVenda.css';
import '../style/demandaContratos.css';
import '../style/meuPainel.css';

export function DemandaContratos() {
    const [area, setArea] = useState('painel');
    const [aba, setAba] = useState('informacoes');
    const consulta = useInformacoesCliente();
    const clientesAtivo = area === 'clientes';
    return <main className="pedido-venda-container demanda-contratos">
        <section className="pedido-card demanda-cabecalho" aria-labelledby="demanda-titulo">
            <h1 className="pedido-title" id="demanda-titulo">Demanda contratos</h1>
            <nav className="demanda-abas" aria-label="Áreas de Demanda contratos">
                <button type="button" aria-current={clientesAtivo ? undefined : 'page'} onClick={() => setArea('painel')}>Meu painel</button>
                <button type="button" aria-current={clientesAtivo ? 'page' : undefined} onClick={() => setArea('clientes')}>Clientes</button>
            </nav>
            {clientesAtivo && <nav className="demanda-subabas" aria-label="Consultas de clientes">
                { [['informacoes', 'Informações de Clientes'], ['consulta', 'Manutenção do Contrato'], ['geral', 'Visão geral']].map(([id, nome]) => <button key={id} type="button" aria-current={aba === id ? 'page' : undefined} onClick={() => setAba(id)}>{nome}</button>) }
            </nav>}
        </section>
        <div className="demanda-conteudo-aba" hidden={!clientesAtivo || aba !== 'informacoes'}><InformacoesCliente consulta={consulta} /></div>
        <div className="demanda-conteudo-aba" hidden={!clientesAtivo || aba !== 'consulta'}><ConsultaPorCliente consulta={consulta} ativa={clientesAtivo && aba === 'consulta'} /></div>
        <div className="demanda-conteudo-aba" hidden={!clientesAtivo || aba !== 'geral'}><VisaoGeral ativa={clientesAtivo && aba === 'geral'} onAbrirCliente={cliente => { consulta.consultar(cliente); setAba('consulta'); }} /></div>
        <div className="demanda-conteudo-aba" hidden={clientesAtivo}><MeuPainel ativa={!clientesAtivo} /></div>
    </main>;
}
