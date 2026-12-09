import { dataCargaParaBr } from "../../utils/dataCarga";
import { consultarPedido } from "../../services/pedidosWeb";
import { useEffect } from 'react';
import { getRepresentantesByIdCliente } from "../../services/representantes.js";
import { getClienteByFilter, getClienteDetalhado } from "../../services/clientes.js";
import { getCondPgtoByFilter } from "../../services/condPgto.js";
import { getOperacoesByFilter } from "../../services/operacoes.js";
import { carregarItensCotacao } from './acoes/carregarItensCotacao';
import { consultarObservacoesPedido } from '../../services/observacoesPedidoWeb';
import { consultarEnderecoPedido } from '../../services/enderecoPedidoWeb';
import { getTodosTiposLogradouro } from '../../services/tipLogradouro';
import { getCidadesByFilter } from '../../services/cidades';
import { getUfByFilter } from '../../services/uf';

export function useCarregarCotacao({
    idRota,
    parametrosProntos,
    buscarDadosItem,
    setItensPedido,
    setObservacoes,
    setCodCepDigitado,
    setCodUfDigitado,
    setCodCidadeDigitado,
    setTipoLogradouroSelecionado,
    setTiposLogradouro,
    setLogradouroDigitado,
    setNumeroEnderecoDigitado,
    setComplementoEnderecoDigitado,
    setBairroDigitado,
    setReferenciaEnderecoDigitado,
    setCidade,
    setUf,
    nextId,
    nextNumItem,
    setCarregandoPedido,
    setErroCarregamentoPedido,
    sequenciaPedido,
    cabecalhoSalvo,
    assinaturaSalva,
    clienteRestaurado,
    setCliente,
    setClienteDetalhado,
    setPrazoMedioVenda,
    setCreditoCliente,
    setCodClienteDigitado,
    setRepresentante,
    setCodRepresentanteDigitado,
    setOperacao,
    setCodOperacaoDigitado,
    setCondPgto,
    setCodCondPgtoDigitado,
    setClienteConsumidor,
    setModalidadeIntegracao,
    setOpcaoFrete,
    setCobrancaFrete,
    setOrdemCompra,
    setClienteTriangulacao,
    setCodClienteTriangulacaoDigitado,
    setOperacaoTriangulacao,
    setCodOperacaoTriangulacaoDigitado,
    setDataCargaDigitada
}) {
    useEffect(() => {
        if (!idRota || !parametrosProntos) return;
        let ativo = true;
        assinaturaSalva.current = null;
        setCarregandoPedido(true);
        setErroCarregamentoPedido('');
        async function carregar() {
            try {
                const pedido = await consultarPedido(idRota);
                const buscar = async (promessa, campo, codigo) => {
                    if (codigo == null) return null;
                    const resposta = await promessa;
                    return resposta.data?.items?.find(item => String(item[campo]) === String(codigo)) || null;
                };
                const [cadastros, itens, observacoes, dadosEndereco] = await Promise.all([
                    Promise.all([
                    buscar(getClienteByFilter({ filtro: pedido.codCliente }), 'cod_pessoa', pedido.codCliente),
                    getClienteDetalhado({ codPessoa: pedido.codCliente }),
                    pedido.codRep == null ? null : buscar(getRepresentantesByIdCliente({ cliente: pedido.codCliente, representante: pedido.codRep }), 'cod_pessoa_rep', pedido.codRep),
                    buscar(getOperacoesByFilter({ filtro: pedido.codOper }), 'cod_oper', pedido.codOper),
                    buscar(getCondPgtoByFilter({ filtro: pedido.codCondPgto }), 'cod_cond_pgto', pedido.codCondPgto),
                    pedido.codClienteRemessa == null ? null : buscar(getClienteByFilter({ filtro: pedido.codClienteRemessa }), 'cod_pessoa', pedido.codClienteRemessa),
                    pedido.codOperRemessa == null ? null : buscar(getOperacoesByFilter({ filtro: pedido.codOperRemessa }), 'cod_oper', pedido.codOperRemessa)
                    ]),
                    carregarItensCotacao(pedido, buscarDadosItem, () => ativo),
                    consultarObservacoesPedido(pedido.numSeqPedido),
                    (async () => {
                        const endereco = await consultarEnderecoPedido(pedido);
                        if (!endereco) return null;
                        const [tipos, cidade, uf] = await Promise.all([
                            getTodosTiposLogradouro(),
                            endereco.codCidade ? getCidadesByFilter({ filtro: endereco.codCidade, limit: 1 }) : null,
                            endereco.codUf ? getUfByFilter({ filtro: endereco.codUf, limit: 1 }) : null
                        ]);
                        const tipo = tipos.find(item => String(item.cod_tipo) === String(endereco.codTipLogradouro));
                        if (endereco.codTipLogradouro != null && !tipo) throw new Error('O tipo de logradouro salvo não foi encontrado no cadastro.');
                        return { endereco, tipos, tipo, cidade, uf };
                    })()
                ]);
                const [cli, detalhes, rep, oper, cond, remessa, operRemessa] = cadastros;
                if (!ativo) return;
                if (!cli) throw new Error('O cliente salvo nao foi encontrado no cadastro.');
                nextId.current = Math.max(0, ...itens.map(item => item.seq)) + 1;
                nextNumItem.current = Math.max(0, ...itens.map(item => item.numItem)) + 1;
                setItensPedido(itens);
                setObservacoes(observacoes);
                if (dadosEndereco) {
                    const { endereco, tipos, tipo, cidade, uf } = dadosEndereco;
                    setTiposLogradouro(tipos);
                    setTipoLogradouroSelecionado(tipo?.des_tipo || '');
                    setCodCepDigitado(endereco.numCep ?? '');
                    setCodUfDigitado(endereco.codUf ?? '');
                    setCodCidadeDigitado(endereco.codCidade ?? '');
                    setLogradouroDigitado(endereco.desLogradouro ?? '');
                    setNumeroEnderecoDigitado(endereco.numLogradouro ?? '');
                    setComplementoEnderecoDigitado(endereco.desComplLogradouro ?? '');
                    setBairroDigitado(endereco.desBairro ?? '');
                    setReferenciaEnderecoDigitado(endereco.desReferencia ?? '');
                    setCidade(cidade?.data?.items?.[0] ?? null);
                    setUf(uf?.data?.items?.[0] ?? null);
                }
                sequenciaPedido.current = pedido.numSeqPedido;
                cabecalhoSalvo.current = pedido;
                clienteRestaurado.current = cli;
                setCliente(cli);
                const detalhe = detalhes.data?.items?.[0] || {};
                setClienteDetalhado({
                    ...detalhe,
                    des_consultor: Object.prototype.hasOwnProperty.call(pedido, 'desConsultor')
                        ? pedido.desConsultor : detalhe.des_consultor,
                    ind_consumidor: pedido.indConsumidor
                });
                setPrazoMedioVenda(detalhe.pmv ?? null);
                setCreditoCliente({ atingido: detalhe.atingido ?? null, limiteMensal: detalhe.vlr_lim_mensal ?? null, titulosVencidos: detalhe.qtd_titulos_vencidos ?? null });
                setCodClienteDigitado(String(pedido.codCliente));
                setRepresentante(rep || (pedido.codRep == null ? null : { cod_pessoa_rep: pedido.codRep }));
                setCodRepresentanteDigitado(pedido.codRep ?? '');
                setOperacao(oper || { cod_oper: pedido.codOper });
                setCodOperacaoDigitado(pedido.codOper);
                setCondPgto(cond || { cod_cond_pgto: pedido.codCondPgto });
                setCodCondPgtoDigitado(pedido.codCondPgto);
                setClienteConsumidor(Number(pedido.indConsumidor) === 1);
                setModalidadeIntegracao(Number(pedido.codModalidade));
                setOpcaoFrete(Number(pedido.tipFrete) === 1 ? 'COBRAR_NF' : 'CIF');
                setCobrancaFrete({ tipo: Number(pedido.indDestaqueFrete) === 1 ? 'VALOR' : 'PERCENTUAL', valor: String(pedido.vlrFrete ?? 0) });
                setOrdemCompra(pedido.desNumOcCliente || '');
                setClienteTriangulacao(remessa || (pedido.codClienteRemessa == null ? null : { cod_pessoa: pedido.codClienteRemessa }));
                setCodClienteTriangulacaoDigitado(pedido.codClienteRemessa ?? '');
                setOperacaoTriangulacao(operRemessa || { cod_oper: pedido.codOperRemessa });
                setCodOperacaoTriangulacaoDigitado(pedido.codOperRemessa ?? '');
                setDataCargaDigitada(dataCargaParaBr(pedido.dtaCarga));

            } catch (error) {
                if (ativo) setErroCarregamentoPedido(error.message || 'Não foi possível carregar a cotação.');
            } finally {
                if (ativo) setCarregandoPedido(false);
            }
        }
        carregar();
        return () => { ativo = false; };
    }, [idRota, parametrosProntos]);
}
