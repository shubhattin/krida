import type { GatewayProviderOptions } from '@ai-sdk/gateway';

/*
 * Vercel AI Gateway model IDs (`creator/model`).
 *
 * Convention: every `'creator/model' as const` model string in the codebase is a Vercel AI Gateway
 * model ID, resolved through `AiProvider.gatewayModel(...)` (language) or
 * `AiProvider.transcriptionModel(...)` (speech-to-text). Direct OpenAI model names (no `creator/`
 * prefix; Batch API, image generation) live in `OPENAI_MODELS` in `~/util/ai/image_gen`.
 */

// Language models
export const MODEL_GPT_6_LUNA = 'openai/gpt-6-luna' as const;
export const MODEL_GEMINI_4_NEON = 'google/gemini-4-neon' as const;
export const MODEL_CLAUDE_SONNET_5_5 = 'anthropic/claude-sonnet-5.5' as const;
export const MODEL_CLAUDE_OPUS_5_5 = 'anthropic/claude-opus-5.5' as const;

// Transcription models
export const MODEL_GEMINI_TRANSCRIBE_1 = 'google/gemini-transcribe-1' as const;
export const MODEL_GEMINI_3_5_TRANSCRIBE = 'google/gemini-3.5-transcribe' as const;

export type ReasoningEffort = 'low' | 'medium' | 'high';

const AUTO_CACHING = { gateway: { caching: 'auto' } satisfies GatewayProviderOptions };

/**
 * Provider options for one gateway call: automatic prompt caching (the gateway places the cache
 * breakpoints for Anthropic; OpenAI and Google cache prefixes themselves) and, when asked, the
 * reasoning effort in the shape the model's own provider expects. The gateway forwards options by
 * provider name, so only the key for the model's creator is set. `summaries` also streams the
 * model's reasoning text back (shown in the agent chat).
 */
export function gatewayProviderOptions(
  modelId: string,
  options: { reasoning?: ReasoningEffort; summaries?: boolean } = {}
) {
  const effort = options.reasoning;
  if (!effort) return AUTO_CACHING;
  switch (modelId.split('/')[0]) {
    case 'openai':
      return {
        ...AUTO_CACHING,
        openai: options.summaries
          ? { reasoningEffort: effort, reasoningSummary: 'auto' }
          : { reasoningEffort: effort }
      };
    case 'anthropic':
      return {
        ...AUTO_CACHING,
        anthropic: {
          // Claude 5.5 omits the thinking text by default (still billed): ask for a summary.
          thinking: options.summaries
            ? { type: 'adaptive', display: 'summarized' }
            : { type: 'adaptive' },
          effort
        }
      };
    case 'google':
      return {
        ...AUTO_CACHING,
        google: {
          thinkingConfig: { thinkingLevel: effort, includeThoughts: options.summaries === true }
        }
      };
    default:
      return AUTO_CACHING;
  }
}
