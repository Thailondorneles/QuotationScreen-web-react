import { unimedApi } from '../config/apis';

export async function salvarItensPedido(payload) {
    try {

        const { data } = await unimedApi.post('EsPeItens', payload);
        if (data?.sucesso === false || data?.erro) throw new Error(data.erro || 'Gravação recusada.');
        if (typeof data === 'string' && /<!doctype|<html/i.test(data)) throw new Error('A API retornou uma página HTML.');
        return data;
    } catch (error) {

        throw new Error(`O cabeçalho foi salvo, mas não foi possível salvar os itens. A cotação permanece aberta para tentar novamente. ${error.response?.data?.erro || error.message}`);
    }
}
