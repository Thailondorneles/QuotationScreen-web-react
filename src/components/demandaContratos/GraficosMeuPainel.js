import { dataIso, formatarHorasPainel, tiposAtividade } from '../../domain/demandaContratos/meuPainel';

const abreviaturas = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
const rotuloMes = mes => `${abreviaturas[Number(mes.slice(5, 7)) - 1]}/${mes.slice(2, 4)}`;
const numero = valor => valor.toLocaleString('pt-BR');
const niveis = [100, 75, 50, 25, 0];

function mesesDoGrafico(registros, de, ate) {
    const indiceMes = data => Number(data.slice(0, 4)) * 12 + Number(data.slice(5, 7)) - 1;
    const hoje = dataIso();
    const inicio = indiceMes(de || registros[0]?.mes || hoje);
    const fim = indiceMes(ate || hoje);
    const quantidade = fim - inicio + 1;
    const preencherMeses = quantidade > 0 && quantidade <= 24;
    if (!preencherMeses) return { meses: registros.filter(mes => mes.visitas || mes.minutos), apenasComAtividade: true };

    const porMes = new Map(registros.map(registro => [registro.mes, registro]));
    const meses = Array.from({ length: quantidade }, (_, deslocamento) => {
        const indice = inicio + deslocamento;
        const mes = `${Math.floor(indice / 12)}-${String(indice % 12 + 1).padStart(2, '0')}`;
        return porMes.get(mes) || { mes, visitas: 0, minutos: 0 };
    });
    return { meses, apenasComAtividade: false };
}

function GraficoMensal({ meses, apenasComAtividade }) {
    const maxVisitas = Math.max(4, ...meses.map(mes => Math.ceil(mes.visitas / 4) * 4));
    const maxMinutos = Math.max(120, ...meses.map(mes => Math.ceil(mes.minutos / 120) * 120));
    const pontos = meses.map((mes, indice) => ({
        ...mes,
        x: (indice + 0.5) * 100 / meses.length,
        percentualVisitas: mes.visitas * 100 / maxVisitas,
        percentualHoras: mes.minutos * 100 / maxMinutos
    }));

    return <section className="demanda-painel-grafico demanda-painel-grafico-mensal" aria-labelledby="demanda-painel-mensal-titulo">
        <div className="demanda-painel-grafico-topo">
            <div>
                <h3 id="demanda-painel-mensal-titulo">Minhas visitas e horas de treinamento por mês</h3>
                {apenasComAtividade && pontos.length > 0 && <p className="demanda-orientacao">Meses com visitas ou treinamento no período</p>}
            </div>
            <div className="demanda-painel-legenda" aria-label="Legenda do gráfico mensal">
                <span data-serie="visitas">Visitas</span><span data-serie="horas">Horas de treinamento</span>
            </div>
        </div>
        {pontos.length > 0 ? <div className="demanda-painel-mensal-rolagem" tabIndex={0} aria-label="Série mensal de visitas e horas de treinamento">
            <div className="demanda-painel-mensal-area" style={{ '--meses': meses.length }}>
                <div className="demanda-painel-eixo" data-serie="visitas" aria-hidden="true">
                    {niveis.map(nivel => <span key={nivel} style={{ top: `${100 - nivel}%` }}>{numero(maxVisitas * nivel / 100)}</span>)}
                </div>
                <div className="demanda-painel-mensal-plot">
                    <div className="demanda-painel-mensal-grade" aria-hidden="true">
                        {niveis.map(nivel => <span key={nivel} />)}
                    </div>
                    {pontos.length > 1 && <svg className="demanda-painel-mensal-linha" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                        <polyline points={pontos.map(ponto => `${ponto.x},${100 - ponto.percentualHoras}`).join(' ')} vectorEffect="non-scaling-stroke" />
                    </svg>}
                    <ol className="demanda-painel-mensal-pontos">
                        {pontos.map(({ mes, visitas, minutos, percentualVisitas, percentualHoras }) => <li key={mes} tabIndex={0}
                            style={{ '--visitas': `${percentualVisitas}%`, '--horas': `${percentualHoras}%` }}>
                            <span className="demanda-painel-mensal-coluna" aria-hidden="true" />
                            <span className="demanda-painel-mensal-ponto" aria-hidden="true" />
                            <span className="demanda-painel-mensal-rotulo">{rotuloMes(mes)}</span>
                            <span className="demanda-painel-mensal-dica">
                                <span>{numero(visitas)} {visitas === 1 ? 'visita' : 'visitas'}</span>
                                <span>{formatarHorasPainel(minutos)} de treinamento</span>
                            </span>
                        </li>)}
                    </ol>
                </div>
                <div className="demanda-painel-eixo" data-serie="horas" aria-hidden="true">
                    {niveis.map(nivel => <span key={nivel} style={{ top: `${100 - nivel}%` }}>{formatarHorasPainel(maxMinutos * nivel / 100)}</span>)}
                </div>
            </div>
        </div> : <p className="demanda-painel-grafico-vazio">Sem visitas ou horas de treinamento no período.</p>}
    </section>;
}

function GraficoBarras({ titulo, linhas, serie, formato = numero }) {
    const maximo = Math.max(1, ...linhas.map(linha => linha.valor));
    return <section className="demanda-painel-grafico demanda-painel-barras" data-serie={serie}>
        <h3>{titulo}</h3>
        {linhas.length ? <ol>
            {linhas.map(({ id, rotulo, valor }) => <li key={id}>
                <span className="demanda-painel-barra-rotulo">{rotulo}</span>
                <span className="demanda-painel-trilho" aria-hidden="true"><span style={{ width: `${valor * 100 / maximo}%` }} /></span>
                <strong>{formato(valor)}</strong>
            </li>)}
        </ol> : <p className="demanda-painel-grafico-vazio">Sem registros no período.</p>}
    </section>;
}

export function GraficosMeuPainel({ painel, de, ate }) {
    const { meses, apenasComAtividade } = mesesDoGrafico(painel.meses, de, ate);
    function ranking(campo) {
        return painel.linhas.filter(linha => linha[campo] > 0).sort((a, b) => b[campo] - a[campo]).slice(0, 10).map(({ cliente, [campo]: valor }) =>
            ({ id: cliente.cod_pessoa, rotulo: cliente.des_pessoa, valor }));
    }
    const situacoes = Object.entries(tiposAtividade).filter(([id]) => painel.tipos[id])
        .map(([id, rotulo]) => ({ id, rotulo: rotulo.replace(/^\d+ - /, ''), valor: painel.tipos[id] }));

    return <section className="demanda-painel-graficos" aria-label="Atividades no período">
        <GraficoMensal meses={meses} apenasComAtividade={apenasComAtividade} />
        <GraficoBarras titulo="Clientes que mais visitei" linhas={ranking('visitas')} serie="visitas" />
        <GraficoBarras titulo="Horas de treinamento por cliente" linhas={ranking('minutos')} serie="horas" formato={formatarHorasPainel} />
        <GraficoBarras titulo="Anotações por situação" linhas={situacoes} serie="situacoes" />
    </section>;
}
