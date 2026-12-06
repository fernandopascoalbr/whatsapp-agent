# Research: Arquitetura da Aplicação

## R1. Onde fica o armazenamento da aplicação

- **Decisão**: segunda instância PostgreSQL (`appdb`), com volume e rede próprios.
- **Motivo**: o usuário `evolution` é o superusuário inicial da instância da 001 e não pode perder o
  atributo; um superusuário alcança qualquer banco da própria instância, então o isolamento nos dois
  sentidos é impossível dentro dela sem criar um segundo superusuário e rebaixar a integração. A
  instância separada não toca o volume da 001 (FR-022) e isola por credencial e por rede.
- **Rejeitado**: outro banco na mesma instância (viola FR-019); criar novo superusuário e alterar o
  `evolution` (impossível para o usuário de bootstrap, e arrisca dados).
- **Custo**: um contêiner a mais e algumas dezenas de MB de memória e disco. Mesma imagem base.

## R2. Credencial administrativa

- **Decisão**: nenhuma em configuração. Administração apenas pelo soquete local dentro do `appdb`;
  superusuário `appdb_admin` com senha anulada.
- **Motivo**: FR-020 admite a credencial "somente se necessária". Quem tem acesso ao Docker já tem
  acesso total; um segredo a mais não protegeria nada e precisaria ser guardado e trocado.
- `POSTGRES_INITDB_ARGS="--auth-local=trust --auth-host=scram-sha-256"`: conexões TCP, inclusive de
  `127.0.0.1`, exigem senha.

## R3. Provisionamento

- **Decisão**: processo em segundo plano no próprio `appdb` (`start.sh` dispara `provision.sh` e faz
  `exec docker-entrypoint.sh`), com `init: true`.
- **Motivo**: é idempotente, repete até conseguir e roda a cada início.
- **Rejeitado**: `/docker-entrypoint-initdb.d` (roda só no volume vazio; falha no meio exige
  intervenção); serviço avulso de preparação (se o backend dependesse dele, a falha impediria o
  backend de responder; sem dependência, `up --wait` trata mal contêiner que termina); backend com a
  credencial administrativa (proibido por FR-019).
- Detalhes: esperar `pg_isready -h 127.0.0.1` (o servidor temporário do `initdb` não escuta TCP);
  `psql` com `\getenv` para a senha não ir à linha de comando; saída do `psql` descartada.

## R4. Cliente e evolução da estrutura

- **Decisão**: `pg` e executor próprio de poucas dezenas de linhas.
- **Motivo**: FR-021 pede ordem, uma vez, atomicidade e recusa de versão mais nova; a importação é uma
  etapa com código. Uma tabela e uma importação não justificam ORM (constitution VI). A feature que
  tiver modelo de dados maior pode revisar.
- **Rejeitado**: Prisma, TypeORM, Drizzle, node-pg-migrate.
- Etapas em TS para não depender de cópia de `.sql` no build.

## R5. Prazos de uso e gravação incerta

- **Decisão**: prazo único de 3,5 s por operação, transação explícita na gravação, conexão destruída no
  estouro.
- **Motivo**: FR-024 e a nota do Auditor: resposta dentro de 4 s não é falha; a margem de 0,5 s cobre
  HTTP e repasse. Uma instrução em `autocommit` enviada a um servidor congelado poderia ser executada
  depois; com `BEGIN` separado, um servidor sem resposta nunca recebe a gravação.

## R6. Saúde e prazo de 3 minutos

- **Decisão**: `start_period` 165 s, intervalo 2 s, 3 tentativas; `--wait-timeout 175`; build separado.
- **Motivo**: `up --wait` falha assim que um contêiner fica não saudável; falhas dentro do
  `start_period` não contam e um sucesso marca saudável na hora. O relógio de `--wait-timeout` não
  inclui o build quando ele é um comando separado. O comportamento real é conferido por teste.
- Nas bordas há necessariamente folga: o armazenamento precisa estar acessível até cerca de 160 s para
  haver tempo de preparar e verificar antes dos 180 s.

## R7. Idiomas

- **Decisão**: catálogos TS próprios (`es` tipado pelas chaves de `en`), contexto React, `Intl`.
- **Motivo**: dois idiomas, cerca de quarenta mensagens, sem plural nem carregamento remoto.
- **Rejeitado**: react-i18next, FormatJS.
- Texto fora do catálogo: duas verificações complementares, análise da árvore sintática com o
  TypeScript já instalado e renderização com um catálogo de marcadores.

## R8. Aparência

- **Decisão**: Tailwind 4 com `@theme` em hexadecimal, `--color-*: initial`; componentes shadcn/ui
  escritos no repositório (Button, Input, Label, Card, Alert, Table, Badge), sem Radix.
- **Motivo**: `docs/produto.md`; hexadecimal permite calcular contraste sem biblioteca; os componentes
  usados são elementos nativos.
- **Rejeitado**: CLI do shadcn no build (download em tempo de construção sem necessidade).

## R9. Verificação em navegador

- **Decisão**: `@playwright/test` 1.63.0, somente `chromium-headless-shell`, contra `vite preview` com
  `/api/` simulado.
- **Motivo**: happy-dom não calcula leiaute; a revisão 1243 já está no cache desta máquina (disco).
- **Rejeitado**: usar o Chrome instalado (não reprodutível); três motores (disco); axe (o contraste é
  calculado no próprio teste).

## R10. Regras de dependência

- **Decisão**: teste próprio em `infra/test/boundaries.test.mjs` sobre os `import`.
- **Motivo**: precisa nomear arquivo e regra (FR-003), sem dependência nova.
- **Rejeitado**: eslint-plugin-boundaries, dependency-cruiser.

## R11. Atualização a partir da 001

- **Decisão**: o cenário de teste constrói o código real da 001 (`git archive ca4af61`) no projeto
  compose `whatsapp-agent-verify`, gera dados sintéticos e sobe o código atual sobre os mesmos volumes.
- **Motivo**: é a única forma fiel de provar FR-022, SC-005 e SC-012 sem tocar os volumes reais desta
  máquina. As camadas reaproveitam o cache.
- `backend_data` passa a somente leitura: o arquivo antigo não pode ser alterado (FR-023), e voltar ao
  código da 001 continua possível.
