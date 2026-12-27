import { z } from 'zod';

/** Puzzle data the browser also validates, kept apart from the Drizzle table schemas. */
export const PadajalaPuzzleWordSchema = z
  .object({
    /** Only word is filled in manually, location and direction are calculated auto */
    word: z.string(),
    /** Actutal sanskrit word in devanagari */
    word_dev: z.string().trim(),
    /** approved to be displayed in word list to the user */
    added: z.boolean().default(true),
    /** starting index in the nxn grid array */
    location: z.tuple([z.number().int().min(0), z.number().int().min(0)]),
    direction: z.enum(['horizontal', 'vertical']),
    /** Clue shown to the player — required when the word is enabled */
    description: z.string().trim()
  })
  .superRefine((entry, ctx) => {
    if (entry.added && entry.word.trim().length > 0 && entry.description.length === 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'Clue is required',
        path: ['description']
      });
    }
    if (entry.added && entry.word.trim().length > 0 && entry.word_dev.trim().length === 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'Devanagari word is required',
        path: ['word_dev']
      });
    }
  });

export const CrossordPuzzleGridCellSchema = z.object({
  /** Blank text = blocked box; any letter = playable cell */
  text: z.string().max(1).min(0).default(''),
  /** When true, the letter is shown to the player as a prefilled hint */
  is_visible: z.boolean().default(false)
});

export type PadajalaPuzzleWord = z.infer<typeof PadajalaPuzzleWordSchema>;
export type CrossordPuzzleGridCell = z.infer<typeof CrossordPuzzleGridCellSchema>;
