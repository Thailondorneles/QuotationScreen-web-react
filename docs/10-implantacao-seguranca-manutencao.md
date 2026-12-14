# 10 — Implantação, segurança e manutenção

> **07/10/2026:** referencias a conexao direta, pool, SQL e log Oracle neste documento descrevem a implementacao anterior. O backend atual usa HTTP para dados e auditoria: consulte [Acesso a dados por APIs](16-acesso-dados-apis.md). Nao configure credenciais ou bibliotecas Oracle neste projeto.


## 1. Visão operacional

A solução é composta por:

| Componente | Tecnologia | Responsabilidade |
|---|---|---|
| Frontend | React 18 | Tela, cálculos, propostas e montagem do payload |
| Servidor web | Nginx 1.27 | Arquivos estáticos, fallback SPA e proxy `/api/*` |
| Backend | Node.js 20 + Express | Proxy ORDS, SimFrete e ERP |
| Banco | Oracle | sequência e auditoria de integração |
| Integrações | ORDS, SimFrete e ERP/NL | dados, frete e criação do pedido |

Arquivos principais:

```text
Dockerfile.frontend
backend-simfrete/Dockerfile
docker-compose.yml
docker/nginx/default.conf
backend-simfrete/server.js
```

## 2. Requisitos

### Desenvolvimento local

- Node.js 20 recomendado;
- npm compatível com os lockfiles;
- acesso de rede ao backend/serviços necessários;
- variáveis do frontend;

### Produção em containers

- Podman e provedor de `podman compose`;
- porta 80 disponível ou mapeamento ajustado;
- acesso DNS/rede do backend para ORDS, SimFrete e ERP;
- credenciais armazenadas fora do repositório;
- handlers de sessão, perfil, parâmetros, carteira e persistência disponíveis no ORDS;
- parâmetros 50 e 51 cadastrados conforme o [SQL da sessão](sql/es_pars_conf_prazos_sessao.sql).

O backend exige todas as configurações de SimFrete, ORDS e ERP na inicialização, mesmo que uma sessão use apenas consultas cadastrais.

## 3. Variáveis de ambiente

### 3.1 Frontend — incorporadas no build

| Variável | Padrão de container | Finalidade | Segredo? |
|---|---|---|:---:|
| `REACT_APP_SIMFRETE_API_BASE_URL` | `/` | Base do backend para cotação e pedido ERP | Não |
| `REACT_APP_UNIMED_API_BASE_URL` | `/api/unimed/` | Base das consultas ORDS pelo proxy | Não |
| `GENERATE_SOURCEMAP` | `false` em `.env.production` | Controla a geração de source maps | Não |

Variáveis `REACT_APP_*` são públicas: o React as grava nos arquivos estáticos. Nunca coloque token, usuário, senha ou string de conexão nessas variáveis.

Alterá-las requer novo `npm run build` ou rebuild da imagem do frontend.

### 3.2 Backend — lidas em runtime

| Variável | Obrigatória | Finalidade | Sensibilidade |
|---|:---:|---|---|
| `PORT` | Não | Porta HTTP; padrão 3001 | baixa |
| `HOST` | Não | Bind; padrão `0.0.0.0` | baixa |
| `UNIMED_API_BASE_URL` | Sim | ORDS upstream | interna |
| `AUTH_APP_ORIGIN` | Em produção | Origem pública do frontend, sem barra final. Em desenvolvimento, padrão `http://localhost:3000` | interna |
| `AUTH_ORDS_BASE_URL` | Quando diferente | Base dos handlers de autenticação. Por padrão usa `UNIMED_API_BASE_URL` | interna |
| `AUTH_ORDS_AUTHORIZATION` | Se exigida pelo ORDS | Cabeçalho de autorização do serviço de autenticação | secreta |
| `SIMFRETE_USER` | Sim | Usuário SimFrete | secreta |
| `SIMFRETE_PASS` | Sim | Senha SimFrete | secreta |
| `ERP_PEDIDOS_URL` | Sim | Endpoint do ERP/NL | interna |
| `ERP_NL_TOKEN` | Sim | Token do ERP | secreta |
| `ERP_NL_APLICACAO` | Sim | Identificador da aplicação | restrita |

Arquivos `.env` reais estão ignorados pelo Git. Mantenha apenas `.env.example` sem valores secretos.

### 3.3 Proteção recomendada

- permissões mínimas no arquivo `backend-simfrete/.env`;
- armazenamento em secret manager quando disponível;
- rotação periódica e imediata em caso de exposição;
- credenciais distintas por ambiente;
- conceder ao serviço ORDS apenas os privilégios necessários às rotas que ele executa;
- não imprimir `podman compose config` em chamados, pois a saída pode expandir segredos.

## 4. Execução local

### 4.1 Frontend

```bash
npm install
npm start
```

URL padrão:

```text
http://localhost:3000
```

O campo `proxy` de `package.json` encaminha chamadas relativas para `http://localhost:3001` durante o desenvolvimento.

### 4.2 Backend

```bash
cd backend-simfrete
npm install
node server.js
```

URL padrão:

```text
http://localhost:3001
```

Verificação:

```bash
curl http://localhost:3001/health
```

### 4.3 Build de validação

```bash
npm run build
```

Antes de publicar, o build deve finalizar sem erro. Warnings devem ser avaliados e registrados; não devem ser tratados automaticamente como irrelevantes.

## 5. Imagens e containers

### Frontend

O `Dockerfile.frontend`:

1. usa Node 20 Alpine para build;
2. instala dependências com `npm ci`;
3. injeta as duas URLs como argumentos de build;
4. executa `npm run build`;
5. copia o resultado para Nginx 1.27 Alpine.

### Backend

O `backend-simfrete/Dockerfile`:

1. usa Node 20 Bookworm Slim;
2. instala dependências de produção com `npm ci --omit=dev`;
3. copia `server.js` e os serviços de runtime. Os testes e o `.env` local ficam fora da imagem;
4. inicia `node server.js`.

### Compose atual

- backend exposto apenas na rede interna, porta 3001;
- frontend publicado em `80:80`;
- `restart: unless-stopped` nos dois serviços;
- frontend depende da criação do backend, mas não de um health check de prontidão.

## 6. Nginx e roteamento

Configuração atual:

```text
/api/* → backend:3001
/*      → arquivos React; fallback /index.html
```

Consequências:

- o navegador fala apenas com o host do frontend;
- o backend não precisa ser publicado diretamente;
- `/health` externo não é encaminhado ao backend pela configuração atual;
- `GET /health` no host público pode retornar a aplicação React, e não `{ "ok": true }`;
- o health real deve ser chamado dentro da rede/container ou deve ser criada uma rota explícita, por exemplo `/api/health`.

O Nginx atual escuta HTTP na porta 80 e não configura TLS, HSTS, CSP ou outros headers de segurança. Em produção, TLS deve ser terminado em load balancer/reverse proxy confiável ou configurado no próprio Nginx.

## 7. Implantação com Podman

### 7.1 Preparação

1. Identifique e registre a revisão atualmente publicada.
2. Confirme backup seguro das configurações, sem copiá-las para o repositório.
3. Confirme conectividade com dependências e compatibilidade dos handlers ORDS.
4. Planeje uma janela compatível com o risco da alteração.

### 7.2 Construção e subida

```bash
podman compose build
podman compose up -d
podman compose ps
```

Não é necessário executar `down` para toda atualização. Derrubar previamente os serviços aumenta indisponibilidade.

### 7.3 Validação pós-implantação

```bash
podman compose logs --tail=200 backend
podman compose exec backend node -e "fetch('http://127.0.0.1:3001/health').then(r=>r.text()).then(console.log)"
```

Smoke test mínimo:

1. frontend abre sem erro de console;
2. a cor aparece antes do login, a sessão abre em duas abas e o logout bloqueia as rotas protegidas;
3. cliente carrega dados complementares;
4. item carrega preço e tributação nas duas unidades;
5. proposta PDF e Excel são geradas;
6. cotação é testada somente quando autorizado e com dados controlados;
7. integração ERP deve usar ambiente/cliente de teste e autorização explícita;
8. o resultado deve ser conciliado no NL e registrado via ORDS.

## 8. Health, prontidão e capacidade

### Comportamento atual

`GET /health` retorna `{ "ok": true }` sem consultar dependências.

O corpo JSON é limitado a 1 MB.

### Recomendação

Separar:

- **liveness:** processo Express responde;
- **readiness:** configuração válida e serviços HTTP necessários acessíveis;
- **diagnóstico externo:** ORDS/ERP/SimFrete, preferencialmente sem produzir operações reais.

Não use uma cotação ou envio de pedido como health check automático.

## 9. Logs e observabilidade

### Estado atual

- logs em `console`;
- mensagens de inicialização e erros;
- etapa e número do pedido no erro ERP;
- payload, resposta e erro enviados por HTTP para a auditoria do ORDS;
- sem `requestId` comum ao navegador, backend, Oracle e ERP;
- sem métricas, tracing ou endpoint de versão;
- sem política de retenção definida no repositório.

Comandos operacionais:

```bash
podman compose logs --since=1h backend
podman compose logs -f backend
podman stats
```

### Recomendações

- logs JSON estruturados;
- identificador de correlação por requisição e unidade;
- versão/commit no startup e no health;
- duração e status de cada dependência;
- métricas de cotação, integração, timeout e erro por etapa;
- alerta para pedidos sem reconciliação e crescimento de `ERRO`;
- centralização e retenção de logs;
- mascaramento de CNPJ, cliente e conteúdo comercial;
- nunca registrar senha, token ou string de conexão.

## 10. Segurança

### 10.1 Situação atual versus recomendação

| Área | Comportamento atual | Recomendação |
|---|---|---|
| Transporte | Nginx do projeto apenas HTTP | TLS e HSTS no ponto de entrada |
| Origem | O Express valida a origem nas operações mutáveis e o navegador usa o mesmo host do frontend | configurar `AUTH_APP_ORIGIN` com o endereço real |
| Autenticação interna | rotas de dados e ERP exigem sessão; as configurações de sessão exigem perfil 9000 | estender a autorização por perfil às demais operações que precisarem dessa distinção |
| Usuário de auditoria | código da pessoa da sessão, definido no backend para o NL e o log | manter |
| Validação | o backend refaz o cálculo no Oracle, confere preços, itens e frete, define situação, portador e posição e envia ao NL só os campos do contrato | buscar o custo médio no próprio Oracle dentro do `calcularTributacao` |
| Proxy ORDS | aceita qualquer GET sob a base | allowlist de recursos necessários |
| Segredos | `.env` ignorado pelo Git | secret manager, rotação e auditoria |
| Headers web | configuração mínima | CSP, `nosniff`, política de frame e referrer |
| Rate limit | limite de tentativas de login por combinação de IP e conta, em memória por processo | considerar coordenação entre réplicas |
| Dependências | `npm ci` no build | auditoria e atualização controlada |
| Auditoria | payload/resposta completos em CLOB | retenção, acesso mínimo e mascaramento |

### 10.2 Dados sensíveis

Podem aparecer na tela, payload, banco e logs:

- cliente e CNPJ;
- telefone e e-mail;
- endereço;
- condições comerciais;
- itens, valores e ordem de compra;
- usuário informado pela aplicação.

Defina base legal, perfis de acesso, prazo de retenção e procedimento de atendimento a incidentes de dados.

### 10.3 Backend ERP

O endpoint atual:

- exige o sequencial de uma cotação salva e valida a versão atual via ORDS;
- refaz o `calcularTributacao` com as entradas da tela e recusa linhas, preços ou frete diferentes do resultado;
- define a situação 6, 32 ou 70, o portador e a posição, sem aceitar esses valores do navegador;
- copia apenas os campos do contrato e descarta os demais;
- ainda usa o custo médio e o custo do frete informados pela tela como entrada do cálculo;
- não envia ao NL quando a tela encerra a conexão antes do envio;
- envia ao ERP com credenciais privilegiadas do servidor;
- bloqueia envio simultâneo do mesmo sequencial e unidade no processo atual e evita reenvio quando a versão já tem número confirmado;
- permite risco de duplicidade em retry.

Prioridades recomendadas:

1. autorizar a operação por perfil, conforme a regra de negócio;
2. fazer o `calcularTributacao` buscar o custo médio no Oracle, sem depender do valor enviado pela tela (mudança no handler do APEX);
3. coordenar a idempotência entre instâncias e reconciliar resultados ambíguos no ERP.

## 11. Manutenção preventiva

| Frequência | Atividade |
|---|---|
| Diária | monitorar erros, pendências de reconciliação e disponibilidade |
| Mensal | revisar dependências npm, imagens base e vulnerabilidades |
| Trimestral | testar restore/rollback, rotacionar segredos conforme política e revisar acessos |
| Por release | build, testes, smoke, contrato ORDS/ERP e plano de reversão |

Também devem ser controlados:

- mudanças de contrato no ORDS;
- validade do token ERP e credenciais SimFrete;
- capacidade e índices da tabela `ES_PEDIDO_ERP_INTEGRACAO`;
- crescimento e retenção dos CLOBs;
- certificados e regras de firewall;
- alterações nas constantes por unidade.

## 12. Mudanças de contrato

Antes de alterar um endpoint ou campo:

1. documente formato antigo e novo;
2. identifique todos os consumidores;
3. mantenha compatibilidade ou versione a API;
4. adicione teste de contrato;
5. valide unidades 201 e 203;
6. valide valores com vírgula e quatro casas;
7. valide situação 6, 32 e 70;
8. valide auditoria Oracle e retorno do ERP.

Respostas ORDS não possuem validação de schema no frontend. Uma mudança de nome pode resultar em zero, `null` ou campo omitido sem erro explícito.

## 13. Backup e rollback

### Antes da publicação

- registre commit/tag da versão ativa;
- preserve arquivos de ambiente em local seguro;
- confirme a compatibilidade do schema Oracle;
- não inclua `.env` em artefatos ou backup compartilhado sem criptografia.

### Rollback da aplicação

O rollback recomendado é republicar imagens versionadas previamente aprovadas. Enquanto o Compose construir diretamente do workspace, use uma revisão/tag limpa e conhecida e execute novo build.

Depois do rollback:

1. confira containers;
2. valide health interno;
3. valide consulta ORDS;
4. confirme que a versão realmente mudou;
5. reconcilie pedidos que estavam em andamento durante a troca.

### O que o rollback não faz

- não desfaz pedidos já enviados ao ERP;
- não remove números consumidos da sequence;
- não corrige duplicidades;
- não deve apagar auditoria Oracle;
- não reverte automaticamente alterações de schema ou cadastro externo.

Qualquer correção de pedido integrado deve seguir o processo funcional do ERP.

## 14. Checklist de release

### Antes

- [ ] revisão identificada e aprovada;
- [ ] build concluído;
- [ ] testes relevantes executados;
- [ ] variáveis conferidas sem expor valores;
- [ ] dependências acessíveis;
- [ ] plano de rollback definido;
- [ ] impacto em payload e regras avaliado.

### Depois

- [ ] containers saudáveis;
- [ ] health interno retorna JSON esperado;
- [ ] frontend e assets carregam;
- [ ] proxy ORDS funciona;
- [ ] PDF e Excel funcionam;
- [ ] logs sem erro de startup;
- [ ] versão registrada;
- [ ] nenhum pedido ficou sem reconciliação durante a janela.

## 15. Melhorias estruturais recomendadas

1. Pipeline CI/CD com `npm ci`, testes, SBOM e scan de imagens.
2. Imagens imutáveis e versionadas em registry.
3. Secrets gerenciados fora de `.env`.
4. Health checks no Compose e readiness real.
5. TLS e headers de segurança.
6. Autorização por operação e coordenação de limites entre réplicas.
7. Idempotência e máquina de estados da integração.
8. Migrações/versionamento do schema Oracle.
9. Logs estruturados, métricas e alertas.
10. Testes automatizados de contrato e recuperação parcial.
