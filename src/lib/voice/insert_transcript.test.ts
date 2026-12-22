import { describe, expect, it } from 'vitest';
import { insertTranscript, readSelection } from './insert_transcript';

describe('insertTranscript', () => {
  it('fills an empty field', () => {
    expect(insertTranscript('', ' hello there ')).toEqual({ text: 'hello there', caret: 11 });
  });

  it('appends at the end when no caret is known', () => {
    expect(insertTranscript('Make two puzzles', 'about rivers')).toEqual({
      text: 'Make two puzzles about rivers',
      caret: 29
    });
  });

  it('does not double the space after trailing whitespace', () => {
    expect(insertTranscript('Hello ', 'world').text).toBe('Hello world');
  });

  it('inserts at the caret without losing the text after it', () => {
    const text = 'Make puzzles about rivers';
    const result = insertTranscript(text, 'three', { start: 5, end: 5 });
    expect(result.text).toBe('Make three puzzles about rivers');
    expect(result.caret).toBe(10);
  });

  it('replaces the selected text', () => {
    const text = 'Make two puzzles';
    expect(insertTranscript(text, 'four', { start: 5, end: 8 }).text).toBe('Make four puzzles');
  });

  it('puts no space before closing punctuation', () => {
    expect(insertTranscript('Hello.', 'world', { start: 5, end: 5 }).text).toBe('Hello world.');
  });

  it('inserts at the start of the field', () => {
    expect(insertTranscript('rivers', 'Puzzles about', { start: 0, end: 0 })).toEqual({
      text: 'Puzzles about rivers',
      caret: 13
    });
  });

  it('clamps a stale selection to the text', () => {
    expect(insertTranscript('abc', 'd', { start: 10, end: 12 }).text).toBe('abc d');
  });

  it('leaves the text alone for an empty take', () => {
    expect(insertTranscript('abc', '   ', { start: 1, end: 2 })).toEqual({ text: 'abc', caret: 2 });
  });
});

describe('readSelection', () => {
  it('reads the caret / selection of a field', () => {
    expect(readSelection({ selectionStart: 2, selectionEnd: 5 })).toEqual({ start: 2, end: 5 });
  });

  it('is null without a field or a caret', () => {
    expect(readSelection(null)).toBeNull();
    expect(readSelection({ selectionStart: null, selectionEnd: null })).toBeNull();
  });
});
