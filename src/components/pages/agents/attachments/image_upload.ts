import { z } from 'zod';
import {
  agentImageExtension,
  isAgentImageKey,
  type AgentImageMediaType
} from '~/agents/image_attachments';

const IMAGES_API = '/api/agents/images';

const uploaded_image_schema = z.object({
  key: z.string().refine(isAgentImageKey),
  mediaType: z.enum(['image/webp', 'image/jpeg']),
  size: z.number().int().positive()
});

export type UploadedImage = z.infer<typeof uploaded_image_schema>;

const error_body_schema = z.object({ error: z.string().min(1) });

async function errorMessage(response: Response): Promise<string> {
  const body = error_body_schema.safeParse(await response.json().catch(() => null));
  if (body.success) return body.data.error;
  return response.status === 413 ? 'Image is too large' : `Upload failed (${response.status})`;
}

/** Upload an already resized image; stored as pending until its message is sent. */
export async function uploadAgentImage(
  blob: Blob,
  mediaType: AgentImageMediaType,
  signal?: AbortSignal
): Promise<UploadedImage> {
  const form = new FormData();
  form.append('image', blob, `image.${agentImageExtension(mediaType)}`);
  const response = await fetch(IMAGES_API, { method: 'POST', body: form, signal });
  if (!response.ok) throw new Error(await errorMessage(response));
  const uploaded = uploaded_image_schema.safeParse(await response.json().catch(() => null));
  if (!uploaded.success) throw new Error('Unexpected upload response');
  return uploaded.data;
}

/** Best-effort: drop an unsent upload (the server only deletes it while still pending). */
export function discardAgentImage(key: string) {
  void fetch(`${IMAGES_API}?key=${encodeURIComponent(key)}`, {
    method: 'DELETE',
    keepalive: true
  }).catch(() => undefined);
}
