# Produto

Decisões do responsável pelo projeto (2026-12-05). São requisitos para todas as features.

## Contas e WhatsApp
- Várias contas. Cada usuário entra na plataforma com login e vê somente os próprios dados.
- Um número de WhatsApp por conta por enquanto. O modelo deve permitir vários por conta e várias
  conexões simultâneas na plataforma.

## Telas
- Conversas, contatos e mídias. Grupos somente para leitura.
- Resposta manual pela tela.

## Agente
- Responde automaticamente ou com aprovação, conforme a configuração.
- Nunca responde grupos nem contatos marcados para resposta manual.
- Prompts e horários configuráveis.
- Futuro, fora deste roadmap: base de conhecimento e RAG com fontes como estoque.

## IA e cobrança
- Token próprio: Anthropic e OpenAI.
- OpenRouter gerenciado pela plataforma, em modelo pré-pago. Sem gateway de pagamento: um
  administrador lança créditos e o consumo é descontado.

## Dados e ambiente
- Retenção de mensagens: 30 dias por padrão, configurável até 180.
- Roda 100% local com Docker Compose. CI/CD fica para depois.
- PostgreSQL.

## Interface
- i18n com inglês e espanhol, com todas as mensagens padronizadas nesses idiomas.
- Cores em tokens configuráveis. Responsiva. Tailwind com shadcn/ui.
