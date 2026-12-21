'use client';

import { useEffect, useMemo, type ReactNode } from 'react';
import { IoMdAdd, IoMdClose } from 'react-icons/io';
import {
  clearTypingContextOnKeyDown,
  createTypingContext,
  handleTypingBeforeInputEvent
} from 'lipilekhika/typing';
import { AlertTriangle, Info } from 'lucide-react';
import { Badge } from '~/components/ui/badge';
import { Button } from '~/components/ui/button';
import { Checkbox } from '~/components/ui/checkbox';
import { Input } from '~/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '~/components/ui/popover';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '~/components/ui/tabs';
import { useHistoryTextField } from '~/hooks/useEditorHistory';
import { cn } from '~/lib/utils';
import type { PadavaliWordCandidate } from '~/util/puzzle/word_list';
import { isWordAdded } from '~/util/puzzle/word_list';
import { countDevanagariAksharas } from '~/util/puzzle/devanagari_syllables';
import {
  planPadavaliCells,
  type PadavaliCellPlan,
  type PadavaliWordCells
} from '~/util/puzzle/padavali_syllables';
import {
  getWordColorPair,
  wordColorCssVars,
  wordColorSwatchClassName
} from '~/util/puzzle/word_colors';

const BASE_SCRIPT = 'Devanagari';

type IndexedWordCandidate = {
  entry: PadavaliWordCandidate;
  originalIndex: number;
};

type WordCandidateRowProps = {
  candidate: IndexedWordCandidate;
  plannedCells?: PadavaliWordCells;
  typingContext: ReturnType<typeof createTypingContext>;
  lipiLekhikaActive: boolean;
  showSelection: boolean;
  showRemove: boolean;
  showSyllableCount: boolean;
  onRemove: (index: number) => void;
  onUpdateWord: (index: number, value: string) => void;
  onToggleAdded: (index: number, added: boolean) => void;
};

function WordCandidateRow({
  candidate: { entry, originalIndex },
  plannedCells,
  typingContext,
  lipiLekhikaActive,
  showSelection,
  showRemove,
  showSyllableCount,
  onRemove,
  onUpdateWord,
  onToggleAdded
}: WordCandidateRowProps) {
  const historyField = useHistoryTextField();
  const syllableCount = plannedCells
    ? plannedCells.syllables.length
    : countDevanagariAksharas(entry.word);
  const isJoined = plannedCells?.joined ?? false;
  const isAdded = isWordAdded(entry);

  const colorPair = getWordColorPair(originalIndex);

  return (
    <div className={cn('flex min-w-0 items-center gap-2', !isAdded && 'opacity-60')}>
      {showSelection ? (
        <Checkbox
          checked={isAdded}
          onCheckedChange={(checked) => onToggleAdded(originalIndex, checked === true)}
          aria-label={isAdded ? 'Exclude word from puzzle' : 'Include word in puzzle'}
        />
      ) : null}
      {/* Always-reserved swatch — avoids layout shift when colors apply */}
      <span
        aria-hidden
        className={cn('size-2.5 shrink-0 rounded-full', wordColorSwatchClassName)}
        style={wordColorCssVars(colorPair)}
        title={`Word color ${colorPair.id}`}
      />
      <Input
        type="text"
        className="min-w-0 flex-1 text-base"
        value={entry.word}
        onChange={(event) => onUpdateWord(originalIndex, event.currentTarget.value)}
        onBeforeInput={(event) =>
          handleTypingBeforeInputEvent(
            typingContext,
            event,
            (newValue) => onUpdateWord(originalIndex, newValue),
            lipiLekhikaActive
          )
        }
        onFocus={historyField.onFocus}
        onBlur={() => {
          typingContext.clearContext();
          historyField.onBlur();
        }}
        onKeyDown={(event) => clearTypingContextOnKeyDown(event, typingContext)}
        aria-label={`Word ${originalIndex + 1}`}
      />
      {showSyllableCount ? (
        <Badge
          variant="outline"
          className={cn(
            'shrink-0 tabular-nums',
            isJoined &&
              'border-amber-400/70 bg-amber-500/10 text-amber-800 dark:border-amber-500/50 dark:text-amber-200'
          )}
          title={
            isJoined && plannedCells
              ? `${syllableCount} cells (${plannedCells.separate.length} separate; final halant joined into ${plannedCells.syllables.at(-1)})`
              : undefined
          }
        >
          {syllableCount}
        </Badge>
      ) : null}
      {showRemove ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={() => onRemove(originalIndex)}
          aria-label={`Remove word ${originalIndex + 1}`}
        >
          <IoMdClose data-icon="inline-start" />
        </Button>
      ) : null}
    </div>
  );
}

type WordCandidateListProps = Omit<WordCandidateRowProps, 'candidate' | 'plannedCells'> & {
  candidates: readonly IndexedWordCandidate[];
  plannedByIndex: ReadonlyMap<number, PadavaliWordCells>;
  layout: 'grid' | 'list';
};

function WordCandidateList({
  candidates,
  plannedByIndex,
  layout,
  typingContext,
  lipiLekhikaActive,
  showSelection,
  showRemove,
  showSyllableCount,
  onRemove,
  onUpdateWord,
  onToggleAdded
}: WordCandidateListProps) {
  return (
    <div
      className={cn(
        'max-h-80 overflow-y-auto overscroll-contain pr-1',
        layout === 'grid'
          ? 'grid max-w-7xl grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6'
          : 'grid max-w-7xl grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3'
      )}
    >
      {candidates.map((candidate) => (
        <WordCandidateRow
          key={candidate.originalIndex}
          candidate={candidate}
          plannedCells={plannedByIndex.get(candidate.originalIndex)}
          typingContext={typingContext}
          lipiLekhikaActive={lipiLekhikaActive}
          showSelection={showSelection}
          showRemove={showRemove}
          showSyllableCount={showSyllableCount}
          onRemove={onRemove}
          onUpdateWord={onUpdateWord}
          onToggleAdded={onToggleAdded}
        />
      ))}
    </div>
  );
}

type SyllableSummaryProps = {
  plan: PadavaliCellPlan;
  gridDimensions: [number, number];
};

function SyllableSummary({ plan, gridDimensions }: SyllableSummaryProps) {
  const [rows, columns] = gridDimensions;
  const remaining = plan.capacity - plan.total;
  const isOver = remaining < 0;
  const hasJoined = plan.joinedCount > 0;
  const needsAttention = isOver || hasJoined;
  const joinedWords = plan.words.filter((entry) => entry.joined);

  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-2 text-sm',
        needsAttention ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground'
      )}
    >
      <Badge
        variant={needsAttention ? 'outline' : 'secondary'}
        className={cn(
          'gap-1.5 tabular-nums',
          needsAttention &&
            'border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-600 dark:bg-amber-950 dark:text-amber-200'
        )}
      >
        {needsAttention ? <AlertTriangle className="size-3.5 shrink-0" /> : null}
        Added syllables: {plan.total} / {plan.capacity}
      </Badge>
      <span className={cn('tabular-nums', needsAttention && 'font-medium')}>
        {isOver
          ? `${Math.abs(remaining)} over capacity${hasJoined ? ` (${plan.joinedCount} joined)` : ''}`
          : hasJoined
            ? `Fits with ${plan.joinedCount} joined ${plan.joinedCount === 1 ? 'ending' : 'endings'}`
            : `${remaining} remaining`}
      </span>
      {needsAttention ? (
        <Popover>
          <PopoverTrigger
            className="inline-flex size-5 items-center justify-center rounded-full text-amber-700 transition-colors hover:bg-amber-500/15 dark:text-amber-300"
            aria-label="About syllable capacity and joined endings"
          >
            <Info className="size-3.5" />
          </PopoverTrigger>
          <PopoverContent className="max-w-xs gap-2 text-xs leading-snug" align="start">
            {hasJoined ? (
              <p>
                Words take <span className="font-medium">{plan.separateTotal}</span> separate cells
                on this {rows}×{columns} grid ({plan.capacity} cells). Simple final halants (like{' '}
                <span className="font-medium">न|म् → नम्</span>) are joined for {plan.joinedCount}{' '}
                {plan.joinedCount === 1 ? 'word' : 'words'} when cells run short, and stay separate
                when space is available.
              </p>
            ) : (
              <p>
                Added words need <span className="font-medium">{plan.total}</span> cells on this{' '}
                {rows}×{columns} grid ({plan.capacity} cells).
              </p>
            )}
            {plan.unjoinableFinalHalantCount > 0 ? (
              <p className="text-muted-foreground">
                {plan.unjoinableFinalHalantCount}{' '}
                {plan.unjoinableFinalHalantCount === 1 ? 'word has' : 'words have'} a final halant
                after a conjunct, kept separate to avoid crowded cells.
              </p>
            ) : null}
            {joinedWords.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {joinedWords.map((entry, idx) => (
                  <Badge
                    key={`${entry.word}-${idx}`}
                    variant="outline"
                    className="border-amber-500/40 bg-amber-500/10 text-[11px] font-normal text-amber-800 dark:text-amber-200"
                  >
                    {entry.word} ({entry.syllables.at(-1)})
                  </Badge>
                ))}
              </div>
            ) : null}
            <p className="text-muted-foreground">
              {isOver
                ? 'Manual adjustment needed: shorten or remove a word, combine cells manually, or enlarge the grid.'
                : 'Tight fits may still need manual cell edits, fewer words, or a larger grid.'}
            </p>
          </PopoverContent>
        </Popover>
      ) : null}
    </div>
  );
}

export type PadavaliWordListEditorProps = {
  wordList: readonly PadavaliWordCandidate[];
  gridDimensions: [number, number];
  lipiLekhikaActive: boolean;
  onAddWord: () => void;
  onRemoveWord: (index: number) => void;
  onUpdateWord: (index: number, value: string) => void;
  onToggleAdded: (index: number, added: boolean) => void;
  addedWordsActions?: ReactNode;
};

export function PadavaliWordListEditor({
  wordList,
  gridDimensions,
  lipiLekhikaActive,
  onAddWord,
  onRemoveWord,
  onUpdateWord,
  onToggleAdded,
  addedWordsActions
}: PadavaliWordListEditorProps) {
  const typingContext = useMemo(() => createTypingContext(BASE_SCRIPT), []);
  const fullCandidates = wordList.map((entry, originalIndex) => ({ entry, originalIndex }));
  const addedCandidates = fullCandidates.filter(({ entry }) => isWordAdded(entry));
  const capacity = gridDimensions[0] * gridDimensions[1];
  const { cellPlan, plannedByIndex } = useMemo(() => {
    const activeEntries = wordList
      .map((entry, originalIndex) => ({ entry, originalIndex }))
      .filter(({ entry }) => isWordAdded(entry) && entry.word.trim().length > 0);
    const plan = planPadavaliCells(
      activeEntries.map(({ entry }) => entry.word),
      capacity
    );
    const byIndex = new Map<number, PadavaliWordCells>();
    activeEntries.forEach(({ originalIndex }, planIndex) => {
      const planned = plan.words[planIndex];
      if (planned) byIndex.set(originalIndex, planned);
    });
    return { cellPlan: plan, plannedByIndex: byIndex };
  }, [wordList, capacity]);

  useEffect(() => {
    void typingContext.ready;
  }, [typingContext]);

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Word List</h2>
      <Tabs defaultValue="added" className="gap-3">
        <TabsList className="w-full">
          <TabsTrigger value="added" className="flex-1">
            Added Words
          </TabsTrigger>
          <TabsTrigger value="edit" className="flex-1">
            Edit List
          </TabsTrigger>
        </TabsList>
        <TabsContent value="added">
          <div className="flex flex-col gap-3">
            <SyllableSummary plan={cellPlan} gridDimensions={gridDimensions} />
            <WordCandidateList
              candidates={addedCandidates}
              plannedByIndex={plannedByIndex}
              layout="grid"
              typingContext={typingContext}
              lipiLekhikaActive={lipiLekhikaActive}
              showSelection={false}
              showRemove={false}
              showSyllableCount
              onRemove={onRemoveWord}
              onUpdateWord={onUpdateWord}
              onToggleAdded={onToggleAdded}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-fit"
                onClick={onAddWord}
              >
                <IoMdAdd data-icon="inline-start" />
                Add Word Slot
              </Button>
              {addedWordsActions}
            </div>
          </div>
        </TabsContent>
        <TabsContent value="edit">
          <div className="flex flex-col gap-3">
            <SyllableSummary plan={cellPlan} gridDimensions={gridDimensions} />
            <WordCandidateList
              candidates={fullCandidates}
              plannedByIndex={plannedByIndex}
              layout="list"
              typingContext={typingContext}
              lipiLekhikaActive={lipiLekhikaActive}
              showSelection
              showRemove
              showSyllableCount
              onRemove={onRemoveWord}
              onUpdateWord={onUpdateWord}
              onToggleAdded={onToggleAdded}
            />
            <Button type="button" variant="outline" size="sm" className="w-fit" onClick={onAddWord}>
              <IoMdAdd data-icon="inline-start" />
              Add Word Slot
            </Button>
          </div>
        </TabsContent>
      </Tabs>
    </section>
  );
}
