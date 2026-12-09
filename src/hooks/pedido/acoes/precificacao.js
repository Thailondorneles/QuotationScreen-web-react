import { getListaPreco } from "../../../services/listaPreco.js";
import { getItensAcordos } from "../../../services/itens.js";

export async function consultarInfoListaPreco(cache, codLista, codItem) {
    const lista = String(codLista ?? '').trim();
    const item = String(codItem ?? '').trim();
    if (!lista || !item) return null;

    const chave = `${lista}-${item}`;
    if (cache.has(chave)) return await cache.get(chave);
    const promise = getListaPreco({ lista, item })
        .then(response => response.data?.items?.[0] || null)
        .catch(() => {
            if (cache.get(chave) === promise) cache.delete(chave);
            throw new Error(`Não foi possível consultar a lista de preços ${lista} do item ${item}. Tente novamente quando a API estiver disponível.`);
        });
    cache.set(chave, promise);
    return await promise;
}

export async function carregarAcordosItem(codItem, codCliente) {
    return getItensAcordos({
        codItem: String(codItem ?? '').trim(),
        codCliente: String(codCliente ?? '').trim(),
        offset: 0,
        limit: 25
    })
        .then(response => response.data.items || [])
        .catch(() => []);
}

export function criarAcoesPrecificacao({ cliente, ultimasComprasClienteMap }) {
    async function buscarDadosItem(item, { clienteAtual = cliente, detalheItem = {} } = {}) {
        const acordosComerciais = await carregarAcordosItem(item.cod_item, clienteAtual?.cod_pessoa);
        const unidadeMatriz = Number(item.unidade) === 201;
        const estoque = unidadeMatriz
            ? (detalheItem.qtd_estoque_matriz ?? item.estoque ?? 0)
            : (detalheItem.qtd_estoque_filial ?? item.estoque ?? 0);
        const vlrMedio = unidadeMatriz
            ? (detalheItem.vlr_medio_unitario_matriz ?? item.vlrMedio ?? 0)
            : (detalheItem.vlr_medio_unitario_filial ?? item.vlrMedio ?? 0);
        const qtdMultiplo = item.qtdMultiplo ?? detalheItem.qtd_multiplo;
        const quantidade = item.quantidade !== '' && item.quantidade != null
            ? item.quantidade
            : Number(qtdMultiplo) > 0 ? qtdMultiplo : 1;
        return {
            estoque,
            vlrMedio,
            quantidade,
            ticktMedio: detalheItem.ticket_medio ?? item.ticktMedio ?? null,
            qtdMultiplo,
            qtdAltura: detalheItem.qtd_altura ?? item.qtdAltura,
            qtdLargura: detalheItem.qtd_largura ?? item.qtdLargura,
            qtdComprimento: detalheItem.qtd_comprimento ?? item.qtdComprimento,
            qtdM3: detalheItem.qtd_m3 ?? item.qtdM3,
            qtdM2: detalheItem.qtd_m2 ?? item.qtdM2,
            pesoBruto: detalheItem.qtd_peso_bruto ?? item.pesoBruto,
            acordosComerciais,
            ultimaCompraItemDasUltimasCompras: ultimasComprasClienteMap[item.cod_item] || null
        };
    }

    return { buscarDadosItem };
}
