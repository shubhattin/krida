import { convertToModelMessages, validateUIMessages } from 'ai';
import { describe, expect, it } from 'vitest';
import { PROJECT_S3_ALIAS } from '~/constants';
import {
  IMAGE_MAX_EDGE,
  IMAGE_MAX_PIXELS,
  MAX_CHAT_IMAGE_ATTACHMENTS,
  MAX_IMAGE_ATTACHMENTS,
  MAX_STORED_IMAGE_BYTES,
  agentImageKey,
  collectImageKeys,
  countChatImages,
  fitImageSize,
  image_attachment_schema,
  isAgentImageKey,
  isImageFile,
  messageImageAttachments,
  nextPastedImageName,
  removedImageKeys,
  sniffImageType,
  validateMessageImages
} from './image_attachments';
import { AGENT_DATA_SCHEMAS, createAgentDataPartConverter } from './puzzle_refs';
import type { AgentUIMessage, ImageAttachmentData } from './ui_message';

const PREFIX = `${PROJECT_S3_ALIAS}/agent_chat_images/`;

const makeImage = (overrides: Partial<ImageAttachmentData> = {}): ImageAttachmentData => ({
  id: 'img-1',
  key: `${PREFIX}abcdefghijklmnopqrstu.webp`,
  name: 'grid.png',
  mediaType: 'image/webp',
  size: 120_000,
  width: 1200,
  height: 900,
  ...overrides
});

const userMessage = (id: string, images: ImageAttachmentData[], text = ''): AgentUIMessage => ({
  id,
  role: 'user',
  parts: [
    ...images.map((data) => ({ type: 'data-image_attachment' as const, data })),
    ...(text ? [{ type: 'text' as const, text }] : [])
  ]
});

describe('fitImageSize', () => {
  it('never upscales small images', () => {
    expect(fitImageSize(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitImageSize(1, 1)).toEqual({ width: 1, height: 1 });
  });

  it('fits the long edge within the max edge', () => {
    const size = fitImageSize(4000, 400);
    expect(size.width).toBe(IMAGE_MAX_EDGE);
    expect(size.height).toBe(156);
    expect(fitImageSize(400, 4000).height).toBe(IMAGE_MAX_EDGE);
  });

  it('keeps an exact long-edge fit', () => {
    expect(fitImageSize(3136, 200)).toEqual({ width: 1568, height: 100 });
  });

  it('fits within the pixel budget and keeps the aspect ratio', () => {
    for (const [width, height] of [
      [4032, 3024],
      [3000, 3000],
      [1568, 1568],
      [6000, 4000],
      [1080, 2400]
    ] as const) {
      const size = fitImageSize(width, height);
      expect(size.width * size.height).toBeLessThanOrEqual(IMAGE_MAX_PIXELS);
      expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(IMAGE_MAX_EDGE);
      expect(size.width / size.height).toBeCloseTo(width / height, 1);
    }
    expect(fitImageSize(4032, 3024)).toEqual({ width: 1238, height: 928 });
  });

  it('rejects invalid sizes', () => {
    expect(() => fitImageSize(0, 10)).toThrow(RangeError);
    expect(() => fitImageSize(Number.NaN, 10)).toThrow(RangeError);
  });
});

describe('agent image keys', () => {
  it('accepts only keys under the agent image prefix', () => {
    expect(isAgentImageKey(`${PREFIX}abcdefghij.webp`)).toBe(true);
    expect(isAgentImageKey(`${PREFIX}abc-DEF_123456789.jpg`)).toBe(true);
    expect(isAgentImageKey(agentImageKey('V1StGXR8_Z5jdHi6B-myT', 'image/jpeg'))).toBe(true);
  });

  it('rejects other keys, traversal and bad extensions', () => {
    expect(isAgentImageKey(null)).toBe(false);
    expect(isAgentImageKey(undefined)).toBe(false);
    expect(isAgentImageKey('')).toBe(false);
    expect(isAgentImageKey(`${PREFIX}short.webp`)).toBe(false);
    expect(isAgentImageKey(`${PREFIX}abcdefghij.png`)).toBe(false);
    expect(isAgentImageKey(`${PREFIX}abcdefghij.jpeg`)).toBe(false);
    expect(isAgentImageKey(`${PREFIX}../padavali/image_assets/x.webp`)).toBe(false);
    expect(isAgentImageKey(`${PREFIX}sub/abcdefghij.webp`)).toBe(false);
    expect(isAgentImageKey(`${PROJECT_S3_ALIAS}/padavali/image_assets/abcdefghij.webp`)).toBe(
      false
    );
    expect(isAgentImageKey(`other/agent_chat_images/abcdefghij.webp`)).toBe(false);
    expect(isAgentImageKey(`${PREFIX}${'a'.repeat(65)}.webp`)).toBe(false);
    expect(isAgentImageKey(` ${PREFIX}abcdefghij.webp`)).toBe(false);
  });

  it('builds keys with the extension of the media type', () => {
    expect(agentImageKey('abcdefghij', 'image/webp')).toBe(`${PREFIX}abcdefghij.webp`);
    expect(agentImageKey('abcdefghij', 'image/jpeg')).toBe(`${PREFIX}abcdefghij.jpg`);
  });
});

describe('sniffImageType', () => {
  const bytes = (...values: number[]) => new Uint8Array(values);
  const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));

  it('detects WebP and JPEG by magic bytes', () => {
    expect(sniffImageType(bytes(...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WEBPVP8 ')))).toBe(
      'image/webp'
    );
    expect(sniffImageType(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10))).toBe('image/jpeg');
  });

  it('rejects everything else', () => {
    expect(sniffImageType(bytes())).toBeNull();
    expect(sniffImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBeNull();
    expect(sniffImageType(bytes(...ascii('GIF89a')))).toBeNull();
    expect(sniffImageType(bytes(...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WAVE')))).toBeNull();
    expect(sniffImageType(bytes(0xff, 0xd8))).toBeNull();
    expect(sniffImageType(new TextEncoder().encode('<svg xmlns="..."></svg>'))).toBeNull();
  });
});

describe('isImageFile', () => {
  it('accepts the supported input formats', () => {
    for (const type of ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/heic']) {
      expect(isImageFile({ name: 'x', type })).toBe(true);
    }
    expect(isImageFile({ name: 'IMG_0001.HEIC', type: '' })).toBe(true);
  });

  it('rejects other images and files', () => {
    expect(isImageFile({ name: 'logo.svg', type: 'image/svg+xml' })).toBe(false);
    expect(isImageFile({ name: 'notes.txt', type: 'text/plain' })).toBe(false);
    expect(isImageFile({ name: 'scan.tiff', type: 'image/tiff' })).toBe(false);
  });
});

describe('image_attachment_schema', () => {
  it('accepts a valid part', () => {
    expect(image_attachment_schema.safeParse(makeImage()).success).toBe(true);
  });

  it('rejects bad keys, sizes and dimensions', () => {
    expect(image_attachment_schema.safeParse(makeImage({ key: 'x/y.webp' })).success).toBe(false);
    expect(
      image_attachment_schema.safeParse(makeImage({ size: MAX_STORED_IMAGE_BYTES + 1 })).success
    ).toBe(false);
    expect(image_attachment_schema.safeParse(makeImage({ width: 1569 })).success).toBe(false);
    expect(image_attachment_schema.safeParse(makeImage({ height: 0 })).success).toBe(false);
    expect(image_attachment_schema.safeParse(makeImage({ name: 'a'.repeat(201) })).success).toBe(
      false
    );
  });

  it('is registered for validateUIMessages', async () => {
    const message = userMessage('m1', [makeImage()], 'What is this?');
    await expect(
      validateUIMessages<AgentUIMessage>({ messages: [message], dataSchemas: AGENT_DATA_SCHEMAS })
    ).resolves.toHaveLength(1);
    const bad = userMessage('m2', [makeImage({ key: 'elsewhere/abcdefghij.webp' })]);
    await expect(
      validateUIMessages<AgentUIMessage>({ messages: [bad], dataSchemas: AGENT_DATA_SCHEMAS })
    ).rejects.toThrow();
  });
});

describe('validateMessageImages', () => {
  const image = (index: number) =>
    makeImage({ id: `img-${index}`, key: `${PREFIX}image-key-${index}.webp` });

  it('allows up to the per-message cap', () => {
    expect(validateMessageImages([])).toBeNull();
    const four = Array.from({ length: MAX_IMAGE_ATTACHMENTS }, (_, index) => image(index));
    expect(validateMessageImages(four)).toBeNull();
    expect(validateMessageImages([...four, image(9)])).toMatch(/at most 4 images/);
  });

  it('enforces the per-chat cap including history', () => {
    expect(validateMessageImages([image(1)], MAX_CHAT_IMAGE_ATTACHMENTS - 1)).toBeNull();
    expect(validateMessageImages([image(1)], MAX_CHAT_IMAGE_ATTACHMENTS)).toMatch(/at most 20/);
  });

  it('rejects foreign keys and mismatched media types', () => {
    expect(validateMessageImages([makeImage({ key: 'x/abcdefghij.webp' })])).toMatch(
      /not an uploaded/
    );
    expect(validateMessageImages([makeImage({ mediaType: 'image/jpeg' })])).toMatch(/media type/);
  });
});

describe('image keys across messages', () => {
  const a = makeImage({ id: 'a', key: `${PREFIX}aaaaaaaaaa.webp` });
  const b = makeImage({ id: 'b', key: `${PREFIX}bbbbbbbbbb.webp` });
  const c = makeImage({ id: 'c', key: `${PREFIX}cccccccccc.jpg`, mediaType: 'image/jpeg' });

  it('collects unique keys in order and counts images', () => {
    const messages = [userMessage('1', [a, b]), userMessage('2', [a]), userMessage('3', [c])];
    expect(collectImageKeys(messages)).toEqual([a.key, b.key, c.key]);
    expect(countChatImages(messages)).toBe(4);
    expect(messageImageAttachments(messages[0]!)).toEqual([a, b]);
  });

  it('removedImageKeys returns only keys no kept message uses', () => {
    const before = [userMessage('1', [a]), userMessage('2', [b, c])];
    // Message 2 was edited and kept `c`, dropping `b`; message 1 is unchanged.
    const after = [userMessage('1', [a]), userMessage('2-edited', [c])];
    expect(removedImageKeys(before, after)).toEqual([b.key]);
    expect(removedImageKeys(before, before)).toEqual([]);
    expect(removedImageKeys(before, [])).toEqual([a.key, b.key, c.key]);
    expect(removedImageKeys([], after)).toEqual([]);
  });
});

describe('nextPastedImageName', () => {
  it('numbers pasted images without collisions', () => {
    expect(nextPastedImageName([])).toBe('pasted-image-1.webp');
    expect(nextPastedImageName([{ name: 'pasted-image-1.webp' }])).toBe('pasted-image-2.webp');
  });
});

describe('image parts → model input', () => {
  const present = makeImage({ id: 'p', key: `${PREFIX}presentkey1.webp`, name: 'grid.png' });
  const missing = makeImage({
    id: 'm',
    key: `${PREFIX}missingkey1.jpg`,
    name: 'old.jpg',
    mediaType: 'image/jpeg'
  });
  const bytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  const convert = createAgentDataPartConverter(new Map([[present.key, bytes]]));

  it('turns an image into a file part with its bytes', () => {
    expect(convert({ type: 'data-image_attachment', data: present })).toEqual({
      type: 'file',
      mediaType: 'image/webp',
      data: bytes
    });
  });

  it('falls back to a note when the bytes are missing', () => {
    expect(convert({ type: 'data-image_attachment', data: missing })).toEqual({
      type: 'text',
      text: '(Image "old.jpg" is no longer available.)'
    });
  });

  it('still converts the other data parts', () => {
    const text = convert({
      type: 'data-text_attachment',
      data: { id: 't', name: 'a.txt', media_type: 'text/plain', content: 'hi', size: 2 }
    });
    expect(text).toMatchObject({ type: 'text' });
  });

  it('keeps part order stable and the output identical across turns', async () => {
    const message: AgentUIMessage = {
      id: 'u1',
      role: 'user',
      parts: [
        { type: 'data-image_attachment', data: present },
        { type: 'data-image_attachment', data: missing },
        { type: 'text', text: 'Make a puzzle from these.' }
      ]
    };
    const run = () =>
      convertToModelMessages<AgentUIMessage>([message], {
        convertDataPart: createAgentDataPartConverter(new Map([[present.key, bytes.slice()]]))
      });
    const first = await run();
    expect(first).toHaveLength(1);
    const content = first[0]!.content;
    expect(Array.isArray(content) && content.map((part) => part.type)).toEqual([
      'file',
      'text',
      'text'
    ]);
    expect(JSON.stringify(await run())).toBe(JSON.stringify(first));
  });
});
