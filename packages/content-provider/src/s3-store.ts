import {
  GetObjectCommand,
  HeadObjectCommand,
  NoSuchKey,
  NotFound,
  S3Client,
  type S3ClientConfig,
} from '@aws-sdk/client-s3';
import { Readable } from 'node:stream';
import type { ContentStore } from './store.ts';

export interface S3StoreOptions {
  bucket: string;
  /** Key prefix inside the bucket, e.g. `packs/`. Empty for the bucket root. */
  prefix?: string;
  region: string;
  /** For S3-compatible providers other than AWS. */
  endpoint?: string;
  /**
   * Credentials normally come from the platform (role or AWS_* environment variables) and are
   * never part of our configuration. Only tests pass them explicitly.
   */
  credentials?: S3ClientConfig['credentials'];
}

const isMissing = (error: unknown) =>
  error instanceof NoSuchKey ||
  error instanceof NotFound ||
  (error instanceof Error &&
    'name' in error &&
    (error.name === 'NoSuchKey' || error.name === 'NotFound'));

/**
 * Content from S3-compatible object storage, read-only. The API's identity needs only
 * GetObject on the prefix (HeadObject is covered by the same permission).
 */
export function createS3Store(options: S3StoreOptions): ContentStore {
  const client = new S3Client({
    region: options.region,
    ...(options.endpoint ? { endpoint: options.endpoint, forcePathStyle: true } : {}),
    ...(options.credentials ? { credentials: options.credentials } : {}),
  });
  const key = (path: string) => `${options.prefix ?? ''}${path}`;

  async function get(path: string, range?: string) {
    try {
      return await client.send(
        new GetObjectCommand({
          Bucket: options.bucket,
          Key: key(path),
          ...(range ? { Range: range } : {}),
        }),
      );
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
  }

  return {
    async read(path) {
      const object = await get(path);
      return object?.Body ? await object.Body.transformToByteArray() : undefined;
    },
    async size(path) {
      try {
        const head = await client.send(
          new HeadObjectCommand({ Bucket: options.bucket, Key: key(path) }),
        );
        return head.ContentLength;
      } catch (error) {
        if (isMissing(error)) return undefined;
        throw error;
      }
    },
    async stream(path, range) {
      const object = await get(
        path,
        range ? `bytes=${String(range.start)}-${String(range.end)}` : undefined,
      );
      if (!object?.Body) return undefined;
      const body: unknown = object.Body;
      // In Node the SDK returns a Node readable stream.
      if (body instanceof Readable) return body;
      return Readable.fromWeb(object.Body.transformToWebStream() as never);
    },
  };
}
