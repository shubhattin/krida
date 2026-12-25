import { gateway } from '@ai-sdk/gateway';
import { generateText, stepCountIs, tool, type LanguageModel } from 'ai';
import { z } from 'zod';
import { extractStepCost } from '~/agents/server/cost';
import type { WebSearchInput, WebSearchOutput } from '~/agents/ui_message';
import { gatewayProviderOptions } from '~/util/ai/gateway_models';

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
          'Search the web and report what you find: key facts, names and dates, concisely, in Markdown. Note disagreements between sources. Do not speculate beyond the sources.',
        prompt: query,
        tools: {
          parallel_search: gateway.tools.parallelSearch({ mode: 'agentic', maxResults: 6 })
        },
        stopWhen: stepCountIs(MAX_SEARCH_STEPS),
        providerOptions: gatewayProviderOptions(searchModelId, { reasoning: 'low' }),
        abortSignal
      });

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
      for (const toolResult of result.steps.flatMap((step) => step.toolResults)) {
        const parsed = parallel_search_output_schema.safeParse(toolResult.output);
        if (!parsed.success) continue;
        for (const found of parsed.data.results) addSource(found.url, found.title);
      }

      const cost = result.steps.reduce(
        (sum, step) => sum + extractStepCost(step.providerMetadata, searchModelId, step.usage),
        0
      );
      return { summary: result.text, sources, cost };
    }
  });
}
