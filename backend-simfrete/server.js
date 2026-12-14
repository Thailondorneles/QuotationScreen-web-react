const express = require('express');
const axios = require('axios');
const dotenv = require('dotenv');
const path = require('node:path');
const http = require('http');
const https = require('https');
const { registrarIntegracaoLog } = require('./services/integracaoLog');
const { criarAcessoPedidos, registrarRotasPedidos, ErroPedidos } = require('./services/pedidos');
const { criarSessao } = require('./services/sessao');
const { criarPrazosSessao } = require('./services/prazosSessao');
const { criarConsultaCarteira } = require('./services/carteira');
const { criarAcessoConfiguracoes, interpretarPerfis, parametrosDeAplicacao, ID_PERFIS_CONFIGURACOES } =
  require('./services/acessoConfiguracoes');
const { criarHandlerTributacaoOracle } = require('./services/tributacaoOracle');
const { criarPreparacaoPedidoErp, ErroPedidoErp } = require('./services/pedidoErp');

dotenv.config({ path: path.join(__dirname, '.env'), quiet: true });

process.on('unhandledRejection', (reason) => {

});

process.on('uncaughtException', (err) => {
  console.error('[backend] Falha fatal:', err.code || err.message);
  process.exit(1);
});

const app = express();
const port = process.env.PORT || 3001;
const host = process.env.HOST || '0.0.0.0';
const simFreteUrl = 'https://centralunimed.simfrete.com/CotacaoService/consultar';
const unimedApiBaseUrl = process.env.UNIMED_API_BASE_URL?.trim();
const erpPedidosUrl = process.env.ERP_PEDIDOS_URL?.trim();

if (!process.env.SIMFRETE_USER || !process.env.SIMFRETE_PASS) {
  throw new Error('SIMFRETE_USER e SIMFRETE_PASS devem estar configurados.');
}

if (!unimedApiBaseUrl) {
  throw new Error('UNIMED_API_BASE_URL deve estar configurada.');
}

if (!erpPedidosUrl || !process.env.ERP_NL_TOKEN || !process.env.ERP_NL_APLICACAO) {
  throw new Error('ERP_PEDIDOS_URL, ERP_NL_TOKEN e ERP_NL_APLICACAO devem estar configurados.');
}

const unimedApi = axios.create({
  baseURL: unimedApiBaseUrl,
  timeout: 20000,
  headers: {
    'Content-Type': 'application/json'
  }
});

const consultarUnimed = criarConsultaCarteira(unimedApi);
const acessoPedidos = criarAcessoPedidos(unimedApi);
const integracoesEmAndamento = new Set();
const erpHttpAgent = new http.Agent({ keepAlive: true });
const erpHttpsAgent = new https.Agent({ keepAlive: true });

const erpApi = axios.create({
  timeout: 30000,
  httpAgent: erpHttpAgent,
  httpsAgent: erpHttpsAgent,
  headers: {
    'Content-Type': 'application/json',
    'x-nl-token': process.env.ERP_NL_TOKEN,
    'x-nl-aplicacao': process.env.ERP_NL_APLICACAO
  }
});

async function consultarPerfil(codigoPessoa) {
  const { data } = await unimedApi.get('usuario', { params: { usuario: codigoPessoa }, timeout: 3000 });
  const items = Array.isArray(data?.items) ? data.items : [data];
  return items.find(item => String(item?.cod_pessoa) === String(codigoPessoa));
}

const prazosSessao = criarPrazosSessao(unimedApi);
const acessoConfiguracoes = criarAcessoConfiguracoes(unimedApi, consultarPerfil);
const { prepararPedidoErp } = criarPreparacaoPedidoErp({
  api: unimedApi, listarParametros: acessoConfiguracoes.listarParametros
});
const sessao = criarSessao({
  consultarPerfil,
  carregarPrazos: prazosSessao.carregar,
  baseURL: process.env.AUTH_ORDS_BASE_URL?.trim() || unimedApiBaseUrl,
  appOrigin: process.env.AUTH_APP_ORIGIN?.trim() || 'http://localhost:3000',
  authorization: process.env.AUTH_ORDS_AUTHORIZATION,
});

app.use(express.json({ limit: '1mb' }));

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/unimed/ambiente', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const { data } = await unimedApi.get('parsConf', { timeout: 2500 });
    const cor = data.items?.find(item => item.des_conf === 'AMBIENTE_COR_PRINCIPAL')?.parametro;
    return res.json({ cor: /^#[0-9a-f]{6}$/i.test(cor) ? cor : null });
  } catch {
    return res.status(503).json({ erro: 'Tema do ambiente indisponível.' });
  }
});

app.use('/api/auth', sessao.router);
app.use('/api', sessao.exigirSessao);

app.get('/api/unimed/parsConf', async (_req, res) => {
  try {
    const acesso = await acessoConfiguracoes.consultar(res.locals.usuario.codigoPessoa);
    return res.json({
      items: parametrosDeAplicacao(acesso.items),
      podeAcessarConfiguracoes: acesso.permitido
    });
  } catch {
    return res.status(502).json({ erro: 'Não foi possível carregar os parâmetros da aplicação.' });
  }
});

app.get('/api/unimed/configuracoes', async (_req, res) => {
  try {
    const acesso = await acessoConfiguracoes.consultar(res.locals.usuario.codigoPessoa);
    if (!acesso.permitido) return res.sendStatus(403);
    return res.json({ items: acesso.items });
  } catch {
    return res.status(502).json({ erro: 'Não foi possível carregar as configurações.' });
  }
});

app.all('/api/unimed/atividades', async (req, res) => {
  const { method, body } = req;
  if (!['GET', 'POST', 'PUT', 'DELETE'].includes(method)) return res.sendStatus(405);
  const cliente = req.query.cod_cliente;
  const listarCarteira = method === 'GET' && cliente === undefined;
  const representante = res.locals.usuario.codigoPessoa;
  const id = method === 'PUT' ? body?.seq_atividade : req.query.seq_atividade;
  const alterarAndamento = method === 'PUT' && (body?.sta_andamento !== undefined || body?.sta_andamento_anterior !== undefined);
  const offset = req.query.offset;
  const inteiroPositivo = valor => ['number', 'string'].includes(typeof valor) &&
    /^[1-9]\d*$/.test(String(valor)) && Number.isSafeInteger(Number(valor));
  if ((!listarCarteira && !inteiroPositivo(cliente)) || (['PUT', 'DELETE'].includes(method) && !inteiroPositivo(id)) ||
      (method === 'GET' && ((id !== undefined && !inteiroPositivo(id)) ||
        (offset !== undefined && offset !== '0' && !inteiroPositivo(offset))))) {
    return res.status(400).json({ erro: 'Informe um cliente e, quando aplicável, uma atividade válida.' });
  }
  if (alterarAndamento) {
    const andamentos = ['EM_ANDAMENTO', 'APRESENTADO', 'FECHADO', 'PERDIDO'];
    if (!andamentos.includes(body.sta_andamento_anterior) || !andamentos.includes(body.sta_andamento)) {
      return res.status(400).json({ erro: 'Informe situações válidas para a atividade.' });
    }
  }

  let etapaExclusao = 'validar_carteira';
  try {
    if (!listarCarteira && !await consultarUnimed.pertenceACarteira(cliente, representante)) {
      if (method === 'DELETE') return res.status(404).json({ erro: 'Cliente fora da carteira da sessão.' });
      return res.sendStatus(404);
    }
    const escopo = { cod_cliente: listarCarteira ? undefined : Number(cliente), cod_rep_externo: representante };
    const url = 'atividades';
    const params = method === 'GET' ? { ...escopo } : undefined;
    let data;
    if (method === 'GET') {
      params.offset = offset;
      params.limit = req.query.limit;
    }
    if (method === 'GET' && id !== undefined) params.seq_atividade = id;
    if (method === 'DELETE') {
      etapaExclusao = 'localizar_atividade';
      let offsetAtividades = 0;
      while (true) {
        // O filtro por seq_atividade reduz a busca a uma página quando o ORDS o aplica;
        // a conferência abaixo e a paginação continuam valendo se ele for ignorado.
        const { data: pagina } = await unimedApi.get(url, {
          params: { ...escopo, seq_atividade: id, offset: offsetAtividades || undefined }
        });
        if (!Array.isArray(pagina?.items)) throw new Error('Resposta inválida na consulta de atividades.');
        if (pagina.items.some(item => String(item?.seq_atividade) === id &&
            String(item.cod_cliente) === cliente && String(item.cod_rep_externo) === String(representante))) break;
        if (pagina.hasMore !== true) {
          return res.status(404).json({ erro: `Atividade ${id} não localizada para o cliente e representante da sessão.` });
        }
        if (!pagina.items.length) throw new Error('Paginação inválida na consulta de atividades.');
        offsetAtividades += pagina.items.length;
      }

      etapaExclusao = 'delete_ords';
      const resposta = await unimedApi.delete(url, {
        params: { seq_atividade: id },
        headers: { 'Content-Type': null }
      });
      return res.status(resposta.status).end();
    }
    if (alterarAndamento) {
      data = { ...escopo, seq_atividade: Number(id), sta_andamento_anterior: body.sta_andamento_anterior,
        sta_andamento: body.sta_andamento };
    } else if (method === 'POST' || method === 'PUT') {
      const { dta_atividade, cod_unidade, txt_anotacao, marcas_json, duracao_minutos } = body || {};
      data = { ...escopo, dta_atividade, cod_unidade, txt_anotacao, marcas_json, duracao_minutos };
      if (method === 'POST') {
        data.tip_atividade = body?.tip_atividade;
        data.sta_andamento = body?.sta_andamento;
      } else {
        data.seq_atividade = Number(id);
      }
    }
    const [resposta, clientes] = await Promise.all([
      unimedApi.request({ url, method, params, data }),
      listarCarteira ? consultarUnimed.listarCodigosCarteira(representante) : null
    ]);
    if (method === 'GET') {
      const pagina = resposta.data;
      if (pagina == null || (typeof pagina === 'string' && !pagina.trim())) {
        return res.json({ items: [], hasMore: false });
      }
      if (!Array.isArray(pagina.items) || (pagina.hasMore === true && !pagina.items.length)) {
        throw new Error('Resposta inválida na consulta de atividades.');
      }
      const items = pagina.items.filter(item =>
        String(item?.cod_rep_externo) === String(representante) &&
        (cliente === undefined || String(item.cod_cliente) === cliente));
      if (!listarCarteira && items.length !== pagina.items.length) {
        throw new Error('Resposta de atividades fora do escopo autorizado.');
      }
      return res.json({
        ...(listarCarteira ? {} : pagina),
        items: clientes ? items.filter(item => clientes.has(String(item.cod_cliente))) : items,
        hasMore: pagina.hasMore === true,
        proximoOffset: Number(offset || 0) + pagina.items.length
      });
    }
    return res.status(resposta.status).json(resposta.data);
  } catch (erro) {
    const status = erro.response?.status;
    const respostaOrds = erro.response?.data;
    const codigo = typeof respostaOrds?.codigo === 'string' && /^[A-Z_]+$/.test(respostaOrds.codigo)
      ? respostaOrds.codigo : undefined;
    const oracle = typeof respostaOrds === 'string'
      ? respostaOrds.match(/\b(?:ORA|PLS)-\d{5}\b/)?.[0]
      : Number.isInteger(respostaOrds?.oracle) ? respostaOrds.oracle : undefined;
    console.warn('[atividades]', { method, statusOrds: status, codigo, oracle });
    if (method === 'DELETE') {
      console.warn('[atividades:delete]', { seqAtividade: id, etapa: etapaExclusao, statusOrds: status, oracle });
      const mensagens = {
        validar_carteira: 'Não foi possível validar a carteira antes da exclusão.',
        localizar_atividade: `Não foi possível consultar a atividade ${id} antes da exclusão.`,
        delete_ords: `O ORDS não confirmou a exclusão da atividade ${id}${status ? ` (HTTP ${status})` : ''}.`
      };
      return res.status([400, 404, 409, 422].includes(status) ? status : 502)
        .json({ erro: mensagens[etapaExclusao] });
    }
    return res.status([400, 404, 409, 422].includes(status) ? status : 502)
      .json({ erro: 'Não foi possível concluir a operação de atividades no ORDS.', codigo });
  }
});

app.get(/^\/api\/unimed\/carteira\/(.+)$/, async (req, res) => {
  try {
    const resposta = await consultarUnimed(req.params[0], req.query, res.locals.usuario.codigoPessoa, true);
    if (!resposta) return res.sendStatus(404);
    return res.status(resposta.status).json(resposta.data);
  } catch (erro) {
    if (erro.response?.status === 404) return res.sendStatus(404);
    return res.status(502).json({ erro: 'Não foi possível consultar a carteira.' });
  }
});

app.post('/api/unimed/calcularTributacao', criarHandlerTributacaoOracle(unimedApi));
registrarRotasPedidos(app, acessoPedidos, {
  estaIntegrando: id => integracoesEmAndamento.has(`${id}:201`) || integracoesEmAndamento.has(`${id}:203`)
});

app.use('/api/unimed', async (req, res) => {
  const encodedPath = req.originalUrl
    .slice(req.baseUrl.length)
    .split('?')[0];
  const targetPath = encodedPath.replace(/^\/+/, '');
  if (/^(?:atividades|propostasAguardandoCliente|impostos)(?:\/|$)/i.test(targetPath)) return res.sendStatus(404);
  if (/^EsPePedidos(?:\/|$)/i.test(targetPath) &&
      !(req.method === 'POST' && targetPath === 'EsPePedidos/integracao')) return res.sendStatus(404);
  if (['GET', 'HEAD'].includes(req.method) && /^EsPe(?:Itens|Observacoes|Enderecos)(?:\/|$)/i.test(targetPath)) return res.sendStatus(404);
  // Mantém o proxy no módulo Unimed e reserva a autenticação às rotas internas.
  if (targetPath && (!/^(?!auth(?:\/|$))[a-z][a-z0-9]*(?:\/|$)/i.test(targetPath) ||
      /(?:^|\/)\.{1,2}(?:\/|$)|\\|%(?:2f|5c|2e|25)/i.test(targetPath))) {
    return res.sendStatus(404);
  }
  const atualizarParametro = req.method === 'PUT' && /^parsConf\/\d+$/.test(targetPath);
  if (!atualizarParametro && /^(?:parsConf|configuracoes)(?:\/|$)/i.test(targetPath)) return res.sendStatus(404);
  const salvarPedido = req.method === 'POST' && ['EsPePedidosIns', 'EsPeItens', 'EsPeObservacoes', 'EsPeEnderecos', 'EsPePedidos/integracao'].includes(targetPath);
  if (salvarPedido && targetPath === 'EsPePedidosIns' &&
      (req.body?.versaoOrigem !== undefined || req.body?.versaoEsperada !== undefined)) {
    return res.status(400).json({ erro: 'Use a gravação de nova versão no cadastro da cotação.' });
  }
  if (req.method !== 'GET' && !atualizarParametro && !salvarPedido) {
    return res.status(405).json({ erro: 'Metodo nao permitido' });
  }
  if (atualizarParametro && typeof req.body?.parametro !== 'string') {
    return res.status(400).json({ erro: 'Informe o valor do parametro como texto.' });
  }

  if (!targetPath) {
    return res.status(400).json({ erro: 'Recurso nao informado' });
  }

  try {
    if (atualizarParametro) {
      const id = Number(targetPath.split('/')[1]);
      if (!Number.isSafeInteger(id) || id <= 0) return res.sendStatus(400);
      const acesso = await acessoConfiguracoes.consultar(res.locals.usuario.codigoPessoa);
      if (!acesso.permitido) return res.sendStatus(403);
      let parametro = req.body.parametro;
      if (id === ID_PERFIS_CONFIGURACOES) {
        const perfis = interpretarPerfis(parametro);
        if (!perfis) return res.status(400).json({ erro: 'Informe códigos de perfil separados por vírgula.' });
        parametro = [...perfis].join(',');
      }
      const resposta = [50, 51].includes(id)
        ? await prazosSessao.atualizar(id, parametro)
        : await unimedApi.put(`parsConf/${id}`, { parametro });
      if (!resposta) return res.status(400).json({ erro: 'Informe minutos inteiros e um limite absoluto maior ou igual à inatividade.' });
      return res.status(resposta.status).json(resposta.data);
    }
    const response = salvarPedido ? await acessoPedidos.gravarPedido(req.body?.numSeqPedido, () => unimedApi.post(targetPath, req.body))
      : /^\/?(?:demandaContratos|notasSaida)\/*$/i.test(targetPath)
        ? await consultarUnimed(targetPath, req.query, res.locals.usuario.codigoPessoa)
        : await unimedApi.get(targetPath, { params: req.query });

    if (!response) return res.sendStatus(404);
    return res.status(response.status).json(response.data);
  } catch (err) {

    return res.status(err?.status || err?.response?.status || 500).json({
      erro: err instanceof ErroPedidos ? err.message : 'Erro ao acessar servico unimed',
      origem: 'ORDS',
      recurso: targetPath,
      metodo: req.method
    });
  }
});

app.post('/api/cotacao', async (req, res) => {
  try {
    const payload = {
      ...req.body,
      tipoOperacao: 0,
      wsEmp: 'central unimed',
      wsUsr: process.env.SIMFRETE_USER,
      wsPwd: process.env.SIMFRETE_PASS
    };

    const response = await axios.post(
      simFreteUrl,
      payload,
      { timeout: 20000 }
    );
    res.json(response.data);
  } catch (err) {

    res.status(500).json({
      erro: 'Erro ao cotar frete'
    });
  }
});

app.post('/api/pedidos/enviar-erp', async (req, res) => {
  let etapa = 'inicio';
  let payloadErp;
  // Identifica no NL e no log quem está na sessão, nunca o valor vindo do navegador.
  const usuario = String(res.locals.usuario.codigoPessoa);
  const numSeqPedido = Number(req.body.numSeqPedido);
  if (!Number.isSafeInteger(numSeqPedido) || numSeqPedido <= 0) {
    return res.status(400).json({ erro: 'Salve a cotacao e informe numSeqPedido antes de integrar.' });
  }
  if (acessoPedidos.estaGravando(numSeqPedido)) return res.status(409).json({ erro: 'Aguarde a gravação da cotação antes de integrar.' });
  const unidade = Number(req.body.pePedidos?.codUnidade);
  if (![201, 203].includes(unidade)) return res.status(400).json({ erro: 'Unidade invalida.' });
  const chaveIntegracao = `${numSeqPedido}:${unidade}`;
  if (integracoesEmAndamento.has(chaveIntegracao)) return res.status(409).json({ erro: 'Envio desta unidade em andamento.' });
  integracoesEmAndamento.add(chaveIntegracao);
  let telaDesistiu = false;
  res.once('close', () => { if (!res.writableFinished) telaDesistiu = true; });

  try {
    etapa = 'consultar_cotacao';
    const registros = await acessoPedidos.buscarPedidos({ id: numSeqPedido });
    if (!registros.length) return res.status(409).json({ erro: 'Cotacao ainda nao salva.' });
    const atual = registros[0];
    if (!Object.hasOwn(atual, 'num_pedido_matriz') || !Object.hasOwn(atual, 'num_pedido_filial')) {
      throw new Error('A API nao retornou os numeros de pedido por unidade.');
    }
    const numeroExistente = unidade === 201 ? atual.num_pedido_matriz : atual.num_pedido_filial;
    if (numeroExistente != null) {
      if (!/^\d+\/\d+$/.test(String(numeroExistente))) {
        return res.status(409).json({ erro: 'A versao atual possui numero/complemento invalido. Confira o pedido no NL e corrija o registro da cotacao antes de reenviar.' });
      }
      return res.json({ sucesso: true, numSeq: numSeqPedido, jaIntegrado: true, numeroPedido: numeroExistente });
    }

    // Situação, portador e posição são definidos aqui; preços e itens são conferidos com o Oracle.
    etapa = 'validar_cotacao';
    const { pedido, codSituacao } = await prepararPedidoErp({ corpo: req.body, unidade, cabecalhoSalvo: atual });

    etapa = 'montar_payload_erp';
    payloadErp = {
      ...pedido,
      usuario,
      pePedidos: {
        ...pedido.pePedidos,
        peObservacoes: [
          ...(pedido.pePedidos.peObservacoes || [])
            .filter(obs => Number(obs.numSeq) !== 99),
          {
            txtObs: String(numSeqPedido),
            indPedido: 0,
            indNf: 0,
            indRegistro: 0,
            indCr: 0,
            numSeq: 99,
            tipTransacao: 1
          }
        ]
      }
    };

    // Sem a tela aguardando, o número do pedido não seria registrado na cotação: não envia.
    if (telaDesistiu) {
      console.warn('[enviar-erp]', { numSeq: numSeqPedido, unidade, etapa, motivo: 'conexão encerrada antes do envio ao NL' });
      return;
    }
    etapa = 'post_erp';
    const response = await erpApi.post(erpPedidosUrl, payloadErp);
    const logRegistrado = await registrarIntegracaoLog(unimedApi, {
      numSeq: numSeqPedido, status: 'INTEGRADO', payload: payloadErp, usuario, respostaErp: response.data
    });
    res.json({
      sucesso: true, numSeq: numSeqPedido, retornoErp: response.data, unidadesIntegradas: [unidade], codSituacao, logRegistrado
    });
  } catch (err) {
    if (err instanceof ErroPedidoErp) {
      console.warn('[enviar-erp]', { numSeq: numSeqPedido, unidade, etapa, status: err.status, motivo: err.message });
      return res.status(err.status).json({ sucesso: false, numSeq: numSeqPedido, erro: err.message, etapa });
    }
    const erro = err?.response?.data || err.message;
    const statusErro = err?.response?.status || 500;

    if (etapa === 'post_erp') {
      await registrarIntegracaoLog(unimedApi, {
        numSeq: numSeqPedido, status: 'ERRO', payload: payloadErp, usuario,
        respostaErp: err.response?.data ?? null, erro
      });
    }

    if (res.headersSent) {
      return;
    }

    return res.status(statusErro).json({
      sucesso: false,
      numSeq: numSeqPedido,
      erro: 'Erro ao integrar pedido com o ERP',
      etapa,
      detalhe: erro
    });
  } finally {
    integracoesEmAndamento.delete(chaveIntegracao);

  }
});

const server = app.listen(port, host, (erro) => {
  if (erro) return; // tratado em server.on('error')
  console.info(`[backend] HTTP ativo em ${host}:${server.address().port}.`);
});

server.on('error', (err) => {
  const mensagem = err.code === 'EADDRINUSE'
    ? `A porta ${port} já está em uso (EADDRINUSE). Verifique se o backend já está rodando.`
    : err.code || err.message;
  console.error('[backend] Falha ao iniciar o HTTP:', mensagem);
  process.exit(1);
});
