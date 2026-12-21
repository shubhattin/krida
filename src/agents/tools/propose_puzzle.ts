import { tool } from 'ai';
import type { GameKind } from '~/util/catalog/tags';
import { parsePuzzleDraft, PUZZLE_DRAFT_SCHEMAS, type PuzzleDraft } from '~/agents/drafts/schemas';
import { checkDraftWithDatabase } from '~/agents/server/draft_checks';
import type { AgentUIMessage, ProposePuzzleOutput } from '~/agents/ui_message';
import type { CreatorOptions } from '~/agents/creator_options';
import { runToolEffect } from './run_tool_effect';

export type KnownProposalInfo = {
  rootSlotId: string;
  slug: string;
  title: string;
};

export type ProposalTurnHistory = {
  /** Passing `propose_puzzle` calls already in this chat: `toolCallId -> { rootSlotId, slug, title }`. */
  knownProposals: Map<string, KnownProposalInfo>;
  /** Latest slug owned by each proposal slot in this chat: `slug -> rootSlotId`. */
  activeSlugOwners: Map<string, string>;
};

/** Extract existing passing proposals and their active slugs from prior chat messages. */
export function buildProposalTurnHistory(messages: readonly AgentUIMessage[]): ProposalTurnHistory {
  const knownProposals = new Map<string, KnownProposalInfo>();
  const slotLatestSlug = new Map<string, string>();

  for (const message of messages) {
    if (message.role !== 'assistant') continue;
    for (const part of message.parts) {
      if (
        part.type !== 'tool-propose_puzzle' ||
        part.state !== 'output-available' ||
        !part.output.ok
      ) {
        continue;
      }
      const revisesId =
        part.output.revises_tool_call_id ?? (part.input.revises_tool_call_id?.trim() || undefined);
      const parent = revisesId ? knownProposals.get(revisesId) : undefined;
      const rootSlotId = parent ? parent.rootSlotId : part.toolCallId;
      knownProposals.set(part.toolCallId, {
        rootSlotId,
        slug: part.output.slug,
        title: part.input.title.trim() || part.output.slug
      });
      slotLatestSlug.set(rootSlotId, part.output.slug);
    }
  }

  const activeSlugOwners = new Map<string, string>();
  for (const [rootSlotId, slug] of slotLatestSlug) {
    if (slug) activeSlugOwners.set(slug, rootSlotId);
  }
  return { knownProposals, activeSlugOwners };
}

/**
 * The Puzzle Creator's structured output. The input schema is the game's draft schema; the
 * result tells the model whether the draft passed every check, so it can fix and retry in the
 * same turn. Nothing is saved here — the admin adds it from the card or review dialog.
 */
export function createProposePuzzleTool(
  kind: GameKind,
  options?: {
    creator_options?: Partial<CreatorOptions> | null;
    history?: ProposalTurnHistory;
  }
) {
  const knownProposals = new Map(options?.history?.knownProposals ?? []);
  const activeSlugOwners = new Map(options?.history?.activeSlugOwners ?? []);

  return tool<PuzzleDraft, ProposePuzzleOutput>({
    description:
      'Propose one complete puzzle. It is checked (schema, game rules, slug, tags, collections) and shown to the admin as a reviewable card. For multiple puzzles, call this once per step sequentially so each appears as soon as it is ready. For targeted revisions, set revises_tool_call_id to the exact id from <revise>. If ok is false, fix every error and call again.',
    inputSchema: PUZZLE_DRAFT_SCHEMAS[kind],
    execute: async (draft, { toolCallId }) => {
      const proposal = parsePuzzleDraft(kind, draft);
      if (!proposal) throw new Error(`The input does not match the ${kind} puzzle schema.`);
      const check = await runToolEffect(
        checkDraftWithDatabase(proposal, { creator_options: options?.creator_options })
      );

      const errors = [...check.errors];
      const rawRevisesId = proposal.draft.revises_tool_call_id?.trim();
      let revisesToolCallId: string | undefined;
      let slotRootId = toolCallId;

      if (rawRevisesId) {
        const parent = knownProposals.get(rawRevisesId);
        if (!parent) {
          errors.push(
            `revises_tool_call_id “${rawRevisesId}” does not match any earlier proposal in this chat. Copy the exact id from <revise>, or omit it for a new puzzle.`
          );
        } else {
          revisesToolCallId = rawRevisesId;
          slotRootId = parent.rootSlotId;
        }
      }

      if (check.slug) {
        const slugOwner = activeSlugOwners.get(check.slug);
        if (slugOwner && slugOwner !== slotRootId) {
          errors.push(
            `Slug “${check.slug}” is already used by another proposal in this chat; pick a distinct slug.`
          );
        }
      }

      const ok = errors.length === 0;
      if (ok) {
        for (const [slug, owner] of activeSlugOwners) {
          if (owner === slotRootId && slug !== check.slug) activeSlugOwners.delete(slug);
        }
        if (check.slug) activeSlugOwners.set(check.slug, slotRootId);
        knownProposals.set(toolCallId, {
          rootSlotId: slotRootId,
          slug: check.slug,
          title: proposal.draft.title.trim() || check.slug
        });
      }

      const output: ProposePuzzleOutput = {
        ...check,
        ok,
        errors
      };
      if (revisesToolCallId) output.revises_tool_call_id = revisesToolCallId;
      return output;
    }
  });
}
