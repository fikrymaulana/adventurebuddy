/**
 * Media types a pack may contain (ADR 0007 §4). SVG (can carry scripts) and Lottie JSON (no
 * renderer yet) are not allowed.
 */
export const MEDIA_TYPES = {
  png: { kind: 'image', contentType: 'image/png' },
  webp: { kind: 'image', contentType: 'image/webp' },
  mp3: { kind: 'audio', contentType: 'audio/mpeg' },
} as const;
export type MediaExtension = keyof typeof MEDIA_TYPES;

/** `media/<content hash>.<ext>`: no descriptive file names. */
export const MEDIA_PATH_PATTERN = /^media\/([0-9a-f]{16,64})\.(png|webp|mp3)$/;

export function mediaExtension(path: string): MediaExtension | undefined {
  const match = MEDIA_PATH_PATTERN.exec(path);
  return match?.[2] as MediaExtension | undefined;
}

const startsWith = (bytes: Uint8Array, signature: readonly number[], offset = 0) =>
  signature.every((byte, index) => bytes[offset + index] === byte);

/** True when the file's leading bytes match its declared type. */
export function hasMediaSignature(extension: MediaExtension, bytes: Uint8Array): boolean {
  switch (extension) {
    case 'png':
      return startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'webp':
      // "RIFF" <size> "WEBP"
      return (
        startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
        startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
      );
    case 'mp3': {
      // An ID3 tag, or an MPEG audio frame sync.
      const first = bytes[0];
      const second = bytes[1];
      return (
        startsWith(bytes, [0x49, 0x44, 0x33]) ||
        (first === 0xff && second !== undefined && (second & 0xe0) === 0xe0)
      );
    }
  }
}
