# Quickstart: validação da feature 002

Somente dados sintéticos. Contratos em [contracts/](./contracts/).

## Antes (nesta máquina)

```bash
df -h /                                          # mínimo 1,5 GB livres antes de build ou download
export COMPOSE_PROJECT_NAME=whatsapp-agent-002   # nunca usar os volumes whatsapp-agent_*
cp .env.example .env                             # no worktree; trocar os cinco segredos por valores sintéticos
```

Se `COMPOSE_PROJECT_NAME` não estiver exportado no mesmo comando, não execute `env:*`. Não executar
nenhum `docker ... prune`.

## Sem ambiente

```bash
pnpm install --frozen-lockfile
pnpm verify
```

Esperado: lint, testes e build passam sem Docker, rede ou `.env`.

## Armazenamento e navegador reais

```bash
pnpm test:storage
pnpm --filter @whatsapp-agent/web exec playwright install --only-shell chromium   # não baixa se já houver
pnpm test:browser
pnpm test:environment            # longo; também por cenário: pnpm test:environment novo
```

Esperado: tudo passa; nenhum contêiner, volume ou imagem `whatsapp-agent-verify*` ou
`whatsapp-agent-storage-test*` sobra. `test:environment` passa de 10 minutos: rodar em segundo plano
ou um cenário por vez.

## Ambiente

```bash
pnpm run pipeline
pnpm check:env && pnpm check:secrets && pnpm check:retention
pnpm env:down
```

Esperado: cinco partes `healthy`; conferências aprovadas.

## Metas de tempo (SC-011), a registrar no PR

| Meta | Como medir | Limite |
|---|---|---|
| subida seguinte | com imagens construídas: `pnpm env:down`, depois cronometrar `pnpm env:up` | 2 min |
| modo de desenvolvimento | `pnpm env:dev`; alterar um texto do catálogo e uma resposta do backend e cronometrar até refletir; desfazer | 10 s |

## Limpeza ao terminar

```bash
COMPOSE_PROJECT_NAME=whatsapp-agent-002 pnpm env:clean
```

Remover somente imagens `whatsapp-agent-002-*`.

## Resultados medidos

Preencher durante a implementação (data, comando, resultado).

### 2026-12-05: testes sem ambiente e violações propositais (T034)

| Comando | Condição | Resultado |
|---|---|---|
| `pnpm test` | sem `.env` (renomeado), `DOCKER_HOST=tcp://127.0.0.1:9` e saída de rede bloqueada por `sandbox-exec` (só loopback) | código 0: web 152, backend 164, infra 338 testes |

Violações temporárias, cada uma reprovada com arquivo e regra, e revertidas:

| Violação | Reprovação |
|---|---|
| área do backend importando parte interna de outra | `apps/backend/src/features/status/zz.ts: B1-area` |
| `shared/` do backend importando o armazenamento | `apps/backend/src/shared/zz.ts: B2-shared` |
| `fetch` fora de `shared/api/` na web | `apps/web/src/features/status/zz.ts: W3-api` |
| arquivo solto em `src/` da web | `apps/web/src/zz.ts: W5-layout` |
| texto escrito fora do catálogo | `literals`: `src/features/status/zz.tsx:1: texto em JSX` |
| mensagem vazia em um idioma | `catalog`: `es: notices.empty vazia` |

### 2026-12-05: metas de tempo (T047, SC-011)

Máquina de desenvolvimento (macOS arm64, Docker 28.3.2), projeto `whatsapp-agent-002`, imagens já
construídas.

| Meta | Como foi medida | Resultado | Limite |
|---|---|---|---|
| subida seguinte | `pnpm env:down` e `pnpm env:up` cronometrado | 13,6 s, cinco partes `healthy` | 2 min |
| desenvolvimento: texto do catálogo | `pnpm env:dev`; alterado `status.heading` em `en.ts`, até o Vite servir o texto novo | 0,6 s (desfeito em 0,6 s) | 10 s |
| desenvolvimento: resposta do backend | campo temporário em `/api/health`, até a resposta mudar | 1,8 s (desfeito em 1,5 s) | 10 s |

### 2026-12-05: gate final (T048), código em `c3b8008`

Mesma máquina, `COMPOSE_PROJECT_NAME=whatsapp-agent-002`, 15 GB livres.

| Comando | Resultado |
|---|---|
| `pnpm run pipeline` | código 0 em 27 s (com cache): web 185, backend 164, infra 346 testes, 0 falhas; cinco partes `healthy` |
| `pnpm check:env` | código 0: execução construída e desenvolvimento |
| `pnpm check:secrets` | código 0: 0 ocorrências |
| `pnpm check:retention` | código 0: tabelas da Evolution com 0 linhas, `app.public.notice` 0, `notices.json` ausente |
| `pnpm verify:real` | código 0 em 1358 s: armazenamento 14 testes; navegador 114 testes; ambiente `atualizacao` (80 s), `novo` (211 s), `indisponibilidade` (283 s), `prazo` (360 s) e `credencial` (392 s) |
| `git diff --name-only develop...HEAD` | sem `.claude/`, constitution ou `CLAUDE.md` |
| `git ls-files` | de arquivos de ambiente, só `.env.example` |

Limpeza: `pnpm env:down` feito e nenhum recurso `whatsapp-agent-verify*` ou
`whatsapp-agent-storage-test*` sobrou. `pnpm env:clean` e a remoção das imagens
`whatsapp-agent-002-*` **não foram feitos**: a execução foi negada pela permissão da sessão. Restam os
volumes `whatsapp-agent-002_*` e as imagens `whatsapp-agent-002-*`. Os recursos `whatsapp-agent_*`
(001) não foram tocados.

## Pendências humanas

Registradas em `docs/validacao-final.md` (FR-031).
