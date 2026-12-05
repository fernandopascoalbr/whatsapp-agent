# Contrato: comandos do administrador

`pnpm admin:create` e `pnpm admin:recover` (`infra/scripts/admin.mjs create|recover`).

## Script na máquina

1. Aceita exatamente `create` ou `recover`; qualquer argumento a mais: mensagem de uso **sem repetir o
   argumento**, código 2.
2. Backend não está em execução (`docker compose ps --status running --quiet backend` vazio): "o
   ambiente não está no ar; execute pnpm env:up", código 1.
3. `docker compose exec [-T quando a entrada não é terminal] backend node dist/admin.js <ação>`, com a
   entrada e a saída herdadas; devolve o código.

## Comando no contêiner (`src/admin.ts`)

Lê a configuração do próprio contêiner; **não aplica etapas de estrutura**: se o armazenamento não
responde ou não está na versão do código, "armazenamento não preparado ou indisponível", código 1.

| Passo | `create` | `recover` |
|---|---|---|
| pré-condição | já há administrador: falha, nada muda | não há: falha indicando `pnpm admin:create` |
| entrada | nome, senha, confirmação | mostra `administrador: <nome>`; senha, confirmação |
| validação | regras de nome e senha: informa a regra violada | regras de senha |
| confirmação diferente | nada muda | nada muda |
| efeito | cria administrador ativo, senha definitiva (simultâneos: só um vence) | `replacePassword` com `mustChange=false`: senha nova, acessos do administrador apagados, bloqueio removido, em uma transação |

Códigos: 0 sucesso; 1 recusa ou falha; 130 interrompido (Ctrl+C, Ctrl+D ou fim da entrada), sem efeito.

## Entrada

Com terminal: modo bruto ativado **antes** de escrever o pedido; senha sem eco (nome com eco);
Backspace apaga; sequências de escape ignoradas; o modo é restaurado em qualquer saída. Sem terminal
(verificação automática): uma linha por pedido, na mesma ordem. Nunca por argumento, variável de
ambiente, arquivo do repositório ou valor padrão.

## Saída

Somente mensagens constantes, em português, mais o nome do administrador em `recover`. Nenhuma senha;
nenhuma exceção impressa. Nada disso passa pelo log dos contêineres.
