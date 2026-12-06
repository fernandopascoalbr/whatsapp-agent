# Checklist de qualidade do spec: 005-inbox

Revisado em 2026-12-06 (PO).

- [x] Sem decisões de stack, banco ou biblioteca no spec (só o que o produto exige)
- [x] Todas as histórias com critérios Dado/Quando/Então testáveis
- [x] Sem marcadores `[NEEDS CLARIFICATION]`; dúvidas decididas em Clarifications e `docs/decisoes.md`
- [x] Casos de erro, concorrência (chegada x redefinição, chegada x desativação, repetição, simultâneas) e armazenamento ou integração fora
- [x] Isolamento entre contas e papel do administrador
- [x] Privacidade: logs, dados sintéticos, serviço externo, URL e erros (constitution II)
- [x] Obrigações herdadas da 004 resolvidas: selagem do histórico, avisos visíveis, conta desativada
- [x] Retenção 30/180, apagamento verificável (`check:retention`), histórico anterior à conexão
- [x] Mídia enxuta com limites numéricos; grupos só leitura; resposta só individual
- [x] Substituições explícitas de requisitos anteriores e documentos a atualizar (FR-021)
- [x] Escopo da 006, 007 e 008 não antecipado; modelo preparado (FR-016)
- [x] Critérios de sucesso mensuráveis e independentes de tecnologia
- [x] Itens que dependem de pessoa ou número real em Assumptions (validação final)

Riscos para o Auditor: efeito da selagem sobre quem esquece a senha (aceito); definição de "sem
intervalo observável" na coleta (plano); limite de 2 MB e de quota (ajustáveis sem mudar o modelo).

Ciclo 2 (2026-12-06): tratados B1 a B3 e menores 1 a 9 do Auditor (FR-009, FR-012 a FR-014, FR-017, FR-021, FR-022, SC-005, SC-007, SC-010, Assumptions).

Ciclo 3 (2026-12-06): N1 (SC-010 no test:storage do verify:real), N2 (FR-009 só desfaz a selagem; US2.9 estado final), menores 1 a 5; FR-023 novo. Referências cruzadas conferidas (a numeração US2.9/US2.10 não é citada fora do spec).
