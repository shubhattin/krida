import type { FilePart, TextPart } from 'ai';
import { z } from 'zod';
import { PROJECT_S3_ALIAS } from '~/constants';
import type { AgentUIMessage, ImageAttachmentData } from '~/agents/ui_message';

/** Anything carrying UI message parts (a full message, or a stored row's `parts`). */
type WithParts = Pick<AgentUIMessage, 'parts'>;

/** Images attached to a single message. */
export const MAX_IMAGE_ATTACHMENTS = 4;

/** Images across an entire chat (history + the new message). */
export const MAX_CHAT_IMAGE_ATTACHMENTS = 20;

/** A picked/pasted file larger than this is refused before resizing. */
export const MAX_IMAGE_INPUT_BYTES = 10 * 1024 * 1024;

/** The resized, re-encoded image the server stores (and the upload route accepts). */
export const MAX_STORED_IMAGE_BYTES = 1.5 * 1024 * 1024;

/** Multipart overhead allowed on top of the image itself (well under Vercel's ~4.5 MB cap). */
export const MAX_IMAGE_UPLOAD_REQUEST_BYTES = MAX_STORED_IMAGE_BYTES + 64 * 1024;

/** Longest edge after resizing. */
export const IMAGE_MAX_EDGE = 1568;

/** Pixel budget after resizing (~1.15 MP). */
export const IMAGE_MAX_PIXELS = 1_150_000;

/** Encoder quality for the stored WebP (or JPEG fallback). */
export const IMAGE_ENCODE_QUALITY = 0.85;

export type AgentImageMediaType = ImageAttachmentData['mediaType'];

/** Folder of agent chat images in the files bucket. Flat: no chat id in the key. */
export const AGENT_IMAGE_PREFIX = `${PROJECT_S3_ALIAS}/agent_chat_images/`;

const AGENT_IMAGE_KEY_PATTERN = new RegExp(
  `^${PROJECT_S3_ALIAS}/agent_chat_images/[A-Za-z0-9_-]{10,64}\\.(webp|jpg)$`
);

const INPUT_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'image/avif'
]);

const INPUT_IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.heic',
  '.heif',
  '.avif'
]);

/** `accept` attribute fragment for the file picker (combined with the text-file one). */
export const IMAGE_FILE_ACCEPT = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'image/avif',
  ...INPUT_IMAGE_EXTENSIONS
].join(',');

const extensionOf = (name: string) => {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot).toLowerCase();
};

/** Whether a picked / pasted / dropped file is an image we try to attach. */
export function isImageFile(file: { name: string; type: string }): boolean {
  const mime = file.type.split(';')[0]?.trim().toLowerCase() ?? '';
  if (INPUT_IMAGE_TYPES.has(mime)) return true;
  if (mime.startsWith('image/')) return false;
  return INPUT_IMAGE_EXTENSIONS.has(extensionOf(file.name));
}

/**
 * Target size for an image: fits within `IMAGE_MAX_EDGE` on the long edge and
 * `IMAGE_MAX_PIXELS` in area, keeps the aspect ratio, never upscales.
 */
export function fitImageSize(width: number, height: number) {
  if (!(width > 0 && height > 0) || !Number.isFinite(width) || !Number.isFinite(height)) {
    throw new RangeError(`Invalid image size ${width}×${height}`);
  }
  const scale = Math.min(
    1,
    IMAGE_MAX_EDGE / Math.max(width, height),
    Math.sqrt(IMAGE_MAX_PIXELS / (width * height))
  );
  // The epsilon keeps an exact fit (e.g. 3136 → 1568) from flooring one pixel short.
  return {
    width: Math.max(1, Math.floor(width * scale + 1e-9)),
    height: Math.max(1, Math.floor(height * scale + 1e-9))
  };
}

export function agentImageExtension(mediaType: AgentImageMediaType): 'webp' | 'jpg' {
  return mediaType === 'image/webp' ? 'webp' : 'jpg';
}

/** The S3 key for a new upload; `id` must be a random 10–64 char `[A-Za-z0-9_-]` id. */
export function agentImageKey(id: string, mediaType: AgentImageMediaType): string {
  return `${AGENT_IMAGE_PREFIX}${id}.${agentImageExtension(mediaType)}`;
}

/** Whether `key` names an agent chat image (and nothing else in the bucket). */
export function isAgentImageKey(key: string | null | undefined): key is string {
  return key != null && AGENT_IMAGE_KEY_PATTERN.test(key);
}

/** Media type an agent image key implies by its extension. */
export function agentImageKeyMediaType(key: string): AgentImageMediaType | null {
  if (!isAgentImageKey(key)) return null;
  return key.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
}

/** Detect the stored formats by magic bytes: WebP `RIFF....WEBP`, JPEG `FF D8 FF`. */
export function sniffImageType(bytes: Uint8Array): AgentImageMediaType | null {
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return 'image/webp';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  return null;
}

export const image_attachment_schema = z.object({
  id: z.string().min(1).max(64),
  key: z.string().refine(isAgentImageKey, 'Invalid image key'),
  name: z.string().min(1).max(200),
  mediaType: z.enum(['image/webp', 'image/jpeg']),
  size: z.number().int().min(1).max(MAX_STORED_IMAGE_BYTES),
  width: z.number().int().min(1).max(IMAGE_MAX_EDGE),
  height: z.number().int().min(1).max(IMAGE_MAX_EDGE)
});

export function messageImageAttachments(message: WithParts): ImageAttachmentData[] {
  return message.parts.flatMap((part) =>
    part.type === 'data-image_attachment' ? [part.data] : []
  );
}

/** Every image key used across `messages`, each once, in first-seen order. */
export function collectImageKeys(messages: readonly WithParts[]): string[] {
  const keys = new Set<string>();
  for (const message of messages) {
    for (const image of messageImageAttachments(message)) keys.add(image.key);
  }
  return [...keys];
}

/** Images already in a chat (used for the per-chat cap). */
export function countChatImages(messages: readonly WithParts[]): number {
  return messages.reduce((sum, message) => sum + messageImageAttachments(message).length, 0);
}

/** Validate a new message's images against the per-message and per-chat caps (client & server). */
export function validateMessageImages(
  incoming: readonly ImageAttachmentData[],
  historyCount = 0
): string | null {
  if (incoming.length > MAX_IMAGE_ATTACHMENTS) {
    return `Attach at most ${MAX_IMAGE_ATTACHMENTS} images per message.`;
  }
  for (const image of incoming) {
    if (!isAgentImageKey(image.key)) {
      return `“${image.name}” is not an uploaded chat image.`;
    }
    if (agentImageKeyMediaType(image.key) !== image.mediaType) {
      return `“${image.name}” has a media type that does not match its file.`;
    }
  }
  if (historyCount + incoming.length > MAX_CHAT_IMAGE_ATTACHMENTS) {
    return `A chat can hold at most ${MAX_CHAT_IMAGE_ATTACHMENTS} images; start a new chat to attach more.`;
  }
  return null;
}

/** Keys used in `before` that no message in `after` still uses (safe to delete from storage). */
export function removedImageKeys(
  before: readonly WithParts[],
  after: readonly WithParts[]
): string[] {
  const kept = new Set(collectImageKeys(after));
  return collectImageKeys(before).filter((key) => !kept.has(key));
}

/** Model input for an image part: the bytes when available, else a short note. */
export function imageAttachmentToModelPart(
  image: ImageAttachmentData,
  bytes: Uint8Array | undefined
): FilePart | TextPart {
  if (!bytes) {
    return { type: 'text', text: `(Image "${image.name}" is no longer available.)` };
  }
  return { type: 'file', mediaType: image.mediaType, data: bytes };
}

/** Where the browser loads an image (admin-only redirect to a short-lived signed URL). */
export function agentImageDisplayUrl(key: string): string {
  return `/api/agents/images?key=${encodeURIComponent(key)}`;
}

/** Pick a non-colliding name for a pasted image (`pasted-image-1.webp`, `pasted-image-2.webp`…). */
export function nextPastedImageName(existing: readonly { name: string }[]): string {
  const taken = new Set(existing.map((item) => item.name.toLowerCase()));
  for (let index = 1; index < 1000; index += 1) {
    const candidate = `pasted-image-${index}.webp`;
    if (!taken.has(candidate)) return candidate;
  }
  return `pasted-image-${Date.now().toString(36)}.webp`;
}

export function formatImageBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
