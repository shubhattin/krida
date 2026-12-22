import { createFileRoute } from '@tanstack/react-router';
import { Effect } from 'effect';
import { nanoid } from 'nanoid';
import {
  MAX_IMAGE_UPLOAD_REQUEST_BYTES,
  MAX_STORED_IMAGE_BYTES,
  agentImageKey,
  isAgentImageKey,
  sniffImageType
} from '~/agents/image_attachments';
import { runRouteEffect } from '~/effect/run';
import { ObjectStorage } from '~/effect/storage';
import { getServerUserSession$ } from '~/lib/get_auth_from_cookie';
import { isSameOriginRequest } from '~/lib/same_origin';

const isAdmin = async () => {
  const session = await getServerUserSession$();
  return session?.user?.role === 'admin';
};

/**
 * Upload an agent chat image: multipart `image`, already resized and re-encoded in the browser
 * (WebP, or JPEG where WebP encoding is missing). Stored tagged `state=pending` until its message
 * is sent → `{ key, mediaType, size }`.
 */
async function handleUpload(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request, import.meta.env.VITE_SITE_URL)) {
    return new Response('Cross-site request rejected', { status: 403 });
  }
  if (!(await isAdmin())) return new Response('Forbidden', { status: 403 });

  const length = Number(request.headers.get('content-length') ?? 0);
  if (length > MAX_IMAGE_UPLOAD_REQUEST_BYTES) {
    return Response.json({ error: 'Image is too large' }, { status: 413 });
  }
  const form = await request.formData().catch(() => null);
  const image = form?.get('image');
  if (!(image instanceof Blob) || image.size === 0) {
    return Response.json({ error: 'No image' }, { status: 400 });
  }
  if (image.size > MAX_STORED_IMAGE_BYTES) {
    return Response.json({ error: 'Image is too large' }, { status: 413 });
  }
  const bytes = new Uint8Array(await image.arrayBuffer());
  const mediaType = sniffImageType(bytes);
  if (!mediaType) {
    return Response.json({ error: 'Only WebP or JPEG images can be stored' }, { status: 400 });
  }
  const declared = image.type.split(';')[0]?.trim().toLowerCase();
  if (declared && declared !== mediaType) {
    return Response.json({ error: 'Image type does not match its content' }, { status: 400 });
  }

  const key = agentImageKey(nanoid(21), mediaType);
  return runRouteEffect(
    Effect.gen(function* () {
      const storage = yield* ObjectStorage;
      yield* storage.putAgentImage(key, bytes, mediaType);
      return { key, mediaType, size: bytes.byteLength };
    })
  );
}

/** Drop an image whose chip was removed before sending. Only a still-pending image is deleted. */
async function handleDiscard(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request, import.meta.env.VITE_SITE_URL)) {
    return new Response('Cross-site request rejected', { status: 403 });
  }
  if (!(await isAdmin())) return new Response('Forbidden', { status: 403 });

  const key = new URL(request.url).searchParams.get('key');
  if (!isAgentImageKey(key)) return Response.json({ error: 'Invalid key' }, { status: 400 });
  return runRouteEffect(
    Effect.gen(function* () {
      const storage = yield* ObjectStorage;
      return { deleted: yield* storage.deletePendingAgentImage(key) };
    })
  );
}

/** Show an image: redirect to a short-lived signed URL (URLs are never stored). */
async function handleDisplay(request: Request): Promise<Response> {
  if (!(await isAdmin())) return new Response('Forbidden', { status: 403 });

  const key = new URL(request.url).searchParams.get('key');
  if (!isAgentImageKey(key)) return Response.json({ error: 'Invalid key' }, { status: 400 });
  return runRouteEffect(
    Effect.gen(function* () {
      const storage = yield* ObjectStorage;
      return yield* storage.signAgentImageUrl(key);
    }),
    {
      onSuccess: (url) =>
        new Response(null, {
          status: 302,
          // Shorter than the signed URL's lifetime, so a cached redirect never points at an
          // expired signature.
          headers: { Location: url, 'Cache-Control': 'private, max-age=300' }
        })
    }
  );
}

export const Route = createFileRoute('/api/agents/images')({
  server: {
    handlers: {
      GET: ({ request }) => handleDisplay(request),
      POST: ({ request }) => handleUpload(request),
      DELETE: ({ request }) => handleDiscard(request)
    }
  }
});
