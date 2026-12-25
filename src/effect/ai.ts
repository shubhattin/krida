import { Context, Effect, Layer, Redacted, Schedule } from 'effect';
import OpenAI from 'openai';
import { createOpenAI, type OpenAIImageModelGenerationOptions } from '@ai-sdk/openai';
import { createGateway, gateway as defaultGateway } from '@ai-sdk/gateway';
import {
  generateImage,
  generateText,
  Output,
  type LanguageModel,
  type TranscriptionModel
} from 'ai';
import type { ZodType } from 'zod';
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

export class AiProvider extends Context.Service<
  AiProvider,
  {
    /** A Vercel AI Gateway language model (`creator/model`, see `~/util/ai/gateway_models`). */
    readonly gatewayModel: (modelId: string) => LanguageModel;
    /** A Vercel AI Gateway speech-to-text model. */
    readonly transcriptionModel: (modelId: string) => TranscriptionModel;
    /** Direct OpenAI (Responses API) model, outside the gateway. */
    readonly openaiModel: (modelId: string) => LanguageModel;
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
    readonly openaiSdk: OpenAI;
  }
>()('AiProvider') {
  static readonly Live = Layer.effect(AiProvider)(
    Effect.gen(function* () {
      const config = yield* AppConfig;
      const openaiKey = Redacted.value(config.openaiApiKey);
      const openaiSdk = new OpenAI({ apiKey: openaiKey });
      const openai = createOpenAI({ apiKey: openaiKey });
      // An explicit key for local / non-Vercel runs; otherwise the default provider, which reads
      // AI_GATEWAY_API_KEY or, on Vercel, the deployment's OIDC token.
      const gateway = config.aiGatewayApiKey
        ? createGateway({ apiKey: Redacted.value(config.aiGatewayApiKey) })
        : defaultGateway;

      return {
        gatewayModel: (modelId: string) => gateway(modelId),
        transcriptionModel: (modelId: string) => gateway.transcriptionModel(modelId),
        openaiModel: (modelId: string) => openai(modelId),
        openaiSdk,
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
            const response = await generateText({
              model: input.provider === 'gateway' ? gateway(input.modelId) : openai(input.modelId),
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
    readonly client: OpenAI;
  }
>()('OpenAiBatchClient') {
  static readonly Live = Layer.effect(OpenAiBatchClient)(
    Effect.gen(function* () {
      const config = yield* AppConfig;
      const client = new OpenAI({ apiKey: Redacted.value(config.openaiApiKey) });
      return { client };
    })
  );
}
