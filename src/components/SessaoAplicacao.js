import { useEffect, useRef, useState } from 'react';
import { Login } from '../views/Login';
import { unimedApi } from '../config/apis';
import { CANAL_SESSAO, consultarSessao } from '../services/sessao';
import { SessaoContext } from '../config/SessaoContext';

export function SessaoAplicacao({ children, prepararAplicacao, abrirMenuPrincipal }) {
    const [estado, setEstado] = useState({ carregando: true });
    const verificarSessao = useRef(null);

    useEffect(() => {
        const canal = typeof BroadcastChannel === 'function' ? new BroadcastChannel(CANAL_SESSAO) : null;
        let codigoPessoa;
        let podeAcessarConfiguracoes = false;
        let consulta;
        let temporizador;
        let recarregando = false;
        let ultimaAtualizacao = 0;
        let validadeAte = 0;

        function recarregar() {
            if (recarregando) return;
            recarregando = true;
            window.location.reload();
        }

        function semSessao(aposLogin) {
            clearTimeout(temporizador);
            if (codigoPessoa) recarregar();
            else if (aposLogin) setEstado({ erro: 'O navegador não confirmou a sessão. Tente verificar novamente.' });
            else setEstado({});
        }

        function agendarVerificacao(expiraEm) {
            validadeAte = expiraEm;
            clearTimeout(temporizador);
            temporizador = setTimeout(verificar, Math.min(Math.max(0, expiraEm - Date.now()), 2147483647));
        }

        async function verificar(aposLogin = false) {
            if (recarregando || (consulta && aposLogin !== true)) return;
            if (aposLogin === true) canal?.postMessage('sessao-alterada');
            consulta?.abort();
            const controller = new AbortController();
            consulta = controller;
            try {
                const sessao = await consultarSessao(controller.signal);
                if (controller.signal.aborted || recarregando) return;
                if (!sessao) {
                    semSessao(aposLogin === true);
                    return;
                }
                if (codigoPessoa && codigoPessoa !== sessao.usuario.codigoPessoa) {
                    recarregar();
                    return;
                }
                const expiraEm = Date.now() + sessao.validadeMs;
                if (!codigoPessoa && prepararAplicacao) {
                    podeAcessarConfiguracoes = await prepararAplicacao() === true;
                    if (controller.signal.aborted || recarregando) return;
                }
                if (aposLogin === true && abrirMenuPrincipal) {
                    await abrirMenuPrincipal();
                    if (controller.signal.aborted || recarregando) return;
                }
                codigoPessoa = sessao.usuario.codigoPessoa;
                setEstado({ sessao: { usuario: sessao.usuario, expiraEm, podeAcessarConfiguracoes } });
                agendarVerificacao(expiraEm);
            } catch (error) {
                if (controller.signal.aborted || recarregando) return;
                if (error.response?.status === 401) {
                    semSessao(aposLogin === true);
                } else if (Date.now() >= validadeAte) {
                    clearTimeout(temporizador);
                    setEstado({ erro: 'Não foi possível confirmar a sessão. Tente verificar novamente.' });
                }
            } finally {
                if (consulta === controller) consulta = undefined;
            }
        }

        function aoVoltarParaAba() {
            if (Date.now() >= validadeAte) verificar();
        }

        function aoRestaurar(event) {
            if (event.persisted) verificar();
        }

        const interceptor = unimedApi.interceptors.response.use(response => {
            const prazo = Number(response.headers?.['x-sessao-expira-em']);
            const validadaEm = Number(response.headers?.['x-sessao-validada-em']);
            const dataServidor = Date.parse(response.headers?.date);
            if (codigoPessoa && prazo > 0 && validadaEm >= ultimaAtualizacao) {
                ultimaAtualizacao = validadaEm;
                const expiraEm = Number.isFinite(dataServidor) ? Date.now() + prazo - dataServidor : prazo;
                setEstado(atual => atual.sessao ? { sessao: { ...atual.sessao, expiraEm } } : atual);
                agendarVerificacao(expiraEm);
            }
            return response;
        }, error => {
            if (codigoPessoa && error.response?.status === 401 &&
                error.response.data?.codigo === 'SESSAO_INVALIDA') recarregar();
            return Promise.reject(error);
        });
        if (canal) canal.onmessage = event => {
            if (event.data === 'sessao-alterada') recarregar();
        };
        window.addEventListener('focus', aoVoltarParaAba);
        window.addEventListener('pageshow', aoRestaurar);
        verificarSessao.current = verificar;
        verificar();

        return () => {
            verificarSessao.current = null;
            consulta?.abort();
            clearTimeout(temporizador);
            canal?.close();
            unimedApi.interceptors.response.eject(interceptor);
            window.removeEventListener('focus', aoVoltarParaAba);
            window.removeEventListener('pageshow', aoRestaurar);
        };
    }, [prepararAplicacao, abrirMenuPrincipal]);

    if (estado.sessao) return <SessaoContext.Provider value={estado.sessao}>{children}</SessaoContext.Provider>;
    return <Login carregando={estado.carregando} erroSessao={estado.erro}
        onLoginConfirmado={() => verificarSessao.current?.(true)} onVerificarSessao={() => {
        setEstado({ carregando: true });
        verificarSessao.current?.();
    }} />;
}
