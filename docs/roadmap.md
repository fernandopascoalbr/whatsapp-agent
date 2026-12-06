# Roadmap

Status: `pendente`, `em andamento`, `concluída`, `bloqueada`.

| Feature | Entrega | Depende de | Status |
|---|---|---|---|
| 001-project-boilerplate | Ambiente, comunicação, comandos e pareamento | - | concluída |
| 002-app-architecture | Organização do React e do Nest, i18n (en, es), tokens de tema, Tailwind e shadcn/ui, responsividade, acesso ao banco | 001 | concluída |
| 003-accounts-auth | Contas, login, administrador e isolamento de dados | 002 | concluída |
| 004-whatsapp-connections | Conexão por conta, uma por enquanto, modelo para várias | 003 | em andamento |
| 005-inbox | Conversas, contatos, mídias, grupos para leitura, resposta manual e retenção. Obrigação herdada da 004: antes de guardar conversas ou conteúdo, proteger o histórico contra senha definida pelo administrador e reavaliar a coleta em conta desativada | 004 | pendente |
| 006-ai-agent | Anthropic e OpenAI com token próprio, prompts, horários, automático ou aprovação, contatos manuais | 005 | pendente |
| 007-openrouter-prepaid | OpenRouter gerenciado, créditos e consumo | 006 | pendente |
| 008-hardening | Segurança, privacidade, documentação e roteiro de validação final | 007 | pendente |

O projeto está pronto quando todas estiverem `concluída`, com `pnpm verify` e `pnpm env:up` passando
na `develop`.
