import type { ModelMessage } from 'ai';
import { describe, expect, it } from 'vitest';
import { withHistoryCacheBreakpoint } from './chat_messages';

const MARK = { openrouter: { cacheControl: { type: 'ephemeral' } } };

describe('withHistoryCacheBreakpoint', () => {
  it('marks the last message', () => {
    const messages: ModelMessage[] = [
      { role: 'user', content: 'first' },
      { role: 'user', content: [{ type: 'text', text: 'second' }] }
    ];
    const marked = withHistoryCacheBreakpoint(messages);
    expect(marked[0]).toEqual(messages[0]);
    expect(marked[1]?.providerOptions).toEqual(MARK);
  });

  it('marks the last part of a message of images alone', () => {
    const image = { type: 'file' as const, mediaType: 'image/webp', data: new Uint8Array([1]) };
    const messages: ModelMessage[] = [{ role: 'user', content: [image, image] }];
    const [last] = withHistoryCacheBreakpoint(messages);
    // SAFETY: the input message has array content, and the helper only rewrites its parts.
    const content = last?.content as { providerOptions?: unknown }[];
    expect(last?.providerOptions).toBeUndefined();
    expect(content[0]?.providerOptions).toBeUndefined();
    expect(content[1]?.providerOptions).toEqual(MARK);
  });

  it('leaves an empty conversation alone', () => {
    expect(withHistoryCacheBreakpoint([])).toEqual([]);
  });
});
