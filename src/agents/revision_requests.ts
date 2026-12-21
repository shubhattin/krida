import { z } from 'zod';
import type { AgentUIMessage, RevisionRequestData, RevisionRequestItem } from '~/agents/ui_message';

export const MAX_REVISION_REQUESTS = 20;

export const revision_request_item_schema = z.object({
  tool_call_id: z.string().min(1).max(120),
  title: z.string().max(200),
  slug: z.string().max(120),
  note: z.string().trim().min(1).max(4_000),
  already_added: z.string().max(160).optional()
});

export const revision_request_schema = z.object({
  items: z.array(revision_request_item_schema).min(1).max(MAX_REVISION_REQUESTS)
});

export function messageRevisionRequests(message: AgentUIMessage): RevisionRequestItem[] {
  return message.parts.flatMap((part) =>
    part.type === 'data-revision_request' ? part.data.items : []
  );
}

const escapeXmlAttr = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const neutralizeRevisionClose = (content: string) =>
  content.replace(/<\/(revise|revision_requests)\b/gi, '<\\/$1');

/** Render targeted puzzle revision notes so the model updates ONLY those proposals. */
export function revisionRequestToModelText(data: RevisionRequestData): string {
  const blocks = data.items
    .map((item) => {
      const addedAttr = item.already_added
        ? ` already_added="${escapeXmlAttr(item.already_added)}"`
        : '';
      const safeNote = neutralizeRevisionClose(item.note);
      return `<revise tool_call_id="${escapeXmlAttr(item.tool_call_id)}" title="${escapeXmlAttr(item.title)}" slug="${escapeXmlAttr(item.slug)}"${addedAttr}>\n${safeNote}\n</revise>`;
    })
    .join('\n\n');
  return [
    '<revision_requests>',
    'Revise ONLY the specific puzzle proposal(s) listed below. Do NOT regenerate or re-propose any other puzzles from earlier turns.',
    'For each item, call `propose_puzzle` with `revises_tool_call_id` set to the exact `tool_call_id` attribute below, applying the admin’s feedback while keeping everything else consistent. If an item has `already_added`, an earlier version is already saved in the database under that path — use a fresh slug if proposing a new copy.',
    '',
    blocks,
    '</revision_requests>'
  ].join('\n');
}
