import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangleIcon,
  CheckCircle2Icon,
  ExpandIcon,
  MessageSquareTextIcon,
  PlusIcon,
  SparklesIcon
} from 'lucide-react';
import { toast } from 'sonner';
import { useTRPC } from '~/api/client';
import { GAME_GUIDES } from '~/agents/prompts/games';
import { GAME_APP_ICON_SRC } from '~/components/GameAppIcon';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '~/components/ui/alert-dialog';
import { Button } from '~/components/ui/button';
import { Spinner } from '~/components/ui/spinner';
import { cn } from '~/lib/utils';
import type { GameKind } from '~/util/catalog/tags';
import { useAgentChat } from '../chat/agent_chat_context';
import type { ProposalPart } from '../chat/message_parts';
import {
  inspectSlotAdded,
  proposalSummaryLine,
  type ProposalSlot,
  type SlotAddedInfo
} from './proposal_slots';

function StreamingProposalTile({
  part,
  streaming,
  gameKind
}: {
  part: ProposalPart;
  streaming: boolean;
  gameKind: GameKind | null;
}) {
  const title = part.input?.title?.trim();
  const statusLabel = !streaming
    ? 'Interrupted'
    : part.state === 'input-streaming'
      ? 'Drafting…'
      : 'Checking…';

  return (
    <div
      className={cn(
        'flex flex-col gap-2 rounded-xl border border-dashed bg-card/70 p-3.5',
        streaming ? 'border-primary/40' : 'border-destructive/40'
      )}
    >
      <div className="flex items-start gap-2.5">
        {gameKind ? (
          <img
            src={GAME_APP_ICON_SRC[gameKind]}
            alt=""
            className="mt-0.5 size-5 shrink-0 opacity-75"
          />
        ) : (
          <SparklesIcon className="mt-0.5 size-5 shrink-0 text-primary" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">
            {title || 'Drafting puzzle…'}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            {streaming ? <Spinner className="size-3 text-primary" /> : null}
            {statusLabel}
          </p>
        </div>
      </div>
      {streaming ? (
        <div className="mt-auto flex flex-col gap-1.5 pt-1">
          <div className="h-2.5 w-5/6 animate-pulse rounded bg-muted" />
          <div className="h-2.5 w-2/3 animate-pulse rounded bg-muted" />
        </div>
      ) : null}
    </div>
  );
}

function TileStatusBadge({
  revising,
  addedInfo,
  hasNote
}: {
  revising: boolean;
  addedInfo: SlotAddedInfo;
  hasNote: boolean;
}) {
  if (revising) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-background px-1.5 py-px text-[10.5px] font-medium text-primary">
        <Spinner className="size-2.5" />
        Revising…
      </span>
    );
  }
  if (addedInfo.latestAdded) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
        <CheckCircle2Icon className="size-3.5" />
        Added
      </span>
    );
  }
  if (addedInfo.anyAdded) {
    return (
      <span
        title={`v${addedInfo.anyAdded.version.version} was already added as a draft`}
        className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-px text-[10.5px] font-medium text-emerald-700 dark:text-emerald-400"
      >
        <CheckCircle2Icon className="size-3" />v{addedInfo.anyAdded.version.version} added
      </span>
    );
  }
  if (hasNote) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-1.5 py-px text-[10.5px] font-medium text-primary">
        <MessageSquareTextIcon className="size-2.5" />
        Note
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground opacity-80 group-hover:text-primary group-hover:opacity-100">
      <ExpandIcon className="size-3" />
      Review
    </span>
  );
}

function ReadyProposalTile({
  slot,
  addedInfo,
  hasNote,
  onOpen
}: {
  slot: ProposalSlot;
  addedInfo: SlotAddedInfo;
  hasNote: boolean;
  onOpen: () => void;
}) {
  const { latest } = slot;
  const { draft, kind } = latest.proposal;
  const visibleTags = latest.check.tags.slice(0, 3);
  const extraTags = latest.check.tags.length - visibleTags.length;

  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'group flex cursor-pointer flex-col gap-2 rounded-xl border bg-card p-3.5 text-left shadow-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary/50',
        addedInfo.anyAdded
          ? 'border-emerald-300/80 hover:border-emerald-400 dark:border-emerald-800/80 dark:hover:border-emerald-700'
          : slot.revising
            ? 'border-primary/50 bg-primary/5'
            : 'border-border/80 hover:border-foreground/30 hover:bg-muted/20'
      )}
    >
      <div className="flex items-start gap-2.5">
        <img
          src={GAME_APP_ICON_SRC[kind]}
          alt={GAME_GUIDES[kind].name}
          className="mt-0.5 size-5 shrink-0"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-sm font-semibold text-foreground group-hover:text-primary">
              {draft.title}
            </span>
            {slot.versions.length > 1 ? (
              <span className="shrink-0 rounded-full border border-primary/40 bg-primary/10 px-1.5 py-px text-[10px] font-semibold text-primary">
                v{latest.version}
              </span>
            ) : null}
          </div>
          {draft.description ? (
            <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{draft.description}</p>
          ) : null}
        </div>
      </div>

      <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1">
        <span className="text-[11px] font-medium text-muted-foreground">
          {proposalSummaryLine(latest.proposal)}
        </span>
        {latest.check.warnings.length > 0 ? (
          <span
            title={latest.check.warnings.join('\n')}
            className="inline-flex items-center gap-0.5 text-[11px] text-amber-700 dark:text-amber-300"
          >
            <AlertTriangleIcon className="size-3" />
            {latest.check.warnings.length}
          </span>
        ) : null}
        <span className="flex-1" />
        <TileStatusBadge revising={slot.revising} addedInfo={addedInfo} hasNote={hasNote} />
      </div>

      {visibleTags.length > 0 ? (
        <div className="flex flex-wrap gap-1 border-t border-border/50 pt-2">
          {visibleTags.map((tag) => (
            <span
              key={tag.slug}
              className={cn(
                'rounded-full border px-1.5 py-px text-[10px] font-medium',
                tag.is_new
                  ? 'border-dashed border-emerald-400 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'border-border/70 bg-muted/40 text-muted-foreground'
              )}
            >
              {tag.slug}
            </span>
          ))}
          {extraTags > 0 ? (
            <span className="px-1 text-[10px] text-muted-foreground">+{extraTags}</span>
          ) : null}
        </div>
      ) : null}
    </button>
  );
}

/**
 * Compact grid shown whenever an assistant turn proposes 2+ puzzles.
 * Completed puzzles are immediately clickable to review while later ones are still drafting.
 */
export function PuzzleProposalGrid({
  messageId,
  parts,
  streaming
}: {
  messageId: string;
  parts: ProposalPart[];
  streaming: boolean;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { chatId, gameKind, added, proposals, openReview, reviewNotes } = useAgentChat();
  const [confirmBulkOpen, setConfirmBulkOpen] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);

  const add_mut = useMutation(trpc.agents.add_puzzle.mutationOptions());

  const tiles = useMemo(() => {
    const seenRoots = new Set<string>();
    const list: (
      | { kind: 'ready'; slot: ProposalSlot }
      | { kind: 'pending'; part: ProposalPart }
    )[] = [];
    for (const part of parts) {
      if (part.state === 'output-available' && part.output.ok) {
        const rootId = proposals.rootByToolCallId.get(part.toolCallId);
        const slot = rootId ? proposals.slotsByRoot.get(rootId) : undefined;
        if (slot && !seenRoots.has(slot.rootId)) {
          seenRoots.add(slot.rootId);
          list.push({ kind: 'ready', slot });
        }
      } else {
        list.push({ kind: 'pending', part });
      }
    }
    return list;
  }, [parts, proposals]);

  const readySlots = useMemo(
    () => tiles.flatMap((tile) => (tile.kind === 'ready' ? [tile.slot] : [])),
    [tiles]
  );

  const addedInfoByRoot = useMemo(
    () => new Map(readySlots.map((slot) => [slot.rootId, inspectSlotAdded(slot, added)])),
    [readySlots, added]
  );

  const addedCount = readySlots.filter(
    (slot) => addedInfoByRoot.get(slot.rootId)?.anyAdded !== undefined
  ).length;
  const pendingCount = tiles.length - readySlots.length;
  // Never bulk-add a slot that already has ANY live version saved in DB (prevents accidental duplicates).
  const addableSlots = useMemo(
    () =>
      readySlots.filter((slot) => !addedInfoByRoot.get(slot.rootId)?.anyAdded && !slot.revising),
    [readySlots, addedInfoByRoot]
  );

  const duplicateSlugs = useMemo(() => {
    const seen = new Set<string>();
    const dups = new Set<string>();
    for (const slot of addableSlots) {
      const slug = slot.latest.check.slug;
      if (seen.has(slug)) dups.add(slug);
      seen.add(slug);
    }
    return [...dups];
  }, [addableSlots]);

  const allNewTags = useMemo(() => {
    const set = new Set<string>();
    for (const slot of addableSlots) {
      for (const tag of slot.latest.check.tags) {
        if (tag.is_new) set.add(tag.slug);
      }
    }
    return [...set];
  }, [addableSlots]);

  const firstUnaddedSlot =
    readySlots.find((slot) => !addedInfoByRoot.get(slot.rootId)?.anyAdded) ?? readySlots[0];

  const runBulkAdd = async () => {
    if (addableSlots.length === 0) return;
    setBulkProgress({ done: 0, total: addableSlots.length });
    let ok = 0;
    let failed = 0;
    let firstError = '';
    for (const slot of addableSlots) {
      try {
        await add_mut.mutateAsync({
          chat_id: chatId,
          tool_call_id: slot.latest.toolCallId,
          slug: slot.latest.check.slug
        });
        ok += 1;
      } catch (error) {
        failed += 1;
        if (!firstError && error instanceof Error) firstError = error.message;
      }
      setBulkProgress({ done: ok + failed, total: addableSlots.length });
    }
    setBulkProgress(null);
    setConfirmBulkOpen(false);
    void queryClient.invalidateQueries({
      queryKey: trpc.agents.get_chat.queryKey({ id: chatId })
    });
    void queryClient.invalidateQueries({ queryKey: trpc.agents.list_chats.queryKey() });
    if (failed === 0) {
      toast.success(`Added ${ok} puzzle${ok === 1 ? '' : 's'} as drafts`);
    } else {
      toast.error(`Added ${ok}; ${failed} failed`, {
        description: firstError || undefined
      });
    }
  };

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">
          {pendingCount > 0 && streaming
            ? `${readySlots.length} of ${tiles.length} ready · drafting…`
            : `${readySlots.length} puzzle${readySlots.length === 1 ? '' : 's'}${addedCount > 0 ? ` · ${addedCount} added` : ''}`}
        </span>
        <span className="flex-1" />
        {firstUnaddedSlot ? (
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => openReview({ messageId, slotId: firstUnaddedSlot.rootId })}
          >
            <ExpandIcon />
            Review
          </Button>
        ) : null}
        {!streaming && addableSlots.length > 0 ? (
          <Button
            type="button"
            size="xs"
            disabled={bulkProgress !== null || duplicateSlugs.length > 0}
            title={
              duplicateSlugs.length > 0
                ? `Duplicate slug (${duplicateSlugs.join(', ')}) — open Review to add individually with a fresh slug`
                : 'Add every valid unadded puzzle in this grid as a draft'
            }
            onClick={() => setConfirmBulkOpen(true)}
          >
            {bulkProgress ? (
              <>
                <Spinner className="size-3" />
                Adding {bulkProgress.done}/{bulkProgress.total}…
              </>
            ) : (
              <>
                <PlusIcon />
                Add all valid ({addableSlots.length})
              </>
            )}
          </Button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {tiles.map((tile) =>
          tile.kind === 'pending' ? (
            <StreamingProposalTile
              key={tile.part.toolCallId}
              part={tile.part}
              streaming={streaming}
              gameKind={gameKind}
            />
          ) : (
            <ReadyProposalTile
              key={tile.slot.rootId}
              slot={tile.slot}
              addedInfo={
                addedInfoByRoot.get(tile.slot.rootId) ?? {
                  latestAdded: undefined,
                  anyAdded: undefined
                }
              }
              hasNote={(reviewNotes.get(tile.slot.rootId)?.trim().length ?? 0) > 0}
              onOpen={() => openReview({ messageId, slotId: tile.slot.rootId })}
            />
          )
        )}
      </div>

      <AlertDialog
        open={confirmBulkOpen}
        onOpenChange={(open) => !bulkProgress && setConfirmBulkOpen(open)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Add {addableSlots.length} puzzle{addableSlots.length === 1 ? '' : 's'} as drafts?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Each puzzle will be saved as an unlisted draft for you to review and publish in the
              editor.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <ul className="max-h-56 space-y-1.5 overflow-y-auto rounded-lg border border-border/70 bg-muted/20 p-2.5 text-xs">
            {addableSlots.map((slot) => (
              <li key={slot.rootId} className="flex items-center justify-between gap-2">
                <span className="truncate font-medium text-foreground">
                  {slot.latest.proposal.draft.title}
                </span>
                <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                  /{slot.latest.proposal.kind}/{slot.latest.check.slug}
                </span>
              </li>
            ))}
          </ul>

          {allNewTags.length > 0 ? (
            <p className="text-xs text-muted-foreground">
              Creates {allNewTags.length} new tag{allNewTags.length === 1 ? '' : 's'}:{' '}
              <span className="font-mono text-foreground">{allNewTags.join(', ')}</span>
            </p>
          ) : null}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkProgress !== null}>Cancel</AlertDialogCancel>
            <Button disabled={bulkProgress !== null} onClick={() => void runBulkAdd()}>
              {bulkProgress ? (
                <>
                  <Spinner />
                  Adding {bulkProgress.done}/{bulkProgress.total}…
                </>
              ) : (
                `Add ${addableSlots.length} puzzle${addableSlots.length === 1 ? '' : 's'}`
              )}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
