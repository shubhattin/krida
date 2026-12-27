import type { GrammarState, HighlighterCore } from 'shiki/core';
import type { CodeHighlighterPlugin, HighlightOptions } from 'streamdown';
import { getLanguage, HIGHLIGHTED_LANGUAGES, loadShiki } from '~/lib/highlighter';

/**
 * Streamdown code plugin on top of the app's own Shiki setup. The official `@streamdown/code` bundles
 * every Shiki grammar and theme (~10 MB on the server); this one loads just the languages listed in
 * `highlighter.tsx`, on first use. Other languages show as plain text.
 */

const THEMES = { light: 'github-light', dark: 'github-dark' } as const;

export type HighlightResult = NonNullable<ReturnType<CodeHighlighterPlugin['highlight']>>;
type Rows = HighlightResult['tokens'];
/** The complete lines of a block that is still streaming, and the grammar state after them. */
type StreamedLines = { text: string; rows: Rows; state?: GrammarState };

type Tokenized = { result: HighlightResult; lines: StreamedLines };

const NO_LINES: StreamedLines = { text: '', rows: [] };

const shiftOffsets = (rows: Rows, by: number): Rows =>
  by === 0
    ? rows
    : rows.map((row) => row.map((token) => ({ ...token, offset: token.offset! + by })));

/** Tokenizes `code`, reusing the lines already tokenized while it streamed. */
export function tokenizeStreamed(
  shiki: HighlighterCore,
  lang: string,
  code: string,
  previous: StreamedLines = NO_LINES
): Tokenized {
  let lines = code.startsWith(previous.text) ? previous : NO_LINES;
  const tail_start = code.lastIndexOf('\n') + 1;

  if (tail_start > lines.text.length) {
    const added = shiki.codeToTokens(code.slice(lines.text.length, tail_start), {
      lang,
      themes: THEMES,
      grammarState: lines.state
    });
    // The text ends with a newline, so the last row is an empty one that belongs to the tail.
    const rows = shiftOffsets(added.tokens.slice(0, -1), lines.text.length);
    lines = {
      text: code.slice(0, tail_start),
      rows: [...lines.rows, ...rows],
      state: added.grammarState
    };
  }

  const tail = shiki.codeToTokens(code.slice(tail_start), {
    lang,
    themes: THEMES,
    grammarState: lines.state
  });
  return {
    result: { ...tail, tokens: [...lines.rows, ...shiftOffsets(tail.tokens, tail_start)] },
    lines
  };
}

const MAX_CACHED_BLOCKS = 200;
/** Finished blocks, so one that mounts again is highlighted on its first render. */
const finished = new Map<string, HighlightResult>();
/** Last streamed block per language. */
const streaming = new Map<string, StreamedLines>();

function remember(key: string, result: HighlightResult) {
  finished.set(key, result);
  if (finished.size <= MAX_CACHED_BLOCKS) return;
  const [oldest] = finished.keys();
  if (oldest !== undefined) finished.delete(oldest);
}

function highlight(
  { code, language, isIncomplete = false }: HighlightOptions,
  callback?: (result: HighlightResult) => void
): HighlightResult | null {
  const lang = getLanguage(language.trim());
  // Streamdown keeps showing the plain code.
  if (!lang || lang === 'ansi') return null;

  const key = `${lang}\n${code}`;
  const cached = finished.get(key);
  if (cached) return cached;

  loadShiki(lang)
    .then((shiki) => {
      const { result, lines } = tokenizeStreamed(shiki, lang, code, streaming.get(lang));
      if (isIncomplete) {
        streaming.set(lang, lines);
      } else {
        streaming.delete(lang);
        remember(key, result);
      }
      callback?.(result);
    })
    .catch((error) => console.error('Failed to highlight code', error));
  return null;
}

export const code_plugin: CodeHighlighterPlugin = {
  name: 'shiki',
  type: 'code-highlighter',
  supportsLanguage: (language) => getLanguage(language) !== null,
  // SAFETY: every listed name and alias is a Shiki bundled language
  getSupportedLanguages: () =>
    HIGHLIGHTED_LANGUAGES as ReturnType<CodeHighlighterPlugin['getSupportedLanguages']>,
  getThemes: () => [THEMES.light, THEMES.dark],
  highlight
};
