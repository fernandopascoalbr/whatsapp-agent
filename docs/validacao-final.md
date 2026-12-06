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
