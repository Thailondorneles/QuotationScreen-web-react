import { montarVencimentos, situacaoVencimento } from './vencimentos';

const hoje = new Date(2026, 10, 20);
const base = { cod_cliente: 10, des_pessoa: 'Hospital A', representante: 'Maria', cod_unidade: 201, vlr_uni_bruto: 2,
    dta_emissao: '2026-06-01', qtd_negociada: 10, txt_livre1: '08/2026;10;09/2026;10;10/2026;10;' };

test('classifica a situação pela data final e pela janela de alerta', () => {
    expect(situacaoVencimento(null)).toEqual({ chave: 'sem-data', nome: 'Sem data final' });
    expect(situacaoVencimento(-3).nome).toBe('Vencido há 3 d');
    expect(situacaoVencimento(60)).toEqual({ chave: 'a-vencer', nome: 'Vence em 60 d' });
    expect(situacaoVencimento(61).chave).toBe('vigente');
});

test('agrupa por pedido, liga reserva ao contrato 37 e filtra por período e unidade', () => {
    const contratos = [{ ...base, num_pedido: 37, cod_item: 1, dta_carga: '2026-12-30' },
        { ...base, num_pedido: 38, cod_item: 2, cod_unidade: 203, dta_carga: '2026-11-10' },
        { ...base, num_pedido: 39, cod_item: 3, dta_carga: null }];
    const reservas = [{ ...base, num_pedido: 14, num_pedido_vinculado: 37, cod_item: 1, qtd_negociada: 12, dta_carga: '2026-12-30' },
        { ...base, num_pedido: 14, num_pedido_vinculado: 37, cod_item: 5, dta_carga: '2026-12-30' }];
    const alerta = montarVencimentos(contratos, reservas, {}, hoje);
    expect(alerta.aVencer).toBe(1);
    expect(alerta.linhas).toHaveLength(1);
    expect(alerta.linhas[0]).toMatchObject({ origem: '14', pedido: '14', pedidos37: ['37'], dias: 40, quantidadeItens: 2,
        situacao: { chave: 'a-vencer' }, consumido: 120, efetividade: 100, emissao: '2026-06-01', fim: '2026-12-30' });
    expect(alerta.linhas[0].contratado).toBe(10 * 6 * 2 * 2);
    expect(montarVencimentos(contratos, reservas, { periodo: 'vencidos' }, hoje).linhas.map(linha => linha.pedido)).toEqual(['38']);
    expect(montarVencimentos(contratos, reservas, { periodo: 'semData' }, hoje).linhas.map(linha => linha.pedido)).toEqual(['39']);
    expect(montarVencimentos(contratos, reservas, { periodo: 'todos', unidade: '203' }, hoje).linhas.map(linha => linha.pedido)).toEqual(['38']);
    expect(montarVencimentos(contratos, reservas, { periodo: 'todos' }, hoje).unidades).toEqual(['201', '203']);
});
