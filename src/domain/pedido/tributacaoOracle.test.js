import {
    buscarPrecoPorSobraOracle, mapearTributacaoOracle, montarPayloadTributacao, validarTributacaoErp
} from './tributacaoOracle';
import hml from './__fixtures__/tributacaoOracleHml.json';
import { calcularCobrancaFrete } from '../../utils/cobrancaFrete';

const itensPedido = hml.items.map(item => ({
    seq: item.seq, unidade: item.codUnidade, cod_item: item.codItem, selecionado: true,
    quantidade: item.quantidade, valorLista: item.precoUnitarioNegociado, vlrMedio: item.custoUnitarioMedio,
    valorFrete: 0
}));
const contexto = {
    cliente: { cod_pessoa: '1975' }, operacao: { cod_oper: '140' }, CondPgto: { cod_cond_pgto: '1' },
    itensPedido, opcaoFrete: 'CIF', cobrancaCalculada: { porItem: {} }
};
const payload = montarPayloadTributacao(contexto);

test('envia cliente, operação, condição e as duas unidades com custo unitário', () => {
    expect(payload).toEqual({
        codCliente: 1975, codOper: 140, codCondPgto: 1,
        itens: [
            { seq: 1, codItem: 11028, codUnidade: 201, quantidade: 50, selecionado: 1, precoUnitarioNegociado: 23.9,
                custoUnitarioMedio: 16.2957, freteCustoRateado: 0, freteCobradoNaNota: 0, tipoCobranca: 'CIF' },
            { seq: 2, codItem: 11028, codUnidade: 203, quantidade: 2, selecionado: 1, precoUnitarioNegociado: 100,
                custoUnitarioMedio: 75, freteCustoRateado: 0, freteCobradoNaNota: 0, tipoCobranca: 'CIF' }
        ]
    });
});

test('envia seleção explícita, preserva preço zero e deixa o Oracle obter preço ausente', () => {
    const novo = montarPayloadTributacao({
        ...contexto,
        itensPedido: [
            { ...itensPedido[0], quantidade: '2,5', selecionado: false, valorLista: '' },
            { ...itensPedido[1], valorLista: 0 }
        ]
    });
    expect(novo.itens[0]).toMatchObject({ quantidade: 2.5, selecionado: 0, precoUnitarioNegociado: null });
    expect(novo.itens[1].precoUnitarioNegociado).toBe(0);
});

test('monta um único lote com produtos diferentes e retém o novo contexto', () => {
    const terceiro = { ...itensPedido[0], cod_item: 777, seq: 3, valorLista: '1.203,4567' };
    const novo = montarPayloadTributacao({
        ...contexto, cliente: { cod_pessoa: 2503 }, operacao: { cod_oper: 150 },
        CondPgto: { cod_cond_pgto: 934 }, itensPedido: [...itensPedido, terceiro]
    });
    expect(novo).toMatchObject({ codCliente: 2503, codOper: 150, codCondPgto: 934 });
    expect(novo.itens).toHaveLength(3);
    expect(novo.itens[2]).toMatchObject({ seq: 3, codItem: 777, precoUnitarioNegociado: 1203.4567 });
});

test.each([
    ['CIF', 'PERCENTUAL', '25', 'CIF', 0],
    ['COBRAR_NF', 'PERCENTUAL', '25', 'PERCENTUAL', 20],
    ['COBRAR_NF', 'VALOR', '12,50', 'FIXO', 12.5]
])('envia frete %s com cobrança %s e a parcela correta para a linha', (opcaoFrete, tipo, valor, esperado, freteCobrado) => {
    const itens = [{ ...itensPedido[0], valorFrete: 80 }];
    const cobrancaCalculada = calcularCobrancaFrete(itens, { 201: { valor: 80 } }, opcaoFrete, { tipo, valor });
    const [linha] = montarPayloadTributacao({ ...contexto, itensPedido: itens, opcaoFrete, cobrancaCalculada }).itens;
    expect(linha).toMatchObject({ tipoCobranca: esperado, freteCustoRateado: 80, freteCobradoNaNota: freteCobrado });
    expect(linha.freteFixoRateado).toBe(esperado === 'FIXO' ? freteCobrado : undefined);
});

test('usa os valores do HML, inclusive DIFAL, redução do IVA, zeros e precisão do ICMS', () => {
    const { itens, totais } = mapearTributacaoOracle({ ...hml, items: [...hml.items].reverse() }, payload);
    expect(itens.get(1)).toMatchObject({
        totalImpostos: 194.428812728, totalIva: 45.56, totalComIva: 1240.56, sobraReal: 231.346187272,
        componentesBases: { ivaIcms: 45.56, icmsAbatidoIva: 148.87 },
        tributos: {
            icms: { valor: 148.868812728 }, fcp: { valor: 0 }, icmsDesonerado: { valor: 0 },
            cbs: { baseCalculo: 1007.95, valor: 45.16, aliquotaNominal: 11.2, aliquotaEfetiva: 4.48 },
            ibsUf: { valor: 0.4 }, ibsMun: { valor: 0 }
        }
    });
    expect(itens.get(2)).toMatchObject({ tributos: { difal: { valor: 26 } }, totalComIva: 201.84 });
    expect(totais.get(201)).toMatchObject({ totalComIva: 1240.56, totalIva: 45.56, sobraReal: 231.346187272 });
    expect(totais.get(203)).toMatchObject({ valorVendaTotal: 200, sobraPercentual: 7.9632 });
});

test('preserva os valores do cenário de referência do item 11028 na operação 150', () => {
    const entrada = { ...payload, codCliente: 2503, codOper: 150, codCondPgto: 934, itens: [
        { ...payload.itens[0], custoUnitarioMedio: 20 }
    ] };
    const item = { ...hml.items[0], custoUnitarioMedio: 20, valorCustoTotal: 1000,
        sobraBruta: 195, sobraReal: 54.5128356792, sobraPercentual: 4.56174357148117,
        totalIva: 10.16, totalComIva: 1205.16, totalImpostos: 150.6471643208, impostosSobreSobra: 140.4871643208,
        tributos: { ...hml.items[0].tributos,
            icms: { baseCalculo: 1205.16, aliquotaAplicada: 11.657138, valor: 140.4871643208 },
            pis: { baseCalculo: 1054.51, aliquotaAplicada: 0.65, valor: 6.85 },
            cofins: { baseCalculo: 1054.51, aliquotaAplicada: 3, valor: 31.64 },
            cbs: { baseCalculo: 1016.02, aliquotaEfetiva: 0.9, valor: 9.14 },
            ibsUf: { baseCalculo: 1016.02, aliquotaEfetiva: 0.1, valor: 1.02 }
        } };
    const total = { ...hml.totaisUnidade[0], totalIva: item.totalIva, totalComIva: item.totalComIva,
        sobraReal: item.sobraReal, sobraPercentual: item.sobraPercentual };
    const linha = mapearTributacaoOracle({ ...hml, items: [item], totaisUnidade: [total] }, entrada).itens.get(1);
    expect(linha).toMatchObject({
        tributos: { icms: { valor: 140.4871643208 }, pis: { valor: 6.85 }, cofins: { valor: 31.64 },
            cbs: { baseCalculo: 1016.02, valor: 9.14 }, ibsUf: { valor: 1.02 } },
        totalIva: 10.16, valorCustoTotal: 1000
    });
    expect(linha.sobraPercentual).toBeCloseTo(4.56, 2);
});

test('preserva ST, IPI, FCP e sobra negativa sem deduzir valores no mapeador', () => {
    const item = { ...hml.items[0], sobraReal: -14, sobraPercentual: -1.172, tributos: {
        ...hml.items[0].tributos,
        st: { baseCalculo: 1875, aliquotaAplicada: 17, valor: 169.881187272 },
        ipi: { baseCalculo: 1195, aliquotaAplicada: 5, valor: 59.75 },
        fcp: { baseCalculo: 1195, aliquotaAplicada: 2, valor: 23.9 }
    } };
    const resultado = mapearTributacaoOracle({ ...hml, items: [item, hml.items[1]] }, payload);
    expect(resultado.itens.get(1)).toMatchObject({
        tributos: { st: { valor: 169.881187272 }, ipi: { valor: 59.75 }, fcp: { valor: 23.9 } }, sobraReal: -14
    });
});

test('separa IVA pendente, ICMS provisório e item sem tributação de um valor zero calculado', () => {
    const item = { ...hml.items[0], semTributacao: true, statusIva: 'PENDENTE', icmsProvisorio: true,
        motivoIvaPendente: 'SEM_TRIBUTACAO', totalIva: null, totalComIva: null };
    const total = { ...hml.totaisUnidade[0], totalIva: null, totalComIva: null, statusIva: 'PENDENTE' };
    const resultado = mapearTributacaoOracle({ ...hml, items: [item, hml.items[1]], totaisUnidade: [total, hml.totaisUnidade[1]] }, payload);
    expect(resultado.itens.get(1)).toMatchObject({ totalIva: null, icmsProvisorio: true, semTributacao: true, totalComIva: null });
    expect(resultado.totais.get(201).totalIva).toBeNull();
    expect(() => validarTributacaoErp(resultado, [201])).toThrow('SEM_TRIBUTACAO');
    expect(() => validarTributacaoErp(resultado, [203])).not.toThrow();
});

test('aceita item sem preço na lista no formato devolvido pelo handler para o ORA-20007', () => {
    const entrada = payload.itens[0];
    const zerado = { baseCalculo: 0, aliquotaAplicada: 0, valor: 0 };
    const semPreco = {
        seq: entrada.seq, codItem: entrada.codItem, codUnidade: entrada.codUnidade, quantidade: entrada.quantidade,
        selecionado: true, precoUnitarioOriginal: null, precoUnitarioNegociado: null, valorVendaTotal: 0,
        custoUnitarioMedio: entrada.custoUnitarioMedio, valorCustoTotal: 0, codListaPreco: null,
        semTributacao: true, semPreco: true, statusIva: 'PENDENTE', motivoIvaPendente: 'SEM_PRECO', icmsProvisorio: true,
        tributos: Object.fromEntries(['icms', 'ipi', 'fcp', 'difal', 'st', 'pis', 'cofins', 'icmsDesonerado', 'cbs', 'ibsUf', 'ibsMun']
            .map(chave => [chave, zerado])),
        componentesBases: { venda: 0 }, freteCustoRateado: 0, freteCobradoNaNota: 0, freteConsideradoNaSobra: 0,
        tipoCobranca: 'CIF', totalIva: null, totalComIva: null, totalImpostos: 0, impostosSobreSobra: 0,
        sobraBruta: 0, sobraReal: 0, sobraPercentual: 0
    };
    const total = { ...hml.totaisUnidade[0], totalIva: null, totalComIva: null, statusIva: 'PENDENTE' };
    const resultado = mapearTributacaoOracle({ ...hml, items: [semPreco, hml.items[1]], totaisUnidade: [total, hml.totaisUnidade[1]] }, payload);
    expect(resultado.itens.get(entrada.seq)).toMatchObject({ semTributacao: true, precoUnitarioOriginal: null });
    expect(() => validarTributacaoErp(resultado, [entrada.codUnidade])).toThrow('SEM_PRECO');
});

test('aceita unidade sem seleção ausente do resumo e usa somente o fallback de percentual de frete', () => {
    const novo = { ...payload, itens: [{ ...payload.itens[0], selecionado: 0 }, payload.itens[1]] };
    const total = { ...hml.totaisUnidade[1], freteCustoRateado: 40, fretePercentual: null };
    const resultado = mapearTributacaoOracle({ ...hml, items: [{ ...hml.items[0], selecionado: false }, hml.items[1]],
        totaisUnidade: [total] }, novo);
    expect(resultado.totais.has(201)).toBe(false);
    expect(resultado.totais.get(203).fretePercentual).toBe(20);
    expect(mapearTributacaoOracle({ ...hml, totaisUnidade: [hml.totaisUnidade[0], { ...total, fretePercentual: 0 }] }, payload)
        .totais.get(203).fretePercentual).toBe(0);
});

test('rejeita erro de negócio, resposta parcial e resultados com associação de linha incorreta', () => {
    expect(() => mapearTributacaoOracle({ status: 'ERRO', erro: 'Seq duplicado.' }, payload)).toThrow('Seq duplicado.');
    expect(() => mapearTributacaoOracle({ ...hml, items: [hml.items[0]] }, payload)).toThrow('incompleto');
    expect(() => mapearTributacaoOracle({ ...hml, items: [{ ...hml.items[0], codUnidade: 203 }, hml.items[1]] }, payload))
        .toThrow('incompatível');
});

test('estima o preço pelos valores atuais e confirma a sobra em uma consulta quando o tributo é proporcional', async () => {
    const ponto = preco => ({
        ...hml.items[0], precoUnitarioNegociado: preco, valorVendaTotal: preco * 10,
        impostosSobreSobra: preco, sobraReal: preco * 9 - 600, sobraPercentual: (preco * 9 - 600) / (preco * 10) * 100
    });
    const simular = jest.fn(async preco => ponto(preco));
    await expect(buscarPrecoPorSobraOracle({ inicial: ponto(95), sobraDesejada: 30, simular })).resolves.toBe(100);
    expect(simular).toHaveBeenCalledTimes(1);
    expect(simular).toHaveBeenLastCalledWith(100);
    await expect(buscarPrecoPorSobraOracle({ inicial: ponto(100), sobraDesejada: 15, minimoPromocional: 95, simular }))
        .rejects.toThrow('preço mínimo promocional');
});
