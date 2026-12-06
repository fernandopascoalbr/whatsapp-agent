# Relatório: 003-accounts-auth

Data: 2026-12-05. Branch `feat/003-accounts-auth`. Revisão do Tech Lead: **aprovada no ciclo 2** (o
ciclo 1 pediu dois ajustes, T058 e T059).
Tarefas: 59 de 59 concluídas.

## O que foi entregue

Contas com login e isolamento dos dados do WhatsApp.

- Login por nome de acesso e senha, com acesso de até 8 horas, limite de tentativas e recusa por
  padrão nas rotas do backend.
- Exatamente um administrador, criado e recuperado por comando na máquina (`pnpm admin:create`,
  `pnpm admin:recover`).
- Gestão de contas pelo administrador (criar com senha provisória, desativar, reativar, redefinir
  senha) e troca da própria senha, obrigatória no primeiro acesso.
- Sessão de WhatsApp, pareamento, QR code e avisos pertencem à conta do administrador; as demais
  contas não os veem.
- Contas, acessos e controle de tentativas no `appdb` (etapa 3), com descarte periódico dos vencidos.
- Interface por papel em inglês e espanhol; sem armazenamento, o estado público mostra o
  administrador como desconhecido (T058) e nada protegido é autorizado.
- Atualização a partir da 001 e da 002, sem editar o `.env`.

## Mudança de comportamento

- O acesso de operador e o `OPERATOR_SECRET` deixaram de existir; um valor remanescente no `.env` é
  ignorado.
- Em ambiente novo ou atualizado, é preciso criar o primeiro administrador com `pnpm admin:create`.
- Sem armazenamento, login e operações protegidas (inclusive pareamento) respondem indisponível.
- `GET /health/live` foi removida.
- Voltar ao código da 002 depois da atualização não é suportado.

## Decisões

Tomadas sem o humano; texto e motivo de cada uma em `docs/decisoes.md` (linhas da 003). Principais:

- Sem cadastro público nem e-mail; contas são desativadas, não excluídas; o administrador vê só o
  cadastro das contas.
- Senhas com `scrypt` do `node:crypto`; acesso por token opaco, guardado como SHA-256, em cookie
  `HttpOnly` `SameSite=Strict`; sem JWT, biblioteca ou segredo novo.
- Limite de 5 senhas conferidas por nome em 15 minutos, comum a login e troca de senha; o nome
  digitado não é guardado de forma legível.
- Guarda global com negação por padrão; a posse da sessão e dos avisos é a regra de papel, sem coluna
  de dono (o modelo por conta é da 004).
- Gestão de contas identifica a conta pelo nome no corpo do pedido, nunca na URL.
- Na revisão: aceitos os códigos de recusa registrados e a janela de milissegundos em que o
  armazenamento pode cair entre registrar a quinta falha de senha atual e apagar o acesso.

## Testes

Detalhes em `specs/003-accounts-auth/quickstart.md`, seção "Resultados". Testes usam simulações da
Evolution API; somente dados sintéticos.

| Comando | Código | Resultado |
|---|---|---|
| `pnpm verify` | `eaff317` | código 0: web 262, backend 428 testes |
| `pnpm test:browser` | `eaff317` | código 0: 219 casos |
| `pnpm verify:real` | `b55502a` | código 0: armazenamento 45 testes, navegador 219 casos, ambiente com os seis cenários |
| `pnpm run pipeline` (`whatsapp-agent-003`) | `b55502a` | código 0: cinco partes saudáveis |
| `pnpm check:env`, `check:secrets`, `check:retention` | `b55502a` | código 0: zero ocorrências de segredos; retenção `ok` |

`verify:real`, pipeline e `check:*` não foram repetidos depois de `b55502a`: desde então mudaram
somente web, contrato, tarefas e decisões (T058, T059).

## Desvios e limites

- T056: o ambiente manual foi o projeto novo `whatsapp-agent-003`, com `.env` sintético do worktree,
  e não o `whatsapp-agent-002` citado na tarefa.
- Não coberto: subir o código atual sobre os volumes `whatsapp-agent-002_*` já existentes. A
  atualização a partir da 002 é provada pelo cenário `atualizacao-002`, que constrói a 002 e cria os
  próprios volumes.
- Os passos manuais 3 a 6 do quickstart não foram repetidos no ambiente manual; os fluxos são
  cobertos pelo cenário `novo` e por `test:browser`.

## Pendências humanas

Registradas em `docs/validacao-final.md`; nenhuma foi marcada.

- Criar o administrador seguindo só o README e fazer o primeiro login em até 3 minutos, conferindo
  que a senha não aparece no terminal (SC-001).
- Com pessoas: criar uma conta, e a outra pessoa entrar e trocar a senha provisória em até 3 minutos
  (SC-005).
- Com número real: roteiro de pareamento com login do administrador, conferindo que uma conta comum
  não vê nada; atualizar um ambiente da 002 pareado sem novo pareamento (US3.1).
- Revisar os textos novos em inglês e espanhol e o glossário.
- Limpar o ambiente `whatsapp-agent-003` (volumes, imagens e o `.env` sintético), conforme o
  procedimento em `docs/validacao-final.md`.
- Seguem abertas as pendências da 001 (T047) e da 002 (FR-031, T048).
