import { useContext, useEffect, useState } from 'react';
import { SessaoContext } from '../../config/SessaoContext';
import { alterarAndamentoAtividade, carregarAtividadesDaCarteira, excluirAtividade, salvarAtividade } from '../../services/demandaContratos/atividades';
import { getClientesDaCarteira } from '../../services/demandaContratos/carteira';

export function useCarteiraAtividades() {
    const sessao = useContext(SessaoContext);
    const codigoRepresentante = sessao?.usuario?.codigoPessoa;
    const representante = sessao?.usuario?.nome || codigoRepresentante;
    const [carteira, setCarteira] = useState(null);
    const [estadoCarteira, setEstadoCarteira] = useState('carregando');
    const [atividades, setAtividades] = useState([]);
    const [estadoAtividades, setEstadoAtividades] = useState('carregando');

    useEffect(() => {
        if (estadoCarteira !== 'carregando') return;
        let atual = true;
        getClientesDaCarteira().then(clientes => {
            if (!atual) return;
            setCarteira(clientes);
            setEstadoCarteira('pronto');
        }).catch(() => { if (atual) setEstadoCarteira('erro'); });
        return () => { atual = false; };
    }, [estadoCarteira]);

    useEffect(() => {
        if (estadoAtividades !== 'carregando') return;
        let atual = true;
        carregarAtividadesDaCarteira(codigoRepresentante).then(registros => {
            if (!atual) return;
            setAtividades(registros);
            setEstadoAtividades('pronto');
        }).catch(() => { if (atual) setEstadoAtividades('erro'); });
        return () => { atual = false; };
    }, [estadoAtividades, codigoRepresentante]);

    async function registrar(codigoCliente, dados) {
        const id = await salvarAtividade(codigoCliente, dados);
        setAtividades(atual => [...atual, { id, codigoCliente, ...dados }]);
    }

    async function editar(codigoCliente, id, dados) {
        await salvarAtividade(codigoCliente, dados, id);
        setAtividades(atual => atual.map(atividade => atividade.id === id ? { ...atividade, ...dados, transicoes: atividade.transicoes } : atividade));
    }

    async function excluir(codigoCliente, id) {
        await excluirAtividade(codigoCliente, id);
        setAtividades(atual => atual.filter(atividade => atividade.id !== id));
    }

    async function alterarAndamento({ codigoCliente, id, status: anterior }, status) {
        const transicao = await alterarAndamentoAtividade(codigoCliente, id, anterior, status);
        setAtividades(atual => atual.map(atividade => atividade.id === id ? {
            ...atividade, transicoes: [...atividade.transicoes, transicao]
        } : atividade));
    }

    return { carteira, estadoCarteira, atividades, estadoAtividades, representante, registrar, editar, excluir, alterarAndamento,
        recarregarCarteira: () => setEstadoCarteira('carregando'),
        recarregarAtividades: () => setEstadoAtividades('carregando') };
}
