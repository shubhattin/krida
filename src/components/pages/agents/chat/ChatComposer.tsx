import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type ReactNode
} from 'react';
import { nanoid } from 'nanoid';
import { ArrowUpIcon, AtSignIcon, PaperclipIcon, SquareIcon } from 'lucide-react';
import { toast } from 'sonner';
import { IMAGE_FILE_ACCEPT, isImageFile, validateMessageImages } from '~/agents/image_attachments';
import {
  LARGE_PASTE_THRESHOLD,
  MAX_TEXT_ATTACHMENT_CHARS,
  MAX_TEXT_ATTACHMENTS,
  MAX_TOTAL_ATTACHMENT_CHARS,
  TEXT_FILE_ACCEPT,
  formatAttachmentSize,
  isAllowedTextFile,
  nextPastedFileName,
  readTextAttachmentFiles,
  validateMessageAttachments
} from '~/agents/text_attachments';
import type { ImageAttachmentData, MentionRefData, TextAttachmentData } from '~/agents/ui_message';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea
} from '~/components/ui/input-group';
import { Spinner } from '~/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip';
import { useVoiceInput } from '~/components/voice/use_voice_input';
import {
  VoiceMicButton,
  VoiceRecordingActions,
  VoiceRecordingArea,
  type VoiceFinish
} from '~/components/voice/VoiceControls';
import { insertTranscript, type TextSelection } from '~/lib/voice/insert_transcript';
import { cn } from '~/lib/utils';
import type { GameKind } from '~/util/catalog/tags';
import { ComposerImageChips } from '../attachments/ImageAttachmentChips';
import { TextAttachmentChips } from '../attachments/TextAttachmentChips';
import { useImageAttachments } from '../attachments/use_image_attachments';
import { PuzzleMentionMenu } from '../mentions/PuzzleMentionMenu';
import { PuzzleRefChips } from '../mentions/PuzzleRefChips';
import { useMentions } from '../mentions/use_puzzle_mentions';

export type ComposerMessage = {
  text: string;
  refs: MentionRefData[];
  attachments: TextAttachmentData[];
  /** Uploaded images (metadata only; the bytes are in storage). */
  images: ImageAttachmentData[];
};

/** The picker takes text files and images alike. */
const FILE_ACCEPT = `${TEXT_FILE_ACCEPT},${IMAGE_FILE_ACCEPT}`;

/** Clipboard files; some browsers only expose a pasted screenshot through `items`. */
function clipboardFiles(data: DataTransfer): File[] {
  const files = Array.from(data.files);
  if (files.length > 0) return files;
  return Array.from(data.items).flatMap((item) => {
    if (item.kind !== 'file') return [];
    const file = item.getAsFile();
    return file ? [file] : [];
  });
}

/** Merge newly read files into current attachments while strictly enforcing count and size caps. */
function mergeValidatedAttachments(
  current: readonly TextAttachmentData[],
  incoming: readonly TextAttachmentData[]
) {
  const next = [...current];
  const errors: string[] = [];
  let totalChars = current.reduce((sum, item) => sum + item.content.length, 0);

  for (const item of incoming) {
    if (next.length >= MAX_TEXT_ATTACHMENTS) {
      errors.push(`You can attach up to ${MAX_TEXT_ATTACHMENTS} text files per message.`);
      break;
    }
    if (totalChars + item.content.length > MAX_TOTAL_ATTACHMENT_CHARS) {
      errors.push(
        `Adding “${item.name}” exceeds the ${formatAttachmentSize(MAX_TOTAL_ATTACHMENT_CHARS)} total limit.`
      );
      continue;
    }
    next.push(item);
    totalChars += item.content.length;
  }
  return { next, errors };
}

/** Paperclip: picks text files and images; spins while files are read or uploaded. */
function AttachButton({
  readingFiles,
  uploading,
  onClick
}: {
  readingFiles: boolean;
  uploading: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <InputGroupButton
            type="button"
            variant="ghost"
            size="icon-sm"
            className="rounded-full text-foreground/80 hover:text-foreground"
            aria-label="Attach images or text files"
            disabled={readingFiles}
            onClick={onClick}
          />
        }
      >
        {readingFiles || uploading ? <Spinner className="size-3.5" /> : <PaperclipIcon />}
      </TooltipTrigger>
      <TooltipContent>Attach images or text files (.txt, .csv, .md, .json…)</TooltipContent>
    </Tooltip>
  );
}

/**
 * Message field: Enter sends, Shift+Enter adds a line, Stop while the agent replies.
 * `@` mentions a puzzle or a collection (any game; `mentionGame` first for puzzles),
 * attaching it as context. Text files and images can be attached via picker, drag-and-drop,
 * or paste (large pasted text becomes a text file).
 */
export function ChatComposer({
  onSend,
  onStop,
  busy,
  placeholder = 'Message the agent…',
  toolbar,
  autoFocus,
  mentionGame = null,
  editTicket = null,
  chatImageCount = 0
}: {
  /** `false` means the message was refused: the composer then keeps its text and attachments. */
  onSend: (message: ComposerMessage) => boolean | void;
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
  /** Images already sent or queued in this chat (for the per-chat cap). */
  chatImageCount?: number;
}) {
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<TextAttachmentData[]>([]);
  const [readingFiles, setReadingFiles] = useState(0);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const attachmentsRef = useRef<TextAttachmentData[]>([]);
  attachmentsRef.current = attachments;
  const dragDepthRef = useRef(0);
  const formRef = useRef<HTMLFormElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageAttachments = useImageAttachments({ chatImageCount });
  const mentions = useMentions({
    text,
    setText,
    textareaRef,
    preferGame: mentionGame
  });

  // A queued draft under edit: restore its text + refs + attachments and focus for tweaks.
  useEffect(() => {
    if (!editTicket) return;
    setText(editTicket.message.text);
    setAttachments(editTicket.message.attachments);
    imageAttachments.restore(editTicket.message.images);
    mentions.restoreRefs(editTicket.message.refs);
    textareaRef.current?.focus();
    // `mentions` / `imageAttachments` intentionally omitted: the ticket nonce is the only trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editTicket]);

  const attachFiles = async (files: readonly File[]) => {
    if (files.length === 0) return;
    setReadingFiles((count) => count + 1);
    try {
      const { added, errors } = await readTextAttachmentFiles(files, attachmentsRef.current, () =>
        nanoid(12)
      );
      const mergeErrors: string[] = [];
      if (added.length > 0) {
        setAttachments((current) => {
          const merged = mergeValidatedAttachments(current, added);
          mergeErrors.push(...merged.errors);
          return merged.next;
        });
      }
      for (const message of [...errors, ...mergeErrors]) toast.error(message);
    } finally {
      setReadingFiles((count) => Math.max(0, count - 1));
    }
  };

  /** Route picked / dropped / pasted files: images upload, everything else is read as text. */
  const attachAny = (files: readonly File[], options?: { pasted?: boolean }) => {
    const images = files.filter(isImageFile);
    const others = files.filter((file) => !isImageFile(file));
    if (images.length > 0) imageAttachments.addFiles(images, options);
    if (others.length > 0) void attachFiles(others);
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedFiles = clipboardFiles(event.clipboardData);
    const pastedText = event.clipboardData.getData('text/plain');
    // Only take the file-paste path when clipboard actually holds a supported text file
    // (or has no plain text, e.g. a screenshot). Spreadsheet/doc apps often attach an image
    // alongside plain text: that paste stays text.
    const hasSupportedTextFile = pastedFiles.some((file) => isAllowedTextFile(file));
    if (pastedFiles.length > 0 && (hasSupportedTextFile || pastedText.length === 0)) {
      event.preventDefault();
      attachAny(
        hasSupportedTextFile
          ? pastedFiles.filter((file) => isAllowedTextFile(file) || isImageFile(file))
          : pastedFiles,
        { pasted: true }
      );
      return;
    }
    if (pastedText.length <= LARGE_PASTE_THRESHOLD) return;
    event.preventDefault();
    const current = attachmentsRef.current;
    if (current.length >= MAX_TEXT_ATTACHMENTS) {
      toast.error(`You can attach up to ${MAX_TEXT_ATTACHMENTS} text files per message.`);
      return;
    }
    if (pastedText.length > MAX_TEXT_ATTACHMENT_CHARS) {
      toast.error(
        `Pasted text is ${formatAttachmentSize(pastedText.length)} (max ${formatAttachmentSize(MAX_TEXT_ATTACHMENT_CHARS)} per attachment).`
      );
      return;
    }
    const totalChars = current.reduce((sum, item) => sum + item.content.length, 0);
    if (totalChars + pastedText.length > MAX_TOTAL_ATTACHMENT_CHARS) {
      toast.error(
        `Adding this paste exceeds the ${formatAttachmentSize(MAX_TOTAL_ATTACHMENT_CHARS)} total attachment limit.`
      );
      return;
    }
    const name = nextPastedFileName(current);
    const item: TextAttachmentData = {
      id: nanoid(12),
      name,
      media_type: 'text/plain',
      content: pastedText,
      size: new TextEncoder().encode(pastedText).length,
      source: 'paste'
    };
    const mergeErrors: string[] = [];
    setAttachments((prev) => {
      const merged = mergeValidatedAttachments(prev, [item]);
      mergeErrors.push(...merged.errors);
      return merged.next;
    });
    if (mergeErrors.length > 0) {
      for (const message of mergeErrors) toast.error(message);
    } else {
      toast.info(`Attached large paste as ${name}`);
    }
  };

  const unwrapAttachment = (attachment: TextAttachmentData) => {
    setAttachments((current) => current.filter((item) => item.id !== attachment.id));
    const field = textareaRef.current;
    const start = field?.selectionStart ?? text.length;
    const end = field?.selectionEnd ?? text.length;
    const nextText = `${text.slice(0, start)}${attachment.content}${text.slice(end)}`;
    const nextCaret = start + attachment.content.length;
    setText(nextText);
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(nextCaret, nextCaret);
    });
  };

  const hasDraggedFiles = (event: DragEvent) =>
    Array.from(event.dataTransfer.types).includes('Files');

  /** Whether the message went out (the field is only cleared when it did). */
  const submitMessage = (messageText: string) => {
    const currentAttachments = attachmentsRef.current;
    if (readingFiles > 0 || imageAttachments.uploading) return false;
    if (imageAttachments.failed) {
      toast.error('Retry or remove the images that failed to upload.');
      return false;
    }
    const currentImages = imageAttachments.ready;
    if (messageText.length === 0 && currentAttachments.length === 0 && currentImages.length === 0) {
      return false;
    }
    const error =
      validateMessageAttachments(currentAttachments) ??
      validateMessageImages(currentImages, chatImageCount);
    if (error) {
      toast.error(error);
      return false;
    }
    const accepted = onSend({
      text: messageText,
      refs: mentions.refs,
      attachments: currentAttachments,
      images: currentImages
    });
    if (accepted === false) return false;
    imageAttachments.take();
    setText('');
    setAttachments([]);
    mentions.clear();
    return true;
  };

  // Enter queues while busy, sends when idle — the parent decides.
  const hasChips = mentions.refs.length + attachments.length + imageAttachments.images.length > 0;
  const canSend =
    readingFiles === 0 &&
    !imageAttachments.uploading &&
    (text.trim().length > 0 || attachments.length > 0 || imageAttachments.ready.length > 0);
  // The caret when recording started: the take goes there, keeping whatever was typed around it.
  const voiceSelectionRef = useRef<TextSelection | null>(null);
  // Which button ended the take: the mic puts the text in the field, send sends it too.
  const [voiceFinish, setVoiceFinish] = useState<VoiceFinish>('insert');
  const voice = useVoiceInput({
    onTranscript: (spoken) => {
      const inserted = insertTranscript(text, spoken, voiceSelectionRef.current);
      if (voiceFinish === 'send' && submitMessage(inserted.text.trim())) return;
      setText(inserted.text);
      requestAnimationFrame(() => {
        const field = textareaRef.current;
        field?.focus();
        field?.setSelectionRange(inserted.caret, inserted.caret);
      });
    }
  });
  const voiceActive = voice.status === 'recording' || voice.status === 'transcribing';
  const startVoice = () => {
    const field = textareaRef.current;
    voiceSelectionRef.current = field
      ? { start: field.selectionStart, end: field.selectionEnd }
      : null;
    // A take cut off by the time limit only fills the field.
    setVoiceFinish('insert');
    void voice.start();
  };
  const { status: voiceStatus, stop: stopVoice, cancel: cancelVoice } = voice;
  const finishVoice = useCallback(
    (finish: VoiceFinish) => {
      // Once the take is transcribing it is too late to change how it ends.
      if (voiceStatus !== 'recording') return;
      setVoiceFinish(finish);
      stopVoice();
    },
    [voiceStatus, stopVoice]
  );

  // While recording: Enter stops and sends, Escape throws the take away.
  useEffect(() => {
    if (!voiceActive) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        cancelVoice();
      } else if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        finishVoice('send');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [voiceActive, finishVoice, cancelVoice]);

  return (
    <form
      ref={formRef}
      className="w-full"
      onSubmit={(event) => {
        event.preventDefault();
        submitMessage(text.trim());
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept={FILE_ACCEPT}
        multiple
        hidden
        onChange={(event) => {
          const picked = event.currentTarget.files ? Array.from(event.currentTarget.files) : [];
          event.currentTarget.value = '';
          attachAny(picked);
        }}
      />
      <InputGroup
        ref={groupRef}
        className={cn(
          'relative rounded-2xl shadow-sm transition-colors',
          draggingFiles && 'border-primary ring-2 ring-primary/30'
        )}
        style={{ backgroundColor: 'var(--color-card)' }}
        onDragEnter={(event) => {
          if (!hasDraggedFiles(event)) return;
          event.preventDefault();
          dragDepthRef.current += 1;
          setDraggingFiles(true);
        }}
        onDragOver={(event) => {
          if (!hasDraggedFiles(event)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
        }}
        onDragLeave={(event) => {
          if (!hasDraggedFiles(event)) return;
          event.preventDefault();
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
          if (dragDepthRef.current === 0) setDraggingFiles(false);
        }}
        onDrop={(event) => {
          if (!hasDraggedFiles(event)) return;
          event.preventDefault();
          dragDepthRef.current = 0;
          setDraggingFiles(false);
          attachAny(Array.from(event.dataTransfer.files));
        }}
      >
        {draggingFiles ? (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-primary/10 backdrop-blur-[1px]">
            <span className="rounded-lg border border-primary/40 bg-background/95 px-3 py-1.5 text-xs font-medium text-primary shadow-sm">
              Drop images or text files to attach
            </span>
          </div>
        ) : null}
        {hasChips ? (
          <InputGroupAddon
            align="block-start"
            className="cursor-default flex-wrap gap-1.5 px-3 pt-2.5"
          >
            <PuzzleRefChips refs={mentions.refs} onRemove={mentions.removeRef} />
            <TextAttachmentChips
              attachments={attachments}
              onRemove={(id) =>
                setAttachments((current) => current.filter((item) => item.id !== id))
              }
              onUnwrap={unwrapAttachment}
            />
            <ComposerImageChips
              images={imageAttachments.images}
              onRemove={imageAttachments.remove}
              onRetry={imageAttachments.retry}
              onUploadedLoad={imageAttachments.releasePreview}
            />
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
          onPaste={handlePaste}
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
              finishing={voiceFinish}
              onCancel={voice.cancel}
              onFinish={finishVoice}
            />
          ) : (
            <VoiceMicButton status={voice.status} onStart={startVoice} className="ml-auto" />
          )}
          {voiceActive ? null : (
            <>
              <AttachButton
                readingFiles={readingFiles > 0}
                uploading={imageAttachments.uploading}
                onClick={() => fileInputRef.current?.click()}
              />
              <Tooltip>
                <TooltipTrigger
                  render={
                    <InputGroupButton
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      className="rounded-full text-foreground/80 hover:text-foreground"
                      aria-label="Mention a puzzle or collection"
                      onClick={mentions.startMention}
                    />
                  }
                >
                  <AtSignIcon />
                </TooltipTrigger>
                <TooltipContent>Mention a puzzle or collection (@)</TooltipContent>
              </Tooltip>
            </>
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
                      className="rounded-full transition-opacity duration-200 disabled:opacity-45"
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
              className="rounded-full transition-opacity duration-200 disabled:opacity-45"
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
