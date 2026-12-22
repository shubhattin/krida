import { useState } from 'react';
import { AlertCircleIcon, RotateCcwIcon, XIcon } from 'lucide-react';
import { agentImageDisplayUrl, formatImageBytes } from '~/agents/image_attachments';
import type { ImageAttachmentData } from '~/agents/ui_message';
import { Button } from '~/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '~/components/ui/dialog';
import { Spinner } from '~/components/ui/spinner';
import { cn } from '~/lib/utils';
import type { ComposerImage } from './use_image_attachments';

type PreviewTarget = { name: string; src: string; data: ImageAttachmentData | null };

function ImagePreviewDialog({
  preview,
  onClose
}: {
  preview: PreviewTarget | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={preview !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[min(90dvh,56rem)] flex-col gap-0 p-0 sm:max-w-4xl">
        {preview ? (
          <>
            <DialogHeader className="border-b border-border/70 p-4 pr-10">
              <DialogTitle className="truncate text-sm">{preview.name}</DialogTitle>
              <DialogDescription className="text-xs">
                {preview.data
                  ? `${preview.data.width} × ${preview.data.height} · ${formatImageBytes(preview.data.size)}`
                  : 'Uploading…'}
              </DialogDescription>
            </DialogHeader>
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-muted/20 p-4">
              <img
                src={preview.src}
                alt={preview.name}
                className="max-h-[min(70dvh,44rem)] max-w-full rounded-md object-contain"
              />
            </div>
            <DialogFooter className="border-t border-border/70 p-3">
              <Button size="sm" variant="outline" onClick={onClose}>
                Close
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

const THUMB =
  'relative size-14 shrink-0 overflow-hidden rounded-lg border border-border/80 bg-muted/50';

/** Composer image chips: spinner while resizing/uploading, X to remove, retry on failure. */
export function ComposerImageChips({
  images,
  onRemove,
  onRetry,
  onUploadedLoad,
  className
}: {
  images: readonly ComposerImage[];
  onRemove: (id: string) => void;
  onRetry: (id: string) => void;
  /** The uploaded copy finished loading (the local preview can go). */
  onUploadedLoad: (id: string) => void;
  className?: string;
}) {
  const [preview, setPreview] = useState<PreviewTarget | null>(null);
  if (images.length === 0) return null;

  return (
    <>
      <ul aria-label="Attached images" className={cn('flex flex-wrap gap-1.5', className)}>
        {images.map((image) => {
          // Local preview until the uploaded copy loads (the swap keeps the old frame meanwhile).
          const src = image.data ? agentImageDisplayUrl(image.data.key) : image.previewUrl;
          const busy = image.status === 'processing' || image.status === 'uploading';
          return (
            <li key={image.id} className={THUMB}>
              <button
                type="button"
                className="size-full cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title={image.error ? `${image.name}: ${image.error}` : image.name}
                aria-label={`Preview ${image.name}`}
                onClick={() => src && setPreview({ name: image.name, src, data: image.data })}
              >
                {src ? (
                  <img
                    src={src}
                    alt={image.name}
                    className="size-full object-cover"
                    onLoad={image.data ? () => onUploadedLoad(image.id) : undefined}
                  />
                ) : null}
              </button>
              {busy ? (
                <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-background/55">
                  <Spinner className="size-4 text-foreground" />
                </span>
              ) : null}
              {image.status === 'error' ? (
                <span className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 bg-destructive/15 backdrop-blur-[1px]">
                  <AlertCircleIcon className="size-3.5 text-destructive" aria-hidden />
                  <button
                    type="button"
                    aria-label={`Retry ${image.name}`}
                    title={image.error ? `Retry: ${image.error}` : 'Retry'}
                    onClick={() => onRetry(image.id)}
                    className="rounded-md bg-background/90 p-0.5 text-foreground shadow-sm hover:bg-background"
                  >
                    <RotateCcwIcon className="size-3" />
                  </button>
                </span>
              ) : null}
              <button
                type="button"
                aria-label={`Remove ${image.name}`}
                onClick={() => onRemove(image.id)}
                className="absolute top-0.5 right-0.5 rounded-full bg-background/90 p-0.5 text-foreground/80 shadow-sm transition-colors hover:text-foreground"
              >
                <XIcon className="size-3" />
              </button>
            </li>
          );
        })}
      </ul>
      <ImagePreviewDialog preview={preview} onClose={() => setPreview(null)} />
    </>
  );
}

/** Read-only thumbnails in a sent message; click for a larger preview. */
export function MessageImageAttachments({
  images,
  className
}: {
  images: readonly ImageAttachmentData[];
  className?: string;
}) {
  const [preview, setPreview] = useState<PreviewTarget | null>(null);
  if (images.length === 0) return null;

  return (
    <>
      <ul aria-label="Attached images" className={cn('flex flex-wrap gap-1.5', className)}>
        {images.map((image) => {
          const src = agentImageDisplayUrl(image.key);
          return (
            <li key={image.id}>
              <button
                type="button"
                title={image.name}
                aria-label={`Preview ${image.name}`}
                onClick={() => setPreview({ name: image.name, src, data: image })}
                className="block cursor-pointer overflow-hidden rounded-lg border border-border/80 bg-muted/50 transition-colors outline-none hover:border-foreground/25 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <img
                  src={src}
                  alt={image.name}
                  width={image.width}
                  height={image.height}
                  loading="lazy"
                  className="h-28 w-auto max-w-48 object-cover"
                />
              </button>
            </li>
          );
        })}
      </ul>
      <ImagePreviewDialog preview={preview} onClose={() => setPreview(null)} />
    </>
  );
}
