import { Effect, Redacted } from 'effect';
import { z } from 'zod';
import { AppConfig } from '~/effect/config';
import { AiProviderError } from '~/effect/errors';

/** Tried in order: Cohere Transcribe 2 first, NVIDIA Parakeet (English) when it fails. */
export const TRANSCRIBE_MODELS = ['cohere/transcribe-2', 'moondream/parakeet-ultra'] as const;

/** Uploads above this are refused (Vercel caps request bodies at 4.5 MB). */
export const MAX_TRANSCRIBE_BYTES = 4 * 1024 * 1024;

const TRANSCRIBE_URL = 'https://openrouter.ai/api/v1/audio/transcriptions';

const transcription_schema = z.object({ text: z.string() });

const transcribeWith = (apiKey: string, model: string, audio: Blob) =>
  Effect.tryPromise({
    try: async () => {
      const form = new FormData();
      form.append('model', model);
      form.append('file', audio, 'speech.wav');
      const response = await fetch(TRANSCRIBE_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: AbortSignal.timeout(60_000)
      });
      if (!response.ok) {
        throw new Error(`${model} → ${response.status}: ${(await response.text()).slice(0, 300)}`);
      }
      return transcription_schema.parse(await response.json()).text.trim();
    },
    catch: (cause) =>
      AiProviderError.make({ operation: 'transcribeAudio', provider: 'openrouter', cause })
  }).pipe(Effect.annotateLogs({ category: 'ai', operation: 'transcribeAudio', model }));

/** Speech → text for the agent chat's voice input (a WAV recorded in the browser). */
export const transcribeAudio = Effect.fn('agents.transcribe_audio')(function* (audio: Blob) {
  const config = yield* AppConfig;
  const apiKey = Redacted.value(config.openrouterApiKey);
  const [primary, fallback] = TRANSCRIBE_MODELS;
  const text = yield* transcribeWith(apiKey, primary, audio).pipe(
    Effect.catch((error) =>
      Effect.logWarning('Primary transcription model failed, falling back', error).pipe(
        Effect.andThen(transcribeWith(apiKey, fallback, audio))
      )
    )
  );
  return { text };
});
