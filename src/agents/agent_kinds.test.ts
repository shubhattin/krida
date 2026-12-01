import { describe, expect, it } from 'vitest';
import { AgentChatsSchemaZod } from '~/db/schema_zod';
import { AGENT_KIND_META, agentModelOrDefault } from './agent_kinds';

const backupChat = (model: string) => ({
  id: 'chat_1',
  agent_kind: 'puzzle_creator',
  game_kind: null,
  model,
  title: '',
  user_id: 'user_1',
  streaming: false,
  stop_requested_at: null,
  creator_options: null,
  context_snapshot: null,
  created_at: '2026-11-01T00:00:00.000Z',
  updated_at: '2026-11-01T00:00:00.000Z'
});

describe('agentModelOrDefault', () => {
  it('keeps a current model', () => {
    expect(agentModelOrDefault('claude-opus-5.5', 'general')).toBe('claude-opus-5.5');
  });

  it("falls back to the agent's default for a removed model", () => {
    expect(agentModelOrDefault('gpt-6.1-sol', 'general')).toBe(
      AGENT_KIND_META.general.defaultModel
    );
    expect(agentModelOrDefault('gpt-6.1-sol', 'puzzle_creator')).toBe(
      AGENT_KIND_META.puzzle_creator.defaultModel
    );
  });
});

describe('AgentChatsSchemaZod (backup restore)', () => {
  it('restores a chat saved on a removed model with the agent default', () => {
    const parsed = AgentChatsSchemaZod.parse(backupChat('gpt-6.1-sol'));
    expect(parsed.model).toBe(AGENT_KIND_META.puzzle_creator.defaultModel);
  });

  it('keeps a current model unchanged', () => {
    expect(AgentChatsSchemaZod.parse(backupChat('claude-sonnet-5.5')).model).toBe(
      'claude-sonnet-5.5'
    );
  });
});
