import { useState } from 'react';
import {
  CheckCircle2Icon,
  ChevronDownIcon,
  ExpandIcon,
  ExternalLinkIcon,
  PlusIcon,
  RefreshCwIcon,
  SparklesIcon
} from 'lucide-react';
import { parsePuzzleDraft, type KindedPuzzleDraft } from '~/agents/drafts/schemas';
import { GAME_GUIDES } from '~/agents/prompts/games';
import type { ProposePuzzleOutput } from '~/agents/ui_message';
import { GAME_APP_ICON_SRC } from '~/components/GameAppIcon';
import { Button } from '~/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '~/components/ui/collapsible';
import { Spinner } from '~/components/ui/spinner';
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle
} from '~/components/ui/trace';
import { cn } from '~/lib/utils';
import { puzzleEditorHref, useAgentChat } from '../chat/agent_chat_context';
import type { AgentToolPart } from '../chat/message_parts';
import { IssueList, ProposalMeta } from './ProposalMeta';
import { PuzzleDraftPreview } from './PuzzleDraftPreview';
import {
  inspectSlotAdded,
  isLiveAddedPuzzle,
  type LiveAddedPuzzle,
  type ProposalSlot,
  type ProposalVersion
} from './proposal_slots';

type ProposalPart = AgentToolPart<'propose_puzzle'>;

/** Still streaming the draft, or waiting for the checks. */
function ProposalPending({ part, streaming }: { part: ProposalPart; streaming: boolean }) {
  const title = part.input?.title;
  const label = !streaming
    ? 'Proposal interrupted'
    : part.state === 'input-streaming'
      ? 'Drafting a puzzle'
      : 'Checking the puzzle';
  return (
    <TraceLine status={streaming ? 'running' : 'error'}>
      <TraceIcon>
        <SparklesIcon />
      </TraceIcon>
      <TraceTitle>{label}</TraceTitle>
      {title ? <TraceDescription>{title}</TraceDescription> : null}
    </TraceLine>
  );
}

/** A draft that failed the checks; the agent revises it, so it stays a quiet row. */
export function ProposalNeedsFixes({ title, errors }: { title?: string; errors: string[] }) {
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine>
          <TraceIcon>
            <RefreshCwIcon />
          </TraceIcon>
          <TraceTitle>Draft needed fixes</TraceTitle>
          <TraceDescription>
            {title ? `${title} · ` : ''}
            {errors.length} issue{errors.length === 1 ? '' : 's'}
          </TraceDescription>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <IssueList items={errors} tone="error" />
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

function AddedStatus({ added }: { added: LiveAddedPuzzle }) {
  return (
    <div className="flex flex-col items-end gap-1">
      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
        <CheckCircle2Icon className="size-3.5" />
        Added
      </span>
      <a
        href={puzzleEditorHref(added.kind, added.puzzle_id)}
        target="_blank"
        rel="noopener"
        className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
      >
        Open in editor
        <ExternalLinkIcon className="size-3" />
      </a>
    </div>
  );
}

function ProposalCardStatusBadges({
  versionCount,
  revising,
  earlierAddedVersion
}: {
  versionCount: number;
  revising: boolean;
  earlierAddedVersion: ProposalVersion | undefined;
}) {
  return (
    <>
      {versionCount > 1 ? (
        <span className="shrink-0 rounded-full border border-primary/40 bg-primary/10 px-1.5 py-px text-[10px] font-semibold text-primary">
          v{versionCount}
        </span>
      ) : null}
      {earlierAddedVersion ? (
        <span className="shrink-0 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-px text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
          v{earlierAddedVersion.version} added
        </span>
      ) : null}
      {revising ? (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-1.5 py-px text-[10px] font-medium text-primary">
          <Spinner className="size-2.5" />
          Revising…
        </span>
      ) : null}
    </>
  );
}

function ProposalCardActions({
  slot,
  addedPuzzle,
  earlierAdded,
  wasDeleted,
  onReview,
  onAdd
}: {
  slot?: ProposalSlot;
  addedPuzzle: LiveAddedPuzzle | undefined;
  earlierAdded: { version: ProposalVersion; added: LiveAddedPuzzle } | undefined;
  wasDeleted: boolean;
  onReview: () => void;
  onAdd: () => void;
}) {
  return (
    <div className="flex shrink-0 items-start gap-1.5">
      {slot ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          title="Open in review dialog (version history & targeted revisions)"
          onClick={onReview}
        >
          <ExpandIcon />
          Review
        </Button>
      ) : null}
      {addedPuzzle ? (
        <AddedStatus added={addedPuzzle} />
      ) : earlierAdded ? (
        <div className="flex flex-col items-end gap-1">
          <Button size="sm" variant="outline" disabled={slot?.revising} onClick={onAdd}>
            <PlusIcon />
            Add copy
          </Button>
          <a
            href={puzzleEditorHref(earlierAdded.added.kind, earlierAdded.added.puzzle_id)}
            target="_blank"
            rel="noopener"
            className="inline-flex items-center gap-1 text-[11px] text-emerald-700 hover:underline dark:text-emerald-400"
          >
            v{earlierAdded.version.version} in editor
            <ExternalLinkIcon className="size-2.5" />
          </a>
        </div>
      ) : (
        <div className="flex flex-col items-end gap-1">
          <Button size="sm" disabled={slot?.revising} onClick={onAdd}>
            <PlusIcon />
            {wasDeleted ? 'Add again' : 'Add puzzle'}
          </Button>
          {wasDeleted ? (
            <span className="text-[11px] text-muted-foreground">Earlier copy deleted</span>
          ) : null}
        </div>
      )}
    </div>
  );
}

function resolveCardProposal(
  toolCallId: string,
  proposal: KindedPuzzleDraft,
  check: ProposePuzzleOutput,
  slot: ProposalSlot | undefined,
  added: ReadonlyMap<
    string,
    ReturnType<typeof useAgentChat>['added'] extends Map<string, infer V> ? V : never
  >
) {
  const activeToolCallId = slot?.latest.toolCallId ?? toolCallId;
  const activeProposal = slot?.latest.proposal ?? proposal;
  const activeCheck = slot?.latest.check ?? check;
  const slotAdded = slot ? inspectSlotAdded(slot, added) : undefined;
  const link = added.get(activeToolCallId);
  const addedPuzzle = slotAdded
    ? slotAdded.latestAdded
    : isLiveAddedPuzzle(link)
      ? link
      : undefined;
  const earlierAdded = !addedPuzzle && slotAdded?.anyAdded ? slotAdded.anyAdded : undefined;
  return {
    activeToolCallId,
    activeProposal,
    activeCheck,
    addedPuzzle,
    earlierAdded,
    wasDeleted: link !== undefined && !addedPuzzle
  };
}

/** A passing draft: title and description, expanding to the full content, with Add & Review. */
function ProposalCard({
  toolCallId,
  proposal,
  check,
  slot
}: {
  toolCallId: string;
  proposal: KindedPuzzleDraft;
  check: ProposePuzzleOutput;
  slot?: ProposalSlot;
}) {
  const { added, openReview, openAddDialog } = useAgentChat();
  const [expanded, setExpanded] = useState(false);
  const { activeToolCallId, activeProposal, activeCheck, addedPuzzle, earlierAdded, wasDeleted } =
    resolveCardProposal(toolCallId, proposal, check, slot, added);
  const { draft, kind } = activeProposal;

  return (
    <Collapsible
      open={expanded}
      onOpenChange={setExpanded}
      className={cn(
        'overflow-hidden rounded-xl border bg-card shadow-sm transition-colors',
        addedPuzzle || earlierAdded
          ? 'border-emerald-300/80 dark:border-emerald-800/80'
          : slot?.revising
            ? 'border-primary/50'
            : 'border-border/80 hover:border-border'
      )}
    >
      <div className="flex items-start gap-3 p-3.5">
        <img
          src={GAME_APP_ICON_SRC[kind]}
          alt={GAME_GUIDES[kind].name}
          className="mt-0.5 size-6 shrink-0"
        />
        <CollapsibleTrigger className="group/proposal flex min-w-0 flex-1 cursor-pointer flex-col gap-1 text-left outline-none">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[15px] font-semibold text-foreground">
              {draft.title}
            </span>
            <ProposalCardStatusBadges
              versionCount={slot?.versions.length ?? 1}
              revising={slot?.revising ?? false}
              earlierAddedVersion={earlierAdded?.version}
            />
            <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground transition-transform group-aria-expanded/proposal:rotate-180" />
          </span>
          {draft.description ? (
            <span className="line-clamp-2 text-xs text-muted-foreground">{draft.description}</span>
          ) : null}
          <ProposalMeta
            tags={activeCheck.tags}
            collections={activeCheck.collections}
            className="mt-1"
          />
        </CollapsibleTrigger>
        <ProposalCardActions
          slot={slot}
          addedPuzzle={addedPuzzle}
          earlierAdded={earlierAdded}
          wasDeleted={wasDeleted}
          onReview={() => slot && openReview({ slotIds: [slot.rootId], startIndex: 0 })}
          onAdd={() =>
            openAddDialog({
              toolCallId: activeToolCallId,
              proposal: activeProposal,
              check: activeCheck
            })
          }
        />
      </div>
      <CollapsibleContent className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-200 data-ending-style:h-0 data-starting-style:h-0">
        <div className="flex flex-col gap-3 border-t border-border/70 bg-muted/10 p-3.5">
          <IssueList items={activeCheck.warnings} tone="warning" />
          <PuzzleDraftPreview proposal={activeProposal} />
          <p className="text-[11px] text-muted-foreground">
            Slug <span className="font-mono">{activeCheck.slug}</span>
          </p>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** A `propose_puzzle` call, rendered for whichever state it is in. */
export function PuzzleProposalCard({
  part,
  streaming
}: {
  part: ProposalPart;
  streaming: boolean;
}) {
  const { gameKind, proposals } = useAgentChat();

  if (part.state === 'input-streaming' || part.state === 'input-available') {
    return <ProposalPending part={part} streaming={streaming} />;
  }
  if (part.state === 'output-error') {
    return <ProposalNeedsFixes title={part.input?.title} errors={[part.errorText]} />;
  }
  if (part.state !== 'output-available') return null;
  if (!part.output.ok) {
    return <ProposalNeedsFixes title={part.input.title} errors={part.output.errors} />;
  }

  const proposal = gameKind ? parsePuzzleDraft(gameKind, part.input) : null;
  if (!proposal) return null;
  const rootId = proposals.rootByToolCallId.get(part.toolCallId);
  const slot = rootId ? proposals.slotsByRoot.get(rootId) : undefined;
  return (
    <ProposalCard
      toolCallId={part.toolCallId}
      proposal={proposal}
      check={part.output}
      slot={slot}
    />
  );
}
