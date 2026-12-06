# Relatório: 006-ai-agent

Branch `feat/006-ai-agent`. Revisão do Tech Lead: pendente (esta etapa só fecha o relatório).
Tarefas: 48 de 48 concluídas (`specs/006-ai-agent/tasks.md`).

## O que foi entregue

Agente de IA por conexão de WhatsApp, desligado por padrão.

- Token de IA por conta e provedor, cifrado (AES-256-GCM, chave `AI_TOKEN_KEY` no `.env`), validado ao salvar.
- Aceite versionado do envio de dados ao provedor; modos aprovação (padrão) e automático.
- Regras de nunca responder (grupo, contato manual, janela, desligado, pausa) reavaliadas antes do provedor e do envio.
- Rascunhos com aprovação, edição e expiração; registro de execuções, contatos manuais, pendentes e retenção.
- Tetos de 6 respostas por conversa e 30 por conexão por hora; falha de autenticação pausa o agente.
- Redefinição de senha por outra pessoa remove tokens e desliga o agente.
- Interface em três idiomas e documentação (README, arquitetura, glossário, roadmap).

## Decisões

Texto e motivo em `docs/decisoes.md` (linhas da 006, de 2026-12-06).

## Testes

Todos com código 0 no commit `b573c6b` (depois dele só mudam documentos).

| Comando | Resultado |
|---|---|
| `pnpm test:storage` | 32 arquivos, 381 testes |
| `pnpm test:browser` | 333 testes |
| `pnpm verify:real` | código 0, todos os cenários ok (inclui `agente` e `atualizacao-005`) |

Os testes usam simulações da Evolution API e dos provedores de IA; nenhum provedor real foi alcançado.

## Desvios e limites

- A instância dos cenários não está conectada: envio automático e aprovação terminam em recusa ou falha
  estável; a entrega real depende de número real (pendência humana).
- Nenhum provedor de IA real foi exercitado.

## Pendências humanas

Registradas em `docs/validacao-final.md` (itens da 006, não marcados): `AI_TOKEN_KEY` no `.env`, token e provedor
reais, número real, revisão dos textos em inglês e espanhol e do glossário, base legal e LGPD (pendência da 008).
Seguem abertas as pendências anteriores (001 a 005).
