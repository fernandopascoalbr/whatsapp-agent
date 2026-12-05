# Decisões dos agentes

Uma linha por decisão tomada sem o humano.

| Data | Feature | Decisão | Motivo |
|---|---|---|---|
| 2026-12-05 | 002 | Interface somente em inglês e espanhol; o português sai da interface. Primeiro acesso segue o navegador (inglês ou espanhol), senão inglês; escolha manual lembrada no navegador | docs/produto.md pede en e es; não há conta onde guardar a preferência |
| 2026-12-05 | 002 | Traduz-se tudo o que a interface mostra ou anuncia; backend segue com códigos estáveis; terminal, logs e documentação não mudam de idioma | O requisito é da interface; um único ponto de tradução é o mais simples |
| 2026-12-05 | 002 | Cores configuráveis = tokens em um único lugar do repositório, aplicados após rebuild; um tema claro, sem tema escuro nem editor | Opção mais simples; o restante pode vir depois sobre os mesmos tokens |
| 2026-12-05 | 002 | Apenas o registro de avisos passa para o banco da aplicação; importação única, arquivo original preservado; acessos de operador seguem em memória | Comprova o acesso ao banco com o único dado da aplicação, sem perda e com volta possível |
| 2026-12-05 | 002 | Banco da aplicação separado dos dados da integração, com credencial própria; ambiente da 001 atualiza sem limpar volumes nem parear de novo | Menor privilégio (constitution I e III) e nenhuma perda de dados |
| 2026-12-05 | 002 | Estrutura do banco evolui por etapas versionadas aplicadas na subida, somente para a frente; falha na subida não altera dados | Reprodutibilidade (constitution V) sem passo manual |
| 2026-12-05 | 002 | Banco indisponível em uso: backend segue no ar, estado público o mostra, aviso não é confirmado; na subida, só fica saudável com o banco preparado | Mesmo tratamento da integração na 001, sem fingir sucesso; configuração errada aparece cedo |
| 2026-12-05 | 002 | Responsividade de 320 a 1920 pontos, controles com 44 pontos de altura abaixo de 768, teclado e contraste 4,5:1; sem expor o ambiente à rede | Metas objetivas e testáveis; acesso remoto segue fora de escopo |
| 2026-12-05 | 002 | Sem novas páginas ou menu; página única com moldura comum e troca de idioma | Navegação pertence à feature que tiver telas (constitution VI) |
| 2026-12-05 | 002 | O comando de testes segue sem ambiente, rede ou .env; o que exigir banco ou navegador reais ganha comando próprio, obrigatório antes do PR | Mantém a promessa da 001 sem deixar comportamento sem teste (constitution IV) |
