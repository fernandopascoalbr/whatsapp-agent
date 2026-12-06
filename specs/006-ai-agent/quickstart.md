# Quickstart: Agente de IA

1. `.env`: acrescentar `AI_TOKEN_KEY` (`openssl rand -hex 32`). Sem ela o ambiente sobe e a tela avisa "chave ausente".
2. `pnpm env:up` aplica a etapa 6; o agente nasce desligado em todas as conexões.
3. Tela "Agente": informar o token (validado ao salvar), escolher modelo, ler e aceitar o aviso, ligar (modo aprovação).
4. Marcar contatos de resposta manual na lista ou na conversa.
5. Receber uma mensagem de um contato: em até cerca de 12 s aparece o rascunho; aprovar envia.
6. Testes: `pnpm verify` (provedor simulado); `pnpm test:storage` (serializador, tetos, cifra); `pnpm verify:real`.
