# Glossário da interface

Um termo em inglês e um em espanhol para cada conceito que a interface mostra ou anuncia. Toda
mensagem dos catálogos (`apps/web/src/shared/i18n/messages/en.ts` e `es.ts`) que citar um destes
conceitos usa o termo registrado aqui, conferido na revisão antes do merge e na revisão humana de
[validação final](validacao-final.md).

Maiúsculas iniciais e a concordância de gênero e número seguem a frase.

## Conceitos

| Conceito | en | es |
|---|---|---|
| backend | Backend | Backend |
| integração de WhatsApp | WhatsApp integration | Integración de WhatsApp |
| armazenamento | Storage | Almacenamiento |
| conta | Account | Cuenta |
| nome de acesso | Access name | Nombre de acceso |
| senha | Password | Contraseña |
| senha provisória | Provisional password | Contraseña provisional |
| administrador | Administrator | Administrador |
| conta comum | Common account | Cuenta común |
| papel (da conta) | Role | Rol |
| gestão de contas | Account management | Gestión de cuentas |
| acesso (entrada em vigor de uma conta) | Access | Acceso |
| tentativa (de entrar ou de conferir a senha) | Attempt | Intento |
| sessão | Session | Sesión |
| pareamento / parear | Pairing / Pair | Emparejamiento / Emparejar |
| QR code | QR code | Código QR |
| aviso | Notification | Notificación |
| conexão (de WhatsApp de uma conta) | Connection | Conexión |
| vínculo (nome da instância da conexão) | Link | Vínculo |
| resíduo (instância sem vínculo vigente) | Leftover instance | Instancia residual |

## Estados

| Estado | en | es |
|---|---|---|
| verificando | checking | comprobando |
| disponível | available | disponible |
| indisponível | unavailable | no disponible |
| não autenticada (integração) | not authenticated | no autenticada |
| desconhecido | unknown | desconocido |
| conectado | connected | conectado |
| conectando | connecting | conectando |
| não conectado | not connected | no conectado |
| integração indisponível (sessão) | WhatsApp integration unavailable | Integración de WhatsApp no disponible |
| ativa (conta) | active | activa |
| desativada (conta) | disabled | desactivada |

## Ações

| Ação | en | es |
|---|---|---|
| entrar | Sign in | Entrar |
| sair | Sign out | Salir |
| desconectar | Disconnect | Desconectar |
| trocar a senha | Change password | Cambiar contraseña |
| criar conta | Create account | Crear cuenta |
| desativar | Deactivate | Desactivar |
| reativar | Reactivate | Reactivar |
| confirmar a redefinição | Confirm and set password | Confirmar y definir contraseña |
| cancelar | Cancel | Cancelar |
| informação de privacidade (antes de parear) | Before you pair | Antes de emparejar |

## Tipos de aviso

| Tipo recebido | en | es |
|---|---|---|
| `messages.upsert` | New messages | Mensajes nuevos |
| `connection.update` | Connection changes | Cambios de conexión |
| `other` | Other | Otros |
| tipo que a interface não conhece | unknown | desconocido |

## Caixa de entrada

| Termo | en | es |
|---|---|---|
| caixa de entrada | Inbox | Bandeja de entrada |
| conversas | Conversations | Conversaciones |
| contatos | Contacts | Contactos |
| mídias | Media | Multimedia |
| grupo | Group | Grupo |
| somente leitura | read-only | solo lectura |
| enviada pelo celular | Sent from the phone | Enviado desde el teléfono |
| enviada aqui | Sent here | Enviado desde aquí |
| tipo de mensagem não suportado | Unsupported message type | Tipo de mensaje no admitido |
| imagem não guardada | Image not stored | Imagen no guardada |
| aceitar e continuar | Accept and continue | Aceptar y continuar |
| mostrar mais | Show more | Mostrar más |
| retenção | Retention | Retención |
| dias de retenção | Retention in days | Retención en días |
| selar o histórico | Seal the history (redefinição da senha) | Sellar el historial (cambio de contraseña) |
| aceite (aceitar e continuar) | Accept (Accept and continue) | Aceptar (Aceptar y continuar) |
| envio não confirmado | Sending not confirmed | Envío no confirmado |
| apagar tudo | Delete all history | Borrar todo el historial |

## Agente de IA

| Termo | en | es |
|---|---|---|
| agente | AI agent | Agente de IA |
| respostas automáticas | Automatic replies | Respuestas automáticas |
| Pendentes | Pending | Pendientes |
| Registro | Log | Registro |
| resposta manual | Manual reply | Respuesta manual |
| aprovação | Approval | Aprobación |
| automático | Automatic | Automático |
| rascunho | Draft | Borrador |
| gatilho | Trigger | Disparador |
| janela | Window | Ventana |

Termos internos, fora da tela: `gatilho` é a mensagem de contato que pede resposta; `janela` é o horário
em que o agente responde; `marco de ativação` é o instante da última ativação ou retomada, a partir do qual
o agente considera mensagens; `Registro` é o resultado por gatilho, sem texto. `Pendentes` lista os
rascunhos aguardando aprovação. A marca "resposta manual" aparece no contato e na conversa individual.

## Fora do catálogo

O nome do produto "WhatsApp Agent", os nomes dos idiomas no seletor ("English" e "Español") e os
dados exibidos (datas, horas e quantidades, formatados pelo idioma ativo).

Termos internos da caixa de entrada, que a interface não mostra com esse nome: **coleta** (gravar um
aviso aceito, só para conta com aceite vigente), **selagem** (o `seal` que torna ilegível o histórico
anterior a uma redefinição de senha: é o "selar o histórico" acima) e **chave de envio** (identificador
de cada tentativa de resposta manual, único por tentativa, guardado na própria linha da mensagem e
anulado após 24 horas). Para revisão, o glossário dos textos en e es está em [validação final](validacao-final.md).
