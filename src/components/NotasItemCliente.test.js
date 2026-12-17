import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { NotasItemCliente } from './NotasItemCliente';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function renderizar(props) {
    const container = document.createElement('div');
    const root = createRoot(container);
    act(() => root.render(<NotasItemCliente {...props} />));
    const texto = container.textContent;
    act(() => root.unmount());
    return texto;
}

describe('NotasItemCliente', () => {
    test('mostra traço sem cliente e sem consulta, sem quebrar a tela', () => {
        expect(renderizar({ consulta: null, codCliente: undefined, codItem: 10 })).toContain('NF emitidas:-');
    });

    test('mostra as notas do item quando a consulta do cliente está pronta', () => {
        const consulta = { codigo: 5, status: 'pronto', items: { 10: { qtd_notas_venda: 3, qtd_notas_devolucao: 1 } } };
        const texto = renderizar({ consulta, codCliente: 5, codItem: 10 });
        expect(texto).toContain('NF emitidas:3');
        expect(texto).toContain('NFD emitidas:1');
    });

    test('indica carregamento enquanto a consulta do cliente não termina', () => {
        expect(renderizar({ consulta: null, codCliente: 5, codItem: 10 })).toContain('Carregando...');
    });
});
