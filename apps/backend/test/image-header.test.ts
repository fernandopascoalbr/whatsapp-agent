// Leitura do cabeçalho de imagem (research R7): bytes construídos à mão, nada decodificado.
import { describe, expect, it } from 'vitest';
import { readImageHeader } from '../src/features/inbox/image-header.js';

const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le16 = (n: number) => [n & 255, (n >> 8) & 255];
const le24 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];
const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));
const buf = (...parts: number[][]) => Buffer.from(parts.flat());

function jpeg(width: number, height: number, sof = 0xc0) {
  return buf(
    [0xff, 0xd8],
    [0xff, 0xe0, ...u16(4), 0, 0], // APP0 curto
    [0xff, sof, ...u16(11), 8, ...u16(height), ...u16(width), 3, 1, 0x22, 0],
    [0xff, 0xd9],
  );
}

function png(width: number, height: number) {
  return buf(
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    u32(13),
    ascii('IHDR'),
    u32(width),
    u32(height),
    [8, 6, 0, 0, 0],
    u32(0),
  );
}

function riff(...chunks: number[][]) {
  const body = chunks.flat();
  return buf(ascii('RIFF'), [...u32(body.length + 4)].reverse(), ascii('WEBP'), body);
}
const chunk = (id: string, data: number[]) => [...ascii(id), ...u32(data.length).reverse(), ...data];

function webpLossy(width: number, height: number) {
  return riff(chunk('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(width), ...le16(height)]));
}
function webpLossless(width: number, height: number) {
  const bits = (width - 1) | ((height - 1) << 14);
  return riff(chunk('VP8L', [0x2f, bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >> 24) & 255]));
}
function webpExtended(width: number, height: number, flags = 0) {
  return riff(chunk('VP8X', [flags, 0, 0, 0, ...le24(width - 1), ...le24(height - 1)]));
}

describe('JPEG', () => {
  it('lê largura e altura de SOF0', () => {
    expect(readImageHeader(jpeg(640, 480), 'image/jpeg')).toEqual({
      ok: true,
      mime: 'image/jpeg',
      width: 640,
      height: 480,
    });
  });

  it('aceita SOF2 (progressivo) e SOF15, mas pula C4, C8 e CC', () => {
    expect(readImageHeader(jpeg(10, 20, 0xc2), 'image/jpeg')).toMatchObject({ ok: true, width: 10, height: 20 });
    expect(readImageHeader(jpeg(10, 20, 0xcf), 'image/jpeg')).toMatchObject({ ok: true, width: 10, height: 20 });
    for (const marker of [0xc4, 0xc8, 0xcc]) {
      const skipped = buf(
        [0xff, 0xd8],
        [0xff, marker, ...u16(4), 0, 0],
        [0xff, 0xc0, ...u16(11), 8, ...u16(30), ...u16(40), 3, 1, 0x22, 0],
      );
      expect(readImageHeader(skipped, 'image/jpeg')).toMatchObject({ ok: true, width: 40, height: 30 });
    }
  });

  it('marcador de quadro ausente ou truncado é recusado', () => {
    expect(readImageHeader(buf([0xff, 0xd8], [0xff, 0xe0, ...u16(4), 0, 0], [0xff, 0xd9]), 'image/jpeg')).toEqual({
      ok: false,
      reason: 'not_image',
    });
    expect(readImageHeader(jpeg(10, 10).subarray(0, 12), 'image/jpeg')).toEqual({ ok: false, reason: 'not_image' });
    expect(readImageHeader(buf([0xff, 0xd8, 0xff]), 'image/jpeg')).toEqual({ ok: false, reason: 'not_image' });
  });
});

describe('PNG', () => {
  it('lê o IHDR', () => {
    expect(readImageHeader(png(1000, 2000), 'image/png')).toEqual({
      ok: true,
      mime: 'image/png',
      width: 1000,
      height: 2000,
    });
  });

  it('primeiro bloco que não é IHDR e cabeçalho truncado são recusados', () => {
    const wrong = png(10, 10);
    wrong.write('IDAT', 12, 'ascii');
    expect(readImageHeader(wrong, 'image/png')).toEqual({ ok: false, reason: 'not_image' });
    expect(readImageHeader(png(10, 10).subarray(0, 20), 'image/png')).toEqual({ ok: false, reason: 'not_image' });
  });
});

describe('WebP', () => {
  it('VP8 (com perda)', () => {
    expect(readImageHeader(webpLossy(320, 200), 'image/webp')).toEqual({
      ok: true,
      mime: 'image/webp',
      width: 320,
      height: 200,
    });
  });

  it('VP8L (sem perda)', () => {
    expect(readImageHeader(webpLossless(321, 201), 'image/webp')).toMatchObject({
      ok: true,
      width: 321,
      height: 201,
    });
  });

  it('VP8X estático', () => {
    expect(readImageHeader(webpExtended(800, 600), 'image/webp')).toMatchObject({
      ok: true,
      width: 800,
      height: 600,
    });
  });

  it('animado pelo bit do VP8X ou por ANIM/ANMF', () => {
    expect(readImageHeader(webpExtended(8, 8, 0x02), 'image/webp')).toEqual({ ok: true, animated: true, mime: 'image/webp', width: 8, height: 8 });
    const anim = riff(
      chunk('VP8X', [0, 0, 0, 0, ...le24(7), ...le24(7)]),
      chunk('ANIM', [0, 0, 0, 0, 0, 0]),
    );
    expect(readImageHeader(anim, 'image/webp')).toMatchObject({ ok: true, animated: true });
    const frames = riff(chunk('VP8X', [0, 0, 0, 0, ...le24(7), ...le24(7)]), chunk('ANMF', new Array(16).fill(0)));
    expect(readImageHeader(frames, 'image/webp')).toMatchObject({ ok: true, animated: true });
  });

  it('estático não vem marcado como animado', () => {
    expect(readImageHeader(webpLossy(10, 10), 'image/webp')).not.toHaveProperty('animated', true);
  });

  it('bloco desconhecido, truncado ou assinatura RIFF sem WEBP são recusados', () => {
    expect(readImageHeader(riff(chunk('JUNK', [1, 2, 3, 4])), 'image/webp')).toEqual({ ok: false, reason: 'not_image' });
    expect(readImageHeader(webpLossy(10, 10).subarray(0, 24), 'image/webp')).toEqual({ ok: false, reason: 'not_image' });
    const notWebp = webpLossy(10, 10);
    notWebp.write('AVIF', 8, 'ascii');
    expect(readImageHeader(notWebp, 'image/webp')).toEqual({ ok: false, reason: 'not_image' });
  });
});

describe('recusas gerais', () => {
  it('tipo declarado diferente do detectado', () => {
    expect(readImageHeader(png(10, 10), 'image/jpeg')).toEqual({ ok: false, reason: 'not_image' });
    expect(readImageHeader(jpeg(10, 10), 'image/webp')).toEqual({ ok: false, reason: 'not_image' });
  });

  it('assinatura inválida, tipo não suportado e vazio', () => {
    expect(readImageHeader(Buffer.from('GIF89a......'), 'image/gif')).toEqual({ ok: false, reason: 'not_image' });
    expect(readImageHeader(Buffer.from('texto qualquer sem imagem'), 'image/png')).toEqual({ ok: false, reason: 'not_image' });
    expect(readImageHeader(Buffer.alloc(0), 'image/jpeg')).toEqual({ ok: false, reason: 'not_image' });
  });

  it('acima de 4.096 x 4.096 em qualquer lado é recusado; exatamente 4.096 passa', () => {
    expect(readImageHeader(jpeg(4096, 4096), 'image/jpeg')).toMatchObject({ ok: true });
    expect(readImageHeader(jpeg(4097, 100), 'image/jpeg')).toEqual({ ok: false, reason: 'dimensions' });
    expect(readImageHeader(png(100, 4097), 'image/png')).toEqual({ ok: false, reason: 'dimensions' });
    expect(readImageHeader(webpExtended(5000, 10), 'image/webp')).toEqual({ ok: false, reason: 'dimensions' });
  });

  it('largura ou altura zero é recusada', () => {
    expect(readImageHeader(jpeg(0, 10), 'image/jpeg')).toEqual({ ok: false, reason: 'not_image' });
    expect(readImageHeader(png(10, 0), 'image/png')).toEqual({ ok: false, reason: 'not_image' });
  });
});
