/** A text field's caret / selection, as `selectionStart` and `selectionEnd` give it. */
export type TextSelection = { start: number; end: number };

/** A field's text after a take was put in, and where the caret goes. */
export type InsertedTranscript = { text: string; caret: number };

/** A field dictation can go into. */
export type DictationField = HTMLTextAreaElement | HTMLInputElement;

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

/** The field's caret / selection right now (null when it has none, e.g. an `<input type=email>`). */
export function readSelection(
  field: Pick<DictationField, 'selectionStart' | 'selectionEnd'> | null | undefined
): TextSelection | null {
  if (field?.selectionStart == null) return null;
  return { start: field.selectionStart, end: field.selectionEnd ?? field.selectionStart };
}

/** Once the new text has rendered, focus the field with the caret at `caret`. */
export function focusFieldAt(getField: () => DictationField | null | undefined, caret: number) {
  requestAnimationFrame(() => {
    const field = getField();
    if (!field) return;
    field.focus();
    try {
      field.setSelectionRange(caret, caret);
    } catch {
      // Input types without a caret (email, number) refuse a selection.
    }
  });
}
