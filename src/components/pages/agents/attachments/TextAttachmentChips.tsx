import { useState } from 'react';
import {
  CornerDownLeftIcon,
  FileCodeIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  XIcon
} from 'lucide-react';
import { countLines, fileExtension, formatAttachmentSize } from '~/agents/text_attachments';
import type { TextAttachmentData } from '~/agents/ui_message';
import { Button } from '~/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '~/components/ui/dialog';
import { cn } from '~/lib/utils';

const CHIP =
  'inline-flex h-7 max-w-64 items-center gap-1.5 rounded-lg border border-border/80 bg-muted/50 pl-2 text-xs font-medium text-foreground';

function AttachmentIcon({ name }: { name: string }) {
  const ext = fileExtension(name);
  if (ext === '.csv' || ext === '.tsv') {
    return (
      <FileSpreadsheetIcon className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
    );
  }
  if (
    ext === '.json' ||
    ext === '.jsonl' ||
    ext === '.xml' ||
    ext === '.yaml' ||
    ext === '.yml' ||
    ext === '.sql' ||
    ext === '.html' ||
    ext === '.htm' ||
    ext === '.css'
  ) {
    return <FileCodeIcon className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400" />;
  }
  return <FileTextIcon className="size-3.5 shrink-0 text-muted-foreground" />;
}

/**
 * Attached plain-text files (or large pastes) as compact chips: removable in the composer,
 * click to inspect full content in a dialog, and pasted chips can be unwrapped back inline.
 */
export function TextAttachmentChips({
  attachments,
  onRemove,
  onUnwrap,
  className
}: {
  attachments: readonly TextAttachmentData[];
  onRemove?: (id: string) => void;
  onUnwrap?: (attachment: TextAttachmentData) => void;
  className?: string;
}) {
  const [preview, setPreview] = useState<TextAttachmentData | null>(null);

  if (attachments.length === 0) return null;

  return (
    <>
      <ul aria-label="Attached text files" className={cn('flex flex-wrap gap-1.5', className)}>
        {attachments.map((file) => {
          const sizeLabel = formatAttachmentSize(file.content.length);
          return (
            <li key={file.id} className="min-w-0">
              <span
                className={cn(
                  CHIP,
                  onRemove ? 'pr-0.5' : 'pr-2 transition-colors hover:border-foreground/25'
                )}
              >
                <button
                  type="button"
                  onClick={() => setPreview(file)}
                  title={`Preview ${file.name} (${sizeLabel})`}
                  className="flex min-w-0 cursor-pointer items-center gap-1.5 text-left outline-none hover:text-primary"
                >
                  <AttachmentIcon name={file.name} />
                  <span className="truncate">{file.name}</span>
                  <span className="shrink-0 text-[10.5px] font-normal text-muted-foreground tabular-nums">
                    {sizeLabel}
                  </span>
                </button>
                {onUnwrap && file.source === 'paste' ? (
                  <button
                    type="button"
                    aria-label={`Insert ${file.name} back into message`}
                    title="Insert back into message box"
                    onClick={() => onUnwrap(file)}
                    className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
                  >
                    <CornerDownLeftIcon className="size-3" />
                  </button>
                ) : null}
                {onRemove ? (
                  <button
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => onRemove(file.id)}
                    className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
                  >
                    <XIcon className="size-3" />
                  </button>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>

      <Dialog open={preview !== null} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="flex max-h-[min(85dvh,48rem)] flex-col gap-0 p-0 sm:max-w-2xl">
          {preview ? (
            <>
              <DialogHeader className="border-b border-border/70 p-4 pr-10">
                <DialogTitle className="flex items-center gap-2 text-sm">
                  <AttachmentIcon name={preview.name} />
                  <span className="truncate">{preview.name}</span>
                </DialogTitle>
                <DialogDescription className="text-xs">
                  {preview.media_type} · {countLines(preview.content).toLocaleString()} lines ·{' '}
                  {preview.content.length.toLocaleString()} characters
                </DialogDescription>
              </DialogHeader>
              <div className="min-h-0 flex-1 overflow-auto bg-muted/20 p-4">
                <pre className="font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-foreground">
                  {preview.content}
                </pre>
              </div>
              <DialogFooter className="border-t border-border/70 p-3">
                {onUnwrap && preview.source === 'paste' ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      onUnwrap(preview);
                      setPreview(null);
                    }}
                  >
                    <CornerDownLeftIcon />
                    Insert into message
                  </Button>
                ) : null}
                <Button size="sm" variant="outline" onClick={() => setPreview(null)}>
                  Close
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
