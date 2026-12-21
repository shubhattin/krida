import { parsePuzzleDraft, type KindedPuzzleDraft } from '~/agents/drafts/schemas';
import { messageRevisionRequests } from '~/agents/revision_requests';
import type { AgentUIMessage, ProposePuzzleOutput } from '~/agents/ui_message';
import type { GameKind } from '~/util/catalog/tags';
import type { AddedPuzzle } from '../chat/agent_chat_context';

export type ProposalVersion = {
  toolCallId: string;
  /** 1-based version number within its slot (`v1`, `v2`, …). */
  version: number;
  proposal: KindedPuzzleDraft;
  check: ProposePuzzleOutput;
  messageId: string;
};

export type ProposalSlot = {
  /** The `toolCallId` of v1 that anchors this puzzle slot across revisions. */
  rootId: string;
  /** Chronological passing versions (`v1`, `v2`, …). */
  versions: ProposalVersion[];
  /** Latest passing version (`versions.at(-1)!`). */
  latest: ProposalVersion;
  /** True while a revision targeting this slot is currently in flight. */
  revising: boolean;
};

export type ProposalRegistry = {
  slotsByRoot: Map<string, ProposalSlot>;
  rootByToolCallId: Map<string, string>;
  /** Ready slot root IDs produced by each assistant message (in display order, deduplicated). */
  slotIdsByMessage: Map<string, string[]>;
  revisingRoots: Set<string>;
};

export type LiveAddedPuzzle = AddedPuzzle & { puzzle_id: number; kind: GameKind };

export const isLiveAddedPuzzle = (entry: AddedPuzzle | undefined): entry is LiveAddedPuzzle =>
  entry?.puzzle_id != null && entry.kind != null;

export type SlotAddedInfo = {
  /** Live-added record for the latest version, if that exact version was added. */
  latestAdded: LiveAddedPuzzle | undefined;
  /** Most recent live-added version in the slot (latest or an earlier version like v1). */
  anyAdded: { version: ProposalVersion; added: LiveAddedPuzzle } | undefined;
};

/** Inspect whether the latest version or any earlier version of a slot is already saved in DB. */
export function inspectSlotAdded(
  slot: ProposalSlot,
  added: ReadonlyMap<string, AddedPuzzle>
): SlotAddedInfo {
  const latestRecord = added.get(slot.latest.toolCallId);
  const latestAdded = isLiveAddedPuzzle(latestRecord) ? latestRecord : undefined;
  if (latestAdded) {
    return { latestAdded, anyAdded: { version: slot.latest, added: latestAdded } };
  }
  for (let idx = slot.versions.length - 1; idx >= 0; idx -= 1) {
    const entry = slot.versions[idx]!;
    const candidate = added.get(entry.toolCallId);
    if (isLiveAddedPuzzle(candidate)) {
      return { latestAdded: undefined, anyAdded: { version: entry, added: candidate } };
    }
  }
  return { latestAdded: undefined, anyAdded: undefined };
}

type ParsedMessageProposal = {
  toolCallId: string;
  proposal: KindedPuzzleDraft;
  check: ProposePuzzleOutput;
  rawRevisesId: string | undefined;
};

/** Cache parsed drafts per immutable message object + gameKind so streaming doesn't re-run Zod on history. */
const parsedMessageCache = new WeakMap<
  AgentUIMessage,
  { gameKind: GameKind; items: ParsedMessageProposal[] }
>();

function parseMessageProposals(
  message: AgentUIMessage,
  gameKind: GameKind
): ParsedMessageProposal[] {
  const cached = parsedMessageCache.get(message);
  if (cached && cached.gameKind === gameKind) return cached.items;

  const items: ParsedMessageProposal[] = [];
  for (const part of message.parts) {
    if (
      part.type !== 'tool-propose_puzzle' ||
      part.state !== 'output-available' ||
      !part.output.ok
    ) {
      continue;
    }
    const proposal = parsePuzzleDraft(gameKind, part.input);
    if (!proposal) continue;
    const rawRevisesId =
      part.output.revises_tool_call_id ??
      (proposal.draft.revises_tool_call_id?.trim() || undefined);
    items.push({ toolCallId: part.toolCallId, proposal, check: part.output, rawRevisesId });
  }
  parsedMessageCache.set(message, { gameKind, items });
  return items;
}

function completedRootsInMessage(
  message: AgentUIMessage | undefined,
  rootByToolCallId: ReadonlyMap<string, string>
): Set<string> {
  const completed = new Set<string>();
  if (!message) return completed;
  for (const part of message.parts) {
    if (
      part.type !== 'tool-propose_puzzle' ||
      part.state !== 'output-available' ||
      !part.output.ok
    ) {
      continue;
    }
    const root = rootByToolCallId.get(part.toolCallId);
    if (root) completed.add(root);
  }
  return completed;
}

function collectRevisingRoots(
  messages: readonly AgentUIMessage[],
  rootByToolCallId: ReadonlyMap<string, string>
): Set<string> {
  const revisingRoots = new Set<string>();
  const lastMessage = messages.at(-1);
  const lastUserMessage = [...messages].reverse().find((message) => message.role === 'user');
  const lastAssistantMessage = lastMessage?.role === 'assistant' ? lastMessage : undefined;

  if (lastUserMessage) {
    const completedInReply = completedRootsInMessage(lastAssistantMessage, rootByToolCallId);
    for (const item of messageRevisionRequests(lastUserMessage)) {
      const root = rootByToolCallId.get(item.tool_call_id);
      if (root && !completedInReply.has(root)) revisingRoots.add(root);
    }
  }

  if (lastAssistantMessage) {
    for (const part of lastAssistantMessage.parts) {
      if (
        part.type !== 'tool-propose_puzzle' ||
        (part.state !== 'input-streaming' && part.state !== 'input-available')
      ) {
        continue;
      }
      const targetId = part.input?.revises_tool_call_id?.trim();
      const root = targetId ? rootByToolCallId.get(targetId) : undefined;
      if (root) revisingRoots.add(root);
    }
  }

  return revisingRoots;
}

function registerMessageProposals(
  message: AgentUIMessage,
  gameKind: GameKind,
  slotsByRoot: Map<string, ProposalSlot>,
  rootByToolCallId: Map<string, string>,
  slotIdsByMessage: Map<string, string[]>
) {
  const parsed = parseMessageProposals(message, gameKind);
  if (parsed.length === 0) return;

  const messageSlotIds: string[] = [];
  const seenInMessage = new Set<string>();

  for (const item of parsed) {
    const parentRootId = item.rawRevisesId ? rootByToolCallId.get(item.rawRevisesId) : undefined;
    const rootId = parentRootId ?? item.toolCallId;
    const existing = slotsByRoot.get(rootId);
    const entry: ProposalVersion = {
      toolCallId: item.toolCallId,
      version: existing ? existing.versions.length + 1 : 1,
      proposal: item.proposal,
      check: item.check,
      messageId: message.id
    };

    if (existing) {
      existing.versions.push(entry);
      existing.latest = entry;
    } else {
      slotsByRoot.set(rootId, { rootId, versions: [entry], latest: entry, revising: false });
    }
    rootByToolCallId.set(item.toolCallId, rootId);
    if (!seenInMessage.has(rootId)) {
      seenInMessage.add(rootId);
      messageSlotIds.push(rootId);
    }
  }

  slotIdsByMessage.set(message.id, messageSlotIds);
}

/**
 * Build a chat-wide index of every passing puzzle proposal, chaining revisions
 * (`revises_tool_call_id`) onto their root slot so grids update in-place with v1/v2 history.
 */
export function buildProposalRegistry(
  messages: readonly AgentUIMessage[],
  gameKind: GameKind | null,
  streaming: boolean
): ProposalRegistry {
  const slotsByRoot = new Map<string, ProposalSlot>();
  const rootByToolCallId = new Map<string, string>();
  const slotIdsByMessage = new Map<string, string[]>();

  if (!gameKind) {
    return { slotsByRoot, rootByToolCallId, slotIdsByMessage, revisingRoots: new Set() };
  }

  for (const message of messages) {
    if (message.role === 'assistant') {
      registerMessageProposals(message, gameKind, slotsByRoot, rootByToolCallId, slotIdsByMessage);
    }
  }

  const revisingRoots = streaming
    ? collectRevisingRoots(messages, rootByToolCallId)
    : new Set<string>();
  for (const rootId of revisingRoots) {
    const slot = slotsByRoot.get(rootId);
    if (slot) slot.revising = true;
  }

  return { slotsByRoot, rootByToolCallId, slotIdsByMessage, revisingRoots };
}

/** Short one-line count/shape summary for compact proposal grid cards. */
export function proposalSummaryLine(proposal: KindedPuzzleDraft): string {
  switch (proposal.kind) {
    case 'padavali':
      return `${proposal.draft.words.length} words · ${proposal.draft.grid_rows}×${proposal.draft.grid_cols}`;
    case 'padajala':
      return `${proposal.draft.words.length} entries`;
    case 'dvayi':
      return `${proposal.draft.pairs.length} pairs`;
    case 'bhramita':
      return `${proposal.draft.words.length} words`;
    case 'surupa':
      return `${proposal.draft.words.length} words`;
    case 'anveshi':
      return `${proposal.draft.questions.length} questions`;
  }
}
