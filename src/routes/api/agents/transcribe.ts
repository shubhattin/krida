import { createFileRoute } from '@tanstack/react-router';
import { runRouteEffect } from '~/effect/run';
import { getServerUserSession$ } from '~/lib/get_auth_from_cookie';
import { isSameOriginRequest } from '~/lib/same_origin';

/** Voice input for the agent chat: multipart `audio` (WAV) → `{ text }`. */
async function handleTranscribe(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request, import.meta.env.VITE_SITE_URL)) {
    return new Response('Cross-site request rejected', { status: 403 });
  }
  const session = await getServerUserSession$();
  if (session?.user?.role !== 'admin') return new Response('Forbidden', { status: 403 });

  const { MAX_TRANSCRIBE_BYTES, transcribeAudio } = await import('~/agents/server/transcribe');
  const length = Number(request.headers.get('content-length') ?? 0);
  if (length > MAX_TRANSCRIBE_BYTES) {
    return Response.json({ error: 'Recording is too long' }, { status: 413 });
  }
  const form = await request.formData().catch(() => null);
  const audio = form?.get('audio');
  if (!(audio instanceof Blob) || audio.size === 0) {
    return Response.json({ error: 'No audio' }, { status: 400 });
  }
  if (audio.size > MAX_TRANSCRIBE_BYTES) {
    return Response.json({ error: 'Recording is too long' }, { status: 413 });
  }

  return runRouteEffect(transcribeAudio(audio));
}

export const Route = createFileRoute('/api/agents/transcribe')({
  server: {
    handlers: {
      POST: ({ request }) => handleTranscribe(request)
    }
  }
});
