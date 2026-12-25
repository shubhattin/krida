import { z } from 'zod';
import {
  MODEL_CLAUDE_OPUS_5_5,
  MODEL_CLAUDE_SONNET_5_5,
  MODEL_GEMINI_4_NEON,
  MODEL_GPT_6_LUNA
} from '~/util/ai/gateway_models';

/**
 * Models the admin agents can run, all through Vercel AI Gateway (`providerModelId` is a gateway
 * model ID): one provider, and every reply reports the actual cost charged (cache discounts
 * included), which the chat adds up.
 */
export const AGENT_MODEL_IDS = [
  'gpt-6-luna',
  'gemini-4-neon',
  'claude-sonnet-5.5',
  'claude-opus-5.5'
] as const;

export type AgentModelId = (typeof AGENT_MODEL_IDS)[number];

export const AGENT_MODELS = {
  'gpt-6-luna': {
    label: 'GPT-6 Luna',
    hint: 'Fast and cheap — everyday questions',
    providerModelId: MODEL_GPT_6_LUNA
  },
  'gemini-4-neon': {
    label: 'Gemini 4 Neon',
    hint: 'Strong reasoning — puzzle creator default',
    providerModelId: MODEL_GEMINI_4_NEON
  },
  'claude-sonnet-5.5': {
    label: 'Claude Sonnet 5.5',
    hint: 'Fast writer — general default',
    providerModelId: MODEL_CLAUDE_SONNET_5_5
  },
  'claude-opus-5.5': {
    label: 'Claude Opus 5.5',
    hint: 'Best writer — heavier creation tasks',
    providerModelId: MODEL_CLAUDE_OPUS_5_5
  }
} as const satisfies Record<AgentModelId, { label: string; hint: string; providerModelId: string }>;

export const agent_model_id_schema = z.enum(AGENT_MODEL_IDS);

/** Cheap model for chores: thread titles, web search summaries. */
export const AGENT_UTILITY_MODEL = 'gpt-6-luna' satisfies AgentModelId;
