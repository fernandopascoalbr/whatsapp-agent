# Relatório: 002-app-architecture

Data: 2026-12-05. Branch `feat/002-app-architecture`. Revisão do Tech Lead: **aprovada no ciclo 1**.
Tarefas: 47 de 48 concluídas; a T048 segue desmarcada (ver "Pendências humanas").

## O que foi entregue

Preparação da aplicação para as próximas features, sem nova função de produto.

- Organização: interface web e backend separados por área funcional (`status`, `operator`, `session`,
  `notices`) mais `shared`; backend com `storage` e `integrations`. Documentada em
  `docs/organization.md` e verificada por teste em `infra`.
- Idiomas: interface somente em inglês e espanhol, com catálogos TypeScript próprios, escolha de
  idioma lembrada no navegador, verificações de catálogo e de texto fora dele, e glossário em
  `docs/glossary.md`.
- Aparência: tokens de cor em um único arquivo, Tailwind 4 e componentes shadcn/ui copiados no
  repositório.
- Telas: uso de 320 a 1920 pontos, com leiaute, teclado e contraste cobertos pela suíte de navegador.
- Armazenamento da aplicação: segunda instância PostgreSQL (`appdb`) isolada por rede e credencial,
  etapas versionadas aplicadas na subida, registro de avisos movido para o banco com importação única
  do arquivo antigo (preservado) e troca de credencial por `pnpm env:rotate`.
- Verificações reais em comandos próprios, reunidas em `pnpm verify:real`.

## Decisões

Tomadas sem o humano; texto e motivo de cada uma em `docs/decisoes.md` (linhas da 002). Principais:

- O português sai da interface; sem preferência en ou es no navegador, vale o inglês.
- Somente o registro de avisos passa para o banco; acessos de operador seguem em memória.
- Instância PostgreSQL separada, com um único segredo novo (`APP_DB_PASSWORD`); a instância e o volume
  da Evolution ficam intocados.
- `pg` com executor próprio de etapas, sem ORM; i18n próprio, sem biblioteca.
- Banco indisponível não derruba o backend e não há confirmação falsa de aviso.
- O preflight não recusa `APP_DB_PASSWORD` igual a `POSTGRES_PASSWORD` nesta feature.
- Revisão aprovada com a limpeza Docker da T048 pendente como ação humana.

## Testes

Detalhes em `specs/002-app-architecture/quickstart.md`, seção "Resultados medidos". Testes usam
simulações da Evolution API.

Gate final (T048), executado sobre o código em `c3b8008`:

| Comando | Resultado |
|---|---|
| `pnpm run pipeline` | código 0 em 27 s (com cache): web 185, backend 164, infra 346 testes, 0 falhas; cinco partes `healthy` |
| `pnpm check:env` | código 0: execução construída e desenvolvimento |
| `pnpm check:secrets` | código 0: 0 ocorrências |
| `pnpm check:retention` | código 0: tabelas da Evolution com 0 linhas, `app.public.notice` 0, `notices.json` ausente |
| `pnpm verify:real` | código 0 em 1358 s: armazenamento 14 testes; navegador 114 testes; ambiente `atualizacao`, `novo`, `indisponibilidade`, `prazo` e `credencial` |

Depois de `c3b8008` entraram somente documentação, o merge da `develop` e as mudanças em `.claude/`
vindas dela; o `verify:real` não foi repetido.

Outras medições:

- `pnpm test` sem `.env`, sem Docker e com saída de rede bloqueada (T034): código 0, web 152, backend
  164, infra 338 testes na ocasião.
- Violações propositais de organização e de catálogo foram reprovadas com arquivo e regra, e
  revertidas.
- Subida seguinte em 13,6 s (limite 2 min); no modo de desenvolvimento, texto do catálogo em 0,6 s e
  resposta do backend em 1,8 s (limite 10 s).

## Pendências humanas

Registradas em `docs/validacao-final.md`; nenhuma foi marcada.

- Revisar os textos da interface em inglês e espanhol e o glossário (FR-031).
- Conferir a aparência em navegador de uso real, em celular e computador, nos dois idiomas (FR-031).
- Pessoa de fora do projeto ir do clone ao ambiente saudável, só com o README, em até 15 minutos
  (FR-031, 001 SC-001).
- T048: a limpeza do ambiente `whatsapp-agent-002` foi **negada pela permissão da sessão**. Restam os
  volumes `whatsapp-agent-002_*` (dados sintéticos) e as imagens `whatsapp-agent-002-*`. Em um clone
  com `.env` preenchido, rodar `COMPOSE_PROJECT_NAME=whatsapp-agent-002 pnpm env:clean` (sem a
  variável, o comando apagaria os dados de `whatsapp-agent_*`), remover somente as imagens
  `whatsapp-agent-002-*` e então marcar a T048.
- Segue aberta da 001 (T047): pareamento com um número real.
