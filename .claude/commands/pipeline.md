---
description: Roda o fluxo completo PO → TL → Dev → TL para uma feature
argument-hint: <descrição da feature>
---

Você é o orquestrador. Não escreva spec, plano nem código: delegue aos subagentes.

Feature: $ARGUMENTS

1. **Constitution**: se `.specify/memory/constitution.md` ainda tiver placeholders, delegue ao `tech-lead`
   para criá-la a partir do contexto do projeto e do ai-memory.
2. **PO**: delegue ao subagente `po` com a descrição da feature.
   Se retornar BLOQUEADO, pare e me mostre as dúvidas.
3. **Gate humano**: mostre o resumo do spec e espere minha aprovação
   (pule este passo apenas se eu tiver escrito "--auto" na descrição).
4. **TL (PLANEJAR)**: delegue ao `tech-lead` no modo PLANEJAR.
   Se o analyze devolver problemas de requisito, volte ao passo 2 (máximo 2 vezes).
5. **Dev**: delegue ao `dev`.
6. **TL (REVISAR)**: delegue ao `tech-lead` no modo REVISAR.
   Se o veredito for AJUSTES NECESSÁRIOS, volte ao passo 5 (máximo 3 ciclos).
7. **TL (ABRIR PR)**: se o veredito final for APROVADO, delegue ao `tech-lead` no modo ABRIR PR.
8. Entregue o relatório final com a URL do PR e PARE. O merge é feito pelo humano.
