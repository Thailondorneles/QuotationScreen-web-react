# Consulta e histórico de cotações

## Fluxo da aplicação

O React continua usando `GET /api/unimed/EsPePedidos`, `GET /api/unimed/EsPePedidos/:id` e `DELETE /api/unimed/EsPePedidos/:id`. O Express valida a sessão e traduz a consulta para `GET EsPePedidos` no ORDS. O middleware existente verifica a origem das solicitações de exclusão. As chamadas usam a mesma origem do React. Os cabeçalhos do ORDS são enviados pelo Express, então o navegador não precisa de uma regra de CORS para eles.

| Parâmetro no Express | Cabeçalho no ORDS | Comportamento |
| --- | --- | --- |
| `id` na rota ou na coleção | `id` | Sequencial inteiro positivo |
| `versao` | `versao` | Versão inteira positiva com prioridade sobre `todasVersoes` |
| `todasVersoes` | `todas-versoes` | O valor `1` consulta todas as versões |
| `dtaInicio` | `dta-inicio` | Data inicial inclusiva, `YYYY-MM-DD` |
| `dtaFim` | `dta-fim` | Data final inclusiva, `YYYY-MM-DD` |

O handler publicado reconhece `todas_versoes`. Para uma consulta de histórico, o Express envia o mesmo valor em `todas-versoes` e `todas_versoes` na mesma requisição. Quando uma versão explícita é selecionada, o Express envia apenas `versao` para definir o recorte por versão.

O Express valida datas e período e aceita os parâmetros legados `dataInicio` e `dataFim` em `DD/MM/AAAA`. A data segue ao ORDS como texto, sem conversão de fuso. O filtro superior inicia nos últimos 30 dias e aceita qualquer um dos limites em branco. O filtro da coluna Emissão restringe o período superior. O Express envia a interseção dos dois ao ORDS. **Limpar datas** remove os dois períodos. Os filtros de texto e a paginação de 13 linhas operam sobre todas as páginas reunidas pelo Express. O retorno do cadastro restaura o período, os filtros de texto e a página, ajustando a página ao total disponível após a exclusão.

| Coluna | Campo ORDS | Campo React |
| --- | --- | --- |
| Sequencial | `num_seq_pedido` | `numSeqPedido` |
| Cliente | `cod_cliente` | `codCliente` |
| Descrição | `des_pessoa` | `desPessoa` |
| Representante | `des_representante` | `desRepresentante` |
| UF | `cod_uf` | `codUf` |
| Cidade | `des_cidade` | `desCidade` |
| Consultor | `des_consultor` | `desConsultor` |
| Emissão | `dta_emissao` | `dtaEmissao` em `DD/MM/AAAA` |
| Matriz | `num_pedido_matriz` | `numPedidoMatriz` |
| Filial | `num_pedido_filial` | `numPedidoFilial` |
| Status | `status_cotacao` | `statusCotacao`, com `0` como Rascunho e `1` ou `2` como Integrado |

Os nomes e a localização vêm da própria coleção. O serviço conserva as demais colunas, entre elas `cod_vers_cotacao`, `dta_ult_alt`, `cod_rep`, `vlr_frete`, `cod_oper` e `cod_cond_pgto`. A listagem mantém a ordem fornecida pelo ORDS.

O menu da linha e o cadastro salvo oferecem **Histórico de versões**. O histórico consulta todas as versões do sequencial sem datas, ordena por versão decrescente e identifica a mais recente. Selecionar uma versão abre o formulário de **Pedido de Venda** em somente leitura, com os dados persistidos para aquela versão. **Criar nova versão** libera uma cópia editável nessa tela. **Salvar nova versão** grava um novo rascunho com o mesmo sequencial. Os números de integração da origem permanecem na versão original. **Abrir última versão** volta ao cadastro atual. A leitura histórica exibe quantidade, preço e custo persistidos. O cálculo vigente pode ser solicitado para a nova versão ou disparado por alterações comerciais no rascunho.

## Contrato do APEX ORDS

### `GET EsPePedidos`

Configure os cinco cabeçalhos como entradas opcionais `HEADER`, com binds como `:id`, `:versao`, `:todas_versoes`, `:dta_inicio` e `:dta_fim`. Use os joins cadastrais já aprovados do GET de listagem e mantenha todos os predicados de autorização. A projeção deve incluir `p.*` e os aliases `des_pessoa`, `des_representante`, `cod_uf` e `des_cidade` a partir da origem cadastral vigente, com cada alias uma única vez. Se algum desses aliases faltar, inclua-o no `SELECT` existente usando a relação cadastral publicada no módulo. O repositório não contém esse `SELECT` nem os joins implantados. [Referência do pacote ORDS](https://docs.oracle.com/en/database/oracle/oracle-rest-data-services/21.3/aelig/ORDS-reference.html)

O trecho abaixo mostra os predicados a acrescentar ao `SELECT` existente. Identifique a maior versão antes de aplicar o período e mantenha a ordenação da listagem com desempate determinístico pela chave composta. Os joins cadastrais devem devolver uma linha por cotação e versão. `FXYYYY-MM-DD` exige correspondência exata, e o limite final exclusivo inclui todos os horários do dia final.

```sql
AND (:id IS NULL OR p.num_seq_pedido = :id)
AND (
      (:versao IS NOT NULL AND p.cod_vers_cotacao = :versao)
   OR (:versao IS NULL AND (
          :todas_versoes = 1
       OR p.cod_vers_cotacao = (
            SELECT MAX(v.cod_vers_cotacao)
              FROM es_pe_pedidos v
             WHERE v.num_seq_pedido = p.num_seq_pedido
          )
      ))
)
AND (:dta_inicio IS NULL OR p.dta_emissao >= TO_DATE(:dta_inicio, 'FXYYYY-MM-DD'))
AND (:dta_fim    IS NULL OR p.dta_emissao <  TO_DATE(:dta_fim,    'FXYYYY-MM-DD') + 1)
```

O Express mantém os cabeçalhos a cada página e usa `items`, `hasMore`, `offset`, `limit` e o link `next` quando fornecido. A origem e o recurso da chamada permanecem os configurados no Express. Repetições da mesma chave composta são descartadas. Mais de uma versão do mesmo pedido em uma consulta da versão atual gera erro de contrato. Verifique em homologação o tempo de resposta do período padrão e da busca sem datas com a quantidade real de registros.

### `EsPeItens`, `EsPeObservacoes` e `EsPeEnderecos`

No ORDS, os três `GET`s recebem `id` e `versao` por cabeçalho e devolvem `items`. O React usa `GET /api/unimed/EsPePedidos/:id?incluirDados=1` com `versao` opcional. O Express lê o cabeçalho e fixa a versão retornada nas três consultas em paralelo. Valida a chave composta em todas as linhas e aceita a coleção vazia prevista no contrato. Para gravação, os três `POST`s usam os mesmos corpos de antes. O `POST` de itens passa a usar `EsPeItens`.

O código de persistência da aplicação comprova o armazenamento do preço negociado, preço original, quantidade, lista e custo cotado por item, além do frete no cabeçalho. Confirme no Oracle se valores tributários, rateio de frete por item ou outros valores comerciais já são persistidos por versão. Se existirem, projete os campos reais do registro histórico. Se estiverem ausentes, os valores históricos correspondentes seguem indisponíveis. Não há DDL ou backfill neste trabalho.

### Criação de nova versão com base no histórico

Os dois fluxos gravam pelo `POST EsPePedidosIns`, que deve estar publicado com o [PL/SQL atualizado](sql/es_pe_pedidos_ins_post.sql). **Salvar** na tela normal envia os campos do cabeçalho e atualiza o rascunho em aberto. **Salvar nova versão** também envia `versaoOrigem` e `versaoEsperada`. O handler confere a origem, bloqueia a linha da versão atual e cria a próxima versão em rascunho, preservando os registros anteriores. A consulta do cabeçalho para identificar a origem e a versão atual usa `GET EsPePedidos`.

O Express confirma a nova versão no retorno do cabeçalho e verifica o rascunho atual antes de gravar cada dependência. Os POSTs das dependências continuam direcionados pelo ORDS à versão atual. Com um processo Express, a operação bloqueia gravações concorrentes da mesma cotação enquanto a cópia está em andamento. A retomada após falha usa a mesma chave e o progresso mantido em memória nesse processo. Um reinício do processo ou gravações por outras instâncias ou clientes do ORDS exigem conferência da versão no histórico. Para garantir atomicidade entre todos os POSTs em múltiplas instâncias, o Oracle precisa gravar a composição em uma única transação ou vincular as gravações ao destino explicitamente.

### Exclusão: `POST EsPePedidos`

O React chama `DELETE /api/unimed/EsPePedidos/:id`. O Express repassa ao ORDS como `POST EsPePedidos`, porque é o handler POST desse recurso que exclui o pedido, e envia somente `id` como cabeçalho de negócio, sem corpo. O handler recusa a exclusão quando recebe o cabeçalho `versao`. O ORDS deve validar e excluir o pedido inteiro na mesma transação. A autorização, a verificação de todas as versões em `STATUS_COTACAO = 0` e a ausência dos dois números de integração devem valer até a conclusão da exclusão. O handler deve excluir dependentes e versões preservando os registros de log. Use os nomes e vínculos já implantados para filhos e logs. A confirmação esperada é HTTP `200` com `success: true`. O Express propaga `400`, `404`, `409` e `500` e trata uma resposta `200` com `success: false` como falha do ORDS em confirmar a operação.

## Validação em homologação

O repositório demonstra autorização por carteira nas demandas de contratos. Para cotações, demonstra a exigência de sessão nas rotas e a configuração de origem para operações mutáveis. A política de acesso por usuário e consultor de cotações não está no código nem no contrato fornecido. Confirme a regra publicada com duas contas de escopos distintos, incluindo listagem, consulta direta, versão, composição e exclusão. Se houver restrição por usuário e o handler atual não receber identidade confiável, a implantação depende de definir com o responsável pelo ORDS como a identidade da sessão será transmitida e validada. O Express encaminha somente os filtros reconhecidos, e a composição depende de o cabeçalho estar acessível.

Use pedidos próprios de homologação com versões em datas diferentes e dados divergentes em cada seção. Inclua uma versão mais recente fora do período, um registro às `23:59:59` na data final, uma seção realmente vazia e um pedido cujo número de integração esteja preenchido apenas em uma versão anterior. Valide também o salvamento de um novo pedido, a edição da versão atual e o envio por unidade a um ERP de teste. Confirme a exclusão de todas as versões e a presença do log após a operação. Os testes automatizados do projeto simulam os serviços. Nenhum pedido real é necessário para rodá-los.
