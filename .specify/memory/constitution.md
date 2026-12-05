# WhatsApp Agent Constitution

Plataforma para visualizar as informações de uma conta de WhatsApp e conectar um agente de IA
que responde mensagens pelo usuário. O agente usa um token de IA informado pelo usuário ou o
OpenRouter, com token e valores gerenciados pela plataforma.

Os termos MUST, MUST NOT, SHOULD e MAY indicam, respectivamente, obrigação, proibição,
recomendação (descumprimento exige justificativa no plan) e permissão.

## Core Principles

### I. Segredos Protegidos (NÃO NEGOCIÁVEL)

- Segredos (tokens de IA, token do OpenRouter, credenciais da Evolution API e de infraestrutura)
  MUST NOT ser versionados, embutidos em imagens ou incluídos no bundle do frontend.
- Segredos de ambiente MUST vir de configuração externa ao código. O repositório MUST conter
  um arquivo de exemplo apenas com valores fictícios, e os arquivos reais MUST estar no
  `.gitignore`.
- Tokens informados por usuários MUST ser cifrados em repouso, com a chave fora do local onde
  os dados são armazenados.
- Segredos MUST NOT aparecer em respostas de API, logs ou mensagens de erro. A interface MAY
  exibir somente uma forma mascarada.
- Credenciais gerenciadas pela plataforma (OpenRouter, Evolution API) MUST ser usadas apenas
  pelo backend.

Rationale: um token vazado gera custo financeiro e acesso indevido em nome de terceiros.

### II. Privacidade das Mensagens (NÃO NEGOCIÁVEL)

- Conteúdo de mensagens, mídias, nomes e números de contatos MUST NOT ser escrito em logs.
- Testes, fixtures, seeds, documentação e artefatos do Spec Kit MUST usar somente dados
  sintéticos.
- Toda interface que leia ou altere mensagens, contatos, sessões do WhatsApp ou tokens MUST
  exigir autenticação e restringir o acesso ao dono dos dados.
- Dados de mensagens MUST NOT ser enviados a um serviço externo que não esteja declarado no
  spec e no plan da feature, com a finalidade do envio.

Rationale: a plataforma lida com conversas pessoais, inclusive de pessoas que não são usuárias.

### III. Fronteiras entre as Partes

- O frontend MUST se comunicar apenas com o backend. Ele MUST NOT chamar diretamente a
  Evolution API, provedores de IA, o OpenRouter ou o armazenamento de dados.
- A integração com o WhatsApp MUST passar pela Evolution API e ser acessada pelo backend.
- Toda comunicação entre partes (frontend, backend, Evolution API, provedores externos) MUST
  estar descrita no plan antes de ser implementada: direção, protocolo e autenticação.
- Dados recebidos de fora do backend, incluindo webhooks, MUST ser validados na entrada, e
  chamadas sem origem autenticada MUST ser rejeitadas.
- O docker-compose MUST publicar no host somente as portas cuja necessidade esteja
  justificada no plan.

Rationale: concentrar o acesso no backend mantém segredos e mensagens sob um único controle.

### IV. Comportamento Verificado por Testes

- Toda mudança de comportamento MUST ter teste automatizado entregue na mesma feature. Tarefas
  só de configuração ou infraestrutura MUST ter um comando de verificação com resultado
  esperado.
- O teste SHOULD ser escrito antes da implementação e falhar antes dela.
- Testes automatizados MUST NOT depender de conta real de WhatsApp, de provedores de IA reais
  ou de segredos reais.
- Correções de defeito MUST incluir um teste que reproduza o defeito.

Rationale: respostas enviadas em nome do usuário não podem ser validadas em produção.

### V. Ambiente Reproduzível

- A partir de um clone limpo, o ambiente MUST subir via docker-compose seguindo apenas os
  passos documentados no repositório, incluindo o preenchimento da configuração local.
- Instalação, build, testes e subida do ambiente MUST ter comandos documentados e executáveis
  sem passos manuais ocultos.
- Dependências MUST ser travadas por um lockfile versionado do pnpm, e imagens de contêiner
  MUST usar versão explícita (nunca `latest` nem sem tag).
- A versão do Node MUST ser a 24 no desenvolvimento local, no build e nos contêineres.

Rationale: o que não se reproduz não pode ser revisado nem depurado com confiança.

### VI. Simplicidade e Decisões no Momento Certo

- Cada feature MUST implementar somente o que o seu spec pede.
- Toda dependência, serviço ou abstração nova MUST ser declarada no plan com o requisito que a
  justifica.
- Decisões que pertencem a uma feature futura (como bibliotecas e organização do frontend ou
  organização interna do backend) MUST NOT ser fixadas antecipadamente.

Rationale: decidir sem requisito concreto cria estrutura que depois precisa ser desfeita.

## Restrições Técnicas

| Item                    | Decisão                  |
|-------------------------|--------------------------|
| Repositório             | Monorepo com pnpm        |
| Runtime                 | Node 24                  |
| Frontend                | React                    |
| Backend                 | NestJS                   |
| Integração com WhatsApp | Evolution API            |
| Ambiente (inicial)      | docker-compose           |
| Banco da aplicação      | PostgreSQL               |

Trocar qualquer item desta tabela exige emenda a esta constitution. Escolhas não listadas
pertencem ao plan da feature que precisar delas.

## Fluxo de Desenvolvimento e Gates

- Toda feature MUST seguir o Spec Kit: spec, plan, tasks, analyze, implement e converge.
- O spec descreve o quê e o porquê; decisões técnicas pertencem ao plan.
- Tarefas MUST indicar o caminho dos arquivos e o teste ou comando de verificação associado.
- O desenvolvimento MUST ocorrer em branch `feat/<feature>`, criada a partir da `develop`, em
  worktree isolado, sem commits nem push diretos na `develop` ou na `main`.
- Antes de abrir um PR, build, testes e lint MUST passar, e o resultado MUST constar no PR.
  Quando a feature alterar o ambiente, a subida via docker-compose MUST ser verificada.
- PRs de feature MUST ter a `develop` como destino. O merge na `develop` MAY ser automático
  somente quando o Tech Lead e o Auditor aprovarem, os gates acima passarem no último commit e o
  PR não alterar esta constitution nem `.claude/`.
- A promoção da `develop` para a `main` MUST ser feita por um humano.
- Specs e plans dispensam aprovação humana. O Auditor MUST procurar lacunas antes do plan e
  antes do merge.
- Dúvidas MUST ser decididas pelo agente e registradas em `docs/decisoes.md`. O agente MUST parar
  e avisar o humano somente quando a decisão envolver gasto de dinheiro, segredos reais, perda de
  dados, risco jurídico ou exigir violar esta constitution.
- Verificações que dependem de pessoa, conta ou chave reais MUST ser registradas em
  `docs/validacao-final.md` e não bloqueiam o merge na `develop`. Agentes MUST NOT marcá-las como
  concluídas.

## Governance

- Esta constitution prevalece sobre templates, specs, plans e demais práticas do projeto.
- Emendas MUST ser propostas em PR, com motivo e impacto descritos, e aprovadas por um humano.
  Agentes MUST NOT fazer o merge de emendas. Quando afetarem código existente, MUST incluir o plano de adequação.
- Versionamento semântico: MAJOR para remoção ou redefinição incompatível de princípio; MINOR
  para princípio ou seção nova ou ampliação relevante; PATCH para esclarecimentos e redação.
- Todo plan MUST registrar o Constitution Check, e toda revisão do Tech Lead MUST verificar a
  conformidade. Violação de um princípio é achado bloqueante.
- Exceções a regras MUST ser justificadas em Complexity Tracking no plan e aprovadas por um
  humano. Princípios marcados como NÃO NEGOCIÁVEL não admitem exceção.

**Version**: 2.0.0 | **Ratified**: 2026-12-05 | **Last Amended**: 2026-12-05
