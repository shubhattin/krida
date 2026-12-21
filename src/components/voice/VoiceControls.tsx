import { ArrowUpIcon, CheckIcon, MicIcon, XIcon } from 'lucide-react';
import { Checkbox } from '~/components/ui/checkbox';
import { InputGroupButton } from '~/components/ui/input-group';
import { Spinner } from '~/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip';
import { useStoredValue } from '~/hooks/useStoredValue';
import { cn } from '~/lib/utils';
import { formatDuration } from '~/lib/voice/wav';
import type { VoiceStatus } from './use_voice_input';
import { VoiceWaveform } from './VoiceWaveform';

const AUTO_SEND_KEY = 'agents.voice.auto_send';

/** "Send as soon as it is transcribed" — on unless turned off (remembered per browser). */
export function useVoiceAutoSend() {
  const [stored, setStored] = useStoredValue(AUTO_SEND_KEY);
  return [stored !== 'false', (next: boolean) => setStored(String(next))] as const;
}

export function VoiceMicButton({
  status,
  onStart,
  className
}: {
  status: VoiceStatus;
  onStart: () => void;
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
            disabled={requesting}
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

/** Auto-send toggle, cancel and finish buttons for the bottom bar while recording. */
export function VoiceRecordingActions({
  status,
  autoSend,
  onAutoSendChange,
  onCancel,
  onFinish
}: {
  status: VoiceStatus;
  autoSend: boolean;
  onAutoSendChange: (next: boolean) => void;
  onCancel: () => void;
  onFinish: () => void;
}) {
  const transcribing = status === 'transcribing';
  const finishLabel = autoSend ? 'Stop and send' : 'Stop and insert text';
  return (
    <>
      <label className="ml-auto flex cursor-pointer items-center gap-1.5 px-1.5 text-xs text-muted-foreground select-none">
        <Checkbox checked={autoSend} onCheckedChange={(checked) => onAutoSendChange(checked)} />
        Auto-send
      </label>
      <Tooltip>
        <TooltipTrigger
          render={
            <InputGroupButton
              type="button"
              variant="ghost"
              size="icon-sm"
              className="rounded-full text-foreground/80 hover:text-foreground"
              aria-label="Cancel recording"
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
              variant="default"
              size="icon-sm"
              className="rounded-full disabled:opacity-70"
              aria-label={finishLabel}
              disabled={transcribing}
              onClick={onFinish}
            />
          }
        >
          {transcribing ? <Spinner /> : autoSend ? <ArrowUpIcon /> : <CheckIcon />}
        </TooltipTrigger>
        <TooltipContent>{finishLabel} (Enter)</TooltipContent>
      </Tooltip>
    </>
  );
}
