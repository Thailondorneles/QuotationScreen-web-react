import { montarVisitas, rotuloMes } from './visitas';

// Hoje = 20/11/2026: o último mês fechado é OUT/26.
const hoje = new Date(2026, 10, 20);
const base = { cod_cliente: 10, des_pessoa: 'Hospital A', representante: 'Maria', cod_unidade: 201, vlr_uni_bruto: 2,
    dta_emissao: '2026-03-01', dta_carga: '2027-03-01', qtd_negociada: 50 };
const contrato = (dados) => ({ ...base, num_pedido: 37, ...dados });

test('marca como parado o item vigente sem consumo nos últimos meses fechados e calcula o tempo parado', () => {
    const contratos = [
        contrato({ cod_item: 1, des_item: 'Parado', txt_livre1: '05/2026;10;' }),
        contrato({ cod_item: 2, des_item: 'Consumindo', txt_livre1: '10/2026;10;' }),
        contrato({ cod_item: 3, des_item: 'Novo', dta_emissao: '2026-09-01', txt_livre1: '' }),
        contrato({ cod_item: 4, des_item: 'Vencido', dta_carga: '2026-10-30', txt_livre1: '' })
    ];
    const visao = montarVisitas(contratos, [], [], {}, hoje);
    expect(visao.linhas).toHaveLength(1);
    const [cliente] = visao.linhas;
    expect(cliente.parados.map(parado => parado.item.cod_item)).toEqual([1]);
    expect(cliente.parados[0]).toMatchObject({ semConsumo: 5, ultimoConsumo: '2026-05', valorMensal: 100 });
    expect(cliente).toMatchObject({ quantidadeItens: 3, maiorSemConsumo: 5, valorParado: 100, visita: null });
    expect(visao.resumo).toMatchObject({ clientes: 1, comAviso: 1, parados: 1, itens: 3 });
    expect(rotuloMes('2026-05')).toBe('MAI/26');
});

test('respeita o período escolhido, os filtros e a visita registrada no período', () => {
    const contratos = [
        contrato({ cod_item: 1, txt_livre1: '07/2026;10;' }),
        contrato({ cod_cliente: 20, des_pessoa: 'Clínica B', cod_unidade: 203, cod_item: 5, txt_livre1: '10/2026;3;' })
    ];
    const visitas = [{ codigoCliente: '10', tipo: 'VISITA', data: '2026-09-15' }, { codigoCliente: '10', tipo: 'PROPOSTA', data: '2026-11-01' }];
    expect(montarVisitas(contratos, [], visitas, { meses: '4' }, hoje).linhas).toHaveLength(0);
    const tres = montarVisitas(contratos, [], visitas, { meses: '3' }, hoje);
    expect(tres.linhas[0]).toMatchObject({ codigo: '10', visita: '2026-09-15' });
    expect(montarVisitas(contratos, [], [{ ...visitas[0], data: '2026-07-31' }], {}, hoje).linhas[0].visita).toBeNull();
    expect(montarVisitas(contratos, [], visitas, { mostrar: 'todos' }, hoje).linhas.map(linha => linha.codigo)).toEqual(['10', '20']);
    expect(montarVisitas(contratos, [], visitas, { mostrar: 'todos', unidade: '203' }, hoje).linhas.map(linha => linha.codigo)).toEqual(['20']);
    expect(montarVisitas(contratos, [], visitas, { mostrar: 'todos', busca: 'clinica' }, hoje).linhas.map(linha => linha.codigo)).toEqual(['20']);
    expect(tres.unidades).toEqual(['201', '203']);
});

test('usa a reserva como base do valor parado quando não há contrato 37 vinculado', () => {
    const visao = montarVisitas([], [{ ...base, num_pedido: 14, cod_item: 7, qtd_negociada: 30, txt_livre1: '' }], [], {}, hoje);
    expect(visao.linhas[0].parados[0]).toMatchObject({ valorMensal: 60, ultimoConsumo: null, semConsumo: 8 });
});
