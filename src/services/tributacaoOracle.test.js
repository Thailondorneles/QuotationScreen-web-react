import { unimedApi } from '../config/apis';
import dadosOracle from '../domain/pedido/__fixtures__/tributacaoOracleHml.json';
import { consultarPrecosCatalogoOracle } from './tributacaoOracle';

jest.mock('../config/apis', () => ({ unimedApi: { post: jest.fn() } }));

test('consulta o preço das duas unidades de 25 produtos em uma chamada', async () => {
    unimedApi.post.mockImplementation(async (_rota, payload) => ({
        data: {
            status: 'OK',
            items: payload.itens.map(linha => ({
                ...dadosOracle.items[0],
                ...linha,
                selecionado: false,
                precoUnitarioOriginal: linha.codUnidade === 201 ? 31.29 : 38.5,
                totalIva: null,
                totalComIva: null,
                statusIva: 'PENDENTE',
                icmsProvisorio: true
            })),
            totaisUnidade: []
        }
    }));
    const codigos = Array.from({ length: 25 }, (_, indice) => 100 + indice);
    const controller = new AbortController();
    const precos = await consultarPrecosCatalogoOracle({
        codCliente: 1, codOper: 2, codCondPgto: 3, codigos: [...codigos, '100']
    }, controller.signal);

    expect(unimedApi.post).toHaveBeenCalledTimes(1);
    const [rota, payload, config] = unimedApi.post.mock.calls[0];
    expect(rota).toBe('calcularTributacao');
    expect(payload.itens).toHaveLength(50);
    expect(payload.itens[0]).toMatchObject({ codItem: 100, codUnidade: 201, quantidade: 0, selecionado: 0, precoUnitarioNegociado: null });
    expect(config.signal).toBe(controller.signal);
    expect(precos[100]).toEqual({ lista201: 31.29, lista203: 38.5 });
    expect(precos[124]).toEqual({ lista201: 31.29, lista203: 38.5 });
});
