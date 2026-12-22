import type { DataUIPart, FilePart, TextPart } from 'ai';
import { z } from 'zod';
import { game_kind_schema } from '~/util/catalog/tags';
import { image_attachment_schema, imageAttachmentToModelPart } from '~/agents/image_attachments';
import { revision_request_schema, revisionRequestToModelText } from '~/agents/revision_requests';
import { text_attachment_schema, textAttachmentToModelText } from '~/agents/text_attachments';
import type {
  AgentDataTypes,
  AgentUIMessage,
  CollectionRefData,
  MentionRefData,
  PuzzleRefData
} from '~/agents/ui_message';

/** Puzzles one message may mention with `@`; each adds its full content to the prompt. */
export const MAX_PUZZLE_REFS = 8;

/** Collections one message may mention; each adds its metadata + member roster. */
export const MAX_COLLECTION_REFS = 4;

export const puzzle_ref_schema = z.object({
  id: z.number().int().positive(),
  kind: game_kind_schema,
  slug: z.string().max(200),
  title: z.string().max(500),
  context: z.string().optional()
});

export const collection_ref_schema = z.object({
  id: z.number().int().positive(),
  uid: z.string().max(32),
  slug: z.string().max(200),
  title: z.string().max(500),
  context: z.string().optional()
});

/** `dataSchemas` for `validateUIMessages`. */
export const AGENT_DATA_SCHEMAS = {
  puzzle_ref: puzzle_ref_schema,
  collection_ref: collection_ref_schema,
  text_attachment: text_attachment_schema,
  image_attachment: image_attachment_schema,
  revision_request: revision_request_schema
};

/** How a mention reads inside the message text. */
export const mentionToken = (ref: MentionRefData): string =>
  'kind' in ref ? `@${ref.slug}` : `@collection/${ref.slug}`;

export const refKey = (ref: MentionRefData): string =>
  'kind' in ref ? `${ref.kind}:${ref.id}` : `collection:${ref.id}`;

/** Back-compat alias for the puzzle-only key. */
export const puzzleRefKey = (ref: Pick<PuzzleRefData, 'kind' | 'id'>) => `${ref.kind}:${ref.id}`;

export const collectionRefKey = (ref: Pick<CollectionRefData, 'id'>) => `collection:${ref.id}`;

export function messagePuzzleRefs(message: AgentUIMessage): PuzzleRefData[] {
  return message.parts.flatMap((part) => (part.type === 'data-puzzle_ref' ? [part.data] : []));
}

export function messageCollectionRefs(message: AgentUIMessage): CollectionRefData[] {
  return message.parts.flatMap((part) => (part.type === 'data-collection_ref' ? [part.data] : []));
}

export function messageMentionRefs(message: AgentUIMessage): MentionRefData[] {
  return [...messagePuzzleRefs(message), ...messageCollectionRefs(message)];
}

/** `convertDataPart` for `convertToModelMessages`: mentions, text files and revision requests become prompt text. */
export function mentionRefToModelText(part: DataUIPart<AgentDataTypes>): TextPart | undefined {
  if (
    (part.type === 'data-puzzle_ref' || part.type === 'data-collection_ref') &&
    part.data.context
  ) {
    return { type: 'text', text: part.data.context };
  }
  if (part.type === 'data-text_attachment') {
    return { type: 'text', text: textAttachmentToModelText(part.data) };
  }
  if (part.type === 'data-revision_request') {
    return { type: 'text', text: revisionRequestToModelText(part.data) };
  }
  return undefined;
}

/**
 * `convertDataPart` with image support. `convertDataPart` is sync, so the image bytes are
 * fetched beforehand (`imageBytes`, by S3 key); an image whose bytes are missing becomes a
 * short note instead.
 */
export function createAgentDataPartConverter(imageBytes: ReadonlyMap<string, Uint8Array>) {
  return (part: DataUIPart<AgentDataTypes>): TextPart | FilePart | undefined => {
    if (part.type === 'data-image_attachment') {
      return imageAttachmentToModelPart(part.data, imageBytes.get(part.data.key));
    }
    return mentionRefToModelText(part);
  };
}

/** Back-compat alias: puzzle mentions render the same way through the unified converter. */
export const puzzleRefToModelText = mentionRefToModelText;
