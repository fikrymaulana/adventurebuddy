import type { Readable } from 'node:stream';

/** An inclusive byte range, already checked against the object size. */
export interface ByteRange {
  start: number;
  end: number;
}

/**
 * Where pack bytes live: a local directory or object storage (ADR 0007 §2). Paths are relative,
 * `/`-separated and built only from validated keys, versions and media paths.
 */
export interface ContentStore {
  /** The whole object, or undefined if it does not exist. */
  read(path: string): Promise<Uint8Array | undefined>;
  /** The object's size in bytes, or undefined if it does not exist. */
  size(path: string): Promise<number | undefined>;
  /** Streams the object, or one range of it; undefined if it does not exist. */
  stream(path: string, range?: ByteRange): Promise<Readable | undefined>;
}
