import { describe, expect, it } from 'vitest';
import type { AgentUIMessage, ProposePuzzleOutput } from '~/agents/ui_message';
import { buildProposalTurnHistory } from './propose_puzzle';

const okOutput = (slug: string, revises?: string): ProposePuzzleOutput => {
  const output: ProposePuzzleOutput = {
    ok: true,
    errors: [],
    warnings: [],
    slug,
    tags: [],
    collections: []
  };
  if (revises) output.revises_tool_call_id = revises;
  return output;
};

const draft = (slug: string, revises?: string) => ({
  title: slug,
  description: '',
  slug,
  tags: [],
  collection_ids: [],
  words: ['राम', 'शिव'],
  grid_rows: 6,
  grid_cols: 6,
  revises_tool_call_id: revises
});

describe('buildProposalTurnHistory', () => {
  it('tracks root slots across multi-step revisions and updates active slug ownership', () => {
    const messages: AgentUIMessage[] = [
      {
        id: 'm1',
        role: 'assistant',
        parts: [
          {
            type: 'tool-propose_puzzle',
            toolCallId: 'call_1',
            state: 'output-available',
            input: draft('rivers-1'),
            output: okOutput('rivers-1')
          },
          {
            type: 'tool-propose_puzzle',
            toolCallId: 'call_2',
            state: 'output-available',
            input: draft('mountains-1'),
            output: okOutput('mountains-1')
          },
          {
            type: 'tool-propose_puzzle',
            toolCallId: 'call_fail',
            state: 'output-available',
            input: draft('failed-one'),
            output: { ...okOutput('failed-one'), ok: false, errors: ['bad'] }
          }
        ]
      },
      {
        id: 'm2',
        role: 'assistant',
        parts: [
          {
            type: 'tool-propose_puzzle',
            toolCallId: 'call_3',
            state: 'output-available',
            input: draft('himalayan-peaks', 'call_2'),
            output: okOutput('himalayan-peaks', 'call_2')
          }
        ]
      }
    ];

    const history = buildProposalTurnHistory(messages);
    expect(history.knownProposals.has('call_fail')).toBe(false);
    expect(history.knownProposals.get('call_1')?.rootSlotId).toBe('call_1');
    expect(history.knownProposals.get('call_2')?.rootSlotId).toBe('call_2');
    expect(history.knownProposals.get('call_3')?.rootSlotId).toBe('call_2');

    // Old slug of slot 2 is freed once v2 renamed it; new slug is owned by root call_2.
    expect(history.activeSlugOwners.get('rivers-1')).toBe('call_1');
    expect(history.activeSlugOwners.has('mountains-1')).toBe(false);
    expect(history.activeSlugOwners.get('himalayan-peaks')).toBe('call_2');
  });
});
