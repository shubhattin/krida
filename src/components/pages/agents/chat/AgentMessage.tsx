import { Fragment, useState } from 'react';
import { isToolUIPart } from 'ai';
import { BotIcon, RefreshCwIcon } from 'lucide-react';
import { mentionToken, messageCollectionRefs, messagePuzzleRefs } from '~/agents/puzzle_refs';
import { messageRevisionRequests } from '~/agents/revision_requests';
import { messageImageAttachments } from '~/agents/image_attachments';
import { messageTextAttachments } from '~/agents/text_attachments';
import type { AgentUIMessage, RevisionRequestItem } from '~/agents/ui_message';
import { Bubble, BubbleContent } from '~/components/ui/bubble';
import { Message, MessageContent } from '~/components/ui/message';
import { Trace, TraceIcon, TraceLine, TraceTitle } from '~/components/ui/trace';
import { MessageImageAttachments } from '../attachments/ImageAttachmentChips';
import { TextAttachmentChips } from '../attachments/TextAttachmentChips';
import { PuzzleRefChips } from '../mentions/PuzzleRefChips';
import { ProposalNeedsFixes, PuzzleProposalCard } from '../puzzle/PuzzleProposalCard';
import { PuzzleProposalGrid } from '../puzzle/PuzzleProposalGrid';
import { ReasoningStep } from '../tools/ReasoningStep';
import { SqlQueryStep } from '../tools/SqlQueryStep';
import { WebSearchStep } from '../tools/WebSearchStep';
import { AgentMarkdown } from './AgentMarkdown';
import { CopyReplyButton, ReplyCost } from './ChatCost';
import { groupParts, isActiveProposalPart, messageText, type StepPart } from './message_parts';

function StepRow({ part, streaming }: { part: StepPart; streaming: boolean }) {
  switch (part.type) {
    case 'reasoning':
      return <ReasoningStep text={part.text} running={streaming && part.state === 'streaming'} />;
    case 'tool-sql_query':
      return <SqlQueryStep part={part} streaming={streaming} />;
    case 'tool-web_search':
      return <WebSearchStep part={part} streaming={streaming} />;
    case 'tool-propose_puzzle':
      return (
        <ProposalNeedsFixes
          title={part.input?.title}
          errors={
            part.state === 'output-error'
              ? [part.errorText]
              : part.state === 'output-available'
                ? part.output.errors
                : []
          }
        />
      );
  }
}

export function ThinkingLine() {
  return (
    <TraceLine status="running">
      <TraceIcon>
        <BotIcon />
      </TraceIcon>
      <TraceTitle>Working</TraceTitle>
    </TraceLine>
  );
}

/** Message text with each `@slug` / `@collection/<slug>` mention highlighted. */
function MentionText({ text, tokens }: { text: string; tokens: string[] }) {
  if (tokens.length === 0) return text;
  const escaped = tokens.map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pieces = text.split(new RegExp(`(${escaped.join('|')})(?![\\w-])`, 'g'));
  return pieces.map((piece, index) =>
    tokens.includes(piece) ? (
      <span key={index} className="font-medium text-primary">
        {piece}
      </span>
    ) : (
      <Fragment key={index}>{piece}</Fragment>
    )
  );
}

function RevisionRequestList({ items }: { items: RevisionRequestItem[] }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
        <RefreshCwIcon className="size-3.5 text-primary" />
        {items.length === 1 ? 'Revise puzzle' : `Revise ${items.length} puzzles`}
      </span>
      <ul className="flex flex-col gap-1.5">
        {items.map((item) => (
          <li
            key={item.tool_call_id}
            className="rounded-lg border border-border/70 bg-background/80 px-2.5 py-1.5 text-xs"
          >
            <p className="font-semibold text-foreground">{item.title || item.slug}</p>
            <p className="mt-0.5 whitespace-pre-wrap text-muted-foreground">{item.note}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function UserMessage({ message }: { message: AgentUIMessage }) {
  const refs = [...messagePuzzleRefs(message), ...messageCollectionRefs(message)];
  const attachments = messageTextAttachments(message);
  const images = messageImageAttachments(message);
  const revisions = messageRevisionRequests(message);
  const text = messageText(message).trim();

  return (
    <Message align="end">
      <MessageContent className="items-end gap-1.5">
        {refs.length > 0 || attachments.length > 0 ? (
          <div className="flex flex-wrap justify-end gap-1.5">
            <PuzzleRefChips refs={refs} className="justify-end" />
            <TextAttachmentChips attachments={attachments} className="justify-end" />
          </div>
        ) : null}
        <MessageImageAttachments images={images} className="justify-end" />
        {revisions.length > 0 || text.length > 0 ? (
          <Bubble align="end" variant="muted">
            <BubbleContent className="flex flex-col gap-2">
              {revisions.length > 0 ? <RevisionRequestList items={revisions} /> : null}
              {text.length > 0 ? (
                <span className="whitespace-pre-wrap">
                  <MentionText text={text} tokens={refs.map(mentionToken)} />
                </span>
              ) : null}
            </BubbleContent>
          </Bubble>
        ) : null}
      </MessageContent>
    </Message>
  );
}

/** One agent turn: step traces, replies and puzzle proposals, in the order they happened. */
export function AssistantMessage({
  message,
  streaming
}: {
  message: AgentUIMessage;
  streaming: boolean;
}) {
  const activeCount = message.parts.filter(isActiveProposalPart).length;
  // Once a message enters grid layout, latch it so transient failed retries don't flicker back.
  const [lockedGrid, setLockedGrid] = useState(activeCount >= 2);
  if (activeCount >= 2 && !lockedGrid) setLockedGrid(true);

  const groups = groupParts(message.parts, { forceGrid: lockedGrid });
  // Between steps (a tool finished, the next step has not streamed yet) show that work continues.
  const lastPart = message.parts.filter((part) => part.type !== 'step-start').at(-1);
  const waiting =
    streaming &&
    (!lastPart ||
      (isToolUIPart(lastPart) &&
        (lastPart.state === 'output-available' || lastPart.state === 'output-error')) ||
      (lastPart.type === 'reasoning' && lastPart.state === 'done'));

  return (
    <Message>
      <MessageContent className="w-full gap-3">
        {groups.map((group, index) => {
          const isLast = index === groups.length - 1;
          switch (group.kind) {
            case 'steps':
              return (
                <Trace key={group.key}>
                  {group.parts.map((part, partIndex) => (
                    <StepRow key={partIndex} part={part} streaming={streaming} />
                  ))}
                </Trace>
              );
            case 'text':
              return (
                <AgentMarkdown key={group.key} streaming={streaming && isLast}>
                  {group.text}
                </AgentMarkdown>
              );
            case 'proposal':
              return <PuzzleProposalCard key={group.key} part={group.part} streaming={streaming} />;
            case 'proposal_grid':
              return (
                <PuzzleProposalGrid
                  key={group.key}
                  messageId={message.id}
                  parts={group.parts}
                  streaming={streaming}
                />
              );
          }
        })}
        {waiting ? <ThinkingLine /> : null}
        {!streaming ? (
          <div className="flex items-center gap-0.5">
            <ReplyCost metadata={message.metadata} />
            <CopyReplyButton text={messageText(message)} />
          </div>
        ) : null}
      </MessageContent>
    </Message>
  );
}
