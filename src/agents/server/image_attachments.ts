import { Effect } from 'effect';
import {
  collectImageKeys,
  countChatImages,
  messageImageAttachments,
  validateMessageImages
} from '~/agents/image_attachments';
import type { AgentUIMessage } from '~/agents/ui_message';
import { findAgentChat } from '~/agents/server/chat_store';
import { BadRequestError } from '~/effect/errors';
import { ObjectStorage } from '~/effect/storage';

/**
 * Check the new message's images (caps, keys, and that each new upload exists), then retag them
 * `state=sent` so the pending-expiry lifecycle rule keeps them. Retagging is idempotent, so a
 * retry/resend of the same message is fine.
 */
export const acceptIncomingImages = Effect.fn('agents.accept_incoming_images')(function* (
  incoming: AgentUIMessage,
  history: readonly AgentUIMessage[]
) {
  const images = messageImageAttachments(incoming);
  if (images.length === 0) return;
  const error = validateMessageImages(images, countChatImages(history));
  if (error) return yield* Effect.fail(BadRequestError.make({ message: error }));

  const storage = yield* ObjectStorage;
  const known = new Set(collectImageKeys(history));
  const fresh = images.filter((image) => !known.has(image.key));
  const exists = yield* Effect.forEach(fresh, (image) => storage.headAgentImage(image.key), {
    concurrency: 'unbounded'
  });
  const missing = fresh.find((_, index) => !exists[index]);
  if (missing) {
    return yield* Effect.fail(
      BadRequestError.make({
        message: `“${missing.name}” is no longer available; remove it and attach it again.`
      })
    );
  }
  yield* storage.tagAgentImagesSent(images.map((image) => image.key));
});

/**
 * The bytes of every image in the conversation, by key, for `convertDataPart` (which is sync).
 * A failed or missing read is left out: the converter then tells the model the image is gone.
 */
export const loadConversationImageBytes = Effect.fn('agents.load_image_bytes')(function* (
  messages: readonly AgentUIMessage[]
) {
  const keys = collectImageKeys(messages);
  const bytes = new Map<string, Uint8Array>();
  if (keys.length === 0) return bytes;
  const storage = yield* ObjectStorage;
  const loaded = yield* Effect.forEach(
    keys,
    (key) =>
      storage.getAgentImageBytes(key).pipe(
        // One retry for a passing S3 hiccup before the model is told the image is gone.
        Effect.retry({ times: 1 }),
        Effect.catch((error) =>
          Effect.logWarning('Could not read agent chat image', error).pipe(Effect.as(null))
        )
      ),
    { concurrency: 8 }
  );
  keys.forEach((key, index) => {
    const value = loaded[index];
    if (value) bytes.set(key, value);
  });
  return bytes;
});

/** Delete images whose messages are gone. Best-effort: logs and never fails the caller. */
export const deleteAgentImagesQuietly = Effect.fn('agents.delete_images')(function* (
  keys: readonly string[]
) {
  if (keys.length === 0) return;
  const storage = yield* ObjectStorage;
  yield* storage
    .deleteAgentImages(keys)
    .pipe(Effect.catch((error) => Effect.logWarning('Could not delete agent chat images', error)));
});

/**
 * After a failed save: if the chat is gone (deleted mid-reply), delete the new message's images.
 * The chat's stored images went with it, but these were already marked sent, so they'd never
 * expire. When the chat can't be looked up, the images are kept.
 */
export const deleteImagesOfVanishedChat = Effect.fn('agents.delete_vanished_chat_images')(
  function* (chatId: string, incoming: AgentUIMessage) {
    const keys = collectImageKeys([incoming]);
    if (keys.length === 0) return;
    const gone = yield* findAgentChat(chatId).pipe(
      Effect.as(false),
      Effect.catchTag('NotFoundError', () => Effect.succeed(true)),
      Effect.catch(() => Effect.succeed(false))
    );
    if (gone) yield* deleteAgentImagesQuietly(keys);
  }
);
