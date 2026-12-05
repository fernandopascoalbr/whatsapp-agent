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

## Pendências humanas

Registradas em `docs/validacao-final.md` (FR-031).
