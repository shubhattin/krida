import { ArrowUpIcon, MicIcon, XIcon } from 'lucide-react';
import { InputGroupButton } from '~/components/ui/input-group';
import { Spinner } from '~/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip';
import { cn } from '~/lib/utils';
import { formatDuration } from '~/lib/voice/wav';
import type { VoiceStatus } from './use_voice_input';
import { VoiceWaveform } from './VoiceWaveform';

/** How a take ends: its text goes into the field, or is sent as a message straight away. */
export type VoiceFinish = 'insert' | 'send';

/** The red mic that ends a take and puts its text in the field (composer and dictation). */
export const DICTATE_INSERT_CLASS =
  'rounded-full text-red-600 hover:text-red-700 disabled:opacity-60 dark:text-red-400 dark:hover:text-red-300';

export function VoiceMicButton({
  status,
  onStart,
  disabled = false,
  className
}: {
  status: VoiceStatus;
  onStart: () => void;
  disabled?: boolean;
  className?: string;
}) {
  const requesting = status === 'requesting';
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <InputGroupButton
            type="button"
            variant="ghost"
            size="icon-sm"
            className={cn('rounded-full text-foreground/80 hover:text-foreground', className)}
            aria-label="Voice input"
            disabled={requesting || disabled}
            onClick={onStart}
          />
        }
      >
        {requesting ? <Spinner /> : <MicIcon />}
      </TooltipTrigger>
      <TooltipContent>Voice input</TooltipContent>
    </Tooltip>
  );
}

/** Takes the text field's place while recording / transcribing. */
export function VoiceRecordingArea({
  status,
  elapsed,
  maxSeconds,
  analyser
}: {
  status: VoiceStatus;
  elapsed: number;
  maxSeconds: number;
  analyser: AnalyserNode | null;
}) {
  const transcribing = status === 'transcribing';
  const nearLimit = maxSeconds - elapsed <= 10;
  return (
    <div
      className="flex min-h-[5.5rem] w-full items-center gap-3 px-3.5 pt-3 pb-2"
      role="status"
      aria-live="polite"
    >
      <span className="relative flex size-2.5 shrink-0">
        {transcribing ? null : (
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-red-500/70" />
        )}
        <span
          className={cn(
            'relative inline-flex size-2.5 rounded-full',
            transcribing ? 'bg-muted-foreground/50' : 'bg-red-500'
          )}
        />
      </span>
      <span
        className={cn(
          'w-10 shrink-0 font-mono text-sm tabular-nums',
          nearLimit && !transcribing ? 'text-red-500' : 'text-muted-foreground'
        )}
      >
        {formatDuration(elapsed)}
      </span>
      <div className="relative min-w-0 flex-1">
        <VoiceWaveform
          analyser={analyser}
          className={cn(transcribing && 'animate-pulse text-muted-foreground/60')}
        />
        {transcribing ? (
          <span className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Spinner className="size-3.5" />
            <span className="rounded-md bg-card/80 px-1.5">Transcribing…</span>
          </span>
        ) : null}
      </div>
      <span className="sr-only">{transcribing ? 'Transcribing' : 'Recording'}</span>
    </div>
  );
}

/**
 * Bottom-bar buttons while recording: discard, mic (stop and put the text in the field at the
 * caret) and send (stop and send the message with the text). `finishing` is the button that
 * ended the take, which shows the spinner while it is transcribed.
 */
export function VoiceRecordingActions({
  status,
  finishing,
  onCancel,
  onFinish
}: {
  status: VoiceStatus;
  finishing: VoiceFinish;
  onCancel: () => void;
  onFinish: (finish: VoiceFinish) => void;
}) {
  const transcribing = status === 'transcribing';
  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <InputGroupButton
              type="button"
              variant="ghost"
              size="icon-sm"
              className="ml-auto rounded-full text-foreground/80 hover:text-foreground"
              aria-label="Discard recording"
              onClick={onCancel}
            />
          }
        >
          <XIcon />
        </TooltipTrigger>
        <TooltipContent>Discard (Esc)</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger
          render={
            <InputGroupButton
              type="button"
              variant="secondary"
              size="icon-sm"
              className={DICTATE_INSERT_CLASS}
              aria-label="Stop and insert text"
              disabled={transcribing}
              onClick={() => onFinish('insert')}
            />
          }
        >
          {transcribing && finishing === 'insert' ? <Spinner /> : <MicIcon />}
        </TooltipTrigger>
        <TooltipContent>Stop and insert text</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger
          render={
            <InputGroupButton
              type="button"
              variant="default"
              size="icon-sm"
              className="rounded-full disabled:opacity-60"
              aria-label="Stop and send"
              disabled={transcribing}
              onClick={() => onFinish('send')}
            />
          }
        >
          {transcribing && finishing === 'send' ? <Spinner /> : <ArrowUpIcon />}
        </TooltipTrigger>
        <TooltipContent>Stop and send (Enter)</TooltipContent>
      </Tooltip>
    </>
  );
}
