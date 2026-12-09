function preparar(get) {
    jest.resetModules();
    jest.doMock('../config/apis', () => ({ unimedApi: { get } }));
    const servico = require('./parametros');
    const { parametros } = require('../config/parametrosAplicacao');
    return { ...servico, parametros };
}

afterEach(() => {
    document.documentElement.removeAttribute('style');
});

test('carrega os parâmetros para usuários sem permissão de configurações', async () => {
    const get = jest.fn().mockResolvedValue({
        data: { items: [{ des_conf: 'EMPRESA_NOME', parametro: 'Empresa de teste' }], podeAcessarConfiguracoes: false }
    });
    const { parametros, carregarParametrosAplicacao } = preparar(get);

    await expect(carregarParametrosAplicacao()).resolves.toBe(false);
    expect(parametros.EMPRESA_NOME).toBe('Empresa de teste');
    expect(get).toHaveBeenCalledWith('parsConf', expect.any(Object));
});

test('preserva a permissão de configurações retornada pelo perfil', async () => {
    const get = jest.fn().mockResolvedValue({
        data: { items: [], podeAcessarConfiguracoes: true }
    });
    const { carregarParametrosAplicacao } = preparar(get);

    await expect(carregarParametrosAplicacao()).resolves.toBe(true);
});

test('mantém o tema quando a consulta de parâmetros falha', async () => {
    const get = jest.fn().mockResolvedValueOnce({ data: { cor: '#123ABC' } })
        .mockRejectedValueOnce(new Error('Falha ao consultar o ORDS'));
    const { parametros, carregarParametrosAplicacao, carregarTemaAmbiente } = preparar(get);

    await carregarTemaAmbiente();
    await expect(carregarParametrosAplicacao()).resolves.toBe(false);
    expect(parametros.AMBIENTE_COR_PRINCIPAL).toBe('#123ABC');
});
