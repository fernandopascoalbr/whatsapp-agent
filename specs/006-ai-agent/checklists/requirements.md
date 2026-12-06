# Checklist de qualidade do spec: Agente de IA

Validado em 2026-12-06 pelo Product Owner.

- [x] Sem detalhes de implementação (frameworks, bancos, bibliotecas); a cifra é exigida como resultado (constitution I)
- [x] Foco em valor e no comportamento observável; escrito para quem decide o produto
- [x] Seções obrigatórias completas (Contexto, Clarifications, Stories, Edge Cases, FR, Entities, SC, Assumptions)
- [x] Nenhum marcador [NEEDS CLARIFICATION]; dúvidas decididas e registradas em Clarifications e `docs/decisoes.md`
- [x] Toda história tem critérios Dado/Quando/Então testáveis
- [x] Critérios de sucesso mensuráveis e sem tecnologia
- [x] Casos de borda e escopo (Fora de Escopo) delimitados; dependências (005) e suposições listadas
- [x] Requisitos de docs/produto.md cobertos: token próprio, Anthropic e OpenAI, prompts, horários, automático ou aprovação, nunca grupos nem contatos manuais, i18n en/es
- [x] Constitution: I (token cifrado, mascarado), II (dado enviado ao provedor declarado, com finalidade e aceite), III (só o backend chama o provedor), IV (provedores simulados), VI (sem RAG, simulador ou custo)
- [x] Sem decisão que exija bloqueio humano (sem gasto da plataforma, sem segredo real, sem perda de dados)

Pontos para o Auditor e o Tech Lead: base legal do envio a terceiros (pendência humana da 008); escolha de mensagem
editada como origem "plataforma"; contexto de 20 mensagens e 24 h como padrão fixo.
