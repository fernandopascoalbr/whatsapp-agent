# Relatório: 004-whatsapp-connections

Branch `feat/004-whatsapp-connections`. Revisão do Tech Lead: **aprovada no ciclo 1**, sem ajustes.
Tarefas: 38 de 38 concluídas.

## O que foi entregue

Conexão de WhatsApp por conta, uma por conta por enquanto, com modelo preparado para várias.

- Toda conta tem a própria conexão com a Evolution API (instância `wa-<hex>`); pareamento, QR code,
  estado e avisos pertencem à conta.
- A sessão já pareada do administrador (instância `operator`) é preservada na atualização.
- Cenários de ambiente novos: `atualizacao-003` e `conexoes` (Evolution real), mais ajuste dos
  demais ao contrato novo.

## Mudança de comportamento

- Toda conta tem a própria conexão; a sessão `operator` do administrador continua valendo.
- `x-account-name` divergente da conta autenticada responde 409 `ACCOUNT_CHANGED`.
- Redefinir a senha de uma conta encerra antes o vínculo do WhatsApp; se a integração não confirmar,
  a redefinição é recusada.
- Avisos mostram só os do vínculo vigente.
- Conferência de resíduo (instâncias órfãs) a cada 60 s.
- Tempo limite do nginx em 130 s.

## Decisões

Texto e motivo em `docs/decisoes.md` (linhas da 004).

## Testes

Detalhes em `specs/004-whatsapp-connections/quickstart.md`.

| Comando | Código | Resultado |
|---|---|---|
| `pnpm verify` | `4ffa217` | código 0: infra 401, web 282, backend 603 |
| `pnpm verify:real` | `4ffa217` | código 0: armazenamento, navegador e oito cenários (incl. `atualizacao-003` e `conexoes` na Evolution real) |
| `pnpm test:storage` | `a641ebc` | código 0: 84 testes |
| `pnpm test:browser` | `a641ebc` | código 0: 239 casos |

`pipeline`, `check:env`, `check:secrets` e `check:retention` como comandos da raiz não foram
rodados (exigem `.env`); somente os cenários do `verify:real` os executam.

## Desvios e limites

- Risco residual declarado no spec: o resíduo de uma conexão encerrada não tem prazo garantido de
  remoção, e um QR code antigo pode aparecer no celular.
- O commit da fase 4 misturou T027 e T029 (histórico, sem correção).

## Obrigação para a 005

Antes de guardar conversas ou conteúdo, proteger o histórico contra senha definida pelo
administrador e garantir que o histórico de avisos fique visível a quem define a provisória
(registrado em `docs/roadmap.md`).

## Pendências humanas

Registradas em `docs/validacao-final.md`; nenhuma foi marcada.

- Dois números reais isolados, cada um pareado em uma conta distinta.
- Atualizar um ambiente da 003 já pareado e conferir que a sessão continua sem novo pareamento.
- Redefinir a senha de uma conta pareada e confirmar a redefinição na interface.
- Revisão humana dos textos novos em inglês e espanhol (SC-007).
- Seguem abertas as pendências anteriores (001, 002, 003) listadas no mesmo arquivo.
