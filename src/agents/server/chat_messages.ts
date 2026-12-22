import type { ModelMessage } from 'ai';

/**
 * Mark the end of the conversation as a cache breakpoint (the system prompt has the other one).
 * The next request — the next turn — then reads the whole history from cache instead of paying
 * for it again. Ignored by models that cache automatically.
 */
export function withHistoryCacheBreakpoint(messages: ModelMessage[]): ModelMessage[] {
  const last = messages.at(-1);
  if (!last) return messages;
  // OpenRouter puts a message-level mark only on its last text part, so a message of images
  // alone would lose the breakpoint: mark its last part directly instead.
  if (last.role === 'user' && Array.isArray(last.content)) {
    const content = last.content;
    const lastPart = content.at(-1);
    if (lastPart && !content.some((part) => part.type === 'text')) {
      const markedPart = { ...lastPart, providerOptions: withEphemeral(lastPart.providerOptions) };
      return [
        ...messages.slice(0, -1),
        { ...last, content: [...content.slice(0, -1), markedPart] }
      ];
    }
  }
  const marked: ModelMessage = { ...last, providerOptions: withEphemeral(last.providerOptions) };
  return [...messages.slice(0, -1), marked];
}

type ProviderOptions = ModelMessage['providerOptions'];

const withEphemeral = (options: ProviderOptions): ProviderOptions => ({
  ...options,
  openrouter: { ...options?.openrouter, cacheControl: { type: 'ephemeral' } }
});
