import { useCallback, useEffect, useRef, useState } from 'react';
import { nanoid } from 'nanoid';
import { toast } from 'sonner';
import {
  MAX_CHAT_IMAGE_ATTACHMENTS,
  MAX_IMAGE_ATTACHMENTS,
  MAX_IMAGE_INPUT_BYTES,
  formatImageBytes,
  isImageFile,
  nextPastedImageName
} from '~/agents/image_attachments';
import type { ImageAttachmentData } from '~/agents/ui_message';
import { discardAgentImage, uploadAgentImage } from './image_upload';
import { ImageDecodeError, resizeImageForUpload } from './resize_image';

/** An image chip in the composer, from pick/paste/drop through upload. */
export type ComposerImage = {
  id: string;
  name: string;
  status: 'processing' | 'uploading' | 'ready' | 'error';
  /** Object URL of the picked file, shown until the uploaded copy has loaded. */
  previewUrl: string | null;
  /** Set once uploaded. */
  data: ImageAttachmentData | null;
  error?: string;
  /** The picked file, kept for a retry. */
  source: Blob | null;
};

const GENERIC_PASTE_NAME = /^image\.[a-z0-9]+$/i;

const revoke = (url: string | null) => {
  if (url) URL.revokeObjectURL(url);
};

/**
 * Composer image attachments: checks type and size, resizes + uploads each image, and enforces
 * the per-message and per-chat caps (`chatImageCount` = images already sent or queued in the chat).
 */
export function useImageAttachments({ chatImageCount = 0 }: { chatImageCount?: number } = {}) {
  const [images, setImages] = useState<ComposerImage[]>([]);
  const imagesRef = useRef<ComposerImage[]>([]);
  const controllers = useRef(new Map<string, AbortController>());

  const commit = useCallback((next: ComposerImage[]) => {
    imagesRef.current = next;
    setImages(next);
  }, []);

  const patch = useCallback(
    (id: string, change: Partial<ComposerImage>) => {
      commit(imagesRef.current.map((item) => (item.id === id ? { ...item, ...change } : item)));
    },
    [commit]
  );

  const process = useCallback(
    async (id: string, source: Blob) => {
      const controller = new AbortController();
      controllers.current.set(id, controller);
      try {
        patch(id, { status: 'processing', error: undefined });
        const resized = await resizeImageForUpload(source);
        if (controller.signal.aborted) return;
        patch(id, { status: 'uploading' });
        const uploaded = await uploadAgentImage(resized.blob, resized.mediaType, controller.signal);
        const current = imagesRef.current.find((item) => item.id === id);
        if (controller.signal.aborted || !current) {
          discardAgentImage(uploaded.key);
          return;
        }
        patch(id, {
          status: 'ready',
          source: null,
          data: {
            id,
            key: uploaded.key,
            name: current.name,
            mediaType: uploaded.mediaType,
            size: uploaded.size,
            width: resized.width,
            height: resized.height
          }
        });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof ImageDecodeError) {
          const item = imagesRef.current.find((entry) => entry.id === id);
          if (item) {
            revoke(item.previewUrl);
            commit(imagesRef.current.filter((entry) => entry.id !== id));
            toast.error(`This browser can't read “${item.name}”. Try a PNG, JPEG or WebP.`);
          }
          return;
        }
        patch(id, {
          status: 'error',
          error: error instanceof Error ? error.message : 'Upload failed'
        });
      } finally {
        if (controllers.current.get(id) === controller) controllers.current.delete(id);
      }
    },
    [commit, patch]
  );

  /** Add images (already filtered to image files); `pasted` names unnamed clipboard images. */
  const addFiles = useCallback(
    (files: readonly File[], { pasted = false }: { pasted?: boolean } = {}) => {
      const added: ComposerImage[] = [];
      const errors = new Set<string>();
      for (const file of files) {
        const inMessage = imagesRef.current.length + added.length;
        if (inMessage >= MAX_IMAGE_ATTACHMENTS) {
          errors.add(`You can attach up to ${MAX_IMAGE_ATTACHMENTS} images per message.`);
          break;
        }
        if (chatImageCount + inMessage >= MAX_CHAT_IMAGE_ATTACHMENTS) {
          errors.add(
            `A chat can hold at most ${MAX_CHAT_IMAGE_ATTACHMENTS} images; start a new chat to attach more.`
          );
          break;
        }
        if (!isImageFile(file)) {
          errors.add(`“${file.name}” is not a supported image (PNG, JPEG, WebP, GIF).`);
          continue;
        }
        if (file.size > MAX_IMAGE_INPUT_BYTES) {
          errors.add(
            `“${file.name}” is ${formatImageBytes(file.size)} (max ${formatImageBytes(MAX_IMAGE_INPUT_BYTES)}).`
          );
          continue;
        }
        // Screenshots paste as a generic `image.png`: give them a numbered name instead.
        const name =
          !file.name || (pasted && GENERIC_PASTE_NAME.test(file.name))
            ? nextPastedImageName([...imagesRef.current, ...added])
            : file.name.slice(0, 200);
        added.push({
          id: nanoid(12),
          name,
          status: 'processing',
          previewUrl: URL.createObjectURL(file),
          data: null,
          source: file
        });
      }
      for (const message of errors) toast.error(message);
      if (added.length === 0) return;
      commit([...imagesRef.current, ...added]);
      for (const item of added) void process(item.id, item.source!);
    },
    [chatImageCount, commit, process]
  );

  const remove = useCallback(
    (id: string) => {
      const item = imagesRef.current.find((entry) => entry.id === id);
      if (!item) return;
      controllers.current.get(id)?.abort();
      controllers.current.delete(id);
      revoke(item.previewUrl);
      if (item.data) discardAgentImage(item.data.key);
      commit(imagesRef.current.filter((entry) => entry.id !== id));
    },
    [commit]
  );

  const retry = useCallback(
    (id: string) => {
      const item = imagesRef.current.find((entry) => entry.id === id);
      if (!item?.source || item.status !== 'error') return;
      void process(id, item.source);
    },
    [process]
  );

  /** The uploaded copy has loaded: the local preview is no longer needed. */
  const releasePreview = useCallback(
    (id: string) => {
      const item = imagesRef.current.find((entry) => entry.id === id);
      if (!item?.previewUrl || item.status !== 'ready') return;
      revoke(item.previewUrl);
      patch(id, { previewUrl: null });
    },
    [patch]
  );

  /** Replace the chips with already-uploaded images (a queued draft put back for editing). */
  const restore = useCallback(
    (data: readonly ImageAttachmentData[]) => {
      const keep = new Set(data.map((image) => image.key));
      for (const item of imagesRef.current) {
        controllers.current.get(item.id)?.abort();
        revoke(item.previewUrl);
        // Replaced chips were never sent.
        if (item.data && !keep.has(item.data.key)) discardAgentImage(item.data.key);
      }
      controllers.current.clear();
      commit(
        data.map((image) => ({
          id: image.id,
          name: image.name,
          status: 'ready' as const,
          previewUrl: null,
          data: image,
          source: null
        }))
      );
    },
    [commit]
  );

  /** Hand the uploaded images to a message being sent and clear the chips (no discard). */
  const take = useCallback((): ImageAttachmentData[] => {
    const ready = imagesRef.current.flatMap((item) => (item.data ? [item.data] : []));
    for (const item of imagesRef.current) revoke(item.previewUrl);
    commit([]);
    return ready;
  }, [commit]);

  // Unmount: revoke previews and stop in-flight work (unsent uploads expire server-side).
  useEffect(() => {
    const active = controllers.current;
    return () => {
      for (const controller of active.values()) controller.abort();
      for (const item of imagesRef.current) revoke(item.previewUrl);
    };
  }, []);

  const uploading = images.some(
    (item) => item.status === 'processing' || item.status === 'uploading'
  );
  const failed = images.some((item) => item.status === 'error');
  const ready = images.flatMap((item) => (item.data ? [item.data] : []));

  return {
    images,
    ready,
    uploading,
    failed,
    addFiles,
    remove,
    retry,
    releasePreview,
    restore,
    take
  };
}
