import { describe, expect, it } from 'vitest';
import { loadShiki } from '~/lib/highlighter';
import { code_plugin, tokenizeStreamed, type HighlightResult } from '~/lib/streamdown_code';

const SQL =
  "SELECT 'two\nlines' AS a -- note\nFROM puzzles /* open\nclose */ WHERE listed = true;\n";
const THEMES: ['github-light', 'github-dark'] = ['github-light', 'github-dark'];

describe('tokenizeStreamed', () => {
  it('matches tokenizing the whole block, wherever the stream is cut', async () => {
    const shiki = await loadShiki('sql');
    let lines;
    for (let end = 1; end <= SQL.length; end++) {
      const code = SQL.slice(0, end);
      const streamed = tokenizeStreamed(shiki, 'sql', code, lines);
      lines = streamed.lines;
      const whole = shiki.codeToTokens(code, {
        lang: 'sql',
        themes: { light: THEMES[0], dark: THEMES[1] }
      });
      expect(streamed.result.tokens).toEqual(whole.tokens);
    }
  });

  it('starts over when the block is not a continuation', async () => {
    const shiki = await loadShiki('sql');
    const { lines } = tokenizeStreamed(shiki, 'sql', SQL);
    const { result } = tokenizeStreamed(shiki, 'sql', 'SELECT 1', lines);
    expect(result.tokens).toHaveLength(1);
    expect(result.tokens[0]?.[0]?.content).toBe('SELECT');
  });
});

describe('code_plugin', () => {
  const highlight = (code: string) =>
    new Promise<HighlightResult>((resolve) => {
      code_plugin.highlight({ code, language: 'sql', themes: THEMES }, resolve);
    });

  it('returns a finished block synchronously the second time', async () => {
    const first = await highlight(SQL);
    expect(code_plugin.highlight({ code: SQL, language: 'sql', themes: THEMES })).toBe(first);
  });

  it('supports aliases and leaves unlisted languages plain', () => {
    expect(code_plugin.supportsLanguage('ts')).toBe(true);
    expect(code_plugin.supportsLanguage('cobol')).toBe(false);
    expect(code_plugin.highlight({ code: 'x', language: 'cobol', themes: THEMES })).toBeNull();
  });
});
