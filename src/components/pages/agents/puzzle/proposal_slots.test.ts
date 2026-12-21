import { describe, expect, it } from 'vitest';
import type { AgentUIMessage, ProposePuzzleOutput } from '~/agents/ui_message';
import type { AddedPuzzle } from '../chat/agent_chat_context';
import { groupParts } from '../chat/message_parts';
import { buildProposalRegistry, inspectSlotAdded } from './proposal_slots';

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

const padavaliDraft = (title: string, slug: string, revises?: string) => ({
  title,
  description: `About ${title}`,
  slug,
  tags: ['nature'],
  collection_ids: [],
  words: ['राम', 'शिव'],
  grid_rows: 6,
  grid_cols: 6,
  revises_tool_call_id: revises
});

describe('buildProposalRegistry', () => {
  it('chains v1 -> v2 onto root slot, tracks message slots live, and detects earlier added versions', () => {
    const messages: AgentUIMessage[] = [
      {
        id: 'm1',
        role: 'assistant',
        parts: [
          {
            type: 'tool-propose_puzzle',
            toolCallId: 'call_1',
            state: 'output-available',
            input: padavaliDraft('Rivers v1', 'rivers'),
            output: okOutput('rivers')
          },
          {
            type: 'tool-propose_puzzle',
            toolCallId: 'call_2',
            state: 'output-available',
            input: padavaliDraft('Peaks v1', 'peaks'),
            output: okOutput('peaks')
          }
        ]
      },
      {
        id: 'u2',
        role: 'user',
        parts: [
          {
            type: 'data-revision_request',
            data: {
              items: [
                { tool_call_id: 'call_1', title: 'Rivers v1', slug: 'rivers', note: 'Swap word' },
                { tool_call_id: 'call_2', title: 'Peaks v1', slug: 'peaks', note: 'New title' }
              ]
            }
          }
        ]
      },
      {
        id: 'm3',
        role: 'assistant',
        parts: [
          {
            type: 'tool-propose_puzzle',
            toolCallId: 'call_3',
            state: 'output-available',
            input: padavaliDraft('Rivers v2', 'rivers-v2', 'call_1'),
            output: okOutput('rivers-v2', 'call_1')
          }
        ]
      }
    ];

    const streamingRegistry = buildProposalRegistry(messages, 'padavali', true);
    const slot1 = streamingRegistry.slotsByRoot.get('call_1')!;
    const slot2 = streamingRegistry.slotsByRoot.get('call_2')!;

    expect(slot1.versions).toHaveLength(2);
    expect(slot1.latest.toolCallId).toBe('call_3');
    expect(slot1.latest.version).toBe(2);
    expect(slot1.revising).toBe(false);
    expect(streamingRegistry.slotIdsByMessage.get('m1')).toEqual(['call_1', 'call_2']);
    expect(streamingRegistry.slotIdsByMessage.get('m3')).toEqual(['call_1']);

    // call_2 was requested in u2 and has not finished yet in m3.
    expect(slot2.versions).toHaveLength(1);
    expect(slot2.revising).toBe(true);

    // If v1 (call_1) was already added, inspectSlotAdded flags anyAdded while latestAdded stays undefined.
    const added = new Map<string, AddedPuzzle>([
      [
        'call_1',
        {
          tool_call_id: 'call_1',
          puzzle_id: 42,
          kind: 'padavali',
          slug: 'rivers',
          title: 'Rivers v1'
        }
      ]
    ]);
    const info = inspectSlotAdded(slot1, added);
    expect(info.latestAdded).toBeUndefined();
    expect(info.anyAdded?.version.version).toBe(1);
    expect(info.anyAdded?.added.puzzle_id).toBe(42);
  });
});

describe('groupParts multi-puzzle layout', () => {
  it('keeps a single proposal as an inline card unless forceGrid is locked', () => {
    const parts: AgentUIMessage['parts'] = [
      { type: 'reasoning', text: 'Thinking', state: 'done' },
      {
        type: 'tool-propose_puzzle',
        toolCallId: 'call_1',
        state: 'output-available',
        input: padavaliDraft('Solo', 'solo'),
        output: okOutput('solo')
      },
      { type: 'text', text: 'Done!' }
    ];
    expect(groupParts(parts).map((group) => group.kind)).toEqual(['steps', 'proposal', 'text']);
    expect(groupParts(parts, { forceGrid: true }).map((group) => group.kind)).toEqual([
      'steps',
      'proposal_grid',
      'text'
    ]);
  });

  it('merges 2+ proposals into one proposal_grid across interleaved reasoning and failed retries', () => {
    const groups = groupParts([
      { type: 'text', text: 'Creating 2 puzzles:' },
      { type: 'reasoning', text: 'Plan #1', state: 'done' },
      {
        type: 'tool-propose_puzzle',
        toolCallId: 'call_1',
        state: 'output-available',
        input: padavaliDraft('One', 'one'),
        output: okOutput('one')
      },
      { type: 'reasoning', text: 'Plan #2', state: 'done' },
      {
        type: 'tool-propose_puzzle',
        toolCallId: 'call_fail',
        state: 'output-available',
        input: padavaliDraft('Two bad', 'two'),
        output: { ...okOutput('two'), ok: false, errors: ['Too many words'] }
      },
      {
        type: 'tool-propose_puzzle',
        toolCallId: 'call_2',
        state: 'input-streaming',
        input: { title: 'Two' }
      },
      { type: 'text', text: 'Summary below' }
    ]);

    expect(groups.map((group) => group.kind)).toEqual(['text', 'steps', 'proposal_grid', 'text']);
    const grid = groups.find((group) => group.kind === 'proposal_grid');
    expect(grid?.kind === 'proposal_grid' && grid.parts.map((part) => part.toolCallId)).toEqual([
      'call_1',
      'call_2'
    ]);
  });
});
