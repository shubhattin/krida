import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2Icon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ExternalLinkIcon,
  MessageSquarePlusIcon,
  PlusIcon,
  SendIcon,
  XIcon
} from 'lucide-react';
import { toast } from 'sonner';
import { useTRPC } from '~/api/client';
import { GAME_GUIDES } from '~/agents/prompts/games';
import type { RevisionRequestItem } from '~/agents/ui_message';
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
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '~/components/ui/dialog';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { Spinner } from '~/components/ui/spinner';
import { Textarea } from '~/components/ui/textarea';
import { DictateButton } from '~/components/voice/DictateButton';
import { cn } from '~/lib/utils';
import { puzzleEditorHref, useAgentChat, type AddedPuzzle } from '../chat/agent_chat_context';
import { IssueList, ProposalMeta } from './ProposalMeta';
import { PuzzleDraftPreview } from './PuzzleDraftPreview';
import {
  inspectSlotAdded,
  isLiveAddedPuzzle,
  type LiveAddedPuzzle,
  type ProposalSlot,
  type ProposalVersion
} from './proposal_slots';

export type ReviewSession =
  | {
      /** Live-backed by a message's proposals so newly streaming puzzles appear in J/K. */
      messageId: string;
      /** Currently viewed slot root ID (stays anchored even as new puzzles append). */
      slotId: string;
    }
  | {
      /** Explicit ordered root slot IDs. */
      slotIds: string[];
      index: number;
    };

type SlugCheckState = {
  toolCallId: string;
  slug: string;
  check: ProposalVersion['check'];
  canAdd: boolean;
};

type QueuedNoteEntry = {
  slot: ProposalSlot;
  slotIndex: number;
  note: string;
};

function useDebounced<T>(value: T, delayMs: number) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timeout = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timeout);
  }, [value, delayMs]);
  return debounced;
}

function isEditableElement(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function isInteractiveControl(target: EventTarget | null) {
  return target instanceof HTMLElement && !!target.closest('button, a, [role="tab"]');
}

const toRevisionItem = (target: ProposalSlot, note: string): RevisionRequestItem => ({
  tool_call_id: target.latest.toolCallId,
  title: target.latest.proposal.draft.title,
  slug: target.latest.check.slug,
  note: note.trim()
});

function useReviewStepShortcuts(options: {
  enabled: boolean;
  index: number;
  total: number;
  onStep: (nextIndex: number) => void;
}) {
  const { enabled, index, total, onStep } = options;
  useEffect(() => {
    if (!enabled || total <= 1) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableElement(event.target)) return;
      const isArrow = event.key === 'ArrowRight' || event.key === 'ArrowLeft';
      if (isArrow && isInteractiveControl(event.target)) return;
      if (event.key === 'j' || event.key === 'J' || event.key === 'ArrowRight') {
        if (index < total - 1) {
          event.preventDefault();
          onStep(index + 1);
        }
      } else if (event.key === 'k' || event.key === 'K' || event.key === 'ArrowLeft') {
        if (index > 0) {
          event.preventDefault();
          onStep(index - 1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, index, total, onStep]);
}

function ReviewDialogHeader({
  slot,
  activeVersion,
  addedPuzzle,
  added,
  index,
  total,
  onSelectVersion
}: {
  slot: ProposalSlot;
  activeVersion: ProposalVersion;
  addedPuzzle: LiveAddedPuzzle | undefined;
  added: ReadonlyMap<string, AddedPuzzle>;
  index: number;
  total: number;
  onSelectVersion: (toolCallId: string | null) => void;
}) {
  const game = GAME_GUIDES[activeVersion.proposal.kind];
  return (
    <DialogHeader className="flex flex-col gap-2 border-b border-border/70 px-4 py-3 pr-10 text-left">
      <div className="flex items-center gap-2.5">
        <img
          src={GAME_APP_ICON_SRC[activeVersion.proposal.kind]}
          alt={game.name}
          className="size-6 shrink-0"
        />
        <div className="min-w-0 flex-1">
          <DialogTitle className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            <span className="truncate">{activeVersion.proposal.draft.title}</span>
            {slot.revising ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2 py-px text-[11px] font-medium text-primary">
                <Spinner className="size-3" />
                Revising…
              </span>
            ) : null}
            {addedPuzzle ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-px text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2Icon className="size-3" />
                Added
              </span>
            ) : null}
          </DialogTitle>
          <p className="text-xs text-muted-foreground">
            {game.name} draft · Saved unlisted until published in the editor
          </p>
        </div>
        {total > 1 ? (
          <span className="shrink-0 rounded-md border border-border/70 bg-muted/50 px-2 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
            {index + 1} / {total}
          </span>
        ) : null}
      </div>

      {slot.versions.length > 1 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-muted-foreground">Versions:</span>
          {slot.versions.map((entry) => {
            const selected = entry.toolCallId === activeVersion.toolCallId;
            const versionAdded = isLiveAddedPuzzle(added.get(entry.toolCallId));
            const isLatest = entry.toolCallId === slot.latest.toolCallId;
            return (
              <button
                key={entry.toolCallId}
                type="button"
                onClick={() => onSelectVersion(isLatest ? null : entry.toolCallId)}
                className={cn(
                  'inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors',
                  selected
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border/80 bg-background text-muted-foreground hover:border-foreground/30 hover:text-foreground'
                )}
              >
                v{entry.version}
                {isLatest ? <span className="opacity-80">· latest</span> : null}
                {versionAdded ? <CheckCircle2Icon className="size-3" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </DialogHeader>
  );
}

function ReviewQueuedNotesBar({
  entries,
  currentIndex,
  onJump,
  onClear
}: {
  entries: QueuedNoteEntry[];
  currentIndex: number;
  onJump: (slotIndex: number) => void;
  onClear: (rootId: string) => void;
}) {
  if (entries.length <= 1) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-t border-border/70 bg-muted/20 px-4 py-2">
      <span className="text-[11px] font-medium text-muted-foreground">
        Queued notes ({entries.length}):
      </span>
      {entries.map((entry) => (
        <span
          key={entry.slot.rootId}
          className={cn(
            'inline-flex max-w-48 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]',
            entry.slotIndex === currentIndex
              ? 'border-primary/50 bg-primary/10 text-primary'
              : 'border-border/70 bg-background text-foreground'
          )}
        >
          <button
            type="button"
            onClick={() => onJump(entry.slotIndex)}
            className="cursor-pointer truncate hover:underline"
            title={entry.note}
          >
            #{entry.slotIndex + 1} {entry.slot.latest.proposal.draft.title}
          </button>
          <button
            type="button"
            aria-label={`Clear note for ${entry.slot.latest.proposal.draft.title}`}
            onClick={() => onClear(entry.slot.rootId)}
            className="rounded-full p-0.5 text-muted-foreground hover:text-foreground"
          >
            <XIcon className="size-2.5" />
          </button>
        </span>
      ))}
    </div>
  );
}

function ReviewDialogFooter({
  total,
  hasPrev,
  hasNext,
  queuedCount,
  busy,
  addedPuzzle,
  canAdd,
  addPending,
  revising,
  onPrev,
  onNext,
  onSendAllRevisions,
  onRequestAdd
}: {
  total: number;
  hasPrev: boolean;
  hasNext: boolean;
  queuedCount: number;
  busy: boolean;
  addedPuzzle: LiveAddedPuzzle | undefined;
  canAdd: boolean;
  addPending: boolean;
  revising: boolean;
  onPrev: () => void;
  onNext: () => void;
  onSendAllRevisions: () => void;
  onRequestAdd: () => void;
}) {
  return (
    <footer className="flex flex-wrap items-center gap-2 border-t border-border/70 bg-muted/30 px-4 py-2.5">
      {total > 1 ? (
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" disabled={!hasPrev} onClick={onPrev}>
            <ChevronLeftIcon />
            Prev
            <kbd className="ml-1 rounded border border-border bg-muted px-1 font-mono text-[10px] text-muted-foreground">
              K
            </kbd>
          </Button>
          <Button size="sm" variant="ghost" disabled={!hasNext} onClick={onNext}>
            Next
            <kbd className="ml-1 rounded border border-border bg-muted px-1 font-mono text-[10px] text-muted-foreground">
              J
            </kbd>
            <ChevronRightIcon />
          </Button>
        </div>
      ) : null}
      <span className="flex-1" />
      {queuedCount > 0 ? (
        <Button size="sm" variant="outline" disabled={busy} onClick={onSendAllRevisions}>
          <SendIcon />
          {queuedCount === 1 ? 'Send revision' : `Send ${queuedCount} revisions`}
        </Button>
      ) : null}
      {addedPuzzle ? (
        <Button
          size="sm"
          variant="outline"
          nativeButton={false}
          render={
            <a
              href={puzzleEditorHref(addedPuzzle.kind, addedPuzzle.puzzle_id)}
              target="_blank"
              rel="noopener"
            />
          }
        >
          Open in editor
          <ExternalLinkIcon />
        </Button>
      ) : (
        <Button size="sm" disabled={!canAdd || addPending || revising} onClick={onRequestAdd}>
          <PlusIcon />
          Add as draft
        </Button>
      )}
    </footer>
  );
}

function ConfirmAddVersionDialog({
  open,
  onOpenChange,
  version,
  slug,
  check,
  pending,
  onConfirm
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  version: ProposalVersion;
  slug: string;
  check: ProposalVersion['check'];
  pending: boolean;
  onConfirm: () => void;
}) {
  const game = GAME_GUIDES[version.proposal.kind];
  const newTags = check.tags.filter((tag) => tag.is_new);
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Add “{version.proposal.draft.title}”?</AlertDialogTitle>
          <AlertDialogDescription>
            Creates an unlisted {game.name} puzzle at{' '}
            <span className="font-mono">
              /{version.proposal.kind}/{slug}
            </span>
            {newTags.length > 0
              ? `, and ${newTags.length} new tag${newTags.length === 1 ? '' : 's'} (${newTags
                  .map((tag) => tag.slug)
                  .join(', ')})`
              : ''}
            {check.collections.length > 0
              ? `, linked to ${check.collections.map((collection) => collection.title).join(', ')}`
              : ''}
            .
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Back</AlertDialogCancel>
          <Button disabled={pending} onClick={onConfirm}>
            {pending ? <Spinner /> : null}
            Add puzzle
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ReviewRevisionNoteBox({
  slot,
  anyAddedVersion,
  note,
  onNoteChange,
  onReviseThis,
  busy
}: {
  slot: ProposalSlot;
  anyAddedVersion: { version: ProposalVersion; added: LiveAddedPuzzle } | undefined;
  note: string;
  onNoteChange: (value: string) => void;
  onReviseThis: () => void;
  busy: boolean;
}) {
  const noteRef = useRef<HTMLTextAreaElement>(null);
  return (
    <section className="flex flex-col gap-2 rounded-xl border border-border/80 bg-muted/25 p-3">
      <div className="flex items-center justify-between gap-2">
        <Label
          htmlFor={`review-note-${slot.rootId}`}
          className="flex items-center gap-1.5 text-xs font-semibold text-foreground"
        >
          <MessageSquarePlusIcon className="size-3.5 text-primary" />
          Revise only this puzzle
        </Label>
        <span className="text-[11px] text-muted-foreground">
          Notes are saved as you step with J / K
        </span>
      </div>
      {anyAddedVersion ? (
        <p className="text-[11px] text-amber-700 dark:text-amber-300">
          Note: v{anyAddedVersion.version.version} is already saved as a draft — revising creates a
          new proposal rather than updating the saved puzzle.
        </p>
      ) : null}
      <div className="relative">
        <Textarea
          ref={noteRef}
          id={`review-note-${slot.rootId}`}
          value={note}
          onChange={(event) => onNoteChange(event.currentTarget.value)}
          placeholder="e.g. Replace यमुना with सरस्वती, shorten the description, or swap clue #3…"
          rows={2}
          disabled={slot.revising}
          className="min-h-14 resize-y bg-background pr-10 text-sm"
        />
        {/* Keyed per puzzle: stepping with J / K drops a take rather than putting it in the next note. */}
        <DictateButton
          key={slot.rootId}
          fieldRef={noteRef}
          value={note}
          onChange={onNoteChange}
          disabled={slot.revising}
          className="absolute right-1.5 bottom-1.5"
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {note.trim().length > 0 ? (
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => onNoteChange('')}
            className="text-muted-foreground"
          >
            <XIcon />
            Clear note
          </Button>
        ) : (
          <span className="text-[11px] text-muted-foreground">
            Targets v{slot.latest.version} without touching the other puzzles.
          </span>
        )}
        <Button
          type="button"
          size="xs"
          variant="secondary"
          disabled={!note.trim() || busy || slot.revising}
          onClick={onReviseThis}
        >
          <SendIcon />
          Revise this now
        </Button>
      </div>
    </section>
  );
}

/**
 * Inner stateful editor/preview for a single proposal version, keyed by `version.toolCallId`
 * so slug input and debounced check state reset cleanly whenever the viewed version changes.
 */
function ReviewVersionBody({
  slot,
  version,
  anyAddedVersion,
  addedPuzzle,
  wasDeleted,
  note,
  onNoteChange,
  onReviseThis,
  onSlugStateChange,
  busy
}: {
  slot: ProposalSlot;
  version: ProposalVersion;
  anyAddedVersion: { version: ProposalVersion; added: LiveAddedPuzzle } | undefined;
  addedPuzzle: LiveAddedPuzzle | undefined;
  wasDeleted: boolean;
  note: string;
  onNoteChange: (value: string) => void;
  onReviseThis: () => void;
  onSlugStateChange: (state: SlugCheckState) => void;
  busy: boolean;
}) {
  const trpc = useTRPC();
  const { chatId } = useAgentChat();
  const [slug, setSlug] = useState(version.check.slug);
  const debouncedSlug = useDebounced(slug.trim(), 350);

  const check_q = useQuery(
    trpc.agents.check_proposal.queryOptions(
      { chat_id: chatId, tool_call_id: version.toolCallId, slug: debouncedSlug },
      { enabled: !addedPuzzle && debouncedSlug.length > 0 }
    )
  );
  const check = check_q.data ?? version.check;
  const checking = !addedPuzzle && (check_q.isFetching || debouncedSlug !== slug.trim());
  const slugMismatch = slug.trim() !== check.slug;
  const canAdd = !addedPuzzle && !checking && !slugMismatch && check.ok;

  useEffect(() => {
    onSlugStateChange({ toolCallId: version.toolCallId, slug: check.slug, check, canAdd });
  }, [version.toolCallId, check, canAdd, onSlugStateChange]);

  const { proposal } = version;
  const isLatest = version.toolCallId === slot.latest.toolCallId;
  const otherAdded =
    anyAddedVersion && anyAddedVersion.version.toolCallId !== version.toolCallId
      ? anyAddedVersion
      : undefined;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
      {slot.revising ? (
        <p
          role="status"
          className="flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2 text-xs text-primary"
        >
          <Spinner className="size-3.5 shrink-0" />
          Revising this puzzle in chat… the new version will appear here automatically when it
          lands.
        </p>
      ) : null}

      {!isLatest ? (
        <p className="rounded-lg border border-border/70 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          Viewing earlier version{' '}
          <span className="font-semibold text-foreground">v{version.version}</span>. Switch to{' '}
          <span className="font-semibold text-foreground">v{slot.latest.version}</span> above for
          the latest revision.
        </p>
      ) : null}

      {otherAdded && !addedPuzzle ? (
        <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">
          Earlier version <span className="font-semibold">v{otherAdded.version.version}</span> was
          already saved as a draft (
          <a
            href={puzzleEditorHref(otherAdded.added.kind, otherAdded.added.puzzle_id)}
            target="_blank"
            rel="noopener"
            className="underline"
          >
            open in editor
          </a>
          ). Adding this version will create a separate puzzle.
        </p>
      ) : null}

      <div className="flex flex-col gap-1">
        <h3 className="text-lg font-bold text-foreground">{proposal.draft.title}</h3>
        {proposal.draft.description ? (
          <p className="text-sm text-muted-foreground">{proposal.draft.description}</p>
        ) : null}
        <ProposalMeta tags={check.tags} collections={check.collections} className="mt-1.5" />
      </div>

      {!addedPuzzle ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`review-slug-${version.toolCallId}`}>Slug</Label>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">/{proposal.kind}/</span>
            <Input
              id={`review-slug-${version.toolCallId}`}
              value={slug}
              onChange={(event) => setSlug(event.currentTarget.value)}
              className="font-mono"
              spellCheck={false}
              autoComplete="off"
            />
            {checking ? <Spinner className="size-4 shrink-0 text-muted-foreground" /> : null}
          </div>
          {wasDeleted ? (
            <p className="text-xs text-muted-foreground">
              An earlier copy of this proposal was deleted — you can add it again.
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Saved at{' '}
          <span className="font-mono text-foreground">
            /{proposal.kind}/{addedPuzzle.slug ?? check.slug}
          </span>
        </p>
      )}

      <IssueList items={check.errors} tone="error" />
      <IssueList items={check.warnings} tone="warning" />

      <div className="rounded-xl border border-border/70 p-3.5">
        <PuzzleDraftPreview proposal={proposal} />
      </div>

      <ReviewRevisionNoteBox
        slot={slot}
        anyAddedVersion={anyAddedVersion}
        note={note}
        onNoteChange={onNoteChange}
        onReviseThis={onReviseThis}
        busy={busy}
      />
    </div>
  );
}

/** Resolve live slot list and active index for either a message-backed or explicit session. */
function resolveReviewSlots(
  session: ReviewSession,
  proposals: ReturnType<typeof useAgentChat>['proposals']
) {
  const rawIds =
    'messageId' in session
      ? (proposals.slotIdsByMessage.get(session.messageId) ?? [session.slotId])
      : session.slotIds;
  const slots = rawIds
    .map((id) => proposals.slotsByRoot.get(id))
    .filter((entry): entry is ProposalSlot => entry !== undefined);
  if (slots.length === 0) return { slots, index: 0 };
  if ('messageId' in session) {
    const found = slots.findIndex((entry) => entry.rootId === session.slotId);
    return { slots, index: found === -1 ? 0 : found };
  }
  return { slots, index: Math.max(0, Math.min(session.index, slots.length - 1)) };
}

function ActiveReviewDialog({
  session,
  slots,
  index,
  slot,
  onSessionChange,
  onClose
}: {
  session: ReviewSession;
  slots: ProposalSlot[];
  index: number;
  slot: ProposalSlot;
  onSessionChange: (next: ReviewSession | null) => void;
  onClose: () => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { chatId, added, busy, reviewNotes, setReviewNote, sendRevisions } = useAgentChat();
  const [pinnedVersionId, setPinnedVersionId] = useState<string | null>(null);
  const [confirmingAdd, setConfirmingAdd] = useState(false);
  const [slugState, setSlugState] = useState<SlugCheckState | null>(null);

  const prevSlotRef = useRef<{ rootId: string; count: number } | null>(null);
  useEffect(() => {
    const prev = prevSlotRef.current;
    if (!prev || prev.rootId !== slot.rootId || slot.versions.length > prev.count) {
      setPinnedVersionId(null);
    }
    prevSlotRef.current = { rootId: slot.rootId, count: slot.versions.length };
  }, [slot.rootId, slot.versions.length]);

  const goTo = (nextIndex: number) => {
    const clamped = Math.max(0, Math.min(nextIndex, slots.length - 1));
    const targetSlot = slots[clamped];
    if (!targetSlot) return;
    setPinnedVersionId(null);
    if ('messageId' in session) {
      onSessionChange({ messageId: session.messageId, slotId: targetSlot.rootId });
    } else {
      onSessionChange({ ...session, index: clamped });
    }
  };

  useReviewStepShortcuts({
    enabled: !confirmingAdd,
    index,
    total: slots.length,
    onStep: goTo
  });

  const add_mut = useMutation(
    trpc.agents.add_puzzle.mutationOptions({
      onSuccess: (result) => {
        void queryClient.invalidateQueries({
          queryKey: trpc.agents.get_chat.queryKey({ id: chatId })
        });
        void queryClient.invalidateQueries({ queryKey: trpc.agents.list_chats.queryKey() });
        setConfirmingAdd(false);
        toast.success(`Added “${result.title}” as a draft`, {
          action: {
            label: 'Open editor',
            onClick: () =>
              window.open(puzzleEditorHref(result.kind, result.puzzle_id), '_blank', 'noopener')
          }
        });
      },
      onError: (error) => {
        setConfirmingAdd(false);
        toast.error(error.message);
      }
    })
  );

  const queuedForSession = useMemo(() => {
    const entries: QueuedNoteEntry[] = [];
    slots.forEach((entry, slotIndex) => {
      const note = reviewNotes.get(entry.rootId)?.trim() ?? '';
      if (note.length > 0) entries.push({ slot: entry, slotIndex, note });
    });
    return entries;
  }, [slots, reviewNotes]);

  const activeVersion =
    (pinnedVersionId
      ? slot.versions.find((entry) => entry.toolCallId === pinnedVersionId)
      : undefined) ?? slot.latest;
  const link = added.get(activeVersion.toolCallId);
  const addedPuzzle = isLiveAddedPuzzle(link) ? link : undefined;
  const slotAdded = inspectSlotAdded(slot, added);
  const activeSlugState = slugState?.toolCallId === activeVersion.toolCallId ? slugState : null;
  const resolvedSlug = activeSlugState?.slug ?? activeVersion.check.slug;
  const resolvedCheck = activeSlugState?.check ?? activeVersion.check;

  const dispatchRevisions = (entries: { slot: ProposalSlot; note: string }[]) => {
    if (entries.length === 0 || busy) return;
    const items = entries.map((entry) => toRevisionItem(entry.slot, entry.note));
    sendRevisions(
      items,
      entries.map((entry) => entry.slot.rootId)
    );
    setPinnedVersionId(null);
    toast.info(
      items.length === 1
        ? `Sent revision request for “${items[0]!.title}”`
        : `Sent ${items.length} revision requests`
    );
  };

  return (
    <>
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="flex max-h-[min(92dvh,56rem)] flex-col gap-0 p-0 sm:max-w-3xl">
          <ReviewDialogHeader
            slot={slot}
            activeVersion={activeVersion}
            addedPuzzle={addedPuzzle}
            added={added}
            index={index}
            total={slots.length}
            onSelectVersion={setPinnedVersionId}
          />
          <ReviewVersionBody
            key={activeVersion.toolCallId}
            slot={slot}
            version={activeVersion}
            anyAddedVersion={slotAdded.anyAdded}
            addedPuzzle={addedPuzzle}
            wasDeleted={link !== undefined && !addedPuzzle}
            note={reviewNotes.get(slot.rootId) ?? ''}
            onNoteChange={(value) => setReviewNote(slot.rootId, value)}
            onReviseThis={() => {
              const note = reviewNotes.get(slot.rootId)?.trim() ?? '';
              if (note) dispatchRevisions([{ slot, note }]);
            }}
            onSlugStateChange={setSlugState}
            busy={busy}
          />
          <ReviewQueuedNotesBar
            entries={queuedForSession}
            currentIndex={index}
            onJump={goTo}
            onClear={(rootId) => setReviewNote(rootId, '')}
          />
          <ReviewDialogFooter
            total={slots.length}
            hasPrev={index > 0}
            hasNext={index < slots.length - 1}
            queuedCount={queuedForSession.length}
            busy={busy}
            addedPuzzle={addedPuzzle}
            canAdd={activeSlugState?.canAdd ?? false}
            addPending={add_mut.isPending}
            revising={slot.revising}
            onPrev={() => goTo(index - 1)}
            onNext={() => goTo(index + 1)}
            onSendAllRevisions={() => dispatchRevisions(queuedForSession)}
            onRequestAdd={() => setConfirmingAdd(true)}
          />
        </DialogContent>
      </Dialog>

      <ConfirmAddVersionDialog
        open={confirmingAdd}
        onOpenChange={setConfirmingAdd}
        version={activeVersion}
        slug={resolvedSlug}
        check={resolvedCheck}
        pending={add_mut.isPending}
        onConfirm={() =>
          add_mut.mutate({
            chat_id: chatId,
            tool_call_id: activeVersion.toolCallId,
            slug: resolvedSlug
          })
        }
      />
    </>
  );
}

/**
 * Multi-puzzle Review Dialog (inspired by Akshara's GestureReviewDialog):
 * - Step through proposals with Prev / Next (`K` / `J`) — live-updated as puzzles finish streaming
 * - Toggle between `v1 / v2 / …` versions of a revised slot
 * - Edit slug and Add as draft (with explicit confirmation)
 * - Leave per-puzzle revision notes and send 1 or all queued revisions in a single turn
 */
export function PuzzleReviewDialog({
  session,
  onSessionChange,
  onClose
}: {
  session: ReviewSession | null;
  onSessionChange: (next: ReviewSession | null) => void;
  onClose: () => void;
}) {
  const { proposals } = useAgentChat();
  const resolved = useMemo(
    () => (session ? resolveReviewSlots(session, proposals) : null),
    [session, proposals]
  );
  const slot = resolved?.slots[resolved.index] ?? null;
  if (!session || !resolved || !slot) return null;

  return (
    <ActiveReviewDialog
      session={session}
      slots={resolved.slots}
      index={resolved.index}
      slot={slot}
      onSessionChange={onSessionChange}
      onClose={onClose}
    />
  );
}
