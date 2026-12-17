import {
  createDirectoryContentProvider,
  createS3ContentProvider,
  type ContentProvider,
} from '@adventure-buddy/content-provider';
import type { ContentConfig } from '../config.ts';

/** The configured content source (ADR 0007). S3 credentials come from the platform. */
export function contentProviderFor(config: ContentConfig): ContentProvider {
  return config.source === 's3'
    ? createS3ContentProvider({
        bucket: config.bucket,
        prefix: config.prefix,
        region: config.region,
        ...(config.endpoint ? { endpoint: config.endpoint } : {}),
      })
    : createDirectoryContentProvider({ root: config.root });
}
