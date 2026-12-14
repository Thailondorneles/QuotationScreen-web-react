# 01 — Visão geral e arquitetura

## 1. Finalidade do sistema

O simulador apoia a elaboração de pedidos de venda para duas unidades, calcula o resultado econômico estimado de cada item, consulta frete, permite emitir propostas comerciais e integra pedidos ao ERP.

O sistema não é apenas um formulário. Ele orquestra dados cadastrais, tributários, comerciais, logísticos e históricos antes de gerar uma saída.

## 2. Escopo funcional

### Incluído

- Seleção e consulta de cliente.
- Carregamento de representante, operação, condição de pagamento e indicadores financeiros.
- Pesquisa e seleção múltipla de itens.
- Estoque, preço de lista, custo médio, tributação e classificação por unidade.
- Acordos comerciais, últimas compras e lotes próximos do vencimento.
- Cálculo de valor total, impostos, frete e sobra.
- Cotação de frete no SimFrete e seleção de transportadora.
- Observações e ordem de compra.
- Triangulação de cliente e operação de remessa.
- Endereço de entrega.
- Modalidade de integração.
- Emissão de PDF e Excel.
- Login NL com sessão compartilhada entre abas.
- Demanda de contratos e consulta da carteira do representante.
- Envio de um pedido por unidade ao ERP.
- Registro técnico da integração via ORDS.

### Fora do escopo atual

- Recuperação de alterações locais feitas após o último salvamento da cotação.
- Armazenamento das propostas emitidas.
- Tela de acompanhamento do registro `ES_PEDIDO_ERP_INTEGRACAO`.
- Reprocessamento de integração pela interface.

## 3. Atores e sistemas

| Ator ou sistema | Responsabilidade |
|---|---|
| Usuário comercial | Configura pedido, preços, quantidades, frete e saída |
| Frontend React | Interface, estado, cálculos, validações e montagem inicial dos dados |
| Backend Node/Express | Camada de proxy que centraliza credenciais, número do pedido e auditoria da integração |
| API Unimed/ORDS | Cadastros, tributação, histórico, estoque, classificações e endereços |
| SimFrete | Retorna alternativas de transporte por origem/destino |
| Oracle | Gera sequência e registra payload, resposta e erro da integração |
| ERP/NL | Recebe o pedido definitivo por unidade |
| Navegador | Gera e baixa PDF/Excel localmente |

## 4. Arquitetura lógica

### 4.1 Mapa conceitual simplificado

A visão abaixo resume o papel central da tela e suas principais entradas e saídas.

![Mapa conceitual do Simulador de Pedido de Venda, conectado às APIs ORDS, ao SimFrete, ao ERP/NL e à geração local de propostas](assets/mapa-conceitual-simulador.png)

### 4.2 Diagrama técnico

```mermaid
flowchart TB
    U[Usuário] --> R[React / PedidoVenda]
    R --> C[Componentes LOV e modais]
    R --> S[Serviços frontend]
    S -->|GET /api/unimed/*| B[Backend Express]
    S -->|POST /api/cotacao| B
    S -->|POST /api/pedidos/enviar-erp| B
    B -->|Sessão, consultas e persistência HTTP| O[API ORDS Unimed]
    B -->|Credenciais no servidor| F[SimFrete]
    O -->|Dados e sessões| DB[(Oracle)]
    B -->|Token e aplicação| E[ERP/NL]
    R --> P[Serviços de proposta]
    P --> PDF[jsPDF + AutoTable]
    P --> XLS[ExcelJS]
    PDF --> D[Download local]
    XLS --> D
```

## 5. Arquitetura do frontend

### Entrada e roteamento

- `src/index.js`: inicialização do React.
- `src/App.js`: carrega o tema e confirma a sessão antes de liberar as rotas internas.
- `src/routes.js`: define o menu em `/`, a listagem em `/pedidos`, a cotação em `/pedido`, `/pedido/:numSeqPedido` ou `/pedido/:numSeqPedido/versoes/:versao` (versão anterior), Demandas em `/demanda-contratos` e Configurações em `/conf`.
- `src/views/RootLayout.js`: renderiza cabeçalho e conteúdo.
- `src/views/PedidoVenda.js`: monta a tela da cotação. O estado e as ações ficam em `src/hooks/pedido`, e as regras sem interface, em `src/domain/pedido`.
- `src/views/Pedidos.js` e `src/views/DemandaContratos.js`: listagem de cotações e módulo de demandas.

### Componentes

```text
RootLayout
├── Header
├── Pedidos
├── DemandaContratos
│   └── components/demandaContratos (Meu painel, Clientes, Negociações e Alertas)
└── PedidoVenda
    ├── components/pedido
    │   ├── CabecalhoPedido (LovClientes, LovRepresentantes, LovOperacoes, LovCondPgto)
    │   ├── ItensPedido (LovItens, ModalImportarItens e cartões por item)
    │   ├── ObservacoesPedido (LovObservacao)
    │   ├── OrdemCompraPedido
    │   ├── TriangulacaoPedido
    │   ├── EnderecoEntregaPedido (LovCep, LovUf, LovCidades, LovEnderecos)
    │   ├── AcoesPedido
    │   └── HistoricoVersoesPedido
    ├── LovUnidadesPedido
    ├── ModalErro / sucesso
    ├── ModalConfirmacao
    ├── ModalEmitirProposta
    └── LoadingOverlay
```

### Organização de responsabilidades

| Camada | Responsabilidade |
|---|---|
| `views` | Montagem das telas e navegação interna |
| `components` | Interface reutilizável e interação modal |
| `services` | Acesso a API ou geração de saída |
| `config` | Clientes HTTP e configurações estáticas |
| `hooks` | Estado e ações da cotação (`hooks/pedido`), consultas das demandas (`hooks/demandaContratos`) e paginação de LOV |
| `domain` | Regras sem interface: montagem do pedido, tributação Oracle, contratos, alertas e sugestões |
| `utils` | Formatação e entrada monetária |
| `style` | CSS por contexto |

## 6. Estado da tela

O estado da cotação é mantido em memória por `useEstadoPedido` e coordenado por `usePedidoVenda`. Os principais grupos são:

- **Entidades:** cliente, cliente detalhado, representante, operação, condição, triangulação, UF e cidade.
- **Digitação:** códigos e campos de endereço, ordem de compra e data de carga.
- **Itens:** coleção `itensPedido`, seleção, ordenação e frete rateado.
- **Frete:** cotações e transportadora selecionada por unidade.
- **Cliente:** histórico, crédito e últimas compras.
- **Interface:** abertura de LOVs, modais, menus e loading.
- **Integração:** modalidade, unidades escolhidas e situações calculadas.

Não existe persistência automática. Atualizar a página elimina o estado.

## 7. Modelo de unidades

Cada produto escolhido na LOV cria dois registros internos:

```mermaid
flowchart LR
    I[Produto selecionado] --> G[grupoId e numItem comuns]
    G --> U201[Registro unidade 201]
    G --> U203[Registro unidade 203]
```

Os registros compartilham a identidade comercial do produto, mas possuem dados independentes de estoque, custo, tributação, quantidade, preço, seleção, frete e sobra.

## 8. Estratégia de integração

Na topologia padrão de produção com Docker/Podman e Nginx, o frontend usa caminhos `/api/*` e não chama ORDS, SimFrete ou ERP diretamente. Como as URLs são configuráveis por ambiente, uma implantação diferente deve preservar essa separação. O backend:

1. protege credenciais;
2. aplica timeouts;
3. confirma a versão da cotação salva pelo sequencial via ORDS;
4. envia ao ERP com o token do serviço e a observação 99 para correlação;
5. tenta registrar o resultado e a auditoria pela API ORDS.

## 9. Concorrência e cache

- Clientes, itens e lotes também possuem cache de cinco minutos.
- O hook reutilizável de paginação possui suporte a cache por `cacheKey`, mas as LOVs atuais não fornecem essa chave; esse cache compartilhado permanece inativo.
- Alguns serviços de catálogo, lotes e dados auxiliares compartilham promessas em andamento para evitar duplicação.
- Enriquecimento de itens limita concorrência, normalmente a três, quatro ou cinco chamadas simultâneas conforme o fluxo.
- As LOVs baseadas no hook paginado, além das LOVs de clientes e itens, usam identificadores de requisição para evitar que respostas antigas sobrescrevam o estado mais recente; essa proteção não é universal em todos os componentes.

## 10. Decisões arquiteturais relevantes

### Geração de propostas no navegador

PDF e Excel não passam pelo backend e não são armazenados. As bibliotecas são carregadas sob demanda, preservando o tamanho do pacote inicial.

### Separação por unidade

Pedidos ERP e propostas são gerados por unidade e podem ter conteúdo e frete diferentes. Somente o fluxo ERP atribui situação e número de pedido a cada unidade.

### Cálculos no frontend

O Oracle calcula preços, tributos e sobra da cotação. O navegador calcula o rateio de frete e envia os valores ao Oracle. Mudanças em regras fiscais exigem revisão coordenada com o contrato do ERP e com a API de tributação.

## 11. Pontos de atenção arquiteturais

1. O backend reúne rotas em `server.js` e mantém serviços separados para sessão, carteira, prazos e auditoria.
2. Alguns erros de consultas auxiliares são silenciados ou exibidos com `alert`, enquanto outros usam modal.
3. As suítes automatizadas do frontend e backend cobrem regressões e cenários simulados. A integração com o NL e a capacidade do ORDS precisam ser verificadas no ambiente de teste.
4. Cálculos dependem de campos e semânticas de APIs legadas; alterações de contrato devem ser tratadas como mudanças críticas.
5. Trocas de contexto comercial precisam invalidar preço, tributação e frete de forma coordenada; hoje essa invalidação não é uniforme para todos os campos.
6. O envio simultâneo de 201 e 203 pode terminar parcialmente: uma unidade pode ser criada mesmo que a outra apresente erro.
