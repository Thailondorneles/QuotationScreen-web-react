import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route, Outlet, useLocation } from 'react-router-dom';
import { Header } from './Header';
import { MenuPrincipal } from '../views/MenuPrincipal';
import { Configuracoes } from '../views/Configuracoes';
import { SessaoContext } from '../config/SessaoContext';

jest.mock('../services/parametros', () => ({
    getConfiguracoes: async () => ({ data: { items: [
        { seq_conf: 50, des_conf: 'SESSAO_INATIVIDADE_MINUTOS', parametro: '30' },
        { seq_conf: 51, des_conf: 'SESSAO_LIMITE_ABSOLUTO_MINUTOS', parametro: '480' },
        { seq_conf: 100, des_conf: 'PERFIS_ACESSO_CONFIGURACOES', parametro: '545' }
    ] } })
}));

jest.mock('react-router-dom', () => {
    global.TextEncoder = require('util').TextEncoder;
    global.TextDecoder = require('util').TextDecoder;
    return require('../../node_modules/react-router/dist/development/index.js');
}, { virtual: true });

function LocalAtual() {
    const { pathname, search } = useLocation();
    return <output>{pathname}{search}</output>;
}

test.each(['logo', 'menu lateral'])('volta de Pedidos ao menu principal pelo %s preservando os parâmetros', async (origem) => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
        await act(async () => root.render(<MemoryRouter initialEntries={['/pedidos?usuario=1']}>
            <LocalAtual /><Routes><Route path="/" element={<><Header /><Outlet /></>}>
                <Route index element={<MenuPrincipal />} />
                <Route path="pedidos" element={<h1>Listagem de pedidos</h1>} />
            </Route></Routes>
        </MemoryRouter>));
        if (origem === 'menu lateral') {
            await act(async () => container.querySelector('[aria-label="Abrir menu"]').click());
        }
        const link = origem === 'logo' ? '[aria-label="Voltar ao menu principal"]' : 'nav a';
        await act(async () => container.querySelector(link).click());
        expect(container.querySelector('output').textContent).toBe('/?usuario=1');
        expect(container.querySelector('h1').textContent).toBe('Bem-vindo!');
        expect(container.querySelector('[role="dialog"]')).toBeNull();
    } finally {
        await act(async () => root.unmount());
        container.remove();
        delete global.IS_REACT_ACT_ENVIRONMENT;
    }
});

test.each([false, true])('menu e rota de configurações seguem a permissão do backend (%s)', async podeAcessarConfiguracoes => {
    global.IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement('div');
    const root = createRoot(container);
    const sessao = { podeAcessarConfiguracoes, usuario: { codigoPessoa: 123, codigoPerfil: 545 }, expiraEm: Date.now() + 60000 };
    try {
        await act(async () => root.render(<MemoryRouter initialEntries={['/conf']}>
            <SessaoContext.Provider value={sessao}><Header /><Configuracoes /></SessaoContext.Provider>
        </MemoryRouter>));
        await act(async () => container.querySelector('[aria-label="Abrir menu"]').click());
        expect(Boolean(container.querySelector('a[href="/conf"]'))).toBe(podeAcessarConfiguracoes);
        expect(Boolean(container.querySelector('.configuracoes-tabela'))).toBe(podeAcessarConfiguracoes);
        expect(container.querySelectorAll('input.configuracoes-valor:not(:disabled)')).toHaveLength(podeAcessarConfiguracoes ? 3 : 0);
        if (!podeAcessarConfiguracoes) expect(container.querySelector('[role="alert"]').textContent).toContain('Seu perfil não tem acesso');
    } finally {
        await act(async () => root.unmount());
        delete global.IS_REACT_ACT_ENVIRONMENT;
    }
});
