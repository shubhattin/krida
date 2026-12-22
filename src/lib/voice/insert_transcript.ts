/** A text field's caret / selection, as `selectionStart` and `selectionEnd` give it. */
export type TextSelection = { start: number; end: number };

/** A field's text after a take was put in, and where the caret goes. */
export type InsertedTranscript = { text: string; caret: number };

/** Punctuation that sits right after a word, so no space is put before it. */
const CLOSING_PUNCTUATION = /^[\s.,!?;:)\]}…'"”’]/;

/**
 * Put a dictated take into `text` at the caret, replacing any selected text, with a space on
 * either side where it would otherwise run into a neighbouring word. Nothing already typed is
 * lost. With no selection known the take goes at the end. Returns the new text and the caret
 * just after the inserted words.
 */
export function insertTranscript(
  text: string,
  spoken: string,
  selection?: TextSelection | null
): InsertedTranscript {
  const words = spoken.trim();
  const start = Math.min(Math.max(selection?.start ?? text.length, 0), text.length);
  const end = Math.min(Math.max(selection?.end ?? start, start), text.length);
  if (!words) return { text, caret: end };
  const before = text.slice(0, start);
  const after = text.slice(end);
  const lead = before && !/\s$/.test(before) ? ' ' : '';
  const trail = after && !CLOSING_PUNCTUATION.test(after) ? ' ' : '';
  const inserted = `${lead}${words}${trail}`;
  return {
    text: `${before}${inserted}${after}`,
    caret: before.length + lead.length + words.length
  };
}
