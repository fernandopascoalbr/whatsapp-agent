# Implementation Plan: Contas, login, administrador e isolamento de dados

**Branch**: `feat/003-accounts-auth` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

**Input**: `specs/003-accounts-auth/spec.md` (aprovado pelo Auditor no commit `a5c8128`)

## Summary

Contas, acessos e controle de tentativas passam a ficar no armazenamento da aplicação (`appdb`). O
backend nega tudo por padrão: um guarda global exige acesso válido e papel de administrador, e cada
exceção é declarada na própria rota. O acesso de operador e o `OPERATOR_SECRET` são removidos. O
primeiro administrador e a recuperação são um comando executado na máquina, que roda dentro do
contêiner do backend e escreve no armazenamento; como todo o estado de autenticação está lá, o efeito
vale com o backend em execução. A web troca o login de operador por login de conta e compõe a tela por
papel. Nenhuma dependência, serviço, porta ou segredo novo.

Detalhes: [research.md](./research.md), [data-model.md](./data-model.md),
[contracts/http-api.md](./contracts/http-api.md), [contracts/cli.md](./contracts/cli.md).

## Technical Context

**Language/Version**: TypeScript 6.0.3; Node `>=24.4.0 <25`

**Primary Dependencies**: as da 002; nenhuma nova (`node:crypto` para senha e tokens)

**Storage**: PostgreSQL 17.12 no `appdb`; etapa de estrutura 3 (`create-accounts`)

**Testing**: `pnpm test` (Vitest, `node --test`, sem Docker), `pnpm test:storage`,
`pnpm test:browser`, `pnpm test:environment`; `pnpm verify:real` obrigatório antes do PR

**Target Platform**: a da 002

**Project Type**: aplicação web em monorepo

**Performance Goals**: os da 002; operação de armazenamento com prazo de 3,5 s; uso retomado em até
30 s após a volta do armazenamento

**Constraints**: nenhum nome de acesso, senha ou token em log; sem senha recuperável; uma única porta
publicada, em loopback

**Scale/Scope**: um administrador, poucas contas, uma máquina

## Constitution Check

| Princípio | Situação | Como é atendido |
|---|---|---|
| I. Segredos Protegidos | PASS | nenhum segredo novo; um removido; senhas só como `scrypt` com sal; tokens só pelo hash; nada em resposta, log, build ou saída de comando |
| II. Privacidade das Mensagens | PASS | sessão e avisos só para a conta dona (administrador), conferido no backend a cada pedido; negação por padrão; coleta mínima; descarte periódico; só dados sintéticos |
| III. Fronteiras | PASS | comunicações abaixo, inclusive a dos comandos de máquina; nenhuma porta, rede ou volume novo; entrada validada |
| IV. Testes | PASS | todo comportamento com teste antes; inventário de rotas obriga cobrir cada operação; PostgreSQL, navegador e ambiente reais em comandos próprios |
| V. Ambiente Reproduzível | PASS | comandos `pnpm admin:create` e `pnpm admin:recover` documentados; sem passo oculto; sem mudança de imagem base ou de versão |
| VI. Simplicidade | PASS | sem dependência, serviço, ORM, roteador ou biblioteca de autenticação; nenhuma coluna de posse antecipando a 004 |

Reavaliado após o desenho: sem violações. `.claude/`, a constitution e `CLAUDE.md` não são alterados.

## Comunicações (constitution III)

Sem partes, redes ou portas novas. Alterações sobre `docs/architecture.md`:

| Quem inicia → destino | Finalidade | Protocolo | Autenticação |
|---|---|---|---|
| navegador → `web` → `backend` | login, conta, gestão, WhatsApp | HTTP em loopback e rede `edge` | cookie `account_session`; públicos: `GET /api/health` e `POST /api/session` |
| `backend` → `appdb` | além do da 002: contas, acessos e tentativas | PostgreSQL, rede `storage` | `app_backend` e `APP_DB_PASSWORD` |
| pessoa na máquina → Docker (`pnpm admin:*` → `docker compose exec backend node dist/admin.js`) | criar o administrador e redefinir a senha dele | API local do Docker; entrada e saída pelo terminal | acesso ao Docker da máquina (quem o tem já controla os dados) |
| processo do comando (dentro do `backend`) → `appdb` | ler e gravar a conta de administrador, acessos e tentativas | PostgreSQL, rede `storage` | a mesma do backend, vinda do ambiente do contêiner |

O comando **não** chama o backend em execução, não abre porta e não existe rota HTTP para criar ou
recuperar o administrador (FR-006). `evolution` → `backend` (avisos) permanece como na 002.

## Desenho

### Estado de autenticação no armazenamento (US1.9, FR-009)

Contas, acessos e tentativas ficam no `appdb`; o backend não guarda cópia em memória e consulta o
acesso a cada pedido protegido. Assim:

- sair, trocar, redefinir e desativar valem na operação seguinte (linhas apagadas na mesma transação);
- `pnpm admin:recover`, em outro processo, apaga em **uma transação** os acessos do administrador e o
  controle de tentativas dele e grava a senha nova: encerra acessos e remove o bloqueio com o backend
  em execução, sem reinício. Verificado em `pnpm test:storage` (dois clientes sobre o mesmo banco) e
  em `pnpm test:environment`;
- sem armazenamento não há como autorizar: `503 STORAGE_UNAVAILABLE`.

### Senhas, tokens e nomes

- Senha: `scrypt` do Node (N=32768, r=8, p=1, sal de 16 bytes, 32 bytes), formato
  `scrypt$N$r$p$sal$hash`, comparação em tempo constante, texto normalizado em NFC. Nome inexistente
  ou conta desativada passam por uma verificação de mesmo custo.
- Token de acesso: 32 bytes aleatórios; guarda-se SHA-256. Cookie `HttpOnly; SameSite=Strict;
  Path=/api; Max-Age=28800`, sem `Secure` (HTTP em loopback, como na 001). Validade fixa de 8 h, sem
  renovação.
- Chave do controle de tentativas: HMAC-SHA-256 do nome em minúsculas, com chave derivada de
  `APP_DB_PASSWORD` (fora do armazenamento). Trocar a senha do banco apenas zera as contagens.

### Limite de tentativas (US1.7, US5.3 a US5.5, FR-008)

Regra pura em `features/accounts/attempts.ts` (testada com relógio falso); atomicidade no
armazenamento (trava consultiva por chave, uma transação). Para cada senha conferida:

1. **reservar**: se bloqueado, ou falhas dos últimos 15 min + reservas pendentes >= 5, recusar com
   `TRY_LATER`, sem conferir e sem alterar o prazo;
2. conferir a senha (fora de transação);
3. **concluir**: sucesso zera as falhas; falha é registrada e, sendo a quinta, bloqueia por 15 min.

Reserva não concluída (queda ou armazenamento fora) deixa de valer em 60 s; resposta nesse caso é
`503`, nunca o resultado da senha. Bloqueio vencido recomeça a contagem. Login e senha atual usam a
mesma chave. Criar o acesso e trocar a senha são condicionados ao hash conferido e à conta ativa,
para uma desativação ou redefinição simultânea prevalecer.

### Autorização (FR-011 a FR-014, FR-016)

- Guarda global (`APP_GUARD`). Rota sem declaração exige **administrador com senha definitiva**.
  `@Public()`: `GET /api/health`, `POST /api/session`, `GET /health/ready`, webhook (autenticado pela
  origem). `@SignedIn()`: `GET`/`DELETE /api/session`, `PUT /api/session/password` (qualquer papel,
  inclusive com senha provisória).
- Ordem: `401` sem acesso válido; `403 PASSWORD_CHANGE_REQUIRED`; `403 FORBIDDEN` por papel. A recusa
  por papel acontece antes de procurar qualquer conta.
- Posse: há um administrador e ele é o dono da sessão e dos avisos (FR-014), então a posse é a regra de
  papel; a instância `operator` da Evolution e a tabela `notice` não mudam (a 004 decide o modelo).
- `GET /health/live` é **removida**: FR-011 só admite `/health/ready` sem login e o compose não a usa.
- Pedidos de outro site: permanece a proteção da 001 em todo `/api` que altera estado (cabeçalho
  `x-requested-with` e corpo JSON, sem CORS, cookie `SameSite=Strict`).
- Nomes nunca vão em URL (o log de erro do nginx cita a URL): a gestão de contas leva o nome no corpo.

### Descarte (FR-020)

Acesso encerrado é apagado na hora. Um serviço do backend apaga a cada 60 s os acessos expirados e os
controles de tentativas sem efeito (`expires_at`), ignorando armazenamento fora; cumpre os prazos de
24 h e de 5 min após a volta. `check:retention` passa a declarar as três tabelas e reprova formato
inesperado e linha vencida há mais de 24 h.

### Atualização a partir da 002 (FR-022)

Só a etapa 3 (cria tabelas; não toca `notice`), na transação do executor existente: falha desfaz tudo
e é repetida. O compose deixa de passar `OPERATOR_SECRET`; sobrar no `.env` é inofensivo. Ambiente sem
administrador fica saudável e continua contando avisos. Volta à 002 não é suportada.

### Interface web (FR-023)

Página única, sem roteador. `features/operator` vira `features/accounts`. Estados:

| Estado | Mostra |
|---|---|
| anônimo | estado público e login; sem administrador, aviso com o comando `pnpm admin:create` |
| senha provisória | somente troca de senha e sair |
| conta comum | nome de acesso, aviso de WhatsApp indisponível para a conta, troca de senha, sair |
| administrador | nome de acesso, sessão e pareamento, avisos, gestão de contas, troca de senha, sair |

A árvore autenticada é montada com `key` no nome da conta e desmontada ao sair ou em `401` (nada de
uma conta sobra para outra). `GET /api/session` é consultado a cada 10 s. Com `503`, a tela informa
armazenamento indisponível, não volta ao login como senha errada e tenta de novo. Nada é gravado no
armazenamento do navegador além do idioma. Textos novos em `en` e `es`; regras de cores, teclado,
contraste e 320 a 1920 pontos da 002.

## Project Structure

```text
apps/backend/src/
├── admin.ts                      # entrada do comando (novo arquivo solto permitido)
├── features/accounts/            # substitui features/operator
│   ├── index.ts  accounts.module.ts
│   ├── rules.ts  passwords.ts  tokens.ts  attempts.ts
│   ├── access.service.ts  session.controller.ts  access.guard.ts
│   ├── management.service.ts  accounts.controller.ts  purge.service.ts
│   └── admin-command.ts  terminal.ts
├── storage/                      # accounts.ts (interface), accounts-repository.ts,
│                                 # migrations/0003-create-accounts.ts
apps/web/src/features/accounts/   # substitui features/operator
infra/scripts/admin.mjs           # pnpm admin:create | admin:recover
infra/verify/scenarios/atualizacao-002.mjs
```

**Structure Decision**: a organização por área da 002, com a área `operator` substituída por
`accounts`. `admin.ts` é composição, como `main.ts`, e entra na regra de leiaute.

## Dependências e serviços novos (constitution VI)

Nenhum.

## Verificações e disco

Antes do PR: `pnpm run pipeline`, `pnpm check:env`, `pnpm check:secrets`, `pnpm check:retention`,
`pnpm verify:real`. Há cerca de 16 GB livres; abaixo de 1,5 GB, parar. Ambiente manual somente com
`COMPOSE_PROJECT_NAME=whatsapp-agent-002`; volumes `whatsapp-agent_*` intocáveis; nenhum
`docker ... prune`; sem projetos compose novos além dos descartáveis das verificações.

Medições humanas (SC-001, SC-005) e com número real estão em `docs/validacao-final.md`.

## Riscos

| Risco | Tratamento |
|---|---|
| `scrypt` usa 32 MB por conferência | no máximo 5 por nome; corpo e campos limitados; rede só local |
| muitos nomes distintos geram linhas de tentativa | expiram em 15 min; aceito em ambiente local (endurecimento é da 008) |
| nome ou senha em log do PostgreSQL por violação de unicidade | parâmetros de log da 002 (`terse`, sem instrução); verificado em `test:environment` |
| `.env` dos volumes `whatsapp-agent-002` está só no worktree da 002 | T056 descreve como proceder sem exibir valores |

## Complexity Tracking

Sem exceções à constitution.
