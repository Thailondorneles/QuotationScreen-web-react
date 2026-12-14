# Demanda contratos

## Modelo proposto para Meu painel

O [DDL do Meu painel](sql/es_demanda_meu_painel.sql) cria uma única tabela, `ES_DEM_ATIVIDADE`. Ela guarda atividades e mudanças de andamento por cliente e representante. A carteira atual continua vindo do NL. O representante gravado na atividade identifica quem a registrou e preserva o histórico se a carteira mudar. Os handlers precisam validar a carteira atual e obter o representante pela sessão.

Visita e videoconferência têm códigos distintos, embora ambas apareçam com prefixo 1 na referência visual. Treinamento tem duração em minutos. A unidade fica opcional até definir como será escolhida no formulário. O campo `marcas_json` recebe um array de nomes, por exemplo `["Marca A", "Marca B"]`. O handler deve aceitar apenas arrays de textos válidos e pode usar `JSON_TABLE` para filtrar por marca.

Cada atividade é identificada por `seq_atividade`. Para uma negociação, `sta_andamento` armazena o status atual. O POST usa `EM_ANDAMENTO` quando o status é omitido.

Proposta de API para o Express, com operações internas equivalentes no ORDS:

| Operação | Rota sugerida |
| --- | --- |
| Listar as anotações de um cliente | GET `/api/demandas/clientes/:codigo/atividades` |
| Registrar uma atividade ou abrir uma negociação | POST `/api/demandas/clientes/:codigo/atividades` |
| Registrar uma mudança de andamento | POST `/api/demandas/negociacoes/:id/andamentos` |
| Consultar indicadores e linhas do painel | GET `/api/demandas/meu-painel` com período e unidade |

O **Meu Painel** consulta e grava atividades via `/api/unimed/atividades`. O Express valida o cliente na carteira e obtém o representante pela sessão. Na chamada ao ORDS, envia `cod_cliente` e `cod_rep_externo` no JSON do POST e do PUT e usa esses campos como filtros no GET. O POST devolve o `seq_atividade` gerado. O PUT da edição da anotação recebe esse ID no JSON e preserva o tipo e o andamento. Após validar a atividade no escopo da sessão, o Express envia somente `seq_atividade` na query string do DELETE ao ORDS. [Sources do POST, PUT e DELETE](sql/es_dem_atividade_handlers.sql)

Os indicadores, os gráficos e o Excel refletem os registros do banco e os filtros de período e unidade. Visitas e videoconferências são contadas separadamente, uma de cada tipo por cliente e dia. O tempo de treinamento é registrado em minutos e exibido em horas.

## Negociações em andamento

O funil usa as anotações da carteira que também aparecem em **Negociações → Informações**. Os registros em aberto independem do período selecionado. Fechados, perdidos e a conversão usam a data da última mudança de andamento. Quando essa data não existe, vale a data registrada na anotação. Uma proposta antiga sem andamento é tratada como apresentada.

### Integração no ORDS

Execute a [migração de andamento](sql/es_dem_atividade_andamento.sql) no schema da tabela `ES_DEM_ATIVIDADE`. Revise as restrições existentes em `USER_CONSTRAINTS` para `TIP_ATIVIDADE` e `STA_ANDAMENTO`. A negociação aceita `EM_ANDAMENTO`, `FECHADO` e `PERDIDO`. A proposta aceita `APRESENTADO`, `FECHADO` e `PERDIDO`. Preserve `NULL` para os registros legados e demais tipos de atividade.

- No GET existente de `atividades`, inclua `TO_CHAR(a.dta_andamento, 'YYYY-MM-DD') AS dta_andamento` na projeção, com o alias usado pelo handler.
- No POST existente, valide e grave o andamento enviado de acordo com o tipo. Quando o campo for omitido, use `EM_ANDAMENTO` para negociação e `APRESENTADO` para proposta. A tela omite o andamento ao criar uma proposta apresentada para manter a compatibilidade com o ORDS anterior à migração. Se o registro voltar sem andamento, ele aparece como apresentado. A data do registro serve como referência inicial.
- No PUT existente, após a leitura e validação do JSON e antes do fluxo de edição dos outros campos, encaminhe o payload de situação para o procedimento. Use o mesmo CLOB de `:body_text` que o handler lê para a edição. [Parâmetros implícitos do ORDS](https://docs.oracle.com/en/database/oracle/oracle-rest-data-services/25.4/orddg/implicit-parameters.html)

Use `v_body` para o CLOB já lido pelo handler. Declare `v_json JSON_OBJECT_T`, `v_resposta JSON_OBJECT_T`, `v_dta_andamento DATE` e `v_status NUMBER` como variáveis locais. O Express obtém o código do representante pela sessão e valida o cliente na carteira.

```sql
v_json := JSON_OBJECT_T.parse(v_body);
IF v_json.has('sta_andamento') THEN
    es_dem_alterar_andamento(
        v_json.get_number('seq_atividade'),
        v_json.get_number('cod_cliente'),
        v_json.get_number('cod_rep_externo'),
        v_json.get_string('sta_andamento_anterior'),
        v_json.get_string('sta_andamento'),
        v_dta_andamento,
        v_status
    );
    :status_code := v_status;

    IF v_status = 200 THEN
        v_resposta := JSON_OBJECT_T();
        v_resposta.put('seq_atividade', v_json.get_number('seq_atividade'));
        v_resposta.put('sta_andamento', v_json.get_string('sta_andamento'));
        v_resposta.put('dta_andamento', TO_CHAR(v_dta_andamento, 'YYYY-MM-DD'));
        COMMIT;
        owa_util.mime_header('application/json', FALSE);
        owa_util.http_header_close;
        htp.prn(v_resposta.to_string());
    ELSE
        ROLLBACK;
    END IF;
    RETURN;
END IF;
```

## Propostas aguardando o cliente

A aba **Negociações → Aguardando cliente** consulta `GET /api/unimed/carteira/propostasAguardandoCliente`. O Express encaminha `GET propostasAguardandoCliente` no módulo Unimed do ORDS com `cod_rep_externo` da sessão. O endpoint do ORDS retorna as propostas na situação **35** da carteira desse representante.

O array `items` contém uma entrada por proposta com os itens em `itens`. Se a resposta indicar `hasMore: true`, a tela usa `offset` e o `limit` informado pelo ORDS para buscar as próximas páginas antes de calcular os totais. `relatorio` é opcional e pode ser enviado na primeira página com a data real de atualização em `atualizado_em`, incluindo o fuso.

```json
{
  "items": [
    {
      "cod_cliente": 1234,
      "des_cliente": "Hospital Exemplo",
      "cod_representante": 100,
      "des_representante": "Nome do representante",
      "cod_rep_externo": "42",
      "des_consultor": "Nome do consultor",
      "num_proposta": 5678,
      "dta_emissao": "2026-11-20",
      "dias_aguardando": 14,
      "qtd_itens": 1,
      "vlr_mensal": 75,
      "itens": [
        {
          "cod_item": 901,
          "des_item": "Gaze estéril",
          "qtd_negociada": 20,
          "vlr_uni_bruto": 3.75,
          "vlr_total": 75
        }
      ]
    }
  ],
  "hasMore": false,
  "limit": 0,
  "offset": 0,
  "count": 1
}
```

A tela usa `vlr_mensal`, `vlr_total` de cada item e `dias_aguardando` retornados pelo ORDS. Ela soma os valores das propostas visíveis com a precisão da resposta e exibe o total em reais. O prazo recebe destaque acima de 15 dias. O filtro de unidade fica disponível quando houver `cod_unidade` nas propostas. Com `items: []` e `hasMore: false`, a tela exibe o resultado vazio da consulta.

## Consulta de clientes

Primeira etapa: `/demanda-contratos`, disponível no menu lateral, em **Clientes → Informações de Clientes**.

Reutiliza a interface de `LovClientes` com um carregador exclusivo da carteira. O Express deriva `cod_rep_externo` da sessão e verifica o vínculo do cliente também nas consultas por código. A lupa de Pedidos usa o serviço original. A tela de Demandas consulta dados do NL e permite exportações locais.

## Organização

- `views/DemandaContratos.js`: módulo e navegação interna.
- `components/demandaContratos/InformacoesCliente.js`: seleção do cliente e apresentação do cadastro, atendimento e contatos.
- `hooks/demandaContratos/useInformacoesCliente.js`: consulta, limpeza e descarte de respostas antigas após troca do cliente ou saída da tela.
- `services/demandaContratos/clientes.js`: composição das consultas existentes e avisos de falha parcial.

## Fontes

| Informação | Consulta |
| --- | --- |
| Seleção por código, nome ou CNPJ | `/api/unimed/carteira/clientes` |
| Consulta por código e contato | `/api/unimed/carteira/clientes/:codigo` |
| Dados complementares e consultor | `/api/unimed/carteira/ClienteDetalhado/:codigo` |
| Representantes | `/api/unimed/carteira/representantesCliente/:codigo` |

Consultas complementares rodam em paralelo. Falhas parciais preservam o cadastro disponível e exibem aviso com nova tentativa. Campos sem informação aparecem como “Não informado”.

## Contratos e consumo

- `GET demandaContratos?cod_cliente=:cliente&situacao=37`: contratos, com quantidade mensal, vigência, marca e consumo.
- `GET demandaContratos?cod_cliente=:cliente&situacao=14`: pedidos de reserva. Cada linha traz só a reserva: `cod_rep_externo`, `num_pedido`, `cod_cliente`, `cod_unidade`, `cod_item`, `qtd_negociada` (combinado no pedido), `qtd_reservada` (reservado no NL), `qtd_disponivel` (estoque livre do item na unidade, já descontadas as reservas de todos os clientes), `cod_representante` e `cod_situacao`.
- Usa a instância `unimedApi` e o proxy existentes; não fixa o IP da API no componente.
- Na Visão Geral, o Express envia apenas o representante da sessão, sem filtro de cliente. Na consulta por código, exige também que o cliente pertença à carteira.
- Envia o filtro de cliente em todas as páginas ORDS. O cache de cinco minutos é separado por situação e cliente; “Consultar novamente” invalida o cache.
- `txt_livre1` contém pares `MM/AAAA;quantidade;`. Meses ausentes contam como zero na janela de média; o mês corrente não entra na média.
- Média dos últimos três meses fechados, limitada ao mês de início. Para vencidos sem consumo posterior, usa os últimos meses da vigência. Efetividade por item = média / quantidade negociada × 100.
- A apresentação mantém a separação entre consultas sem registros e falhas. Os totais combinados dependem de ambas as consultas para não apresentar números incompletos.

A situação 14 não traz vigência, preço, descrição nem consumo: esses dados vêm do contrato 37 ligado à reserva (`completarReservas` em `domain/demandaContratos/contratos.js`). Cada pedido 14 é ligado ao contrato 37 do mesmo cliente com mais itens em comum; no empate, o vigente e depois o de data final mais recente. Um item que não estiver nesse contrato usa o próximo contrato do cliente que tenha o item. Se a API passar a informar `num_pedido_vinculado`, vale o vínculo informado (vazio = sem contrato). Reserva sem contrato correspondente aparece sem descrição e sem vigência. Quando dois pedidos 14 ligam ao mesmo item do 37, os dois mostram o consumo desse item.

Depois da ligação, a composição segue o HTML original: cada pedido 14 fornece itens, unidade e quantidade da reserva, com vigência, preço e consumo do contrato ligado. O item correspondente do 37 fornece a quantidade originalmente contratada. Se não houver item correspondente, usa a quantidade do 14 como referência e deixa a quantidade contratada como não informada. Itens do 37 sem reserva permanecem visíveis com seus próprios dados. Não se somam consumos de 14 e 37 para o mesmo item vinculado.

`Contratado na vigência` = quantidade mensal de referência × diferença de meses entre início e fim (mínimo 1) × preço unitário. `Consumido` = soma de todos os meses do histórico × preço unitário. O valor é estimado pelo preço atual do pedido, não corresponde a uma soma de valores de notas fiscais. `qtd_negociada` da situação 14 é a quantidade combinada no pedido de reserva; a posição efetivamente reservada é `qtd_reservada`.

Arquivos: `services/demandaContratos/contratos.js`, `domain/demandaContratos/contratos.js` e `components/demandaContratos/ContratosCliente.js`.

## Sugestão de visita

Exibida abaixo de “Itens por marca”. Consulta `GET notasSaida` com `cod_cliente`, `data_inicio`, `data_fim`, `offset` e `limit`, usando o proxy existente e todas as páginas ORDS. Período: mês corrente parcial mais cinco meses anteriores, do primeiro dia do mês inicial até hoje. Cache separado por cliente e período, com atualização manual.

O Express verifica a carteira do cliente antes de encaminhar `notasSaida`. Para separar vendas de representantes diferentes que atendem o mesmo cliente, o ORDS ainda precisa aplicar um filtro de representante nessa consulta.

- **Potencial para novo contrato:** todos os códigos com ao menos uma venda positiva no período que não aparecem nos contratos vigentes do cliente. Não exige frequência mínima de compra. Contratos vencidos não impedem a sugestão.
- **Itens de contrato para ampliar:** todos os registros vigentes cuja média de consumo contratual supera a quantidade mensal de referência. O limite é estritamente 100%, inclusive excessos abaixo da tolerância visual de 10%. Sem vínculo, preserva a base da reserva conforme a regra da tela.
- Os totais de vendas são líquidos das devoluções, mantendo o sinal retornado. Quantidade média de vendas = quantidade líquida / 6, mesmo com meses sem compras.
- Último preço pago = soma dos valores de vendas positivas da última data / soma das respectivas quantidades. Devoluções não atualizam a última data de compra.
- A consulta de vendas falhar não impede as sugestões de ampliação calculadas a partir dos contratos.
- Ambas as listas têm cabeçalho fixo e rolagem limitada à altura das primeiras dez linhas.

Arquivos: `services/demandaContratos/vendas.js`, `domain/demandaContratos/sugestoes.js` e `components/demandaContratos/SugestaoVisita.js`.

## Alertas: reservas pendentes

Subaba **Alertas → Reservas pendentes**. Lista os itens de pedidos 14 com contrato vigente em que `qtd_reservada` está abaixo de `qtd_negociada` da reserva. Falta reservar = combinado − reservado. A coluna Estoque livre mostra `qtd_disponivel` e indica "dá para reservar" quando ele cobre a falta, ou "não completa" quando não cobre.

Filtros: cliente ou item (código, nome ou descrição), unidade e Mostrar (toda reserva abaixo do combinado, só reserva zerada, só itens sem estoque para completar). O contador da subaba considera todas as reservas pendentes e entra na soma da aba Alertas; a consulta começa em segundo plano ao abrir a tela, compartilhada com Visitas e Vencimentos.

Arquivos: `domain/demandaContratos/reservasPendentes.js` e `components/demandaContratos/AlertasReservas.js`.

## Itens para possível acordo

As listas de novos itens e ampliação permitem seleção por código do item, reunida em um único quadro. O mesmo código não é incluído duas vezes. A seleção pertence ao cliente atual e é reiniciada ao trocar de cliente.

- Novo item: quantidade inicial = média de vendas arredondada para cima, mínimo 1.
- Ampliação: quantidade inicial = maior entre média contratual e quantidade mensal de referência, arredondada para cima.
- Preço inicial: último preço vendido disponível; sem venda, preço do contrato. Pode ser editado, assim como marca e quantidade. Preços iniciais são arredondados a duas casas, como no modelo original.
- Cliente e contatos vêm do cadastro consultado; consultor vem dos dados complementares e pode ser preenchido ou corrigido no quadro, assim como e-mail, telefone e representante. Esses ajustes não alteram o cadastro no NL.
- O PDF A4 segue o modelo anexado “Itens para possível acordo”: cliente, consultor, oportunidade, itens, total mensal e observação de documento informativo sem compromisso comercial. A opção de ocultar preços remove valores unitários, totais e total mensal do PDF.
- Nenhum envio de e-mail ou gravação de pedido é executado ao baixar o PDF.

Arquivos: `domain/demandaContratos/acordo.js`, `components/demandaContratos/ItensAcordo.js` e `services/demandaContratos/acordoPdf.js`.
