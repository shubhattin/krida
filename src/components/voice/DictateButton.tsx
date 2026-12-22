import { useEffect, useRef, type RefObject } from 'react';
import { MicIcon, XIcon } from 'lucide-react';
import { Button } from '~/components/ui/button';
import { Spinner } from '~/components/ui/spinner';
import { cn } from '~/lib/utils';
import {
  focusFieldAt,
  insertTranscript,
  readSelection,
  type DictationField,
  type TextSelection
} from '~/lib/voice/insert_transcript';
import { formatDuration } from '~/lib/voice/wav';
import { useVoiceInput } from './use_voice_input';
import { DICTATE_INSERT_CLASS, VoiceMicButton } from './VoiceControls';

/**
 * A mic for a plain text field (the chat composer has its own): speech is transcribed into the
 * field at the caret it had when recording started (replacing any selection), never sent on its
 * own — sending stays the admin's click. Press the mic again (or Enter) to stop and insert;
 * Escape drops the take (caught before a dialog closes).
 */
export function DictateButton({
  fieldRef,
  value,
  onChange,
  disabled = false,
  className
}: {
  /** The field the text goes into: its caret is read at the start and restored after. */
  fieldRef: RefObject<DictationField | null>;
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  const selectionRef = useRef<TextSelection | null>(null);
  const voice = useVoiceInput({
    onTranscript: (spoken) => {
      const inserted = insertTranscript(value, spoken, selectionRef.current);
      onChange(inserted.text);
      focusFieldAt(() => fieldRef.current, inserted.caret);
    }
  });
  const recording = voice.status === 'recording';
  const transcribing = voice.status === 'transcribing';
  const active = recording || transcribing;

  const { stop, cancel } = voice;
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancel();
      else if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) stop();
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [active, stop, cancel]);

  if (!active) {
    return (
      <VoiceMicButton
        status={voice.status}
        onStart={() => {
          selectionRef.current = readSelection(fieldRef.current);
          void voice.start();
        }}
        disabled={disabled}
        className={className}
      />
    );
  }
  return (
    <span
      role="status"
      aria-live="polite"
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full border border-border/70 bg-card py-0.5 pr-0.5 pl-2 text-xs text-muted-foreground',
        className
      )}
    >
      {transcribing ? (
        'Transcribing…'
      ) : (
        <>
          <span className="relative flex size-2">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-red-500/70" />
            <span className="relative inline-flex size-2 rounded-full bg-red-500" />
          </span>
          <span className="font-mono tabular-nums">{formatDuration(voice.elapsed)}</span>
        </>
      )}
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        className="rounded-full text-foreground/80 hover:text-foreground"
        aria-label="Discard recording (Esc)"
        title="Discard (Esc)"
        onClick={cancel}
      >
        <XIcon />
      </Button>
      <Button
        type="button"
        size="icon-xs"
        variant="secondary"
        className={DICTATE_INSERT_CLASS}
        aria-label="Stop and insert text (Enter)"
        title="Stop and insert text (Enter)"
        disabled={transcribing}
        onClick={stop}
      >
        {transcribing ? <Spinner /> : <MicIcon />}
      </Button>
    </span>
  );
}
