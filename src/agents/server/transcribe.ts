import { Effect } from 'effect';
import { experimental_transcribe, NoTranscriptGeneratedError, type TranscriptionModel } from 'ai';
import { AiProvider } from '~/effect/ai';
import { AiProviderError } from '~/effect/errors';
import { MODEL_GEMINI_3_5_TRANSCRIBE, MODEL_GEMINI_TRANSCRIBE_1 } from '~/util/ai/gateway_models';

/** Tried in order (Vercel AI Gateway): Gemini Transcribe 1 first, Gemini 3.5 Transcribe when it fails. */
export const TRANSCRIBE_MODELS = [MODEL_GEMINI_TRANSCRIBE_1, MODEL_GEMINI_3_5_TRANSCRIBE] as const;

/** Uploads above this are refused (Vercel caps request bodies at 4.5 MB). */
export const MAX_TRANSCRIBE_BYTES = 4 * 1024 * 1024;

const transcribeWith = (model: TranscriptionModel, modelId: string, audio: Uint8Array) =>
  Effect.tryPromise({
    try: async () => {
      try {
        const result = await experimental_transcribe({
          model,
          audio,
          abortSignal: AbortSignal.timeout(60_000)
        });
        return result.text.trim();
      } catch (error) {
        // Silence (or nothing intelligible) is an empty take, not a failure to fall back from.
        if (NoTranscriptGeneratedError.isInstance(error)) return '';
        throw error;
      }
    },
    catch: (cause) =>
      AiProviderError.make({ operation: 'transcribeAudio', provider: 'gateway', cause })
  }).pipe(Effect.annotateLogs({ category: 'ai', operation: 'transcribeAudio', model: modelId }));

/** Speech → text for the agent chat's voice input (a WAV recorded in the browser). */
export const transcribeAudio = Effect.fn('agents.transcribe_audio')(function* (audio: Blob) {
  const ai = yield* AiProvider;
  const bytes = new Uint8Array(yield* Effect.promise(() => audio.arrayBuffer()));
  const [primary, fallback] = TRANSCRIBE_MODELS;
  const transcribe = (modelId: string) =>
    Effect.flatMap(ai.transcriptionModel(modelId), (model) =>
      transcribeWith(model, modelId, bytes)
    );
  const text = yield* transcribe(primary).pipe(
    Effect.catch((error) =>
      Effect.logWarning('Primary transcription model failed, falling back', error).pipe(
        Effect.andThen(transcribe(fallback))
      )
    )
  );
  return { text };
});
