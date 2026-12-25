import type { LanguageModelUsage, ProviderMetadata, TextStreamPart, ToolSet } from 'ai';
import { z } from 'zod';
import { AGENT_MODELS, type AgentModelId } from '~/agents/models';
import type { AgentMessageMetadata } from '~/agents/ui_message';
import {
  MODEL_CLAUDE_OPUS_5_5,
  MODEL_CLAUDE_SONNET_5_5,
  MODEL_GEMINI_4_NEON,
  MODEL_GPT_6_LUNA
} from '~/util/ai/gateway_models';

/** A reported cost: Vercel AI Gateway sends a numeric string (`"0.00030765"`), others a number. */
const usd = z
  .union([z.number(), z.string()])
  .pipe(z.coerce.number<string | number>().finite().nonnegative());

const gateway_cost_schema = z.object({ gateway: z.object({ cost: usd }) });
const openrouter_cost_schema = z.object({
  openrouter: z.object({ usage: z.object({ cost: usd }) })
});

/** List prices in USD per million tokens, for providers that report no cost of their own. */
type TokenRates = { input: number; cacheRead: number; cacheWrite?: number; output: number };

/**
 * Keyed by gateway model ID. Direct-provider IDs match too: no `creator/` prefix, and dashes for
 * dots (`claude-sonnet-5-5` ↔ `anthropic/claude-sonnet-5.5`).
 */
export const MODEL_TOKEN_RATES = {
  [MODEL_GPT_6_LUNA]: { input: 0.1, cacheRead: 0.01, cacheWrite: 0.125, output: 0.5 },
  [MODEL_GEMINI_4_NEON]: { input: 3, cacheRead: 0.15, output: 15 },
  [MODEL_CLAUDE_SONNET_5_5]: { input: 2, cacheRead: 0.1, cacheWrite: 2.5, output: 10 },
  [MODEL_CLAUDE_OPUS_5_5]: { input: 4, cacheRead: 0.2, cacheWrite: 5, output: 20 }
} satisfies Record<string, TokenRates>;

const normalizeModelId = (id: string) => id.slice(id.indexOf('/') + 1).replaceAll('.', '-');

const ratesFor = (modelId: string): TokenRates | undefined => {
  const wanted = normalizeModelId(modelId);
  return Object.entries(MODEL_TOKEN_RATES).find(([id]) => normalizeModelId(id) === wanted)?.[1];
};

type StepUsage = Pick<LanguageModelUsage, 'inputTokens' | 'outputTokens'> & {
  inputTokenDetails?: Partial<LanguageModelUsage['inputTokenDetails']>;
};

/** tokens × list price, uncached input, cache reads/writes and output priced apart. */
export function estimateTokenCost(modelId: string, usage: StepUsage): number {
  const rates = ratesFor(modelId);
  if (!rates) return 0;
  const details = usage.inputTokenDetails;
  const cacheRead = details?.cacheReadTokens ?? 0;
  const cacheWrite = details?.cacheWriteTokens ?? 0;
  const uncached =
    details?.noCacheTokens ?? Math.max(0, (usage.inputTokens ?? 0) - cacheRead - cacheWrite);
  const perToken =
    uncached * rates.input +
    cacheRead * rates.cacheRead +
    cacheWrite * (rates.cacheWrite ?? rates.input) +
    (usage.outputTokens ?? 0) * rates.output;
  return perToken / 1_000_000;
}

/**
 * What one model call cost, in USD, whichever provider served it: the amount Vercel AI Gateway
 * (or OpenRouter, when swapped back) actually charged, cache reads and writes at their real rates;
 * else, for a direct provider that reports no cost, an estimate from `usage` at list prices.
 * 0 when there is neither.
 */
export function extractStepCost(
  metadata: ProviderMetadata | undefined,
  modelId?: string,
  usage?: StepUsage
): number {
  const gateway = gateway_cost_schema.safeParse(metadata);
  if (gateway.success) return gateway.data.gateway.cost;
  const openrouter = openrouter_cost_schema.safeParse(metadata);
  if (openrouter.success) return openrouter.data.openrouter.usage.cost;
  return modelId && usage ? estimateTokenCost(modelId, usage) : 0;
}

type Usage = NonNullable<AgentMessageMetadata['usage']>;

const addUsage = (a: Usage | undefined, b: Usage): Usage => ({
  inputTokens: (a?.inputTokens ?? 0) + (b.inputTokens ?? 0),
  outputTokens: (a?.outputTokens ?? 0) + (b.outputTokens ?? 0),
  cachedInputTokens: (a?.cachedInputTokens ?? 0) + (b.cachedInputTokens ?? 0),
  reasoningTokens: (a?.reasoningTokens ?? 0) + (b.reasoningTokens ?? 0)
});

const searchCost = z.object({ cost: z.number() });

/**
 * Running cost and token totals of one reply, for `messageMetadata`. Totals are emitted after
 * every step, so a cancelled reply still records what it cost.
 */
export function createReplyMeter(model: AgentModelId, base: AgentMessageMetadata | undefined) {
  let cost = base?.cost ?? 0;
  let usage = base?.usage;
  return (part: TextStreamPart<ToolSet>): AgentMessageMetadata | undefined => {
    if (part.type === 'start') return { model };
    if (part.type === 'tool-result' && part.toolName === 'web_search') {
      const parsed = searchCost.safeParse(part.output);
      if (parsed.success) cost += parsed.data.cost;
      return undefined;
    }
    if (part.type === 'finish-step') {
      cost += extractStepCost(
        part.providerMetadata,
        AGENT_MODELS[model].providerModelId,
        part.usage
      );
      usage = addUsage(usage, {
        inputTokens: part.usage.inputTokens,
        outputTokens: part.usage.outputTokens,
        cachedInputTokens: part.usage.inputTokenDetails?.cacheReadTokens,
        reasoningTokens: part.usage.outputTokenDetails?.reasoningTokens
      });
      return { model, cost, usage };
    }
    if (part.type === 'finish') return { model, cost, usage };
    return undefined;
  };
}
