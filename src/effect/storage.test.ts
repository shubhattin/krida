import { describe, expect, it } from 'vitest';
import { ByteLruCache } from './storage';

const bytes = (length: number) => new Uint8Array(length);

describe('ByteLruCache', () => {
  it('evicts the least recently used entries past the byte cap', () => {
    const cache = new ByteLruCache(10);
    cache.set('a', bytes(4));
    cache.set('b', bytes(4));
    // Touch `a` so `b` is the oldest.
    expect(cache.get('a')).toBeDefined();
    cache.set('c', bytes(4));
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBeDefined();
    expect(cache.get('c')).toBeDefined();
    expect(cache.size).toBe(8);
  });

  it('replaces an entry and skips values larger than the cap', () => {
    const cache = new ByteLruCache(10);
    cache.set('a', bytes(4));
    cache.set('a', bytes(6));
    expect(cache.size).toBe(6);
    cache.set('huge', bytes(11));
    expect(cache.get('huge')).toBeUndefined();
    cache.delete('a');
    expect(cache.size).toBe(0);
  });
});
