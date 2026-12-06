/** `data` sintética e válida de um `messages.upsert` de texto, para os testes que só precisam de um aviso. */
export const MESSAGE_DATA = {
  key: { id: 'SENTINELA-ID-1', remoteJid: '5511900000001@s.whatsapp.net', fromMe: false },
  pushName: 'SENTINELA-NOME',
  messageType: 'conversation',
  messageTimestamp: 1_700_000_000,
  message: { conversation: 'SENTINELA-CONTEUDO' },
};
