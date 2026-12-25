import { gateway } from '@ai-sdk/gateway';
import { generateText, stepCountIs, tool, type LanguageModel } from 'ai';
import { z } from 'zod';
import { extractStepCost } from '~/agents/server/cost';
import type { WebSearchInput, WebSearchOutput } from '~/agents/ui_message';
import { gatewayProviderOptions } from '~/util/ai/gateway_models';

/** Returned instead of an answer the model gave from memory, without searching. */
const NOT_SEARCHED = 'No web search was performed or it failed; do not treat this as sourced.';

/** Search call, then the summary; one spare step for a follow-up search. */
const MAX_SEARCH_STEPS = 3;

/** What `parallel_search` returns, read leniently (only the URL is required). */
const parallel_search_output_schema = z.object({
  results: z.array(z.object({ url: z.string(), title: z.string().nullish() }))
});

/**
 * Web search for every agent, whatever its model: the utility model searches through Vercel AI
 * Gateway's Parallel search tool and returns a summary with sources, plus what the search steps
 * cost so the chat total includes it.
 */
export function createWebSearchTool(searchModel: LanguageModel, searchModelId: string) {
  return tool<WebSearchInput, WebSearchOutput>({
    description:
      'Search the web. Returns a factual summary of what was found, with source URLs. Ask a specific question.',
    inputSchema: z.object({
      query: z.string().describe('What to look up, as a specific question or search query')
    }),
    execute: async ({ query }, { abortSignal }) => {
      const result = await generateText({
        model: searchModel,
        system:
          'Always call parallel_search first, then report what it found: key facts, names and dates, concisely, in Markdown. Note disagreements between sources. Do not answer from memory or speculate beyond the sources.',
        prompt: query,
        tools: {
          parallel_search: gateway.tools.parallelSearch({ mode: 'fast', maxResults: 6 })
        },
        stopWhen: stepCountIs(MAX_SEARCH_STEPS),
        providerOptions: gatewayProviderOptions(searchModelId, { reasoning: 'low' }),
        abortSignal
      });

      const cost = result.steps.reduce(
        (sum, step) => sum + extractStepCost(step.providerMetadata, searchModelId, step.usage),
        0
      );
      const searchResults = result.steps
        .flatMap((step) => step.toolResults)
        .filter((toolResult) => toolResult.toolName === 'parallel_search')
        .map((toolResult) => parallel_search_output_schema.safeParse(toolResult.output))
        .flatMap((parsed) => (parsed.success ? [parsed.data] : []));
      if (searchResults.length === 0) return { summary: NOT_SEARCHED, sources: [], cost };

      const seen = new Set<string>();
      const sources: WebSearchOutput['sources'] = [];
      const addSource = (url: string, title: string | null | undefined) => {
        if (seen.has(url)) return;
        seen.add(url);
        sources.push(title ? { url, title } : { url });
      };
      for (const source of result.sources) {
        if (source.sourceType === 'url') addSource(source.url, source.title);
      }
      // `parallel_search` reports its results as tool output, not as sources.
      for (const found of searchResults.flatMap((search) => search.results)) {
        addSource(found.url, found.title);
      }
      return { summary: result.text, sources, cost };
    }
  });
}
