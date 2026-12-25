import type { DeepPartial, TextStreamPart, ToolSet } from 'ai';
import { describe, expect, it } from 'vitest';
import { createReplyMeter, estimateTokenCost, extractStepCost } from './cost';

type StreamPart = TextStreamPart<ToolSet>;

// SAFETY: test stream parts carry only the fields the meter reads.
const part = <T extends StreamPart['type']>(
  value: DeepPartial<Extract<StreamPart, { type: T }>> & { type: T }
) => value as StreamPart;

const step = (cost: number, input: number, cached: number, output: number) =>
  part({
    type: 'finish-step',
    providerMetadata: { gateway: { cost: String(cost) } },
    usage: {
      inputTokens: input,
      outputTokens: output,
      inputTokenDetails: { cacheReadTokens: cached },
      outputTokenDetails: { reasoningTokens: 0 }
    }
  });

describe('extractStepCost', () => {
  it('reads the Vercel AI Gateway cost, a numeric string', () => {
    expect(extractStepCost({ gateway: { cost: '0.00030765' } })).toBe(0.00030765);
    expect(extractStepCost({ gateway: { cost: '0.0000038' } })).toBe(0.0000038);
  });

  it('reads a numeric gateway cost', () => {
    expect(extractStepCost({ gateway: { cost: 0.0123 } })).toBe(0.0123);
  });

  it('falls back to the OpenRouter cost', () => {
    expect(extractStepCost({ openrouter: { usage: { cost: 0.0123 } } })).toBe(0.0123);
  });

  it('prefers the gateway cost over the token estimate', () => {
    const usage = { inputTokens: 1_000_000, outputTokens: 0 };
    expect(extractStepCost({ gateway: { cost: '0.5' } }, 'openai/gpt-6-luna', usage)).toBe(0.5);
  });

  it('ignores a cost that is not a finite number', () => {
    expect(extractStepCost({ gateway: { cost: 'n/a' } })).toBe(0);
    expect(extractStepCost({ gateway: { generationId: 'x' } })).toBe(0);
  });

  it('estimates from token rates when a direct provider reports no cost', () => {
    const usage = {
      inputTokens: 1_000_000,
      inputTokenDetails: { noCacheTokens: 200_000, cacheReadTokens: 800_000, cacheWriteTokens: 0 },
      outputTokens: 100_000
    };
    // 0.2M × $2 + 0.8M × $0.10 + 0.1M × $10
    expect(extractStepCost({ anthropic: {} }, 'anthropic/claude-sonnet-5.5', usage)).toBeCloseTo(
      1.48
    );
    // A direct provider's own model ID (no `creator/` prefix, dashes for dots) matches too.
    expect(extractStepCost({ anthropic: {} }, 'claude-sonnet-5-5', usage)).toBeCloseTo(1.48);
    expect(extractStepCost({ openai: { responseId: 'x' } }, 'gpt-6-luna', usage)).toBeCloseTo(
      0.02 + 0.008 + 0.05
    );
  });

  it('derives uncached input when the provider gives only totals', () => {
    const usage = {
      inputTokens: 1_000_000,
      inputTokenDetails: { cacheReadTokens: 500_000 },
      outputTokens: 0
    };
    // 0.5M × $4 + 0.5M × $0.20
    expect(estimateTokenCost('anthropic/claude-opus-5.5', usage)).toBeCloseTo(2.1);
  });

  it('is 0 with nothing to go on', () => {
    expect(extractStepCost(undefined)).toBe(0);
    expect(extractStepCost({ openai: { responseId: 'x' } })).toBe(0);
    expect(extractStepCost(undefined, 'unknown/model', { inputTokens: 10, outputTokens: 10 })).toBe(
      0
    );
  });
});

describe('createReplyMeter', () => {
  it('adds up steps and web searches', () => {
    const meter = createReplyMeter('gpt-6-luna', undefined);
    expect(meter(part({ type: 'start' }))).toEqual({ model: 'gpt-6-luna' });
    meter(step(0.01, 1000, 800, 50));
    meter(
      part({
        type: 'tool-result',
        toolName: 'web_search',
        output: { summary: '', sources: [], cost: 0.02 }
      })
    );
    const last = meter(step(0.005, 1200, 1000, 80));
    expect(last?.cost).toBeCloseTo(0.035);
    expect(last?.usage).toMatchObject({
      inputTokens: 2200,
      cachedInputTokens: 1800,
      outputTokens: 130
    });
  });

  it('continues from what a resumed reply already counted', () => {
    const meter = createReplyMeter('claude-opus-5.5', {
      model: 'claude-opus-5.5',
      cost: 0.1,
      usage: { inputTokens: 5000, outputTokens: 400, cachedInputTokens: 4000, reasoningTokens: 100 }
    });
    const result = meter(step(0.02, 6000, 5500, 300));
    expect(result?.cost).toBeCloseTo(0.12);
    expect(result?.usage).toMatchObject({
      inputTokens: 11000,
      cachedInputTokens: 9500,
      outputTokens: 700,
      reasoningTokens: 100
    });
  });
});
