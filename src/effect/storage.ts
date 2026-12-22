import { Context, Effect, Layer, Redacted } from 'effect';
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  GetObjectTaggingCommand,
  HeadObjectCommand,
  PutObjectCommand,
  PutObjectTaggingCommand,
  S3Client,
  S3ServiceException,
  StorageClass,
  type PutObjectCommandInput
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import mime from 'mime-types';
import { KRIDAS, PROJECT_S3_ALIAS } from '~/constants';
import { isAgentImageKey, type AgentImageMediaType } from '~/agents/image_attachments';
import { AppConfig } from './config';
import { StorageError } from './errors';

const ASSET_ROOTS = [...KRIDAS, 'collections'] as const;

/** Pre-rename uploads live under `crossword/`; deletable but never written again. */
const LEGACY_ASSET_ROOTS = [...ASSET_ROOTS, 'crossword'] as const;

export type AssetLocation =
  `${typeof PROJECT_S3_ALIAS}/${(typeof ASSET_ROOTS)[number]}/image_assets/${string}.webp`;

const ASSET_KEY_PATTERN = new RegExp(
  `^${PROJECT_S3_ALIAS}/(?:${ASSET_ROOTS.join('|')})/image_assets/[\\w.-]+\\.webp$`
);

const DELETE_KEY_PATTERN = new RegExp(
  `^${PROJECT_S3_ALIAS}/(?:${LEGACY_ASSET_ROOTS.join('|')})/image_assets/[\\w.-]+\\.webp$`
);

const tryStorage = <A>(operation: string, key: string | undefined, run: () => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (cause) => StorageError.make({ operation, key, cause })
  }).pipe(Effect.annotateLogs({ category: 'storage', operation, key }));

/** Max keys per `DeleteObjects` call (S3 limit). */
const DELETE_BATCH_SIZE = 1000;

/** How long a display URL for an agent chat image stays valid. */
export const AGENT_IMAGE_URL_TTL_SECONDS = 10 * 60;

/** In-process cache of agent image bytes (keys are immutable, so entries never go stale). */
const AGENT_IMAGE_CACHE_BYTES = 50 * 1024 * 1024;

/** Small LRU by total bytes: `Map` keeps insertion order, so the first entry is the oldest. */
export class ByteLruCache {
  private readonly entries = new Map<string, Uint8Array>();
  private total = 0;

  constructor(private readonly maxBytes: number) {}

  get(key: string): Uint8Array | undefined {
    const value = this.entries.get(key);
    if (value) {
      this.entries.delete(key);
      this.entries.set(key, value);
    }
    return value;
  }

  set(key: string, value: Uint8Array) {
    if (value.byteLength > this.maxBytes) return;
    this.delete(key);
    this.entries.set(key, value);
    this.total += value.byteLength;
    for (const [oldest, bytes] of this.entries) {
      if (this.total <= this.maxBytes) break;
      this.entries.delete(oldest);
      this.total -= bytes.byteLength;
    }
  }

  delete(key: string) {
    const value = this.entries.get(key);
    if (!value) return;
    this.entries.delete(key);
    this.total -= value.byteLength;
  }

  get size() {
    return this.total;
  }
}

const isNotFound = (error: S3ServiceException) =>
  error.name === 'NotFound' || error.name === 'NoSuchKey' || error.$metadata.httpStatusCode === 404;

const requireAgentImageKey = (key: string) => {
  if (!isAgentImageKey(key)) throw new Error(`Invalid agent image key: ${key}`);
};

export class ObjectStorage extends Context.Service<
  ObjectStorage,
  {
    readonly uploadAssetFile: (
      key: AssetLocation,
      fileBuffer: Buffer
    ) => Effect.Effect<unknown, StorageError>;
    readonly deleteAssetFile: (key: string) => Effect.Effect<unknown, StorageError>;
    /** Store an agent chat image, tagged `state=pending` until its message is sent. */
    readonly putAgentImage: (
      key: string,
      bytes: Uint8Array,
      mediaType: AgentImageMediaType
    ) => Effect.Effect<void, StorageError>;
    /** Whether the agent image exists. */
    readonly headAgentImage: (key: string) => Effect.Effect<boolean, StorageError>;
    /** The image bytes, or `null` when the object is gone. Cached in-process. */
    readonly getAgentImageBytes: (key: string) => Effect.Effect<Uint8Array | null, StorageError>;
    /** Retag images `state=sent` so the pending-expiry lifecycle rule skips them. Idempotent. */
    readonly tagAgentImagesSent: (keys: readonly string[]) => Effect.Effect<void, StorageError>;
    /** Delete agent images (any state), in batches of 1000. */
    readonly deleteAgentImages: (keys: readonly string[]) => Effect.Effect<void, StorageError>;
    /** Delete an image only while it is still `state=pending`; `true` when deleted. */
    readonly deletePendingAgentImage: (key: string) => Effect.Effect<boolean, StorageError>;
    /** Short-lived presigned GET URL for showing the image in the browser. */
    readonly signAgentImageUrl: (key: string) => Effect.Effect<string, StorageError>;
  }
>()('ObjectStorage') {
  static readonly Live = Layer.effect(ObjectStorage)(
    Effect.gen(function* () {
      const config = yield* AppConfig;
      const s3 = new S3Client({
        region: config.awsRegion,
        credentials: {
          accessKeyId: config.awsAccessKeyId,
          secretAccessKey: Redacted.value(config.awsSecretAccessKey)
        }
      });
      const bucket = config.awsS3BucketName;
      const imageCache = new ByteLruCache(AGENT_IMAGE_CACHE_BYTES);

      return {
        uploadAssetFile: (key, fileBuffer) =>
          tryStorage('uploadAssetFile', key, async () => {
            if (!ASSET_KEY_PATTERN.test(key)) {
              throw new Error(`Invalid asset key: ${key}`);
            }
            const uploadParams: PutObjectCommandInput = {
              Bucket: bucket,
              Key: key,
              Body: fileBuffer,
              ContentType: mime.lookup(key) || 'application/octet-stream',
              StorageClass: StorageClass.STANDARD
            };
            return s3.send(new PutObjectCommand(uploadParams));
          }),
        deleteAssetFile: (key) =>
          tryStorage('deleteAssetFile', key, async () => {
            if (!DELETE_KEY_PATTERN.test(key)) {
              throw new Error(`Invalid asset key: ${key}`);
            }
            return s3.send(
              new DeleteObjectCommand({
                Bucket: bucket,
                Key: key
              })
            );
          }),
        putAgentImage: (key, bytes, mediaType) =>
          tryStorage('putAgentImage', key, async () => {
            requireAgentImageKey(key);
            await s3.send(
              new PutObjectCommand({
                Bucket: bucket,
                Key: key,
                Body: bytes,
                ContentType: mediaType,
                CacheControl: 'private, max-age=31536000, immutable',
                Tagging: 'state=pending',
                StorageClass: StorageClass.STANDARD
              })
            );
          }),
        headAgentImage: (key) =>
          tryStorage('headAgentImage', key, async () => {
            requireAgentImageKey(key);
            if (imageCache.get(key)) return true;
            try {
              await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
              return true;
            } catch (error) {
              if (error instanceof S3ServiceException && isNotFound(error)) return false;
              throw error;
            }
          }),
        getAgentImageBytes: (key) =>
          tryStorage('getAgentImageBytes', key, async () => {
            requireAgentImageKey(key);
            const cached = imageCache.get(key);
            if (cached) return cached;
            try {
              const object = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
              if (!object.Body) return null;
              const bytes = await object.Body.transformToByteArray();
              imageCache.set(key, bytes);
              return bytes;
            } catch (error) {
              if (error instanceof S3ServiceException && isNotFound(error)) return null;
              throw error;
            }
          }),
        tagAgentImagesSent: (keys) =>
          tryStorage('tagAgentImagesSent', keys.join(','), async () => {
            keys.forEach(requireAgentImageKey);
            await Promise.all(
              [...new Set(keys)].map((key) =>
                s3.send(
                  new PutObjectTaggingCommand({
                    Bucket: bucket,
                    Key: key,
                    Tagging: { TagSet: [{ Key: 'state', Value: 'sent' }] }
                  })
                )
              )
            );
          }),
        deleteAgentImages: (keys) =>
          tryStorage('deleteAgentImages', undefined, async () => {
            keys.forEach(requireAgentImageKey);
            const unique = [...new Set(keys)];
            for (const key of unique) imageCache.delete(key);
            for (let start = 0; start < unique.length; start += DELETE_BATCH_SIZE) {
              const batch = unique.slice(start, start + DELETE_BATCH_SIZE);
              const result = await s3.send(
                new DeleteObjectsCommand({
                  Bucket: bucket,
                  Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true }
                })
              );
              if (result.Errors && result.Errors.length > 0) {
                const first = result.Errors[0];
                throw new Error(
                  `Failed to delete ${result.Errors.length} image(s): ${first?.Key} ${first?.Code} ${first?.Message}`
                );
              }
            }
          }),
        deletePendingAgentImage: (key) =>
          tryStorage('deletePendingAgentImage', key, async () => {
            requireAgentImageKey(key);
            let tags;
            try {
              tags = await s3.send(new GetObjectTaggingCommand({ Bucket: bucket, Key: key }));
            } catch (error) {
              if (error instanceof S3ServiceException && isNotFound(error)) return false;
              throw error;
            }
            const state = tags.TagSet?.find((tag) => tag.Key === 'state')?.Value;
            if (state !== 'pending') return false;
            await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
            imageCache.delete(key);
            return true;
          }),
        signAgentImageUrl: (key) =>
          tryStorage('signAgentImageUrl', key, async () => {
            requireAgentImageKey(key);
            return getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: key }), {
              expiresIn: AGENT_IMAGE_URL_TTL_SECONDS
            });
          })
      };
    })
  );
}
