# Contrato: filtro de saída da Evolution (`infra/evolution/log-guard.mjs`)

Ponto de entrada da imagem derivada. Executa em `/evolution` o comando original
`/bin/bash -c ". ./Docker/scripts/deploy_database.sh && npm run start:prod"` com stdout e stderr em
pipe.

## Regra central

Nenhum byte vindo do processo filho é repassado, nem inteiro, nem em parte, nem como grupo
capturado. A saída contém somente as linhas abaixo; os únicos valores variáveis são números gerados
pelo próprio filtro ou pelo sistema operacional.

| Linha emitida | Quando |
|---|---|
| `evolution-guard: started` | filho iniciado |
| `evolution-guard: migrations applied` | linha contém `Migration succeeded` (uma vez) |
| `evolution-guard: migrations failed` | linha contém `Migration failed` ou `Prisma generate failed` |
| `evolution-guard: client generated` | linha contém `Prisma generate succeeded` (uma vez) |
| `evolution-guard: listening` | a porta 8080 passou a aceitar conexão (verificado pelo filtro, uma vez) |
| `evolution-guard: error reported (count=N)` | no máximo uma a cada 10 s, se houve linhas com o marcador `ERROR` |
| `evolution-guard: suppressed lines=N` | a cada 60 s, se N > 0, e no encerramento |
| `evolution-guard: exited code=N signal=S` | filho terminou |

## Comportamento

- Repassa `SIGTERM`/`SIGINT` ao grupo de processos do filho; sai com o código dele.
- Linhas arbitrariamente longas são consumidas com memória limitada.
- Falha interna do filtro encerra o contêiner (nunca há caminho de saída sem filtro).

## Teste (sem WhatsApp)

Um filho sintético escreve em stdout e stderr objetos multilinha, texto de QR, números e marcadores
sentinela, inclusive imitando as linhas reconhecidas e as do próprio filtro. Esperado: a saída casa
integralmente com o vocabulário acima e não contém nenhum sentinela.
