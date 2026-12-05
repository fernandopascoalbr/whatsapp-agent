# Data Model: Base do Projeto

Não há dados de produto. Os conceitos abaixo são os da seção Key Entities do spec.

## Parte do ambiente

Serviços do compose: `web`, `backend`, `evolution`, `postgres`. Responsabilidade, saúde, ligações e
dependências em [plan.md](./plan.md#desenho-macro).

## Item de configuração

Definidos em [contracts/environment.md](./contracts/environment.md). Atributos: nome, descrição,
obrigatoriedade, segredo (sim/não), partes que utilizam.

Regras: obrigatório ausente ou vazio, ou segredo cujo valor começa com `CHANGE_ME`, interrompe a
subida nomeando o item, sem exibir o valor.

## Acesso de operador (somente memória do backend)

| Campo | Tipo | Regra |
|---|---|---|
| token | 32 bytes aleatórios (base64url) | nunca em log |
| expiresAt | instante | criação + 8 h |

Transições: login correto → ativo; logout, expiração ou reinício do backend → inexistente.

## Sessão de WhatsApp (estado derivado, não persistido pelo backend)

Instância única na Evolution, nome fixo `operator`.

| Evolution | Estado exposto |
|---|---|
| `open` | `connected` |
| `connecting` | `connecting` |
| `close`, `404` ou outro valor | `disconnected` |
| erro de rede, timeout, `401`/`403`, `5xx` | `integration_unavailable` |

```text
disconnected --pairing--> connecting --leitura do QR--> connected
connecting  --limite de QR--> disconnected
connected   --disconnect / vínculo removido no celular--> disconnected
connected   --pairing--> recusado (409), nada muda
```

## Registro de aviso (arquivo `/data/notices.json`, volume `backend_data`)

```json
{
  "total": 3,
  "lastReceivedAt": "2026-01-01T12:00:00.000Z",
  "types": {
    "messages.upsert": { "count": 2, "lastReceivedAt": "2026-01-01T12:00:00.000Z" },
    "connection.update": { "count": 1, "lastReceivedAt": "2026-01-01T11:59:00.000Z" }
  }
}
```

Regras:

- Chaves de `types` pertencem ao conjunto fechado `messages.upsert`, `connection.update`, `other`.
  Nenhum texto vindo do aviso é gravado.
- Horário = recebimento no backend.
- Só avisos autenticados e válidos contam.
- Escrita atômica (arquivo temporário + rename), serializada. Arquivo ausente ou corrompido → zerado,
  sem registrar o conteúdo em log.

## Retenção por local

| Local | Conteúdo | Preservado ao parar/reiniciar | Apagado por `env:clean` |
|---|---|---|---|
| volume `postgres_data` | tabelas `Instance`, `Session`, `Setting`, `Webhook` da Evolution (ver research R3) | sim | sim |
| volume `evolution_instances` | chaves do protocolo, que incluem identificadores de contatos | sim | sim |
| volume `backend_data` | `notices.json` | sim | sim |
| memória do backend | acessos de operador | não | não se aplica |
| logs dos contêineres | saída sem dados pessoais | até o contêiner ser removido | sim |

Tabelas que MUST ter zero linhas: `Message`, `MessageUpdate`, `Media`, `Contact`, `Chat`, `Label`,
`IsOnWhatsapp`.

`env:clean` não desvincula o dispositivo no celular: desconectar antes, ou removê-lo no aparelho.
