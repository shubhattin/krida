import { Context, Effect, Layer, Redacted, Schedule } from 'effect';
import type OpenAI from 'openai';
import type { OpenAIImageModelGenerationOptions } from '@ai-sdk/openai';
import type { LanguageModel, TranscriptionModel } from 'ai';
import type { ZodType } from 'zod';
import { lazyPromise } from '~/lib/lazy_promise';
import { AppConfig } from './config';
import { AiProviderError } from './errors';
import { gatewayProviderOptions, type ReasoningEffort } from '~/util/ai/gateway_models';

const tryAi = <A>(operation: string, provider: string, run: () => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (cause) => AiProviderError.make({ operation, provider, cause })
  }).pipe(Effect.annotateLogs({ category: 'ai', operation, provider }));

/** Retry transient AI failures (network/rate-limit). Fixed attempts.
 *  `Schedule.recurs(2)` → 1 initial attempt + 2 retries = 3 total tries. */
export const aiRetryPolicy = Schedule.recurs(2);

/** Retry a completed-but-unusable generation (bad schema / count) once — each try is billed. */
export const aiInvalidOutputRetryPolicy = Schedule.recurs(1);

/**
 * Hard cap per single (non-batch) text generation — long enough for slow reasoning requests,
 * and still under the cache single-flight lock TTL (5m). Batch jobs use the OpenAI Batch API.
 */
const TEXT_GENERATION_TIMEOUT_MS = 4 * 60 * 1000;

/**
 * The AI SDKs are the heaviest server dependencies and no page needs them, so everything below loads
 * them on first use instead of on every cold start.
 */
export class AiProvider extends Context.Service<
  AiProvider,
  {
    /** A Vercel AI Gateway language model (`creator/model`, see `~/util/ai/gateway_models`). */
    readonly gatewayModel: (modelId: string) => Effect.Effect<LanguageModel>;
    /** A Vercel AI Gateway speech-to-text model. */
    readonly transcriptionModel: (modelId: string) => Effect.Effect<TranscriptionModel>;
    readonly generateObject: <T>(input: {
      operation: string;
      /** `gateway`: a Vercel AI Gateway model ID; `openai`: a direct OpenAI model name. */
      provider: 'gateway' | 'openai';
      modelId: string;
      system: string;
      prompt: string;
      schema: ZodType<T>;
      /** Gateway models only: reasoning effort, mapped to the model's own provider options. */
      reasoningEffort?: ReasoningEffort;
    }) => Effect.Effect<T, AiProviderError>;
    readonly generateImageBase64: (input: {
      prompt: string;
      modelId: string;
      size: `${number}x${number}`;
      quality?: 'low' | 'medium' | 'high';
    }) => Effect.Effect<string, AiProviderError>;
  }
>()('AiProvider') {
  static readonly Live = Layer.effect(AiProvider)(
    Effect.gen(function* () {
      const config = yield* AppConfig;
      const openaiKey = Redacted.value(config.openaiApiKey);
      const loadOpenai = lazyPromise(async () => {
        const { createOpenAI } = await import('@ai-sdk/openai');
        return createOpenAI({ apiKey: openaiKey });
      });
      // An explicit key for local / non-Vercel runs; otherwise the default provider, which reads
      // AI_GATEWAY_API_KEY or, on Vercel, the deployment's OIDC token.
      const loadGateway = lazyPromise(async () => {
        const { createGateway, gateway } = await import('@ai-sdk/gateway');
        return config.aiGatewayApiKey
          ? createGateway({ apiKey: Redacted.value(config.aiGatewayApiKey) })
          : gateway;
      });

      return {
        gatewayModel: (modelId: string) =>
          Effect.promise(async () => (await loadGateway())(modelId)),
        transcriptionModel: (modelId: string) =>
          Effect.promise(async () => (await loadGateway()).transcriptionModel(modelId)),
        generateObject: <T>(input: {
          operation: string;
          provider: 'gateway' | 'openai';
          modelId: string;
          system: string;
          prompt: string;
          schema: ZodType<T>;
          reasoningEffort?: ReasoningEffort;
        }) =>
          tryAi(input.operation, input.provider, async () => {
            const { generateText, Output } = await import('ai');
            const provider = await (input.provider === 'gateway' ? loadGateway() : loadOpenai());
            const response = await generateText({
              model: provider(input.modelId),
              system: input.system,
              prompt: input.prompt,
              output: Output.object({ schema: input.schema }),
              abortSignal: AbortSignal.timeout(TEXT_GENERATION_TIMEOUT_MS),
              ...(input.provider === 'gateway' && {
                providerOptions: gatewayProviderOptions(input.modelId, {
                  reasoning: input.reasoningEffort
                })
              })
            });
            if (!response.output) {
              throw new Error(`Empty AI output for operation: ${input.operation}`);
            }
            return response.output;
            // No Effect.retry here: the AI SDK already retries transient HTTP errors (maxRetries),
            // and stacking layers multiplies billed generations. Callers decide on output retries.
          }),

        generateImageBase64: (input) =>
          tryAi('generateImage', 'openai', async () => {
            const [{ generateImage }, openai] = await Promise.all([import('ai'), loadOpenai()]);
            const generated = await generateImage({
              model: openai.image(input.modelId),
              prompt: input.prompt,
              size: input.size,
              providerOptions: {
                openai: {
                  quality: input.quality ?? 'medium'
                } satisfies OpenAIImageModelGenerationOptions
              }
            });
            return generated.image.base64;
          }).pipe(Effect.retry(aiRetryPolicy))
      };
    })
  );
}

export class OpenAiBatchClient extends Context.Service<
  OpenAiBatchClient,
  {
    readonly client: Effect.Effect<OpenAI>;
  }
>()('OpenAiBatchClient') {
  static readonly Live = Layer.effect(OpenAiBatchClient)(
    Effect.gen(function* () {
      const config = yield* AppConfig;
      const loadClient = lazyPromise(async () => {
        const { default: OpenAI } = await import('openai');
        return new OpenAI({ apiKey: Redacted.value(config.openaiApiKey) });
      });
      return { client: Effect.promise(loadClient) };
    })
  );
}
