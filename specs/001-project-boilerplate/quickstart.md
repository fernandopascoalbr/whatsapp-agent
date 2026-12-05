# Quickstart: validação da feature

Comandos em [contracts/environment.md](./contracts/environment.md). Somente dados sintéticos em
evidências. `URL` = `http://localhost:8080`.

## 1. Preparar e subir (US1; SC-001, SC-002)

1. Clone limpo; `pnpm install --frozen-lockfile`.
2. `cp .env.example .env` e trocar os quatro segredos.
3. `pnpm env:up` → termina com sucesso; `pnpm env:ps` mostra quatro partes `healthy`; `URL` abre.
4. Remover `OPERATOR_SECRET` (e, em outra tentativa, voltar ao valor de exemplo) → falha citando o
   nome, sem valor.
5. `pnpm env:down` e `pnpm env:up` → saudável, dados preservados. `pnpm env:clean` e `env:up` → vazio.
6. Ocupar a porta → falha citando a porta; resolver com `WEB_PORT`.

## 2. Ligações (US2; SC-005)

| Ação | Página esperada em até 1 min |
|---|---|
| tudo no ar | backend disponível, integração disponível |
| `docker compose stop evolution` / `start` | integração indisponível / volta sozinha |
| `docker compose stop backend` / `start` | "backend indisponível" / volta sozinha |
| `EVOLUTION_API_KEY=chave-errada-ficticia docker compose up -d --no-deps backend` | integração não autenticada; chave ausente de página, resposta e logs. Restaurar com `pnpm env:up` |

No navegador, todas as chamadas vão para a origem da interface (`/` e `/api/`).

## 3. Verificação e modos (US4; SC-006, SC-013)

1. `pnpm lint`, `pnpm test`, `pnpm build` passam sem `.env`.
2. Introduzir, um por vez em cada pacote, teste falho, erro de tipo e violação de lint → o comando
   falha citando o pacote. Reverter.
3. Versão errada de runtime: em um contêiner `node:22.22.3-alpine` com cópia do repositório e pnpm
   12.8.1, a instalação falha citando `>=24.4.0 <25`.
4. Alterar um `package.json` sem atualizar o lockfile → `pnpm install --frozen-lockfile` falha.
5. `pnpm env:dev`: alterar texto na web e resposta no backend → valem em até 10 s.
6. `pnpm env:up`, alterar código → nada muda até novo `env:up`.
7. `pnpm run pipeline` completa sem serviço remoto de verificação ou publicação.

## 4. Fronteiras e documentação (US5; SC-007, SC-008)

1. `pnpm check:env` → somente `127.0.0.1:<WEB_PORT>` publicada; sem imagem sem versão ou `latest`.
2. `curl -s -o /dev/null -w '%{http_code}' URL/api/whatsapp/session` → `401`.
3. `curl -s -X POST URL/webhooks/evolution` → não chega ao backend (contagem inalterada).
4. `docker compose exec web wget -S -O- --post-data='{}' http://backend:3000/webhooks/evolution`
   → `401`.
5. `pnpm check:secrets` → zero ocorrências.
6. Logs da Evolution contêm somente linhas `evolution-guard:`.

## 5. Roteiro manual com número real (US3; SC-009, SC-010, SC-012)

Roteiro completo em `docs/whatsapp-pairing.md`. Preferir número de teste.

| Passo | Esperado |
|---|---|
| sem login, `GET /api/whatsapp/*` | `401` |
| segredo errado / certo | negado sem detalhes / painel |
| parear e ler o QR | `connected` em até 3 min |
| enviar ao número, de outro aparelho, o texto sintético `TESTE-SINTETICO-001` | `messages.upsert` incrementa em até 30 s, sem conteúdo ou contato |
| parear de novo | recusado |
| `env:down`, `env:up` | volta `connected` sem QR |
| `pnpm check:retention` | tabelas proibidas com 0; `notices.json` só com tipos e horários |
| `pnpm env:logs` + busca por `TESTE-SINTETICO-001` | zero ocorrências |
| `pnpm check:secrets` | zero ocorrências |
| inspecionar os logs de todas as partes | sem conteúdo, nomes, números, QR ou segredos |
| desconectar; enviar outra mensagem | `disconnected`; contagem não muda |
| parear, remover o dispositivo no celular | `disconnected`; novo pareamento possível |
| deixar o QR expirar | novo QR sem reiniciar |

Evidência: somente passa/falha por passo; sem capturas de QR, números ou conteúdo.
