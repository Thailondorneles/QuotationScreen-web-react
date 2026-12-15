# Demanda contratos

## Meu painel

A tabela `ES_DEM_ATIVIDADE` guarda atividades e mudanças de andamento por cliente e representante. A carteira atual continua vindo do NL. O representante gravado na atividade identifica quem a registrou e preserva o histórico se a carteira mudar. Os handlers precisam validar a carteira atual e obter o representante pela sessão.

Visita e videoconferência têm códigos distintos, embora ambas apareçam com prefixo 1 na referência visual. Treinamento tem duração em minutos. A unidade fica opcional até definir como será escolhida no formulário. O campo `marcas_json` recebe um array de nomes, por exemplo `["Marca A", "Marca B"]`. O handler deve aceitar apenas arrays de textos válidos e pode usar `JSON_TABLE` para filtrar por marca.

Cada atividade é identificada por `seq_atividade`. Para uma negociação, `sta_andamento` armazena o status atual. O POST usa `EM_ANDAMENTO` quando o status é omitido.

O **Meu Painel** consulta e grava atividades via `/api/unimed/atividades`. O Express valida o cliente na carteira e obtém o representante pela sessão. Na chamada ao ORDS, envia `cod_cliente` e `cod_rep_externo` no JSON do POST e do PUT e usa esses campos como filtros no GET. O POST devolve o `seq_atividade` gerado. O PUT da edição da anotação recebe esse ID no JSON e preserva o tipo e o andamento. Após validar a atividade no escopo da sessão, o Express envia somente `seq_atividade` na query string do DELETE ao ORDS.

Os indicadores, os gráficos e o Excel refletem os registros do banco e os filtros de período e unidade. Visitas e videoconferências são contadas separadamente, uma de cada tipo por cliente e dia. O tempo de treinamento é registrado em minutos e exibido em horas.

## Negociações em andamento

O funil usa as anotações da carteira que também aparecem em **Negociações → Informações**. Os registros em aberto independem do período selecionado. Fechados, perdidos e a conversão usam a data da última mudança de andamento. Quando essa data não existe, vale a data registrada na anotação. Uma proposta antiga sem andamento é tratada como apresentada.

### Integração no ORDS

Confirme se a [migração de andamento](sql/es_dem_atividade_andamento.sql) já foi aplicada no schema da tabela `ES_DEM_ATIVIDADE` (coluna `DTA_ANDAMENTO`, restrição `ck_es_dem_ativ_andamento` aceitando andamento em proposta e procedimento `es_dem_alterar_andamento`); se não, execute-a. Na criação original da tabela, a restrição exige `NULL` em proposta, o que impede fechar ou perder uma proposta. A negociação aceita `EM_ANDAMENTO`, `FECHADO` e `PERDIDO`. A proposta aceita `APRESENTADO`, `FECHADO` e `PERDIDO`. Preserve `NULL` para os registros legados e demais tipos de atividade.

- O GET de `atividades` faz `SELECT *` na tabela e passa a devolver `dta_andamento` assim que a coluna existir. A tela usa só a data (os dez primeiros caracteres). Para a data não depender do fuso da serialização, prefira projetar `TO_CHAR(dta_andamento, 'YYYY-MM-DD') AS dta_andamento`.
- O POST já grava `EM_ANDAMENTO` em negociação quando o andamento é omitido. Em proposta sem andamento grava `NULL`, que a tela e o procedimento tratam como apresentada. A tela omite o andamento ao criar uma proposta apresentada para manter a compatibilidade com o ORDS anterior à migração. A data do registro serve como referência inicial.
- O PUT trata a mudança de andamento com o desvio abaixo, aplicado e testado em homologação em 15/12/2026. Ele fica logo depois da validação de `v_seq` e antes da leitura de `dta_atividade`. Sem ele, o PUT exige `dta_atividade` e responde 400 (`ATIVIDADE_INVALIDA`) ao JSON de andamento que o Express envia: `seq_atividade`, `cod_cliente`, `cod_rep_externo`, `sta_andamento_anterior` e `sta_andamento`.

O handler lê o corpo com `APEX_JSON.parse(p_values => v_json, ...)` e libera `v_body` em seguida, por isso o desvio usa `v_json`. Declare `v_dta_andamento DATE` e `v_status NUMBER` junto das demais variáveis. O procedimento não faz `COMMIT`: o handler confirma ou desfaz. O Express obtém o código do representante pela sessão e valida o cliente na carteira.

```sql
IF APEX_JSON.does_exist(p_path => 'sta_andamento', p_values => v_json) THEN
    v_cliente := APEX_JSON.get_number('cod_cliente', p_values => v_json);
    v_rep := APEX_JSON.get_number('cod_rep_externo', p_values => v_json);
    es_dem_alterar_andamento(
        p_seq_atividade   => v_seq,
        p_cod_cliente     => v_cliente,
        p_cod_rep_externo => v_rep,
        p_anterior        => APEX_JSON.get_varchar2('sta_andamento_anterior', p_values => v_json),
        p_andamento       => APEX_JSON.get_varchar2('sta_andamento', p_values => v_json),
        p_dta_andamento   => v_dta_andamento,
        p_http_status     => v_status
    );
    IF v_status = 200 THEN
        COMMIT;
    ELSE
        ROLLBACK;
    END IF;
    OWA_UTIL.status_line(v_status, bclose_header => FALSE);
    OWA_UTIL.mime_header('application/json', TRUE);
    APEX_JSON.open_object;
    IF v_status = 200 THEN
        APEX_JSON.write('seq_atividade', v_seq);
        APEX_JSON.write('sta_andamento', APEX_JSON.get_varchar2('sta_andamento', p_values => v_json));
        APEX_JSON.write('dta_andamento', TO_CHAR(v_dta_andamento, 'YYYY-MM-DD'));
    ELSE
        APEX_JSON.write('codigo', CASE v_status
            WHEN 404 THEN 'ATIVIDADE_NAO_ENCONTRADA'
            WHEN 409 THEN 'ANDAMENTO_ALTERADO'
            ELSE 'ANDAMENTO_INVALIDO' END);
    END IF;
    APEX_JSON.close_object;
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

## Alertas e contadores

A área **Alertas** tem as subabas Visitas, Vencimentos e Reservas pendentes. Ao abrir `/demanda-contratos`, a tela começa em segundo plano a consulta dos contratos e reservas de toda a carteira (situações 37 e 14) e a das propostas aguardando o cliente. Assim, os contadores de **Negociações**, **Aguardando cliente**, **Alertas** e de cada subaba aparecem sem entrar nas abas. O número da aba Alertas é a soma dos contadores de Visitas, Vencimentos e Reservas pendentes.

Os números refletem o momento da abertura e mudam com **Atualizar** ou ao abrir a tela de novo. Se a consulta em segundo plano falhar, o contador não aparece e o erro é mostrado ao entrar na aba. Visão geral, Visitas, Vencimentos e Reservas pendentes usam a mesma consulta, guardada por cinco minutos no navegador.

## Alertas: visitas

Subaba **Alertas → Visitas**. Mostra os clientes da carteira com itens de contrato parados. Item parado é o item de contrato vigente com pelo menos N meses de vigência e sem consumo nos últimos N meses fechados, em que N vem do filtro **Sem consumo há** (3, 4 ou 6 meses; padrão 3). O valor parado por mês usa a quantidade do contrato 37 vezes o preço; sem contrato vinculado, usa a quantidade da reserva. O contador da subaba é o número de clientes com aviso de visita.

Filtros: unidade, cliente (código ou nome), Sem consumo há e Mostrar (só clientes com aviso de visita ou todos os clientes), além de Atualizar e Exportar Excel. Ao clicar no cliente, abre a lista dos itens parados, com pedido, item, contratado/mês, reserva/mês, tempo sem consumo, último consumo e vigência.

**Registrar visita** abre o histórico do cliente com o tipo de visita. A visita conta quando foi registrada desde o primeiro dia do período analisado (com 3 meses, desde o dia 1º de três meses atrás); a linha passa a mostrar "Visita feita em dd/mm/aaaa".

Arquivos: `domain/demandaContratos/visitas.js` e `components/demandaContratos/AlertasVisitas.js`.

## Alertas: vencimentos

Subaba **Alertas → Vencimentos**. Lista um pedido por linha: a reserva (14) ou o contrato (37) sem reserva, pela data final (data da carga). A situação é "Vence em X d" até 60 dias do fim, "Vencido há X d", "Vigente" ou "Sem data final". O contador da subaba é o número de pedidos que vencem nos próximos 60 dias.

Filtros: unidade e Período (a vencer no período de alerta, vencidos, todos ou sem data final), além de Atualizar e Exportar Excel. As colunas mostram fim, situação, cliente, representante, pedidos (o 14 com o contrato 37 vinculado, ou o 37 sem pedido de reserva), emissão, itens, contratado, consumido e efetividade. Contratado = quantidade mensal × meses de vigência × preço; consumido = consumo total × preço, como na Visão geral.

Arquivos: `domain/demandaContratos/vencimentos.js` e `components/demandaContratos/AlertasVencimentos.js`.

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
