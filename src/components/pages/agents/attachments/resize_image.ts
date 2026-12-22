import {
  IMAGE_ENCODE_QUALITY,
  MAX_STORED_IMAGE_BYTES,
  fitImageSize,
  type AgentImageMediaType
} from '~/agents/image_attachments';

/** Browser-only: decodes with `createImageBitmap` and encodes with a canvas. */

export type ResizedImage = {
  blob: Blob;
  mediaType: AgentImageMediaType;
  width: number;
  height: number;
};

export class ImageDecodeError extends Error {}

/** Lower qualities tried only when an unusually noisy image is still over the stored cap. */
const FALLBACK_QUALITIES = [0.7, 0.55];

const encode = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

function drawCanvas(bitmap: ImageBitmap, width: number, height: number, opaque: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is not available');
  if (opaque) {
    // JPEG has no alpha: transparent areas would turn black.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, width, height);
  return canvas;
}

/** WebP where the browser can encode it, else JPEG (some Safari versions). */
async function encodeImage(
  bitmap: ImageBitmap,
  width: number,
  height: number,
  quality: number
): Promise<{ blob: Blob; mediaType: AgentImageMediaType } | null> {
  const webp = await encode(drawCanvas(bitmap, width, height, false), 'image/webp', quality);
  if (webp && webp.type === 'image/webp') return { blob: webp, mediaType: 'image/webp' };
  const jpeg = await encode(drawCanvas(bitmap, width, height, true), 'image/jpeg', quality);
  if (jpeg && jpeg.type === 'image/jpeg') return { blob: jpeg, mediaType: 'image/jpeg' };
  return null;
}

/**
 * Resize to fit 1568 px on the long edge and ~1.15 MP (never upscaling), then re-encode, which
 * also strips EXIF/GPS. Phone photos stay upright (`imageOrientation: 'from-image'`); an
 * animated GIF keeps its first frame.
 */
export async function resizeImageForUpload(file: Blob): Promise<ResizedImage> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new ImageDecodeError('This browser cannot read this image format.');
  }
  try {
    const { width, height } = fitImageSize(bitmap.width, bitmap.height);
    for (const quality of [IMAGE_ENCODE_QUALITY, ...FALLBACK_QUALITIES]) {
      const encoded = await encodeImage(bitmap, width, height, quality);
      if (!encoded) throw new Error('Could not encode the image.');
      if (encoded.blob.size <= MAX_STORED_IMAGE_BYTES) return { ...encoded, width, height };
    }
    throw new Error('The image is too detailed to attach, even after resizing.');
  } finally {
    bitmap.close();
  }
}
