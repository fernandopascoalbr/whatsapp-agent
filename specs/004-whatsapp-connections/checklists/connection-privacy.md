# Connection & Privacy Checklist: Conexão de WhatsApp por conta

**Purpose**: Qualidade dos requisitos de posse, isolamento, simultaneidade, falhas e atualização
**Created**: 2026-12-05
**Feature**: [spec.md](../spec.md)
**Review Ownership**: do revisor. `[x]` significa critério de qualidade do requisito satisfeito, não implementação concluída.

## Completude e clareza

- [ ] CHK001 "Conexão" e "vínculo" estão definidos e usados sem ambiguidade? [Clarity, Spec §Contexto, §Key Entities]
- [ ] CHK002 Está definido quem possui cada dado existente e novo, inclusive antes de haver administrador? [Completeness, Spec §FR-001, §FR-013]
- [ ] CHK003 O limite de uma conexão por conta está separado da capacidade futura de várias, sem pedir nada dela agora? [Clarity, Spec §FR-002, §Fora de Escopo]
- [ ] CHK004 O que o administrador pode saber sobre conexões alheias está delimitado? [Consistency, Spec §FR-005, §US2.3]

## Isolamento e privacidade

- [ ] CHK005 Há requisito para QR code, avisos e alertas em troca de conta no mesmo navegador e para respostas atrasadas? [Coverage, Spec §US2.5, §FR-006]
- [ ] CHK006 A atribuição de avisos e o destino de aviso sem conexão correspondente são inequívocos? [Clarity, Spec §FR-007, §US2.6]
- [ ] CHK007 Identificadores, logs, retenção por conexão e informação à pessoa antes de parear estão cobertos? [Completeness, Spec §FR-008, §FR-009, §Assumptions]
- [ ] CHK008 O risco da senha provisória está reavaliado, com o que resta aceito e a obrigação da 005? [Assumption, Spec §Clarifications, §FR-010, §Assumptions]

## Simultaneidade e falhas

- [ ] CHK009 Cada corrida relevante tem resultado esperado testável (mesma conta, contas distintas, redefinição e troca de senha)? [Measurability, Spec §US4.4, §US4.6, §US4.7, §Edge Cases, §SC-004]
- [ ] CHK010 O comportamento sem armazenamento e sem integração está definido por operação, inclusive a falha parcial da redefinição? [Coverage, Spec §Edge Cases, §FR-010]
- [ ] CHK011 O efeito de cada ato sobre a conta (desativar, reativar, redefinir, trocar, recuperar, sair) sobre vínculo e avisos é consistente? [Consistency, Spec §FR-010, §FR-011]

## Atualização, escopo e rastreabilidade

- [ ] CHK012 A atualização da 003 define o que é preservado, o que as contas comuns recebem e o que ocorre em falha ou repetição? [Recovery, Spec §US3, §FR-013]
- [ ] CHK013 Todas as substituições de requisitos de 001 e 003 estão explícitas e sem contradição? [Traceability, Spec §Substituições de requisitos anteriores]
- [ ] CHK014 Os documentos a atualizar e as pendências humanas estão listados? [Completeness, Spec §FR-017, §Assumptions]
- [ ] CHK015 Nada das features 005 a 008 é exigido? [Dependency, Spec §Fora de Escopo]

## Achados do Auditor (ciclo 1)

- [ ] CHK016 O isolamento entre abas do mesmo navegador é testável para leitura, renovação do QR code e ações? [Coverage, Spec §US2.7, §FR-006, §SC-004]
- [ ] CHK017 Toda recusa determinável antes de agir na redefinição deixa vínculo e conta intactos? [Completeness, Spec §US4.9, §FR-010]
- [ ] CHK018 Para parear e desconectar, o fim do acesso antes e depois do efeito e a proteção do vínculo posterior são inequívocos? [Clarity, Spec §US4.7, §US4.10, §US4.11, §FR-018]
- [ ] CHK019 A exceção do registro visível após redefinição e a informação antes de parear são coerentes? [Consistency, Spec §FR-005, §FR-009]
- [ ] CHK020 Conta desativada, dados anteriores ao administrador e atualização sem integração têm comportamento definido? [Edge Case, Spec §FR-001, §FR-011, §US3.6, §US4.12]
- [ ] CHK021 Aviso, confirmação e respostas da redefinição não distinguem conta com e sem vínculo? [Clarity, Spec §US4.2, §FR-010]

## Achados do Auditor (ciclo 2)

- [ ] CHK022 O resultado de pedido abandonado executado depois (parear, desconectar, redefinir, reinício) é observável, exequível e limitado no tempo de bloqueio? [Measurability, Spec §FR-019, §US4.13 a §US4.17, §SC-004]
- [ ] CHK023 Nenhuma garantia depende de a integração cancelar ou remover algo, e o risco residual está declarado? [Consistency, Spec §Contexto, §FR-010, §SC-005, §Assumptions]
- [ ] CHK024 "Vínculo vigente", "resíduo" e "acionar" são usados sem contradição, inclusive na aceitação de avisos? [Clarity, Spec §Contexto, §FR-007, §FR-018]
- [ ] CHK025 Fim do acesso entre etapas, redefinição em espera e prazo de troca entre abas estão delimitados? [Edge Case, Spec §FR-018, §US4.7, §US4.10, §US2.7]
