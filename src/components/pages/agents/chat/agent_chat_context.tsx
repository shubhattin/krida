import { createContext, useContext } from 'react';
import type { KindedPuzzleDraft } from '~/agents/drafts/schemas';
import type { ProposePuzzleOutput, RevisionRequestItem } from '~/agents/ui_message';
import type { GameKind } from '~/util/catalog/tags';
import type { ProposalRegistry } from '../puzzle/proposal_slots';

export type AddedPuzzle = {
  tool_call_id: string;
  puzzle_id: number | null;
  kind: GameKind | null;
  slug: string | null;
  title: string | null;
};

export type AddDialogTarget = {
  toolCallId: string;
  proposal: KindedPuzzleDraft;
  check: ProposePuzzleOutput;
};

export type OpenReviewTarget =
  | {
      /** Live-backed by a message's proposals so newly streaming puzzles appear in J/K automatically. */
      messageId: string;
      slotId: string;
    }
  | {
      slotIds: string[];
      startIndex?: number;
    };

type AgentChatContextValue = {
  chatId: string;
  gameKind: GameKind | null;
  /** Proposals already added, by tool call id. */
  added: Map<string, AddedPuzzle>;
  /** True while the agent is currently streaming a reply. */
  busy: boolean;
  /** Chat-wide proposal slots and version chains (`v1`, `v2`, …). */
  proposals: ProposalRegistry;
  /** Open the Puzzle Review Dialog over a live message grid or explicit slot list. */
  openReview: (target: OpenReviewTarget) => void;
  /** Open the hoisted AddPuzzleDialog (stays mounted even if a card transitions into a grid). */
  openAddDialog: (target: AddDialogTarget) => void;
  /** Draft revision notes keyed by slot rootId (persisted while stepping through the dialog). */
  reviewNotes: ReadonlyMap<string, string>;
  setReviewNote: (rootId: string, note: string) => void;
  clearReviewNotes: (rootIds?: readonly string[]) => void;
  /** Send one or more targeted revision notes in the chat. */
  sendRevisions: (items: RevisionRequestItem[], rootIds: readonly string[]) => void;
};

const AgentChatContext = createContext<AgentChatContextValue | null>(null);

export const AgentChatProvider = AgentChatContext.Provider;

export function useAgentChat() {
  const value = useContext(AgentChatContext);
  if (!value) throw new Error('useAgentChat must be used inside AgentChatProvider');
  return value;
}

export const puzzleEditorHref = (kind: GameKind, id: number) => `/${kind}/edit/${id}`;
