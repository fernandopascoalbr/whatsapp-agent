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
| 2026-12-05 | 002 | Isolamento do banco nos dois sentidos: credencial do backend não alcança dados da integração e vice-versa, inclusive em ambiente da 001; exceção só para credencial administrativa fora das partes em execução; no máximo 2 segredos novos | Menor privilégio (constitution I e II); a credencial atual da integração tem poderes totais no serviço de banco |
| 2026-12-05 | 002 | Backend reiniciado sem banco responde e mantém operador e pareamento, mas só fica saudável após preparar o banco; recupera em até 30 s; subida sem banco preparável falha em até 3 min após o build | Não perde o que não depende do banco e ainda expõe o problema na subida |
| 2026-12-05 | 002 | Consulta e recebimento de avisos respondem em até 4 s; aviso não confirmado não é regravado pelo backend; só com resultado incerto um reenvio pode contar em dobro | Prazo abaixo do da interface; deduplicar exigiria guardar identificadores |
| 2026-12-05 | 002 | Em specs/001 (Input), 'proxyes' do backend é interpretado como os intermediários de serviços externos (hoje o adaptador da integração de WhatsApp), não proxy de rede | O mesmo pedido chama a Evolution de proxy do WhatsApp; a organização documenta onde eles ficam (002 FR-001) |
| 2026-12-05 | 002 | Consistência de termos é comprovada por glossário en/es no repositório, conferido na revisão antes do merge e na revisão humana | Não há verificação automática confiável de terminologia |
| 2026-12-05 | 002 | Fundo da área do QR code é branco fixo, única exceção aos tokens de cor | Garante a leitura pelo celular sem criar regra de validação de token |
| 2026-12-05 | 002 | Registro antigo com conteúdo inválido resolve a importação sem registros; erro de leitura falha a subida e mantém a importação pendente | Erro de leitura pode ser passageiro; tratá-lo como vazio perderia dados |
| 2026-12-05 | 002 | Credenciais novas do banco podem ser trocadas por procedimento documentado sem apagar dados nem parear de novo | Exigir limpeza causaria perda de dados |
| 2026-12-05 | 002 | A meta de 15 minutos da 001 para pessoa nova vira pendência humana; tempos de subida seguinte e de modo de desenvolvimento são medidos no PR | Depende de pessoa; agentes não podem marcá-la |
