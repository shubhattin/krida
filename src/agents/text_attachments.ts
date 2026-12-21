import { z } from 'zod';
import type { AgentUIMessage, TextAttachmentData } from '~/agents/ui_message';

/** Maximum text files attached to a single message. */
export const MAX_TEXT_ATTACHMENTS = 5;

/** Per-file character cap (~150 KB ASCII, ~35–40k tokens). */
export const MAX_TEXT_ATTACHMENT_CHARS = 150_000;

/** Combined character cap across all attachments in a single message. */
export const MAX_TOTAL_ATTACHMENT_CHARS = 300_000;

/** Combined character cap across all attachments in an entire chat (keeps context healthy). */
export const MAX_CHAT_ATTACHMENT_CHARS = 600_000;

/** Pasting text longer than this automatically turns it into a text attachment chip. */
export const LARGE_PASTE_THRESHOLD = 3_000;

export const ALLOWED_TEXT_EXTENSIONS = [
  '.txt',
  '.csv',
  '.tsv',
  '.md',
  '.markdown',
  '.json',
  '.jsonl',
  '.xml',
  '.yaml',
  '.yml',
  '.html',
  '.htm',
  '.css',
  '.sql',
  '.log',
  '.ini',
  '.toml',
  '.tex',
  '.srt',
  '.vtt'
] as const;

const ALLOWED_EXTENSION_SET = new Set<string>(ALLOWED_TEXT_EXTENSIONS);

const EXTENSION_MEDIA_TYPES = new Map<string, string>([
  ['.txt', 'text/plain'],
  ['.csv', 'text/csv'],
  ['.tsv', 'text/tab-separated-values'],
  ['.md', 'text/markdown'],
  ['.markdown', 'text/markdown'],
  ['.json', 'application/json'],
  ['.jsonl', 'application/jsonl'],
  ['.xml', 'application/xml'],
  ['.yaml', 'text/yaml'],
  ['.yml', 'text/yaml'],
  ['.html', 'text/html'],
  ['.htm', 'text/html'],
  ['.css', 'text/css'],
  ['.sql', 'application/sql'],
  ['.log', 'text/plain'],
  ['.ini', 'text/plain'],
  ['.toml', 'application/toml'],
  ['.tex', 'text/plain'],
  ['.srt', 'text/plain'],
  ['.vtt', 'text/vtt']
]);

const ALLOWED_APPLICATION_MIMES = new Set([
  'application/json',
  'application/ld+json',
  'application/xml',
  'application/xhtml+xml',
  'application/csv',
  'application/x-csv',
  'application/sql',
  'application/x-yaml',
  'application/yaml',
  'application/toml',
  'application/x-ndjson',
  'application/jsonl'
]);

/** `accept` attribute for the file picker. */
export const TEXT_FILE_ACCEPT = [
  ...ALLOWED_TEXT_EXTENSIONS,
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/json'
].join(',');

export const text_attachment_schema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(200),
  media_type: z.string().min(1).max(120),
  content: z.string().max(MAX_TEXT_ATTACHMENT_CHARS),
  size: z
    .number()
    .int()
    .min(0)
    .max(MAX_TEXT_ATTACHMENT_CHARS * 4),
  source: z.enum(['file', 'paste']).optional()
});

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot).toLowerCase();
}

export function isAllowedTextFile(file: { name: string; type: string }): boolean {
  const ext = fileExtension(file.name);
  if (ext && ALLOWED_EXTENSION_SET.has(ext)) return true;
  const mime = file.type.split(';')[0]?.trim().toLowerCase() ?? '';
  if (mime.startsWith('text/')) return true;
  if (ALLOWED_APPLICATION_MIMES.has(mime)) return true;
  return false;
}

/** Reject binary payloads across the full string (NUL bytes or excessive control characters). */
export function looksBinaryText(content: string): boolean {
  if (content.length === 0) return false;
  let controlCount = 0;
  for (let index = 0; index < content.length; index += 1) {
    const code = content.charCodeAt(index);
    if (code === 0) return true;
    const isControl = (code >= 1 && code <= 8) || (code >= 14 && code <= 31) || code === 127;
    if (isControl) controlCount += 1;
  }
  return controlCount / content.length > 0.02;
}

/** Prefer known extensions over browser MIME guesses (Windows labels `.csv` as `vnd.ms-excel`). */
export function inferTextMediaType(name: string, rawType?: string): string {
  const byExt = EXTENSION_MEDIA_TYPES.get(fileExtension(name));
  if (byExt) return byExt;
  const cleaned = rawType?.split(';')[0]?.trim().toLowerCase();
  if (cleaned && (cleaned.startsWith('text/') || ALLOWED_APPLICATION_MIMES.has(cleaned))) {
    return cleaned;
  }
  return 'text/plain';
}

export function formatAttachmentSize(chars: number): string {
  if (chars < 1_000) return `${chars} chars`;
  if (chars < 10_000) return `${(chars / 1_000).toFixed(1)}k chars`;
  return `${Math.round(chars / 1_000)}k chars`;
}

export function countLines(content: string): number {
  if (content.length === 0) return 0;
  return content.split(/\r?\n/).length;
}

export function messageTextAttachments(message: AgentUIMessage): TextAttachmentData[] {
  return message.parts.flatMap((part) => (part.type === 'data-text_attachment' ? [part.data] : []));
}

/** Total attachment characters across a list of messages. */
export function totalChatAttachmentChars(messages: readonly AgentUIMessage[]): number {
  let total = 0;
  for (const message of messages) {
    for (const file of messageTextAttachments(message)) {
      total += file.content.length;
    }
  }
  return total;
}

/** Validate attachment types, count, binary content and size limits (client & server). */
export function validateMessageAttachments(
  attachments: readonly TextAttachmentData[],
  priorChatChars = 0
): string | null {
  if (attachments.length > MAX_TEXT_ATTACHMENTS) {
    return `Attach at most ${MAX_TEXT_ATTACHMENTS} text files per message.`;
  }
  let totalChars = 0;
  for (const file of attachments) {
    if (!isAllowedTextFile({ name: file.name, type: file.media_type })) {
      return `“${file.name}” is not a supported text file (.txt, .csv, .md, .json, …).`;
    }
    if (file.content.length === 0) {
      return `“${file.name}” is empty.`;
    }
    if (file.content.length > MAX_TEXT_ATTACHMENT_CHARS) {
      return `“${file.name}” exceeds the ${formatAttachmentSize(MAX_TEXT_ATTACHMENT_CHARS)} limit.`;
    }
    if (looksBinaryText(file.content)) {
      return `“${file.name}” does not appear to be UTF-8 plain text (binary or UTF-16).`;
    }
    totalChars += file.content.length;
  }
  if (totalChars > MAX_TOTAL_ATTACHMENT_CHARS) {
    return `Attached files total more than ${formatAttachmentSize(MAX_TOTAL_ATTACHMENT_CHARS)}.`;
  }
  if (priorChatChars + totalChars > MAX_CHAT_ATTACHMENT_CHARS) {
    return `Total attached text in this chat would exceed ${formatAttachmentSize(MAX_CHAT_ATTACHMENT_CHARS)}; start a new chat to attach more files.`;
  }
  return null;
}

const escapeXmlAttr = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Neutralize closing tag sequences inside untrusted file text so it cannot break out of its block. */
const neutralizeAttachedFileClose = (content: string) =>
  content.replace(/<\/(attached_file)\b/gi, '<\\/$1');

/** Render an attached text file as a model-readable block. */
export function textAttachmentToModelText(attachment: TextAttachmentData): string {
  const name = escapeXmlAttr(attachment.name);
  const mediaType = escapeXmlAttr(attachment.media_type);
  const safeContent = neutralizeAttachedFileClose(attachment.content);
  return `<attached_file name="${name}" media_type="${mediaType}" chars="${attachment.content.length}">\n${safeContent}\n</attached_file>`;
}

/** Pick a non-colliding filename for an auto-attached paste (e.g. `pasted-text.txt`, `pasted-text-2.txt`). */
export function nextPastedFileName(existing: readonly TextAttachmentData[]): string {
  const taken = new Set(existing.map((item) => item.name.toLowerCase()));
  if (!taken.has('pasted-text.txt')) return 'pasted-text.txt';
  for (let index = 2; index < 100; index += 1) {
    const candidate = `pasted-text-${index}.txt`;
    if (!taken.has(candidate)) return candidate;
  }
  return `pasted-text-${Date.now().toString(36)}.txt`;
}

/** Read and validate browser `File` objects into `TextAttachmentData` items. */
export async function readTextAttachmentFiles(
  files: readonly File[],
  existing: readonly TextAttachmentData[],
  createId: () => string
): Promise<{ added: TextAttachmentData[]; errors: string[] }> {
  const added: TextAttachmentData[] = [];
  const errors: string[] = [];
  let count = existing.length;
  let totalChars = existing.reduce((sum, item) => sum + item.content.length, 0);

  for (const file of files) {
    if (count >= MAX_TEXT_ATTACHMENTS) {
      errors.push(`You can attach up to ${MAX_TEXT_ATTACHMENTS} text files per message.`);
      break;
    }
    if (!isAllowedTextFile(file)) {
      errors.push(`“${file.name}” is not a supported text file (.txt, .csv, .md, .json, …).`);
      continue;
    }
    if (file.size > MAX_TEXT_ATTACHMENT_CHARS * 4) {
      errors.push(
        `“${file.name}” is too large (max ${formatAttachmentSize(MAX_TEXT_ATTACHMENT_CHARS)}).`
      );
      continue;
    }
    let content: string;
    try {
      content = await file.text();
    } catch {
      errors.push(`Could not read “${file.name}”.`);
      continue;
    }
    if (content.length === 0) {
      errors.push(`“${file.name}” is empty.`);
      continue;
    }
    if (content.length > MAX_TEXT_ATTACHMENT_CHARS) {
      errors.push(
        `“${file.name}” has ${formatAttachmentSize(content.length)} (max ${formatAttachmentSize(MAX_TEXT_ATTACHMENT_CHARS)}).`
      );
      continue;
    }
    if (looksBinaryText(content)) {
      errors.push(`“${file.name}” does not appear to be UTF-8 plain text (binary or UTF-16).`);
      continue;
    }
    if (totalChars + content.length > MAX_TOTAL_ATTACHMENT_CHARS) {
      errors.push(
        `Adding “${file.name}” exceeds the ${formatAttachmentSize(MAX_TOTAL_ATTACHMENT_CHARS)} total limit.`
      );
      continue;
    }
    added.push({
      id: createId(),
      name: file.name.slice(0, 200),
      media_type: inferTextMediaType(file.name, file.type),
      content,
      size: file.size,
      source: 'file'
    });
    count += 1;
    totalChars += content.length;
  }

  return { added, errors };
}
