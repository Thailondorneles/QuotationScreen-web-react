import { completarReservas, montarContratosDemanda } from './contratos';
import { montarReservasPendentes } from './reservasPendentes';

const hoje = new Date(2026, 11, 15);
const contrato = { cod_cliente: 10, des_pessoa: 'Hospital A', representante: 'Maria', cod_rep_externo: '42', vlr_uni_bruto: 2,
    dta_emissao: '2026-06-01', dta_carga: '2027-05-31', qtd_negociada: 30, txt_livre1: '09/2026;10;10/2026;20;11/2026;30;', des_item: 'Gaze' };
// Formato atual da situação 14: só a reserva, sem vigência, preço, descrição nem consumo.
const reserva = { cod_cliente: 10, cod_rep_externo: '42', cod_unidade: 201, cod_situacao: 14, qtd_disponivel: 50 };

test('completa a reserva com o contrato 37 do cliente que tem mais itens em comum', () => {
    const contratos = [{ ...contrato, num_pedido: 900, cod_item: 1 }, { ...contrato, num_pedido: 900, cod_item: 2 },
        { ...contrato, num_pedido: 800, cod_item: 1, dta_carga: '2026-10-31', txt_livre1: '05/2026;99;' },
        { ...contrato, num_pedido: 700, cod_item: 3, des_item: 'Luva' }];
    const reservas = [{ ...reserva, num_pedido: 14, cod_item: 1, qtd_negociada: 20, qtd_reservada: 5 },
        { ...reserva, num_pedido: 14, cod_item: 2, qtd_negociada: 10, qtd_reservada: 10 },
        { ...reserva, num_pedido: 14, cod_item: 3, qtd_negociada: 4, qtd_reservada: 0 },
        { ...reserva, num_pedido: 15, cod_item: 9, qtd_negociada: 1, qtd_reservada: 0 }];
    const completas = completarReservas(contratos, reservas, hoje);
    expect(completas[0]).toMatchObject({ num_pedido: 14, num_pedido_vinculado: 900, qtd_negociada: 20, qtd_reservada: 5, cod_unidade: 201,
        dta_carga: '2027-05-31', txt_livre1: contrato.txt_livre1, vlr_uni_bruto: 2, des_item: 'Gaze', des_pessoa: 'Hospital A' });
    expect(completas[2]).toMatchObject({ num_pedido_vinculado: 700, des_item: 'Luva' });
    expect(completas[3]).toMatchObject({ des_pessoa: 'Hospital A', representante: 'Maria' });
    expect(completas[3].num_pedido_vinculado).toBeUndefined();
    expect(completas[3].dta_carga).toBeUndefined();
    const grupo = montarContratosDemanda(contratos, reservas, hoje).find(item => item.pedido === 14);
    expect(grupo.pedidos37).toEqual(['900', '700']);
    expect(grupo.itens[0]).toMatchObject({ reservaMensal: 20, quantidadeContratada: 30, media: 20, origem: '14' });
});

test('respeita o vínculo informado e mantém reservas no formato antigo como estão', () => {
    const contratos = [{ ...contrato, num_pedido: 900, cod_item: 1 }, { ...contrato, num_pedido: 950, cod_item: 1, des_item: 'Gaze nova' }];
    const vinculada = { ...reserva, num_pedido: 14, cod_item: 1, num_pedido_vinculado: 950, qtd_negociada: 5, qtd_reservada: 1 };
    expect(completarReservas(contratos, [vinculada], hoje)[0].des_item).toBe('Gaze nova');
    const antigas = [{ ...contrato, num_pedido: 14, cod_item: 1 }];
    expect(completarReservas(contratos, antigas, hoje)).toBe(antigas);
});

test('lista só itens vigentes com reserva abaixo do combinado e aplica os filtros', () => {
    const contratos = [{ ...contrato, num_pedido: 900, cod_item: 1 }, { ...contrato, num_pedido: 900, cod_item: 2, des_item: 'Luva' },
        { ...contrato, num_pedido: 900, cod_item: 3 }, { ...contrato, num_pedido: 500, cod_item: 4, dta_carga: '2026-10-31' }];
    const reservas = [{ ...reserva, num_pedido: 14, cod_item: 1, qtd_negociada: 20, qtd_reservada: 5, qtd_disponivel: 50 },
        { ...reserva, num_pedido: 14, cod_item: 2, qtd_negociada: 10, qtd_reservada: 0, qtd_disponivel: 3 },
        { ...reserva, num_pedido: 14, cod_item: 3, qtd_negociada: 10, qtd_reservada: 10 },
        { ...reserva, num_pedido: 16, cod_item: 4, qtd_negociada: 10, qtd_reservada: 0 }];
    const resultado = montarReservasPendentes(contratos, reservas, {}, hoje);
    expect(resultado.total).toBe(2);
    expect(resultado.unidades).toEqual(['201']);
    expect(resultado.linhas.map(linha => [linha.item, linha.falta])).toEqual([['1', 15], ['2', 10]]);
    expect(resultado.linhas[0]).toMatchObject({ pedido: '14', pedido37: '900', combinado: 20, reservado: 5, disponivel: 50, completa: true,
        nome: 'Hospital A', descricao: 'Gaze', fim: '2027-05-31', situacao: { chave: 'vigente' } });
    expect(resultado.linhas[1].completa).toBe(false);
    expect(montarReservasPendentes(contratos, reservas, { mostrar: 'zerada' }, hoje).linhas.map(linha => linha.item)).toEqual(['2']);
    expect(montarReservasPendentes(contratos, reservas, { mostrar: 'semEstoque' }, hoje).linhas.map(linha => linha.item)).toEqual(['2']);
    expect(montarReservasPendentes(contratos, reservas, { busca: 'luva' }, hoje).linhas.map(linha => linha.item)).toEqual(['2']);
    expect(montarReservasPendentes(contratos, reservas, { unidade: '203' }, hoje).total).toBe(0);
});
