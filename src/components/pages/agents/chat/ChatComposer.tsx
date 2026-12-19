import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUpIcon, AtSignIcon, SquareIcon } from 'lucide-react';
import type { MentionRefData } from '~/agents/ui_message';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea
} from '~/components/ui/input-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip';
import { useVoiceInput } from '~/components/voice/use_voice_input';
import {
  useVoiceAutoSend,
  VoiceMicButton,
  VoiceRecordingActions,
  VoiceRecordingArea
} from '~/components/voice/VoiceControls';
import type { GameKind } from '~/util/catalog/tags';
import { PuzzleMentionMenu } from '../mentions/PuzzleMentionMenu';
import { PuzzleRefChips } from '../mentions/PuzzleRefChips';
import { useMentions } from '../mentions/use_puzzle_mentions';

export type ComposerMessage = { text: string; refs: MentionRefData[] };

/**
 * Message field: Enter sends, Shift+Enter adds a line, Stop while the agent replies.
 * `@` mentions a puzzle or a collection (any game; `mentionGame` first for puzzles),
 * attaching it as context.
 * The mic records speech and transcribes it: auto-send sends it straight away (after any
 * draft; queued while busy), otherwise the text lands in the field for editing.
 */
export function ChatComposer({
  onSend,
  onStop,
  busy,
  placeholder = 'Message the agent…',
  toolbar,
  autoFocus,
  mentionGame = null,
  editTicket = null
}: {
  onSend: (message: ComposerMessage) => void;
  onStop?: () => void;
  busy: boolean;
  placeholder?: string;
  /** Left side of the bottom bar (e.g. the model picker). */
  toolbar?: ReactNode;
  autoFocus?: boolean;
  /** The chat's game: its puzzles lead the `@` list. */
  mentionGame?: GameKind | null;
  /** Editing a queued draft puts its text + refs back here (nonce bumps per edit). */
  editTicket?: { message: ComposerMessage; nonce: number } | null;
}) {
  const [text, setText] = useState('');
  const formRef = useRef<HTMLFormElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mentions = useMentions({
    text,
    setText,
    textareaRef,
    preferGame: mentionGame
  });
  // A queued draft under edit: restore its text + refs and focus for tweaks.
  useEffect(() => {
    if (!editTicket) return;
    setText(editTicket.message.text);
    mentions.restoreRefs(editTicket.message.refs);
    textareaRef.current?.focus();
    // `mentions` intentionally omitted: the ticket nonce is the only trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editTicket]);
  // Enter queues while busy, sends when idle — the parent decides.
  const canSend = text.trim().length > 0;
  const [autoSend, setAutoSend] = useVoiceAutoSend();
  const voice = useVoiceInput({
    onTranscript: (spoken) => {
      const draft = text.trim();
      const combined = draft ? `${draft} ${spoken}` : spoken;
      if (autoSend) {
        onSend({ text: combined, refs: mentions.refs });
        setText('');
        mentions.clear();
        return;
      }
      setText(combined);
      requestAnimationFrame(() => {
        const field = textareaRef.current;
        field?.focus();
        field?.setSelectionRange(combined.length, combined.length);
      });
    }
  });
  const voiceActive = voice.status === 'recording' || voice.status === 'transcribing';

  // While recording: Enter finishes the take, Escape throws it away.
  const { stop: stopVoice, cancel: cancelVoice } = voice;
  useEffect(() => {
    if (!voiceActive) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        cancelVoice();
      } else if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        stopVoice();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [voiceActive, stopVoice, cancelVoice]);

  return (
    <form
      ref={formRef}
      className="w-full"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSend) return;
        onSend({ text: text.trim(), refs: mentions.refs });
        setText('');
        mentions.clear();
      }}
    >
      <InputGroup
        ref={groupRef}
        className="rounded-2xl shadow-sm"
        style={{ backgroundColor: 'var(--color-card)' }}
      >
        {mentions.refs.length > 0 ? (
          <InputGroupAddon align="block-start" className="cursor-default px-3 pt-2.5">
            <PuzzleRefChips refs={mentions.refs} onRemove={mentions.removeRef} />
          </InputGroupAddon>
        ) : null}
        {voiceActive ? (
          <VoiceRecordingArea
            status={voice.status}
            elapsed={voice.elapsed}
            maxSeconds={voice.maxSeconds}
            analyser={voice.analyser}
          />
        ) : null}
        <InputGroupTextarea
          ref={textareaRef}
          hidden={voiceActive}
          value={text}
          onChange={(event) => {
            setText(event.currentTarget.value);
            mentions.syncCaret(event.currentTarget);
          }}
          onSelect={(event) => mentions.syncCaret(event.currentTarget)}
          placeholder={placeholder}
          aria-label="Message"
          autoFocus={autoFocus}
          rows={3}
          style={{ fieldSizing: 'fixed' }}
          className="max-h-60 min-h-14 resize-none overflow-y-auto px-3.5 pt-3 text-base md:text-[15px]"
          {...mentions.textareaAria}
          onKeyDown={(event) => {
            if (mentions.handleKeyDown(event)) return;
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              formRef.current?.requestSubmit();
            }
          }}
        />
        <InputGroupAddon align="block-end" className="gap-1 px-2 pb-2">
          {toolbar}
          {voiceActive ? (
            <VoiceRecordingActions
              status={voice.status}
              autoSend={autoSend}
              onAutoSendChange={setAutoSend}
              onCancel={voice.cancel}
              onFinish={voice.stop}
            />
          ) : (
            <VoiceMicButton
              status={voice.status}
              onStart={() => void voice.start()}
              className="ml-auto"
            />
          )}
          {voiceActive ? null : (
            <Tooltip>
              <TooltipTrigger
                render={
                  <InputGroupButton
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="rounded-full text-muted-foreground"
                    aria-label="Mention a puzzle or collection"
                    onClick={mentions.startMention}
                  />
                }
              >
                <AtSignIcon />
              </TooltipTrigger>
              <TooltipContent>Mention a puzzle or collection (@)</TooltipContent>
            </Tooltip>
          )}
          {voiceActive ? null : busy && onStop ? (
            <>
              <InputGroupButton
                type="button"
                variant="outline"
                size="icon-sm"
                className="rounded-full"
                aria-label="Stop"
                onClick={onStop}
              >
                <SquareIcon className="size-3 fill-current" />
              </InputGroupButton>
              <Tooltip>
                <TooltipTrigger
                  render={
                    <InputGroupButton
                      type="submit"
                      variant="default"
                      size="icon-sm"
                      className="rounded-full transition-opacity duration-300 disabled:opacity-70"
                      disabled={!canSend}
                      aria-label="Queue message"
                    />
                  }
                >
                  <ArrowUpIcon />
                </TooltipTrigger>
                <TooltipContent>Queue — sends after the current reply</TooltipContent>
              </Tooltip>
            </>
          ) : (
            <InputGroupButton
              type="submit"
              variant="default"
              size="icon-sm"
              className="rounded-full transition-opacity duration-300 disabled:opacity-70"
              disabled={!canSend}
              aria-label="Send"
            >
              <ArrowUpIcon />
            </InputGroupButton>
          )}
        </InputGroupAddon>
      </InputGroup>
      <PuzzleMentionMenu anchor={groupRef} {...mentions.menu} />
    </form>
  );
}
