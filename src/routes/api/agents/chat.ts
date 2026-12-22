import { createFileRoute } from '@tanstack/react-router';
import { consumeStream, convertToModelMessages, createIdGenerator, validateUIMessages } from 'ai';
import { Effect } from 'effect';
import { z } from 'zod';
import { resolveCollectionRefs, resolvePuzzleRefs } from '~/agents/context/build_context';
import { messageImageAttachments } from '~/agents/image_attachments';
import { agent_model_id_schema } from '~/agents/models';
import {
  AGENT_DATA_SCHEMAS,
  MAX_COLLECTION_REFS,
  MAX_PUZZLE_REFS,
  createAgentDataPartConverter,
  messageCollectionRefs,
  messagePuzzleRefs
} from '~/agents/puzzle_refs';
import { messageRevisionRequests } from '~/agents/revision_requests';
import {
  messageTextAttachments,
  totalChatAttachmentChars,
  validateMessageAttachments
} from '~/agents/text_attachments';
import { buildProposalTurnHistory, type ProposalTurnHistory } from '~/agents/tools/propose_puzzle';
import { createAgent } from '~/agents/server/create_agent';
import { withHistoryCacheBreakpoint } from '~/agents/server/chat_messages';
import {
  findAgentChat,
  isChatStopRequested,
  loadAddedPuzzles,
  loadAgentMessages,
  requestChatStop,
  saveAgentMessages,
  setChatStreaming
} from '~/agents/server/chat_store';
import { generateChatTitle } from '~/agents/server/chat_title';
import { createReplyMeter } from '~/agents/server/cost';
import {
  acceptIncomingImages,
  deleteImagesOfVanishedChat,
  loadConversationImageBytes
} from '~/agents/server/image_attachments';
import type { AgentUIMessage, RevisionRequestItem } from '~/agents/ui_message';
import { BadRequestError } from '~/effect/errors';
import { runRouteEffect } from '~/effect/run';
import { appRuntime } from '~/effect/runtime';
import { getServerUserSession$ } from '~/lib/get_auth_from_cookie';
import { isSameOriginRequest } from '~/lib/same_origin';

const body_schema = z.object({
  id: z.string().min(1).max(64),
  /** Only the new user message; history is loaded from the database. */
  message: z.object({ id: z.string().min(1), role: z.literal('user') }).passthrough(),
  model: agent_model_id_schema
});

const generateMessageId = createIdGenerator({ prefix: 'msg', size: 16 });

const firstText = (message: AgentUIMessage) => {
  const text = message.parts
    .map((part) => (part.type === 'text' ? part.text : ''))
    .join(' ')
    .trim();
  if (text) return text;
  const files = [...messageTextAttachments(message), ...messageImageAttachments(message)];
  if (files.length > 0) {
    return `Attached ${files.map((file) => file.name).join(', ')}`;
  }
  const revisions = messageRevisionRequests(message);
  if (revisions.length > 0) {
    return `Revise ${revisions.map((item) => item.title || item.slug).join(', ')}`;
  }
  return '';
};

/**
 * Wait until the chat's in-flight turn is saved: a stopped reply still landing, or a
 * background stream closing. Otherwise its late save would drop the turn that follows.
 */
const waitForSavedTurn = Effect.fn('agents.wait_for_saved_turn')(function* (chatId: string) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const chat = yield* findAgentChat(chatId);
    if (!chat.streaming) return chat;
    yield* Effect.sleep('250 millis');
  }
  return yield* Effect.fail(
    BadRequestError.make({
      message: 'The previous reply is still being saved, try again in a moment'
    })
  );
});

/** The chat once any in-flight turn is saved; a new message stops that turn first. */
const chatForTurn = Effect.fn('agents.chat_for_turn')(function* (chatId: string) {
  const chat = yield* findAgentChat(chatId);
  if (!chat.streaming) return chat;
  // Send now, or Stop then send: the new message replaces whatever is still replying.
  yield* requestChatStop(chatId);
  return yield* waitForSavedTurn(chatId);
});

const STOP_POLL_MS = 1_000;

/**
 * Aborts the reply when an explicit Stop is recorded for the chat. The request may be served by
 * another instance than the Stop, so this polls the database rather than listening in memory.
 */
function watchForStop(chatId: string, controller: AbortController) {
  const timer = setInterval(() => {
    void appRuntime
      .runPromise(isChatStopRequested(chatId))
      .then((stop) => {
        if (stop) controller.abort();
      })
      .catch(() => undefined);
  }, STOP_POLL_MS);
  const clear = () => clearInterval(timer);
  controller.signal.addEventListener('abort', clear, { once: true });
  return clear;
}

/**
 * Sanitize client-sent `data-revision_request` parts against stored chat proposals:
 * drop unknown toolCallIds, fill title/slug from the stored proposal, and annotate
 * slots that already have a saved draft in `agent_chat_puzzles`.
 */
const sanitizeRevisionRequests = Effect.fn('agents.sanitize_revision_requests')(function* (
  chatId: string,
  message: AgentUIMessage,
  proposalHistory: ProposalTurnHistory
) {
  const rawItems = messageRevisionRequests(message);
  if (rawItems.length === 0) return message;

  const addedRows = yield* loadAddedPuzzles(chatId);
  const addedPathBySlot = new Map<string, string>();
  for (const row of addedRows) {
    if (row.puzzle_id == null || !row.kind || !row.slug) continue;
    const known = proposalHistory.knownProposals.get(row.tool_call_id);
    const rootId = known?.rootSlotId ?? row.tool_call_id;
    addedPathBySlot.set(rootId, `/${row.kind}/${row.slug}`);
  }

  const sanitized: RevisionRequestItem[] = [];
  for (const item of rawItems) {
    const known = proposalHistory.knownProposals.get(item.tool_call_id);
    if (!known) continue;
    const entry: RevisionRequestItem = {
      tool_call_id: item.tool_call_id,
      title: known.title,
      slug: known.slug,
      note: item.note
    };
    const addedPath = addedPathBySlot.get(known.rootSlotId);
    if (addedPath) entry.already_added = addedPath;
    sanitized.push(entry);
  }

  if (sanitized.length === 0) {
    return yield* Effect.fail(
      BadRequestError.make({
        message: 'None of the referenced puzzle proposals exist in this chat.'
      })
    );
  }

  return {
    ...message,
    parts: [
      ...message.parts.filter((part) => part.type !== 'data-revision_request'),
      { type: 'data-revision_request' as const, data: { items: sanitized } }
    ]
  } satisfies AgentUIMessage;
});

/**
 * Fill the new message's `@` mentions from the database (never trusting client-sent content),
 * placed before the text so each mention sits right above what the admin wrote about it.
 * Puzzles resolve to their full content; collections to metadata + member roster.
 */
const attachMentionRefs = Effect.fn('agents.attach_mention_refs')(function* (
  message: AgentUIMessage
) {
  const puzzleRefs = messagePuzzleRefs(message).slice(0, MAX_PUZZLE_REFS);
  const collectionRefs = messageCollectionRefs(message).slice(0, MAX_COLLECTION_REFS);
  const [puzzles, collectionList] = yield* Effect.all(
    [
      puzzleRefs.length > 0 ? resolvePuzzleRefs(puzzleRefs) : Effect.succeed([]),
      collectionRefs.length > 0 ? resolveCollectionRefs(collectionRefs) : Effect.succeed([])
    ],
    { concurrency: 'unbounded' }
  );
  return {
    ...message,
    parts: [
      ...puzzles.map((data) => ({ type: 'data-puzzle_ref' as const, data })),
      ...collectionList.map((data) => ({ type: 'data-collection_ref' as const, data })),
      ...message.parts.filter(
        (part) => part.type !== 'data-puzzle_ref' && part.type !== 'data-collection_ref'
      )
    ]
  } satisfies AgentUIMessage;
});

async function handleChat(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request, import.meta.env.VITE_SITE_URL)) {
    return new Response('Cross-site request rejected', { status: 403 });
  }
  const session = await getServerUserSession$();
  if (session?.user?.role !== 'admin') return new Response('Forbidden', { status: 403 });

  const parsed = body_schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'Invalid request' }, { status: 400 });
  const { id, model } = parsed.data;

  return runRouteEffect(
    Effect.gen(function* () {
      const chat = yield* chatForTurn(id);
      const previous = yield* loadAgentMessages(id);

      // A retry resends a message that may already be stored: replay history up to it.
      const resent = previous.findIndex((message) => message.id === parsed.data.message.id);
      const history = resent === -1 ? previous : previous.slice(0, resent);
      const proposalHistory = buildProposalTurnHistory(history);
      const { agent, tools } = yield* createAgent({ ...chat, model, history });

      const validated = yield* Effect.tryPromise({
        try: () =>
          validateUIMessages<AgentUIMessage>({
            messages: [...history, parsed.data.message],
            tools,
            dataSchemas: AGENT_DATA_SCHEMAS
          }),
        catch: () => BadRequestError.make({ message: 'Invalid message' })
      });
      const incoming = validated.at(-1)!;
      const priorAttachmentChars = totalChatAttachmentChars(history);
      const attachmentError = validateMessageAttachments(
        messageTextAttachments(incoming),
        priorAttachmentChars
      );
      if (attachmentError) {
        return yield* Effect.fail(BadRequestError.make({ message: attachmentError }));
      }
      const withRevisions = yield* sanitizeRevisionRequests(id, incoming, proposalHistory);
      const messages = [...validated.slice(0, -1), yield* attachMentionRefs(withRevisions)];
      // Last check before streaming: confirms the uploads exist and marks them sent.
      yield* acceptIncomingImages(incoming, history);

      // Title the chat in parallel with the first reply.
      const newMessage = messages.at(-1)!;
      const titlePromise =
        !chat.title && history.length === 0
          ? appRuntime.runPromise(generateChatTitle(firstText(newMessage)))
          : null;

      const meter = createReplyMeter(model, undefined);
      // Same bytes every turn (never a changing signed URL), so the prompt cache keeps working.
      const imageBytes = yield* loadConversationImageBytes(messages);
      // An image just confirmed in S3 that still can't be read is a passing failure: refuse the
      // turn (Retry works) rather than tell the model the image is gone.
      const unread = messageImageAttachments(incoming).find((image) => !imageBytes.has(image.key));
      if (unread) {
        return yield* Effect.fail(
          BadRequestError.make({ message: `Couldn't read “${unread.name}” — try again.` })
        );
      }
      const convertDataPart = createAgentDataPartConverter(imageBytes);

      yield* setChatStreaming(id, true);
      const stop = new AbortController();
      const stopWatching = watchForStop(id, stop);
      const result = yield* Effect.promise(async () =>
        agent.stream({
          prompt: withHistoryCacheBreakpoint(
            await convertToModelMessages<AgentUIMessage>(messages, {
              tools,
              convertDataPart
            })
          ),
          abortSignal: stop.signal
        })
      ).pipe(
        Effect.onError(() => {
          stopWatching();
          return Effect.ignore(setChatStreaming(id, false));
        })
      );

      return result.toUIMessageStreamResponse<AgentUIMessage>({
        originalMessages: messages,
        generateMessageId,
        // Keep generating (and saving) even if the admin closes the tab mid-reply.
        consumeSseStream: consumeStream,
        // Actual cost and tokens, emitted after every step.
        messageMetadata: ({ part }) => meter(part),
        onFinish: async ({ messages: finished }) => {
          try {
            const title = titlePromise ? await titlePromise : undefined;
            await appRuntime.runPromise(
              saveAgentMessages({ chatId: id, messages: finished, model, title })
            );
          } catch (cause) {
            // The chat was deleted mid-reply: its stored images went with it, but this message's
            // were already marked sent (so they never expire) and are referenced nowhere now.
            await appRuntime.runPromise(deleteImagesOfVanishedChat(id, incoming));
            throw cause;
          } finally {
            stopWatching();
            await appRuntime.runPromise(setChatStreaming(id, false));
          }
        },
        onError: (error) => {
          stopWatching();
          void appRuntime.runPromise(setChatStreaming(id, false));
          return error instanceof Error ? error.message : 'The agent failed to reply.';
        }
      });
    }),
    { onSuccess: (response) => response }
  );
}

export const Route = createFileRoute('/api/agents/chat')({
  server: {
    handlers: {
      POST: ({ request }) => handleChat(request)
    }
  }
});
