import { unimedApi } from '../../config/apis';
import { carregarPropostasAguardando } from './propostasAguardando';

jest.mock('../../config/apis', () => ({ unimedApi: { get: jest.fn() } }));

const item = { cod_item: 1, des_item: 'Gaze', qtd_negociada: 3, vlr_uni_bruto: 5.1978, vlr_total: 15.5934 };
const proposta = { cod_cliente: 10, des_cliente: 'Clínica', num_proposta: 100, des_representante: 'Representante',
    dta_emissao: '2026-11-25', dias_aguardando: 9, qtd_itens: 1, vlr_mensal: 15.5934, itens: [item] };

test('mantém os valores e os itens do ORDS quando as propostas vêm sem unidade e sem paginação', async () => {
    unimedApi.get.mockResolvedValueOnce({ data: { items: [proposta, {
        ...proposta, num_proposta: 101, qtd_itens: 0, vlr_mensal: 0, itens: []
    }], hasMore: false, limit: 0 } });

    const dados = await carregarPropostasAguardando();

    expect(unimedApi.get).toHaveBeenLastCalledWith('carteira/propostasAguardandoCliente', { params: undefined });
    expect(dados.unidades).toEqual([]);
    expect(dados.propostas[0]).toMatchObject({
        pedido: '100', representante: 'Representante', diasAguardando: 9, qtdItens: 1, valorMensal: 15.5934,
        itens: [{ codigo: 1, descricao: 'Gaze', quantidade: 3, preco: 5.1978, valorTotal: 15.5934 }]
    });
    expect(dados.propostas[1]).toMatchObject({ pedido: '101', qtdItens: 0, valorMensal: 0, itens: [] });
});

test('usa o limite informado pelo ORDS nas páginas seguintes e ordena as propostas por emissão', async () => {
    const relatorio = { atualizado_em: '2026-12-04T09:00:00-03:00' };
    unimedApi.get.mockResolvedValueOnce({ data: { items: [{ ...proposta, cod_unidade: 203 }], hasMore: true, limit: 25, relatorio } })
        .mockResolvedValueOnce({ data: { items: [{ ...proposta, cod_unidade: 201, dta_emissao: '2026-11-20' }], hasMore: false } });

    const dados = await carregarPropostasAguardando();

    expect(unimedApi.get).toHaveBeenLastCalledWith('carteira/propostasAguardandoCliente', { params: { offset: 1, limit: 25 } });
    expect(dados.relatorio).toEqual(relatorio);
    expect(dados.unidades).toEqual(['201', '203']);
    expect(dados.propostas.map(registro => registro.unidade)).toEqual(['201', '203']);
});
