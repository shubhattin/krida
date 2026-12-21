import { splitDevanagariAksharas } from '~/util/puzzle/devanagari_syllables';

/**
 * Padāvalī cell planning on top of the plain akṣara split.
 *
 * A word-final halant consonant (`म्` in `नम्`) normally takes its own cell.
 * When the grid is short of cells, it may join the akṣara before it
 * (`न|म्` → `नम्`), but only while the joined cell stays simple, and only for
 * as many words as are needed to fit.
 */

/** A joined cell keeps at most this many consonants, so `नम्` joins but `क्तम्` does not. */
const MAX_JOINED_CELL_CONSONANTS = 2;
const CONSONANT = /[\u0915-\u0939\u0958-\u095f\u0978-\u097f]/gu;
const FINAL_SIGN = /[\u0900-\u0903]/u;
const JOINERS = /[\u200c\u200d]/gu;
const VIRAMA = '\u094d';

function endsWithVirama(syllable: string): boolean {
  return syllable.replace(JOINERS, '').endsWith(VIRAMA);
}

/**
 * Joins a word-final halant consonant into the akṣara before it.
 * Returns `null` when the word has no such ending or the joined cell would be too heavy.
 */
export function joinFinalHalant(syllables: readonly string[]): string[] | null {
  if (syllables.length < 2) return null;
  const last = syllables.at(-1)!;
  if (!endsWithVirama(last)) return null;
  if ((last.match(CONSONANT) ?? []).length !== 1) return null;
  const previous = syllables.at(-2)!;
  if (FINAL_SIGN.test(previous)) return null;
  const joined = previous + last;
  if ((joined.match(CONSONANT) ?? []).length > MAX_JOINED_CELL_CONSONANTS) return null;
  return [...syllables.slice(0, -2), joined];
}

export type PadavaliWordCells = {
  word: string;
  /** Cells this word takes in the plan. */
  syllables: string[];
  /** Split with the final halant consonant in its own cell. */
  separate: string[];
  /** Split with the final halant consonant joined, when allowed. */
  joinable: string[] | null;
  joined: boolean;
  /** Word ends in a halant consonant after another akṣara, but joining would be too heavy. */
  unjoinableFinalHalant: boolean;
};

export type PadavaliCellPlan = {
  words: PadavaliWordCells[];
  capacity: number;
  /** Cells needed with every final halant consonant in its own cell. */
  separateTotal: number;
  /** Cells needed after the planned joins. */
  total: number;
  joinedCount: number;
  joinableCount: number;
  unjoinableFinalHalantCount: number;
};

/**
 * Plans how many cells each word takes on a grid of `capacity` cells.
 *
 * Words keep separate cells while they fit. When they do not, final halant
 * consonants join (longest words first) until the words fit or no join is left.
 * Pass `maxJoins: Infinity` to join every joinable word.
 */
export function planPadavaliCells(
  words: readonly string[],
  capacity: number,
  { maxJoins }: { maxJoins?: number } = {}
): PadavaliCellPlan {
  const cells = words.map((word) => {
    const separate = splitDevanagariAksharas(word);
    const joinable = joinFinalHalant(separate);
    const unjoinableFinalHalant =
      joinable === null && separate.length >= 2 && endsWithVirama(separate.at(-1)!);
    return { word, separate, joinable, unjoinableFinalHalant };
  });
  const separateTotal = cells.reduce((total, entry) => total + entry.separate.length, 0);
  const joinableIndices = cells
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => entry.joinable !== null)
    .toSorted(
      (left, right) =>
        right.entry.separate.length - left.entry.separate.length || left.index - right.index
    )
    .map(({ index }) => index);
  const joinCount = Math.min(
    joinableIndices.length,
    maxJoins ?? Math.max(0, separateTotal - capacity)
  );
  const joinedIndices = new Set(joinableIndices.slice(0, joinCount));

  const planned = cells.map((entry, index): PadavaliWordCells => ({
    ...entry,
    syllables: joinedIndices.has(index) ? entry.joinable! : entry.separate,
    joined: joinedIndices.has(index)
  }));

  return {
    words: planned,
    capacity,
    separateTotal,
    total: separateTotal - joinedIndices.size,
    joinedCount: joinedIndices.size,
    joinableCount: joinableIndices.length,
    unjoinableFinalHalantCount: cells.filter((entry) => entry.unjoinableFinalHalant).length
  };
}
