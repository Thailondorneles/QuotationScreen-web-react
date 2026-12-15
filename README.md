# Tela de cotação

Simulador de pedido de venda e módulo de demanda de contratos.

- **Frontend:** React, na raiz do projeto.
- **Backend:** Node/Express, em `backend-simfrete`. Faz o login, guarda a sessão e conversa com o ORDS (APEX), o SimFrete e o ERP NL. O navegador nunca chama essas APIs direto.
- **Produção:** Podman Compose com dois containers. O `nginx` serve o React e encaminha `/api/*` ao backend.

A documentação funcional e técnica completa está em [docs/README.md](docs/README.md).

## Rodar localmente

Requisito: Node.js 20 ou superior.

```bash
# backend (porta 3001)
cd backend-simfrete
npm install
cp .env.example .env    # preencha os valores
npm start

# frontend (porta 3000), em outro terminal, na raiz
npm install
npm start
```

Abra `http://localhost:3000`. Em desenvolvimento, o React encaminha as chamadas `/api` ao backend pela opção `proxy` do `package.json`.

## Configuração do backend

Arquivo `backend-simfrete/.env` (nunca vai para o Git):

| Variável | Para que serve |
|---|---|
| `PORT` / `HOST` | Porta e endereço do servidor (padrão `3001` e `0.0.0.0`) |
| `UNIMED_API_BASE_URL` | Base do módulo ORDS, por exemplo `https://<host>/ords/nl/unimed/` |
| `AUTH_APP_ORIGIN` | Endereço que o usuário abre no navegador, sem barra no final. Com `https`, o cookie da sessão passa a ser seguro |
| `AUTH_ORDS_BASE_URL` / `AUTH_ORDS_AUTHORIZATION` | Base e cabeçalho do login, quando forem diferentes do ORDS principal |
| `SIMFRETE_USER` / `SIMFRETE_PASS` | Credenciais do SimFrete |
| `ERP_PEDIDOS_URL` / `ERP_NL_TOKEN` / `ERP_NL_APLICACAO` | Endpoint e credenciais da integração de pedidos do NL |

O frontend não precisa de configuração: `.env.example` só existe para trocar as URLs de build, que por padrão são `/` e `/api/unimed/`.

No banco, os parâmetros 50 e 51 da `ES_PARS_CONF` definem os prazos da sessão. Os SQLs que precisam estar aplicados no ORDS ficam em [docs/sql](docs/sql).

## Testes

```bash
npm test -- --watchAll=false        # frontend
cd backend-simfrete && npm test     # backend
```

Os arquivos `*.test.js` ficam no Git para validar as mudanças, mas o `.dockerignore` os exclui das imagens: não vão para produção.

## Publicar no servidor Linux

Primeira vez:

```bash
git clone <repositório> && cd QuotationScreen-web-react
cp backend-simfrete/.env.example backend-simfrete/.env   # preencha os valores
podman compose up -d --build
```

Atualizar depois de uma mudança (backend e frontend sobem juntos):

```bash
git pull
podman compose up -d --build
```

A aplicação fica na porta 80 do servidor (troque em `docker-compose.yml` se ela estiver ocupada). Arquivos envolvidos: `Dockerfile.frontend`, `backend-simfrete/Dockerfile`, `docker-compose.yml` e `docker/nginx/default.conf`.

Comandos do dia a dia:

```bash
podman compose ps                 # situação dos containers
podman compose logs -f backend    # logs do backend
podman compose restart            # reiniciar
podman compose down               # parar
```

Detalhes de segurança, variáveis e manutenção: [docs/10-implantacao-seguranca-manutencao.md](docs/10-implantacao-seguranca-manutencao.md).
