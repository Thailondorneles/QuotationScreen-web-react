import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { consultarTributacaoOracle } from '../../services/tributacaoOracle';
import { mapearTributacaoOracle } from '../../domain/pedido/tributacaoOracle';
import hml from '../../domain/pedido/__fixtures__/tributacaoOracleHml.json';
import { useTributacaoOracle } from './useTributacaoOracle';

jest.mock('../../services/tributacaoOracle');

function resposta(entrada) {
    const item = { ...hml.items[0], quantidade: entrada.itens[0].quantidade,
        precoUnitarioNegociado: entrada.itens[0].precoUnitarioNegociado };
    return mapearTributacaoOracle({ ...hml, items: [item], totaisUnidade: [hml.totaisUnidade[0]] }, entrada);
}

function montar(quantidade = 50, preco = 23.9) {
    return {
        codCliente: 1975, codOper: 140, codCondPgto: 1,
        itens: [{ seq: 1, quantidade, codItem: 11028, codUnidade: 201, selecionado: 1, precoUnitarioNegociado: preco }]
    };
}

const carregarLista = async () => null;
let root;
let estado;

function Componente({ payload, idRota, carregandoDados }) {
    estado = useTributacaoOracle({ payload, idRota, carregandoDados, carregarLista });
    return null;
}

beforeEach(() => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    jest.useFakeTimers();
    consultarTributacaoOracle.mockReset();
    root = createRoot(document.createElement('div'));
});

afterEach(() => {
    act(() => root.unmount());
    jest.useRealTimers();
    delete global.IS_REACT_ACT_ENVIRONMENT;
});

async function esperar(ms = 400) {
    await act(async () => { jest.advanceTimersByTime(ms); });
}

test('atrasa as edições de quantidade e preço e descarta uma requisição antiga que responde depois', async () => {
    const pendentes = [];
    consultarTributacaoOracle.mockImplementation((entrada, sinal) => new Promise(resolve => pendentes.push({ entrada, sinal, resolve })));
    act(() => root.render(<Componente payload={montar()} />));
    await esperar(150);
    act(() => root.render(<Componente payload={montar(10)} />));
    await esperar(150);
    act(() => root.render(<Componente payload={montar(10, 24)} />));
    expect(consultarTributacaoOracle).not.toHaveBeenCalled();

    await esperar();
    expect(pendentes[0].entrada.itens[0]).toMatchObject({ quantidade: 10, precoUnitarioNegociado: 24 });
    act(() => root.render(<Componente payload={montar(20, 25)} />));
    expect(pendentes[0].sinal.aborted).toBe(true);
    expect(estado.status).toBe('calculando');
    expect(() => estado.exigirAtual([201])).toThrow('Aguarde');
    await esperar();

    await act(async () => { pendentes[1].resolve(resposta(pendentes[1].entrada)); });
    expect(estado.resultado.itens.get(1)).toMatchObject({ quantidade: 20, precoUnitarioNegociado: 25 });
    await act(async () => { pendentes[0].resolve(resposta(pendentes[0].entrada)); });
    expect(estado.resultado.itens.get(1).quantidade).toBe(20);
    expect(consultarTributacaoOracle).toHaveBeenCalledTimes(2);
});

test('espera a recuperação da cotação, reaproveita o preço salvo e exige nova validação após mudanças', async () => {
    consultarTributacaoOracle.mockImplementation(async entrada => resposta(entrada));
    const salvo = montar(50, 23.9);
    act(() => root.render(<Componente payload={salvo} idRota="901" carregandoDados />));
    await esperar(1600);
    expect(consultarTributacaoOracle).not.toHaveBeenCalled();
    act(() => root.render(<Componente payload={salvo} idRota="901" carregandoDados={false} />));
    await esperar();
    const chave = estado.exigirAtual([201]);
    expect(consultarTributacaoOracle.mock.calls[0][0].itens[0].precoUnitarioNegociado).toBe(23.9);
    act(() => root.render(<Componente payload={montar(50, 28)} idRota="901" />));
    await esperar();
    expect(() => estado.exigirAtual([201], chave)).toThrow('cotação mudou');
});

test('expõe falha até o usuário repetir e guarda o resultado atualizado para o ERP', async () => {
    consultarTributacaoOracle.mockRejectedValueOnce(new Error('ORDS indisponível'))
        .mockImplementationOnce(async entrada => resposta(entrada));
    act(() => root.render(<Componente payload={montar()} />));
    await esperar();
    expect(estado).toMatchObject({ status: 'erro', erro: 'ORDS indisponível', resultado: undefined });
    expect(() => estado.exigirAtual([201])).toThrow('falhou');
    act(() => estado.recalcular());
    await esperar();
    expect(estado.status).toBe('calculado');
    expect(() => estado.exigirAtual([201])).not.toThrow();
});

test('mostra a simulação em andamento desde o primeiro POST e libera a confirmação ao receber o preço', async () => {
    const montarPonto = (payload) => {
        const retorno = resposta(payload);
        const linha = retorno.itens.get(1);
        const preco = linha.precoUnitarioNegociado;
        linha.valorVendaTotal = preco * 10;
        linha.impostosSobreSobra = preco;
        linha.sobraReal = preco * 9 - 600;
        linha.sobraPercentual = linha.sobraReal / linha.valorVendaTotal * 100;
        return retorno;
    };
    let concluir;
    consultarTributacaoOracle.mockImplementationOnce(async entrada => montarPonto(entrada))
        .mockImplementationOnce(entrada => new Promise(resolve => { concluir = () => resolve(montarPonto(entrada)); }));
    act(() => root.render(<Componente payload={montar(10, 95)} />));
    await esperar();

    let simulacao;
    act(() => { simulacao = estado.simularPrecoPorSobra({ seq: 1 }, 30); });
    expect(estado.seqEmSimulacao).toBe(1);
    expect(() => estado.exigirAtual([201])).toThrow('confirmar o preço');
    await act(async () => {
        concluir();
        await expect(simulacao).resolves.toBe(100);
    });
    expect(estado.seqEmSimulacao).toBeNull();
    expect(consultarTributacaoOracle).toHaveBeenCalledTimes(2);
});

test('envia a alteração de preço confirmada ao sair do campo sem aguardar o debounce', async () => {
    consultarTributacaoOracle.mockImplementation(async entrada => resposta(entrada));
    act(() => root.render(<Componente payload={montar()} />));
    await esperar();

    act(() => {
        estado.priorizarConsulta();
        root.render(<Componente payload={montar(50, 24)} />);
    });
    expect(estado.status).toBe('calculando');
    await esperar(0);
    expect(consultarTributacaoOracle).toHaveBeenCalledTimes(2);
    expect(estado.resultado.itens.get(1).precoUnitarioNegociado).toBe(24);
});

test('reaproveita a sobra já confirmada quando o percentual digitado coincide com o exibido', async () => {
    consultarTributacaoOracle.mockImplementation(async entrada => resposta(entrada));
    act(() => root.render(<Componente payload={montar()} />));
    await esperar();

    await act(async () => {
        await expect(estado.simularPrecoPorSobra({ seq: 1 }, 19.36)).resolves.toBeNull();
    });
    expect(consultarTributacaoOracle).toHaveBeenCalledTimes(1);
});

test('durante o recálculo expõe os valores anteriores só das linhas sem alteração e nunca para validar', async () => {
    consultarTributacaoOracle.mockImplementation(async entrada => resposta(entrada));
    const inicial = montar(50, 23.9);
    act(() => root.render(<Componente payload={inicial} />));
    await esperar();
    expect(estado.status).toBe('calculado');
    expect(estado.valoresAnteriores(inicial.itens[0])).toBeUndefined();

    consultarTributacaoOracle.mockImplementation(() => new Promise(() => {}));
    const alterado = { ...montar(50, 23.9), codCliente: 1975 };
    alterado.itens = [...inicial.itens, { ...inicial.itens[0], seq: 2, precoUnitarioNegociado: 30 }];
    act(() => root.render(<Componente payload={alterado} />));
    expect(estado.status).toBe('calculando');
    expect(estado.valoresAnteriores(alterado.itens[0])).toMatchObject({ seq: 1, precoUnitarioNegociado: 23.9 });
    expect(estado.valoresAnteriores(alterado.itens[1])).toBeUndefined();
    expect(estado.valoresAnteriores({ ...alterado.itens[0], quantidade: 10 })).toBeUndefined();
    expect(estado.resultado).toBeUndefined();
    expect(() => estado.exigirAtual([201])).toThrow('Aguarde');

    act(() => root.render(<Componente payload={{ ...alterado, codCliente: 2000 }} />));
    expect(estado.valoresAnteriores(alterado.itens[0])).toBeUndefined();
});
