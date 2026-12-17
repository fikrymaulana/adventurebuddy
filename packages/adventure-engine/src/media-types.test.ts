import { describe, expect, it } from 'vitest';
import { hasMediaSignature, mediaExtension } from './media-types.ts';

const bytes = (...values: number[]) => Uint8Array.from(values);
const ascii = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0));

describe('media types', () => {
  it('reads the extension of allowed paths only', () => {
    expect(mediaExtension(`media/${'a'.repeat(16)}.png`)).toBe('png');
    expect(mediaExtension(`media/${'a'.repeat(16)}.svg`)).toBeUndefined();
    expect(mediaExtension(`media/../${'a'.repeat(16)}.png`)).toBeUndefined();
    expect(mediaExtension('media/Red-Ball.png')).toBeUndefined();
  });

  it('checks leading bytes against the declared type', () => {
    expect(hasMediaSignature('png', bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe(
      true,
    );
    expect(hasMediaSignature('webp', ascii('RIFF\u0000\u0000\u0000\u0000WEBPVP8 '))).toBe(true);
    expect(hasMediaSignature('mp3', ascii('ID3\u0004'))).toBe(true);
    expect(hasMediaSignature('mp3', bytes(0xff, 0xfb, 0x90))).toBe(true);
    expect(hasMediaSignature('png', ascii('<svg onload="x">'))).toBe(false);
    expect(hasMediaSignature('mp3', ascii('<html>'))).toBe(false);
  });
});
