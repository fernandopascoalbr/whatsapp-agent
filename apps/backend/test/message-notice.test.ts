// Leitura do aviso de mensagem (contracts/evolution.md). Dados sintéticos; nada é lançado.
import { describe, expect, it } from 'vitest';
import { parseMessageNotice } from '../src/features/inbox/message-notice.js';

const SECONDS = 1_767_268_800; // 2026-01-01T12:00:00Z
const DIRECT = '5511999990001@s.whatsapp.net';
const GROUP = '120363000000000001@g.us';

const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const jpegBytes = (size = 64) =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xc0, ...u16(11), 8, ...u16(30), ...u16(40), 3, 1, 0x22, 0, 0xff, 0xd9]),
    Buffer.alloc(Math.max(0, size - 17)),
  ]);

function webpExtended(flags: number) {
  const body = Buffer.concat([
    Buffer.from('WEBPVP8X'),
    Buffer.from([10, 0, 0, 0, flags, 0, 0, 0, 7, 0, 0, 7, 0, 0]),
  ]);
  const size = Buffer.alloc(4);
  size.writeUInt32LE(body.length);
  return Buffer.concat([Buffer.from('RIFF'), size, body]);
}

function notice(overrides: Record<string, unknown> = {}, key: Record<string, unknown> = {}) {
  return {
    key: { id: 'MSG-1', remoteJid: DIRECT, fromMe: false, ...key },
    pushName: 'Pessoa Sintetica',
    messageType: 'conversation',
    messageTimestamp: SECONDS,
    message: { conversation: 'ola sintetico' },
    ...overrides,
  };
}

const parsed = (data: unknown) => parseMessageNotice(data);
const stored = (data: unknown) => {
  const result = parsed(data);
  if (result.outcome !== 'message') throw new Error(`esperava mensagem, veio ${result.outcome}`);
  return result.message;
};

describe('texto', () => {
  it('conversation', () => {
    expect(stored(notice())).toEqual({
      externalId: 'MSG-1',
      fromMe: false,
      rawAt: new Date(SECONDS * 1000),
      kind: 'text',
      text: 'ola sintetico',
      textTruncated: false,
      mediaBytes: null,
      chat: { kind: 'direct', number: '5511999990001', name: 'Pessoa Sintetica' },
    });
  });

  it('extendedTextMessage', () => {
    const message = stored(notice({ message: { extendedTextMessage: { text: 'com link' } } }));
    expect(message).toMatchObject({ kind: 'text', text: 'com link' });
  });

  it('texto de 65.536 caracteres passa; 65.537 é truncado com marca', () => {
    expect(stored(notice({ message: { conversation: 'a'.repeat(65_536) } }))).toMatchObject({
      textTruncated: false,
    });
    const long = stored(notice({ message: { conversation: 'a'.repeat(65_537) } }));
    expect(long.text).toHaveLength(65_536);
    expect(long.textTruncated).toBe(true);
  });

  it('o nome do contato vem só de mensagem recebida; da própria conta, nulo', () => {
    expect(stored(notice({}, { fromMe: true })).chat).toEqual({
      kind: 'direct',
      number: '5511999990001',
      name: null,
    });
    expect(stored(notice({ pushName: '' })).chat).toMatchObject({ name: null });
    expect(stored(notice({ pushName: 'x'.repeat(300) })).chat).toMatchObject({ name: 'x'.repeat(256) });
  });

  it('número com sufixo de dispositivo', () => {
    expect(stored(notice({}, { remoteJid: '5511999990001:12@s.whatsapp.net' })).chat).toMatchObject({
      number: '5511999990001',
    });
  });
});

describe('grupo', () => {
  it('guarda o grupo e o autor; nome do autor só de mensagem recebida', () => {
    const message = stored(notice({}, { remoteJid: GROUP, participant: '5511888880002@s.whatsapp.net' }));
    expect(message.chat).toEqual({
      kind: 'group',
      jid: GROUP,
      authorNumber: '5511888880002',
      authorName: 'Pessoa Sintetica',
    });
    expect(stored(notice({}, { remoteJid: GROUP, fromMe: true })).chat).toEqual({
      kind: 'group',
      jid: GROUP,
      authorNumber: null,
      authorName: null,
    });
  });

  it('autor @lid vira número ausente', () => {
    expect(stored(notice({}, { remoteJid: GROUP, participant: '99999999999@lid' })).chat).toMatchObject({
      authorNumber: null,
    });
  });
});

describe('ignorados (contados, não guardados)', () => {
  for (const [title, jid, extra] of [
    ['status', 'status@broadcast', {}],
    ['canal', '120363000000000009@newsletter', {}],
    ['@lid sem alternativa', '99999999999@lid', {}],
    ['@lid com alternativa inválida', '99999999999@lid', { remoteJidAlt: 'x@lid' }],
    ['número que não é número', 'abc@s.whatsapp.net', {}],
  ] as const) {
    it(title, () => {
      expect(parsed(notice({}, { remoteJid: jid, ...extra }))).toEqual({ outcome: 'ignored' });
    });
  }

  it('@lid com alternativa válida usa a alternativa', () => {
    expect(stored(notice({}, { remoteJid: '99999999999@lid', remoteJidAlt: DIRECT })).chat).toMatchObject({
      kind: 'direct',
      number: '5511999990001',
    });
  });

  it('mensagem de protocolo', () => {
    expect(parsed(notice({ message: { protocolMessage: { type: 0 } }, messageType: 'protocolMessage' }))).toEqual({
      outcome: 'ignored',
    });
  });
});

describe('estrutura inválida → recusa', () => {
  const cases: [string, unknown][] = [
    ['não objeto', 'texto'],
    ['nulo', null],
    ['lista', []],
    ['sem key', notice({ key: undefined })],
    ['sem key.id', notice({}, { id: undefined })],
    ['key.id vazio', notice({}, { id: '' })],
    ['key.id acima de 128', notice({}, { id: 'x'.repeat(129) })],
    ['sem remoteJid', notice({}, { remoteJid: undefined })],
    ['fromMe que não é booleano', notice({}, { fromMe: 'false' })],
    ['sem horário', notice({ messageTimestamp: undefined })],
    ['horário em texto', notice({ messageTimestamp: 'agora' })],
    ['horário NaN', notice({ messageTimestamp: Number.NaN })],
    ['horário negativo', notice({ messageTimestamp: -5 })],
    ['message ausente', notice({ message: undefined })],
    ['message texto', notice({ message: 'SENTINELA' })],
    ['message lista', notice({ message: [] })],
  ];
  for (const [title, data] of cases) {
    it(title, () => {
      expect(parsed(data)).toEqual({ outcome: 'invalid' });
    });
  }
});

describe('tipos', () => {
  it('cada tipo de mídia guarda tipo, tamanho informado e legenda, sem arquivo', () => {
    const table: [string, Record<string, unknown>, string][] = [
      ['audio', { audioMessage: { fileLength: '2048', seconds: 4 } }, 'audio'],
      ['video', { videoMessage: { fileLength: 4096, caption: 'legenda' } }, 'video'],
      ['document', { documentMessage: { fileLength: 100, caption: 'legenda' } }, 'document'],
      ['location', { locationMessage: { degreesLatitude: 1, degreesLongitude: 2 } }, 'location'],
      ['live location', { liveLocationMessage: {} }, 'location'],
      ['contact', { contactMessage: { displayName: 'SENTINELA' } }, 'contact'],
      ['contacts', { contactsArrayMessage: {} }, 'contact'],
      ['sticker', { stickerMessage: { fileLength: 10 } }, 'sticker'],
    ];
    for (const [, message, kind] of table) {
      const result = stored(notice({ message }));
      expect(result.kind).toBe(kind);
      expect(result.image).toBeUndefined();
    }
    expect(stored(notice({ message: { audioMessage: { fileLength: '2048' } } })).mediaBytes).toBe(2048);
    expect(stored(notice({ message: { videoMessage: { fileLength: 4096, caption: 'legenda' } } }))).toMatchObject({
      mediaBytes: 4096,
      text: 'legenda',
    });
    expect(stored(notice({ message: { audioMessage: { fileLength: 'abc' } } })).mediaBytes).toBeNull();
    // Nada de conteúdo do contato ou da localização é guardado.
    const contact = stored(notice({ message: { contactMessage: { displayName: 'SENTINELA' } } }));
    expect(JSON.stringify(contact)).not.toContain('SENTINELA');
  });

  it('tipo não tratado (reação, enquete, edição, desconhecido) vira marcador sem conteúdo', () => {
    const messages = [
      { reactionMessage: { text: 'SENTINELA' } },
      { pollCreationMessage: { name: 'SENTINELA' } },
      { protocolMessage: { type: 14, editedMessage: { conversation: 'SENTINELA' } } },
      { algoNovo: { texto: 'SENTINELA' } },
      {},
    ];
    for (const message of messages) {
      const result = stored(notice({ message, messageType: 'outro' }));
      expect(result).toMatchObject({ kind: 'unsupported', text: null, mediaBytes: null });
      expect(JSON.stringify(result)).not.toContain('SENTINELA');
    }
  });
});

describe('imagem', () => {
  const image = (data: Buffer | string | undefined, extra: Record<string, unknown> = {}, declared = 'image/jpeg') =>
    notice({
      message: {
        imageMessage: { mimetype: declared, fileLength: '999', caption: 'legenda', ...extra },
        base64: typeof data === 'string' || data === undefined ? data : data.toString('base64'),
      },
    });

  it('guarda o arquivo, os metadados e o tamanho real', () => {
    const bytes = jpegBytes(500);
    const message = stored(image(bytes));
    expect(message).toMatchObject({ kind: 'image', text: 'legenda', mediaBytes: 500 });
    expect(message.image).toEqual({ mime: 'image/jpeg', width: 40, height: 30, data: bytes });
  });

  it('base64 ausente ou vazio → not_delivered, sem perder a legenda', () => {
    for (const data of [undefined, '']) {
      expect(stored(image(data))).toMatchObject({
        kind: 'image',
        text: 'legenda',
        image: { reason: 'not_delivered' },
      });
    }
  });

  it('maior que 2 MB → too_large, conferido sobre o base64 antes de decodificar', () => {
    const huge = 'A'.repeat(Math.ceil(((2 * 1024 * 1024 + 1) * 4) / 3) + 4);
    expect(stored(image(huge)).image).toEqual({ reason: 'too_large' });
    expect(stored(image(jpegBytes(2 * 1024 * 1024))).image).toMatchObject({ mime: 'image/jpeg' });
  });

  it('tamanho informado acima de 2 MB → too_large mesmo sem arquivo', () => {
    expect(stored(image(undefined, { fileLength: String(3 * 1024 * 1024) })).image).toEqual({
      reason: 'too_large',
    });
  });

  it('conteúdo que não é a imagem declarada → not_image; dimensões acima do limite → dimensions', () => {
    expect(stored(image(Buffer.from('SENTINELA nao e imagem'))).image).toEqual({ reason: 'not_image' });
    expect(stored(image(jpegBytes(100), {}, 'image/png')).image).toEqual({ reason: 'not_image' });
    expect(stored(image(jpegBytes(100), {}, '')).image).toEqual({
      reason: 'not_image',
    });
    const big = jpegBytes(100);
    big.writeUInt16BE(5000, 9);
    expect(stored(image(big)).image).toEqual({ reason: 'dimensions' });
  });

  it('WebP animado é figurinha, sem arquivo; WebP estático é imagem', () => {
    const animated = stored(image(webpExtended(0x02), {}, 'image/webp'));
    expect(animated).toMatchObject({ kind: 'sticker' });
    expect(animated.image).toBeUndefined();
    expect(stored(image(webpExtended(0), {}, 'image/webp'))).toMatchObject({ kind: 'image' });
  });

  it('o resultado não carrega o base64 original', () => {
    const message = stored(image(jpegBytes(100)));
    expect(JSON.stringify({ ...message, image: undefined })).not.toContain(jpegBytes(100).toString('base64'));
  });
});

describe('sem lançar nem citar conteúdo', () => {
  it('entradas estranhas nunca lançam', () => {
    const odd: unknown[] = [
      undefined,
      1,
      { key: { id: {}, remoteJid: [], fromMe: {} }, message: {}, messageTimestamp: {} },
      notice({ message: { imageMessage: 'SENTINELA', base64: { SENTINELA: 1 } } }),
      notice({ message: { conversation: { SENTINELA: 1 } } }),
      notice({ pushName: { SENTINELA: 1 } }),
    ];
    for (const data of odd) {
      let result: unknown;
      expect(() => {
        result = parsed(data);
      }).not.toThrow();
      expect(JSON.stringify(result)).not.toContain('SENTINELA');
    }
  });
});
