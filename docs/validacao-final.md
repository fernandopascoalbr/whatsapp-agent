# Validação final (humana)

Itens que dependem de pessoa, conta ou chave reais. Agentes acrescentam itens e não os marcam.

- [ ] 001 / T047: ler o QR code com um número real e executar o roteiro de `docs/whatsapp-pairing.md`
  (SC-009, SC-010, SC-012; cenários 5, 6, 8, 9 e 10 da US3). Adiada para o final por decisão do
  responsável em 2026-12-05.
- [ ] 002 / FR-031: revisão humana dos textos da interface em inglês e em espanhol
  (`apps/web/src/shared/i18n/messages/`) e do glossário (`docs/glossary.md`): naturalidade, termos
  iguais para o mesmo conceito e concordância (SC-001, US1.8).
- [ ] 002 / FR-031: conferir a aparência em um navegador de uso real, em celular e computador: estado,
  entrada (desde a 003, o login por conta), painel, QR code, alertas e avisos, nos dois idiomas (as suítes cobrem
  leiaute e contraste, não o julgamento visual).
- [ ] 002 / FR-031 (001 SC-001): uma pessoa que não participou do projeto vai do clone ao ambiente
  saudável, só com o README, em até 15 minutos.
- [ ] 002 / T048: limpeza dos recursos Docker de teste desta feature, não feita porque a permissão da
  sessão a negou. Restam os volumes `whatsapp-agent-002_*` (somente dados sintéticos) e as imagens
  `whatsapp-agent-002-*`. Em um clone com `.env` preenchido, rodar
  `COMPOSE_PROJECT_NAME=whatsapp-agent-002 pnpm env:clean` (sem a variável, o comando apagaria os dados
  de `whatsapp-agent_*`) e remover somente as imagens `whatsapp-agent-002-*`.
- [ ] 003 / SC-001: em ambiente já saudável, uma pessoa segue só o README, cria o administrador
  (`pnpm admin:create`, conferindo que a senha não aparece no terminal) e faz o primeiro login em até
  3 minutos.
- [ ] 003 / SC-005: com pessoas, o administrador cria uma conta e a outra pessoa entra e troca a senha
  provisória em até 3 minutos no total.
- [ ] 003 / número real (reescrito na 004): executar o roteiro de `docs/whatsapp-pairing.md` com login do
  administrador (parear, ver a sessão e os avisos, desconectar) e conferir que uma conta comum, com a
  própria conexão, não vê nada disso, e que o administrador não vê a dela.
- [ ] 003 / número real: atualizar um ambiente da 002 com número pareado (a partir da 004, a sessão e
  os avisos ficam com o administrador e a conta comum ganha a área própria), criar o administrador e
  confirmar que a sessão continua, sem novo pareamento, e que os avisos permanecem (US3.1).
- [ ] 003: revisão humana dos textos novos em inglês e em espanhol (login, troca de senha e gestão de
  contas) e do glossário (`docs/glossary.md`).
- [ ] 003 / T056: limpeza do ambiente de verificação manual `whatsapp-agent-003` (volumes e imagens
  `whatsapp-agent-003*`, somente dados sintéticos; contêineres já removidos por `env:down`). No
  worktree `.worktrees/003-accounts-auth`, que guarda o `.env` sintético dele, rodar
  `COMPOSE_PROJECT_NAME=whatsapp-agent-003 pnpm env:clean` (sem a variável, o comando apagaria os dados
  de `whatsapp-agent_*`), remover somente as imagens `whatsapp-agent-003-*` e apagar o `.env`.
- [ ] 004 / números reais: dois números reais isolados, cada um pareado em uma conta distinta; conferir
  que os avisos e a sessão de cada conta são somente dela e que nenhuma conta enxerga a da outra
  (roteiro 15 a 17 de `docs/whatsapp-pairing.md`; SC-001, SC-002).
- [ ] 004 / número real: atualizar um ambiente da 003 já pareado e conferir que a sessão continua, sem
  novo pareamento, com o administrador, e que a conta comum tem a própria área, vazia (US3.1).
- [ ] 004 / número real: redefinir a senha de uma conta pareada, confirmar a redefinição na interface e
  conferir no celular que o aparelho deixou de estar vinculado (roteiro 18); remover pelo celular uma
  sessão e conferir que a conta volta a poder parear (roteiro 19).
- [ ] 004 / SC-007: revisão humana dos textos novos em inglês e em espanhol (área de WhatsApp da conta
  comum, aviso de privacidade, confirmação da redefinição) e do glossário (`docs/glossary.md`:
  conexão, vínculo, resíduo).
- [ ] 004 / limpeza: não há ambiente manual nem projeto compose persistente desta feature; os cenários
  de `pnpm test:environment` removem os projetos `whatsapp-agent-verify-*`. Se algum sobrar por falha da
  limpeza, removê-lo com `docker compose -p whatsapp-agent-verify-<cenário> down --volumes --rmi local`.
- [ ] 005 / FR-001 a FR-004, 008: revisão jurídica e de base legal, por exemplo LGPD, de guardar conteúdo
  de terceiros (mensagens, contatos e imagens) antes de qualquer uso real. O aviso de privacidade do
  aceite e a promessa de retenção precisam dessa revisão. Só a conta com aceite vigente tem coleta.
- [ ] 005 / SC-008: receber e responder com número real, seguindo a seção "Caixa de entrada com mensagens
  reais" de `docs/whatsapp-pairing.md` (passos 2 a 5). Nada é marcado sem o teste com aparelho real.
- [ ] 005 / SC-005: retenção no uso real: com mensagens reais, conferir que o conteúdo vencido some na hora
  e é apagado em até 1 hora (passos 6 e 8 do roteiro).
- [ ] 005 / FR-010: histórico selado após redefinir a senha de uma conta real: o histórico anterior não
  aparece mais e a data da redefinição aparece nos ajustes (passo 7 do roteiro).
- [ ] 005 / FR-022: resíduo físico e identificadores em `evolution_instances`: conferir, depois de
  `pnpm env:clean` ou de remover a instância, o que sobra no armazenamento e no volume. O que
  `pnpm check:retention` não prova está em `docs/architecture.md`.
- [ ] 005 / FR-020, FR-021: revisão humana dos textos novos em inglês e espanhol, en/es (caixa de entrada, aceite,
  retenção, selagem, resposta manual, não confirmado) e do glossário (`docs/glossary.md`), incluindo a
  promessa de retenção mostrada na tela.
- [ ] 005 / grupos e imagens: após novo pareamento de uma conexão da 004, conferir que nomes de grupos e
  imagens passam a ser guardados (passos 3 e 4 do roteiro).
- [ ] 005 / limpeza: `pnpm env:clean` e a remoção de volumes ou imagens desta feature ficam para o humano,
  com `COMPOSE_PROJECT_NAME` próprio; não tocar nos volumes `whatsapp-agent_*`.
- [ ] 006 / modelos padrão: conferir com tokens reais que `DEFAULT_MODELS` (`claude-sonnet-4-5`, `gpt-4o-mini`,
  mostrados em `GET /api/agent`) ainda existem nos provedores e trocar se algum foi aposentado.
- [ ] 006 / FR-001, FR-002, FR-004: prova com token real da Anthropic e da OpenAI: salvar (validação
  do token), ligar o agente com aceite, receber um gatilho de contato real e conferir o rascunho ou o
  envio automático. Nenhum token é colocado em teste, log ou documento.
- [ ] 006 / FR-010, FR-011: envio com número real: aprovar um rascunho e conferir no celular que a
  resposta chegou, sem edição (origem `agente`) e com edição (origem `plataforma`), seguindo a seção
  "Caixa de entrada com mensagens reais" de `docs/whatsapp-pairing.md`.
- [ ] 006 / AI_TOKEN_KEY: adicionar `AI_TOKEN_KEY` ao `.env` existente (`openssl rand -hex 32`, 64
  caracteres hexadecimais). Sem ela o agente fica indisponível. Não rotacionada por `pnpm env:rotate`;
  trocá-la invalida os tokens salvos. Quem faz isso é a pessoa, sem copiar o `.env` para o repositório.
- [ ] 006 / FR-019, SC-007: revisão humana dos textos novos em inglês e espanhol (cartão do agente, aviso
  de aceite, aprovação, registro, pendentes) e do glossário (`docs/glossary.md`, seção "Agente de IA").
- [ ] 006 / base legal e LGPD: a base legal e a revisão jurídica do envio de conteúdo de terceiros ao
  provedor de IA ficam como pendência da 008 (hardening); a 006 não as declara concluídas.

## 006 / resultados automatizados da fase 10 (commit final b573c6b; depois dele só mudam documentos)

Executados com provedor simulado (`infra/verify/compose.agent.yaml`); nenhum provedor real alcançado.

- `pnpm test:environment agente atualizacao-005`: código 0 (agente 177 s, atualizacao-005 66 s). Cobre token
  recusado e provedor fora (nada gravado), cifra (sentinela do token em hex, base64 e texto ausente de todas as
  colunas de todas as tabelas), rascunho aprovado, automático, grupo, manual e fora da janela (0 chamadas ao
  simulado), erros forçados `quota`, `invalid_response`, `timeout` e `auth` (esta pausa e a retomada funciona),
  varredura de logs de `appdb`, `backend`, `web`, `evolution` e `postgres`, `check:env`, `check:secrets` (com
  `AI_TOKEN_KEY`) e `check:retention` reais depois do cenário (SC-001, SC-002, SC-004, SC-007).
- Atualização da 005 (merge 453ece4): dados e vínculo preservados, agente desligado, "chave ausente" sem
  `AI_TOKEN_KEY` (503 `AI_KEY_MISSING`, `available=false`) e token aceito depois dela (US7.4).
- `pnpm test:storage`: 32 arquivos, 381 testes, código 0, incluindo `agent-limits-concurrency` (SC-008),
  `agent-race-matrix` (SC-001) e o novo `agent-runner-real` (AgentRunner real sobre o PostgreSQL real).
- Limite do que foi provado: a instância do cenário não está conectada, então o envio automático e a aprovação
  terminam em recusa ou falha estável; a entrega real continua na pendência de número real acima.
- `pnpm verify:real` (commit final b573c6b): código 0 (storage 32 arquivos e 381 testes, browser 333, environment
  completo: atualizacao, atualizacao-002 a -005, novo, indisponibilidade, prazo, credencial, conexoes,
  caixa-de-entrada e agente, todos ok). A suíte web (`pseudo-locale.test.tsx`) não precisou de reexecução isolada.
