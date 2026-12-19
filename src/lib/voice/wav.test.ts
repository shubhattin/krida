import { describe, expect, it } from 'vitest';
import { encodeWav, formatDuration, frameLevel } from './wav';

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.slice(start, start + length));

describe('encodeWav', () => {
  it('writes a mono 16-bit PCM header', () => {
    const bytes = encodeWav(new Float32Array(10), 16_000);
    const view = new DataView(bytes.buffer);
    expect(bytes.length).toBe(44 + 20);
    expect(ascii(bytes, 0, 4)).toBe('RIFF');
    expect(ascii(bytes, 8, 4)).toBe('WAVE');
    expect(ascii(bytes, 36, 4)).toBe('data');
    expect(view.getUint32(4, true)).toBe(36 + 20);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(16_000);
    expect(view.getUint32(28, true)).toBe(32_000);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(20);
  });

  it('scales and clips samples', () => {
    const view = new DataView(encodeWav(new Float32Array([0, 1, -1, 2, -2]), 8000).buffer);
    expect([0, 1, 2, 3, 4].map((i) => view.getInt16(44 + i * 2, true))).toEqual([
      0, 32767, -32768, 32767, -32768
    ]);
  });
});

describe('frameLevel', () => {
  it('is 0 for silence and 1 for a full-scale square wave', () => {
    expect(frameLevel(new Uint8Array([128, 128, 128]))).toBe(0);
    expect(frameLevel(new Uint8Array([0, 0]))).toBe(1);
    expect(frameLevel(new Uint8Array())).toBe(0);
  });
});

describe('formatDuration', () => {
  it('formats minutes and padded seconds', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(7.9)).toBe('0:07');
    expect(formatDuration(125)).toBe('2:05');
  });
});
