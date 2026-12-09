function criarHandlerTributacaoOracle(unimedApi) {
  return async (req, res) => {
    const controller = new AbortController();
    const cancelar = () => controller.abort();
    res.once('close', cancelar);
    try {
      const resposta = await unimedApi.post('calcularTributacao', req.body, {
        signal: controller.signal,
        responseType: 'text',
        timeout: 55000,
        validateStatus: () => true
      });
      const dados = JSON.parse(resposta.data);
      if (resposta.status >= 200 && resposta.status < 300 && dados?.status === 'OK') {
        // Envia o JSON original para evitar a conversão dos decimais do Oracle no proxy.
        return res.status(resposta.status).type('application/json').send(resposta.data);
      }
      if (dados?.status === 'ERRO') {
        const status = resposta.status >= 400 ? resposta.status : 422;
        return res.status(status).json({ erro: dados.erro || 'O Oracle rejeitou o cálculo tributário.' });
      }
      return res.status(502).json({ erro: 'Resposta inválida do serviço de tributação.' });
    } catch (erro) {
      if (controller.signal.aborted) return;
      const expirou = erro.code === 'ECONNABORTED' || erro.code === 'ETIMEDOUT';
      return res.status(expirou ? 504 : 502).json({
        erro: expirou ? 'O cálculo tributário excedeu o tempo de espera.' : 'Não foi possível consultar a tributação no Oracle.'
      });
    } finally {
      res.removeListener('close', cancelar);
    }
  };
}

module.exports = { criarHandlerTributacaoOracle };
