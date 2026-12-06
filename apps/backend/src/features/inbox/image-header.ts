/**
 * Leitura do cabeçalho de imagem sem biblioteca (research R7): só o começo do arquivo é lido, nada é
 * decodificado. Confere a assinatura contra o tipo declarado e extrai largura e altura.
 */

export const MAX_SIDE = 4096;

export type ImageHeader =
  | { ok: true; mime: string; width: number; height: number; animated?: true }
  | { ok: false; reason: 'not_image' | 'dimensions' };

const NOT_IMAGE = { ok: false, reason: 'not_image' } as const;

interface Found {
  width: number;
  height: number;
  animated?: true;
}

function jpeg(data: Buffer): Found | undefined {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff) return undefined;
  let at = 2;
  while (at + 4 <= data.length) {
    if (data[at] !== 0xff) return undefined;
    const marker = data[at + 1] as number;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return undefined;
    const standalone = marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8);
    if (standalone) {
      at += 2;
      continue;
    }
    const length = data.readUInt16BE(at + 2);
    if (length < 2) return undefined;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (at + 9 > data.length) return undefined;
      return { height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7) };
    }
    at += 2 + length;
  }
  return undefined;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function png(data: Buffer): Found | undefined {
  if (data.length < 24 || !data.subarray(0, 8).equals(PNG_SIGNATURE)) return undefined;
  if (data.toString('ascii', 12, 16) !== 'IHDR') return undefined;
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}

function webp(data: Buffer): Found | undefined {
  if (data.length < 16 || data.toString('ascii', 0, 4) !== 'RIFF' || data.toString('ascii', 8, 12) !== 'WEBP') {
    return undefined;
  }
  const id = data.toString('ascii', 12, 16);
  if (id === 'VP8 ') {
    if (data.length < 30 || data[23] !== 0x9d || data[24] !== 0x01 || data[25] !== 0x2a) return undefined;
    return { width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
  }
  if (id === 'VP8L') {
    if (data.length < 25 || data[20] !== 0x2f) return undefined;
    const bits = data.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (id === 'VP8X') {
    if (data.length < 30) return undefined;
    const found: Found = {
      width: data.readUIntLE(24, 3) + 1,
      height: data.readUIntLE(27, 3) + 1,
    };
    let animated = ((data[20] as number) & 0x02) !== 0;
    // Procura ANIM/ANMF nos blocos seguintes, dentro do que já veio.
    let at = 20 + data.readUInt32LE(16);
    while (!animated && at + 8 <= data.length) {
      const next = data.toString('ascii', at, at + 4);
      if (next === 'ANIM' || next === 'ANMF') animated = true;
      const size = data.readUInt32LE(at + 4);
      at += 8 + size + (size % 2);
    }
    return animated ? { ...found, animated: true } : found;
  }
  return undefined;
}

const READERS: Record<string, (data: Buffer) => Found | undefined> = {
  'image/jpeg': jpeg,
  'image/png': png,
  'image/webp': webp,
};

/** `declared` é o tipo informado pela integração; qualquer divergência com a assinatura recusa. */
export function readImageHeader(data: Buffer, declared: string): ImageHeader {
  const found = READERS[declared]?.(data);
  if (!found || found.width < 1 || found.height < 1) return NOT_IMAGE;
  if (found.width > MAX_SIDE || found.height > MAX_SIDE) return { ok: false, reason: 'dimensions' };
  return { ok: true, mime: declared, ...found };
}
