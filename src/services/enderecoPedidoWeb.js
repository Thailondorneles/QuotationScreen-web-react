import { unimedApi } from '../config/apis';
export function selecionarEnderecoPedido(enderecos) {
    if (enderecos.length > 1) throw new Error('A consulta retornou mais de um endereço para a cotação.');
    return enderecos[0] || null;
}

export async function salvarEnderecoPedido(payload) {
    try {

        const { data } = await unimedApi.post('EsPeEnderecos', payload);

        if (data?.sucesso === false || data?.erro) throw new Error(data.erro || 'Gravação recusada.');
        if (typeof data === 'string' && /<!doctype|<html/i.test(data)) throw new Error('A API retornou uma página HTML.');
        return data;
    } catch (error) {

        throw new Error(`Não foi possível salvar o endereço do pedido. A cotação permanece aberta para tentar novamente. ${error.response?.data?.erro || error.message}`);
    }
}
