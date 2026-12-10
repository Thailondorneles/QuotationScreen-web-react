import { useEffect, useRef, useState } from 'react';
import { buscarPedidos } from '../../services/pedidosWeb';
import { formatarDataEmissao, formatarStatusCotacao } from '../../domain/pedido/formatacao';
import '../../style/modalErro.css';
import '../../style/pedidos.css';

export function HistoricoVersoesPedido({ id, onSelecionar, onFechar }) {
    const dialogo = useRef(null);
    const [resultado, setResultado] = useState(null);

    useEffect(() => {
        const modal = dialogo.current;
        modal.showModal();
        return () => modal.close();
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        setResultado(null);
        async function carregar() {
            if (controller.signal.aborted) return;
            try {
                const versoes = await buscarPedidos({ id, todasVersoes: 1 }, controller.signal);
                if (!controller.signal.aborted) {
                    setResultado({ versoes: [...versoes].sort((a, b) => Number(b.codVersCotacao) - Number(a.codVersCotacao)) });
                }
            } catch (error) {
                if (!controller.signal.aborted) setResultado({ erro: error.response?.data?.erro || 'Não foi possível carregar o histórico.' });
            }
        }
        Promise.resolve().then(carregar);
        return () => controller.abort();
    }, [id]);

    return <dialog ref={dialogo} className="modal-erp pedidos-historico" aria-labelledby="titulo-historico"
        onCancel={event => { event.preventDefault(); onFechar(); }}>
        <div id="titulo-historico" className="modal-titulo">Histórico da cotação {id}</div>
        <div className="modal-conteudo">
            {!resultado && <p role="status">Carregando versões...</p>}
            {resultado?.erro && <p role="alert">{resultado.erro}</p>}
            {resultado?.versoes?.length === 0 && <p>Nenhuma versão encontrada.</p>}
            {!!resultado?.versoes?.length && <div className="itens-table-wrapper pedidos-tabela-scroll">
                <table className="itens-grid historico-grid">
                    <thead><tr>
                        <th>Versão</th><th>Emissão</th><th>Última alteração</th><th>Situação</th><th>Matriz</th><th>Filial</th>
                    </tr></thead>
                    <tbody>{resultado.versoes.map((pedido, indice) => <tr key={`${pedido.numSeqPedido}:${pedido.codVersCotacao}`}>
                        <td><button type="button" className="btn-adicionar" onClick={() => onSelecionar(pedido.codVersCotacao)}>
                            {pedido.codVersCotacao}{indice === 0 ? ' (mais recente)' : ''}
                        </button></td>
                        <td>{formatarDataEmissao(pedido.dtaEmissao)}</td>
                        <td>{formatarDataEmissao(pedido.dtaUltAlt)}</td>
                        <td>{formatarStatusCotacao(pedido.statusCotacao)}</td>
                        <td>{pedido.numPedidoMatriz ?? '—'}</td>
                        <td>{pedido.numPedidoFilial ?? '—'}</td>
                    </tr>)}</tbody>
                </table>
            </div>}
        </div>
        <div className="modal-acoes"><button type="button" className="btn-adicionar" onClick={onFechar}>Fechar</button></div>
    </dialog>;
}
