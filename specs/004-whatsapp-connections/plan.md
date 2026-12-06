# Implementation Plan: Conexão de WhatsApp por conta

**Branch**: `feat/004-whatsapp-connections` | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)

**Input**: `specs/004-whatsapp-connections/spec.md` (aprovado pelo Auditor no commit `c2102ca`)

## Summary

Cada conta passa a ter uma conexão no `appdb`: a linha guarda o nome da instância da Evolution que é
o vínculo vigente e a situação dele; o registro de avisos passa a ser por conexão. **Cada vínculo
novo é uma instância nova, com nome aleatório nunca reutilizado**, gravado antes de a integração ser
acionada: execução atrasada de qualquer pedido só alcança a instância que ele nomeou. A sessão da 003
continua sendo a instância `operator`, na conexão do administrador. Operações que acionam a
integração são serializadas por conta, com prazos que somam menos de 60 s, e conferem o acesso antes
de acionar, antes de entregar o QR code e na gravação de senha. Uma conferência periódica pede a
remoção do resíduo. A interface de WhatsApp vale para toda conta e cada pedido de área de conta diz
qual conta a tela mostra. Nenhuma dependência, serviço, porta, volume ou item de configuração novo.

Detalhes: [research.md](./research.md), [data-model.md](./data-model.md),
[contracts/http-api.md](./contracts/http-api.md), [contracts/evolution.md](./contracts/evolution.md),
[quickstart.md](./quickstart.md).

## Technical Context

**Language/Version**: TypeScript 6.0.3; Node `>=24.4.0 <25`

**Primary Dependencies**: as da 003; nenhuma nova

**Storage**: PostgreSQL 17.12 no `appdb`; etapa de estrutura 4 (`create-connection`)

**Testing**: `pnpm test` (Vitest, `node --test`, sem Docker), `pnpm test:storage`,
`pnpm test:browser`, `pnpm test:environment`; `pnpm verify:real` obrigatório antes do PR

**Target Platform**: a da 003 (Evolution API 2.3.8 fixada por digest)

**Project Type**: aplicação web em monorepo

**Performance Goals**: avisos visíveis em até 30 s; conexão ocupada por no máximo 60 s; operação de
armazenamento com prazo de 3,5 s

**Constraints**: nada de QR code, número, nome ou conteúdo em log ou armazenamento; uma única porta
publicada; um único processo de backend

**Scale/Scope**: poucas contas, uma máquina; uma conexão por conta

## Constitution Check

| Princípio | Situação | Como é atendido |
|---|---|---|
| I. Segredos Protegidos | PASS | nenhum segredo novo; `apikey` e segredo do aviso só no backend; da listagem de instâncias lê-se somente o nome |
| II. Privacidade das Mensagens | PASS | conexão determinada pelo acesso, sem identificador em rota; tela presa à conta que mostra; nomes de instância aleatórios; só tipo, horário e quantidade guardados |
| III. Fronteiras | PASS | comunicações abaixo; nenhuma porta, rede ou volume novo; aviso validado e só aceito para vínculo vigente |
| IV. Testes | PASS | todo comportamento com teste antes; intercalações forçadas por integração e armazenamento falsos com retenção manual; PostgreSQL, navegador e ambiente reais em comandos próprios |
| V. Ambiente Reproduzível | PASS | nenhuma configuração ou versão nova; atualização só por `pnpm env:up` |
| VI. Simplicidade | PASS | uma tabela, uma coluna, uma área no backend; trava em memória (um processo); sem fila, ORM ou tabela de resíduo; nada de segunda conexão |

Reavaliado após o desenho: sem violações. `.claude/`, a constitution e `CLAUDE.md` não são alterados.

## Comunicações (constitution III)

Sem partes, redes ou portas novas. Alterações sobre `docs/architecture.md`:

| Quem inicia → destino | Finalidade | Protocolo | Autenticação |
|---|---|---|---|
| navegador → `web` → `backend` | área de WhatsApp de toda conta ativa com senha definitiva | HTTP em loopback e rede `edge` | cookie `account_session` e cabeçalho `x-account-name` |
| `backend` → `evolution` | estado, criar, reconectar, desconectar e remover **por instância**; listar instâncias (conferência de resíduo) | HTTP, rede `integration` | cabeçalho `apikey` |
| `evolution` → `backend` | avisos de cada instância | HTTP POST, rede `integration` | cabeçalho `x-webhook-secret` |
| `backend` → `appdb` | além do anterior: conexões e avisos por conexão | PostgreSQL, rede `storage` | `app_backend` e `APP_DB_PASSWORD` |

`web`: `proxy_read_timeout` de `/api/` passa de 30 s para 130 s (ver "Prazos").

## Desenho

### Conexão e vínculo (FR-001, FR-002, FR-008, FR-019)

Uma linha de `connection` por conta ([data-model.md](./data-model.md)). O vínculo é o par
`link_name` (nome da instância) e `link_state`:

| `link_state` | Quando é gravado | É vigente? |
|---|---|---|
| ausente | sem vínculo | não |
| `creating` | **antes** de enviar `create` | só enquanto o pedido está pendente **neste processo** (conjunto em memória) |
| `linked` | criação confirmada; vínculo preservado | sim |
| `ending` | **antes** de enviar o primeiro `logout` de desconexão ou redefinição | sim, até confirmação ou substituição |

- Nome novo: `wa-` e 32 hexadecimais aleatórios. Nunca reutilizado, nunca derivado de dado pessoal.
  Preservado: `operator`, que o código novo nunca cria.
- **Uma vez fora de vigência, nunca volta**: abandono, fim confirmado e substituição são definitivos.
  Por isso pedir a remoção de um nome não vigente é seguro em qualquer momento.
- `creating` que não está pendente (prazo, falha ou reinício) é criação abandonada sem precisar de
  nenhuma gravação: vale como "sem vínculo".
- Toda gravação sobre um vínculo é condicionada ao nome esperado: pedido antigo não altera vínculo
  posterior (FR-018c, FR-019a).
- Admitir várias conexões por conta no futuro é remover o índice único de `account_id`; vínculos e
  avisos já pertencem à conexão.

### Sessão preservada e ambiente sem administrador (US3, FR-001, FR-013; observação O2)

A etapa 4 não consulta a integração. Ela cria a conexão com o vínculo `operator`/`linked` **se**
houver administrador (dono) **ou** algum aviso (sem dono, reservada), e liga a ela todo o registro.
Ambiente novo fica sem linha alguma. Como um ambiente da 001/002 pode ter sessão sem aviso nem
administrador:

- criar o administrador (`pnpm admin:create`) entrega a ele, na mesma transação, a conexão sem dono;
  não havendo nenhuma, cria a dele com `operator`/`linked`;
- aviso de `operator` com a tabela `connection` vazia cria a conexão sem dono e é contado;
- a conferência de resíduo nunca remove `operator` com a tabela vazia.

Havendo qualquer conexão, `operator` só é vigente enquanto uma conexão o nomeia; depois de encerrado
ou substituído é resíduo como os demais. Se a instância não existe (ambiente novo), o estado é "não
conectado" e o pareamento a substitui por um nome novo.

### Operações (FR-004, FR-006, FR-018, FR-019)

Área nova `features/connections`: serviço de conexões, trava por conta, nomes e conferência de
resíduo. `features/session` (rotas), `features/notices` (aviso) e `features/accounts` (redefinição) a
usam; ela não importa nenhuma área.

**Estado** (sem trava): vínculo vigente → estado da instância (`404` = não conectado); sem vínculo →
`not connected` se a integração responde, senão `integration_unavailable`.

Ao obter a trava, toda operação confere primeiro o acesso de quem pede (`401` sem acionar nem gravar,
ainda que não haja vínculo: FR-018a, US4.10).

**Parear** (com trava):

1. ler a conexão; se há vínculo vigente, consultar o estado: `open` → `409`;
2. **renovar** se o vínculo é `linked` e a instância existe: conferir o acesso, `connect`;
3. senão **criar** (sem vínculo, instância inexistente ou `ending`): nome novo no conjunto pendente;
   gravar `creating` **condicionado ao acesso válido** (uma transação; substitui o anterior, que vira
   resíduo); `create`; confirmado, gravar `linked`; sempre retirar do conjunto, depois da gravação.
   Falha: tentar limpar o vínculo; não conseguindo, o `creating` fora do conjunto já não vale;
4. conferir o acesso antes de responder: inválido → `401`, sem QR code, e o vínculo confirmado fica.

**Desconectar** (com trava): sem vínculo vigente → `204` se a integração responde, senão `503`. Com
vínculo: gravar `ending` condicionado ao acesso; `logout`; `delete`; limpar o vínculo; conferir o
acesso antes de responder (`401`, mantida a desconexão). Falha em `logout` ou `delete` interrompe e
deixa `ending` (FR-019c). O novo pareamento de um `ending` não conectado **sempre cria instância
nova** (observação O5): a execução atrasada da desconexão antiga não o alcança. A substituição vale a
partir do acionamento da criação.

**Confirmação do fim** ([contracts/evolution.md](./contracts/evolution.md)): `logout` aceita `2xx`,
`400` (instância não conectada, inclusive **vínculo removido pelo celular**, observação O7) e `404`;
`delete` aceita `2xx` e `404`; `delete` com `400` só vale se a consulta de estado responder `404`.
Diferente de hoje, `400` de `delete` sozinho não é confirmação (a Evolution o usa para qualquer
falha da remoção).

### Trava e prazos (FR-003, FR-018c, FR-019; observação O6)

Trava em memória por conta (há um só processo): fila FIFO, uma operação que aciona por vez; contas
diferentes não se esperam. Quem espera mais de **60 s** desiste com `503 INTEGRATION_UNAVAILABLE` e
nunca é executado depois. Reinício descarta a fila: pedido não enviado nunca é enviado.

| Chamada | Prazo |
|---|---|
| disponibilidade, listagem | 3 s, 5 s |
| estado | 5 s |
| `create`, `connect` | 20 s |
| `logout`, `delete` | 15 s cada |
| operação de armazenamento | 3,5 s |

| Maior ocupação da trava | Soma (A = conferir acesso, 3,5) | Total |
|---|---|---|
| parear criando | A + ler 3,5 + estado 5 + intenção 3,5 + `create` 20 + confirmar 3,5 + A | 42,5 s |
| parear renovando | A + ler 3,5 + estado 5 + A + `connect` 20 + A | 39 s |
| desconectar | A + ler 3,5 + intenção 3,5 + 15 + 15 + estado 5 + limpar 3,5 + A | 52,5 s |
| redefinir | A + ler 3,5 + intenção 3,5 + 15 + 15 + estado 5 + limpar 3,5 + senha 3,5 | 52,5 s |

Os prazos são constantes exportadas e um teste reprova soma acima de 55 s. Pior pedido completo:
conferências (cerca de 7 s) + espera 60 s + ocupação 52,5 s < 120 s. Interface: parear, desconectar e redefinir
usam 125 s; nginx 130 s; a renovação automática do QR code não envia outro pedido enquanto um está
pendente.

### Redefinição de senha (FR-010, FR-012; observações O1, O8, O9)

1. antes de agir, como hoje: acesso e papel, corpo, conta existente e comum, regras da senha,
   armazenamento; calcular o hash;
2. **tomar a trava da conta alvo e só liberá-la depois de gravar a senha** (O1);
3. conferir o acesso do administrador; com vínculo vigente, o mesmo encerramento da desconexão
   (gravação de `ending` condicionada ao acesso dele); sem vínculo, exigir a integração `available`;
4. gravar a senha, apagar acessos e bloqueio **condicionado ao acesso do administrador**, na mesma
   transação; inválido → `401`, vínculo já encerrado permanece encerrado.

Um pareamento da conta alvo, antigo ou aberto durante a redefinição, espera a trava; ao obtê-la, o
acesso dele já foi apagado e a gravação de intenção falha: `401`, sem acionar. Sucesso `204` e
recusas `503 INTEGRATION_UNAVAILABLE` (integração sem resposta, chave recusada, encerramento não
confirmado ou espera esgotada), `401`, `403`, `404`, `400` e `503 STORAGE_UNAVAILABLE` têm o mesmo
status e corpo com e sem vínculo (O8).

A troca da própria senha passa a conferir, na transação da gravação, que o acesso ainda existe e não
expirou (US4.6).

### Avisos e resíduo (FR-007, FR-019d; observação O4)

Aviso: depois do segredo e do formato, a contagem é **uma instrução** que só soma se o nome é vínculo
vigente (`linked`, `ending`, ou `creating` pendente conforme o conjunto lido **antes** dela). Senão
`404 NOT_FOUND` (a Evolution não repete), nada é guardado e, se o nome tem o formato da plataforma,
pede-se a remoção.

Conferência a cada **60 s** e na subida, sem travas de conta: (1) listar instâncias; (2) copiar o
conjunto pendente; (3) ler os vínculos do `appdb`; remover (`logout` ignorando falha, depois
`delete`) cada instância listada cujo nome seja `operator` ou `wa-<32 hex>` e não seja vigente. A
ordem 1-2-3 elimina a corrida com criação em curso: o que foi listado teve a intenção gravada antes,
e sai do conjunto só depois da gravação do resultado. Nomes de outro formato não são tocados.
Armazenamento ou integração fora: tenta na volta seguinte. Uma remoção por nome de cada vez;
conferências não se sobrepõem.

### Isolamento entre abas (US2.7, FR-005, FR-006)

Toda rota protegida, exceto `GET /api/session`, exige `x-account-name` igual ao nome da conta do
acesso; ausente ou diferente → `409 ACCOUNT_CHANGED`, antes de qualquer outra conferência ou efeito
([contracts/http-api.md](./contracts/http-api.md)). A interface envia o nome da tela que originou o
pedido (parâmetro obrigatório das chamadas, nunca estado global). Em `ACCOUNT_CHANGED` a tela é
descartada e o acesso é conferido na hora; a conferência periódica passa a 5 s (limite de 10 s).
Nenhuma rota recebe identificador de conta ou conexão para operar a própria conexão.

### Interface web (FR-004, FR-009, FR-010, FR-015)

Toda conta ativa com senha definitiva vê a área de WhatsApp (sessão e avisos); a gestão continua do
administrador. A mensagem de WhatsApp indisponível para a conta sai. O aviso de privacidade (FR-009)
aparece junto do botão de parear. Definir senha provisória vira dois passos: o formulário mostra, para
qualquer conta comum, que redefinir desconecta o WhatsApp dela, e só a confirmação envia. Textos em
inglês e espanhol, no glossário ("conexão", "vínculo" só na documentação).

### Atualização a partir da 003 (US3, FR-013, FR-014)

Só a etapa 4, na transação do executor: falha desfaz tudo e é repetida. Sem mudança de `.env`,
volume ou imagem base. Saúde e `GET /api/health` não leem conexões. Provada em `pnpm test:storage`
(dados e falha) e no cenário `atualizacao-003` (código real de `c814cba`). Volta à 003 não é suportada.

### Retenção e risco residual (FR-016, FR-017; observação O10)

`check:retention` declara a etapa 4, a tabela, a coluna nova e os formatos; no banco da integração
reprova instância com nome fora do formato e informa quantas não correspondem a vínculo (resíduo é
admitido pelo spec, não reprova). O risco residual do spec é escrito em `docs/whatsapp-pairing.md` e
`docs/architecture.md`, com o caso do volume `appdb_data` apagado ou restaurado sozinho: instâncias
sem vínculo na aplicação são removidas pela conferência. Pendências humanas em
`docs/validacao-final.md`, sem marcar.

## Project Structure

```text
specs/004-whatsapp-connections/  plan, research, data-model, contracts/, quickstart, tasks
apps/backend/src/
  features/connections/          NOVA: connections.service, connection-locks, link-names,
                                 residue.service, connections.module, index
  features/session/              rotas por conta
  features/notices/              aviso por vínculo; consulta por conta
  features/accounts/             redefinição, troca de senha, nível de acesso, x-account-name
  integrations/evolution/        chamadas por nome, listagem, prazos
  storage/                       connections.ts, connections-repository.ts,
                                 migrations/0004-create-connection.ts
apps/web/                        área de WhatsApp para toda conta, confirmação, cabeçalho, nginx
infra/                           check-retention, cenários atualizacao-003 e conexoes
docs/                            conforme FR-017
```

## Complexity Tracking

Sem violações.
