# Auth & Privacy Checklist: Contas, login, administrador e isolamento

**Purpose**: Qualidade dos requisitos de acesso, isolamento, atualização e privacidade
**Created**: 2026-12-05
**Feature**: [spec.md](../spec.md)
**Review Ownership**: do revisor. `[x]` significa critério de qualidade do requisito satisfeito, não implementação concluída.

## Completude

- [ ] CHK001 Estão definidos todos os estados da conta e as transições permitidas para cada papel? [Completeness, Spec §FR-001, §FR-004]
- [ ] CHK002 Há requisito para criação e também para recuperação do primeiro administrador, incluindo confirmação de senha e execução repetida? [Completeness, Spec §US1, §FR-005]
- [ ] CHK003 Cada dado e operação existente da 001/002 tem dono ou classificação pública declarados? [Completeness, Spec §FR-011, §FR-014]
- [ ] CHK004 Os dados pessoais novos e o prazo de descarte de cada um estão declarados? [Completeness, Spec §FR-020]

## Clareza e consistência

- [ ] CHK005 A janela, a contagem, o fim e a remoção do bloqueio por tentativas são inequívocos? [Clarity, Spec §US1.7, §US5.3]
- [ ] CHK006 Os eventos que encerram acessos são consistentes entre histórias, requisitos e critérios de sucesso? [Consistency, Spec §FR-009, §SC-006]
- [ ] CHK007 As substituições de comportamento da 001 e da 002 estão explícitas? [Consistency, Spec §FR-015, §Edge Cases]
- [ ] CHK008 O que o estado público pode revelar está delimitado? [Clarity, Spec §FR-011]

## Cenários, erros e privacidade

- [ ] CHK009 Há requisitos para armazenamento e integração indisponíveis, sem liberar acesso nem confundir com credencial errada? [Coverage, Spec §Edge Cases]
- [ ] CHK010 Concorrência, interrupção de comando e resposta perdida estão cobertas? [Edge Case, Spec §Edge Cases]
- [ ] CHK011 A enumeração de contas é tratada em login, bloqueio e consulta de outra conta? [Coverage, Spec §FR-008, §US2.5]
- [ ] CHK012 A atualização da 002 define o que é preservado, o que é ignorado e o que ocorre em falha? [Recovery, Spec §US3, §FR-022]
- [ ] CHK013 Os limites do papel de administrador e o risco aceito da senha provisória estão documentados? [Assumption, Spec §FR-013, §Assumptions]

## Mensuração e escopo

- [ ] CHK014 Os critérios de sucesso são verificáveis com dados sintéticos e sem número real? [Measurability, Spec §SC-001 a §SC-006, §FR-021]
- [ ] CHK015 As fronteiras com as features 004 a 008 estão declaradas? [Dependency, Spec §Fora de Escopo]
