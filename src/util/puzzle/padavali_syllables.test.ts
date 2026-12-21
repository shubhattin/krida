import { describe, expect, it } from 'vitest';
import { splitDevanagariAksharas } from './devanagari_syllables';
import { joinFinalHalant, planPadavaliCells } from './padavali_syllables';

describe('joinFinalHalant', () => {
  it.each([
    ['लक्ष्मीपूजनम्', ['ल', 'क्ष्मी', 'पू', 'ज', 'नम्']],
    ['कलेवरम्', ['क', 'ले', 'व', 'रम्']],
    ['श्रीमान्', ['श्री', 'मान्']],
    ['अहम्', ['अ', 'हम्']],
    ['अम्', ['अम्']]
  ])('joins a simple final halant consonant for %s', (word, expected) => {
    expect(joinFinalHalant(splitDevanagariAksharas(word))).toEqual(expected);
  });

  it.each(['भक्तम्', 'सत्यम्', 'तस्मात्', 'विद्वान्', 'रुद्रम्', 'उक्त्', 'संम्', 'म्', 'रामः', 'राम'])(
    'does not join %s',
    (word) => {
      expect(joinFinalHalant(splitDevanagariAksharas(word))).toBeNull();
    }
  );
});

describe('planPadavaliCells', () => {
  const issue158Words = [
    'लक्ष्मीपूजनम्',
    'रामप्रत्यागमनम्',
    'नरकासुरवधः',
    'सत्यभामाप्रतापः',
    'समुद्रमथनम्',
    'अन्नकूटः'
  ];

  it('keeps final halants in their own cells when grid capacity is available', () => {
    const plan = planPadavaliCells(issue158Words, 42);
    expect(plan.separateTotal).toBe(39);
    expect(plan.total).toBe(39);
    expect(plan.joinedCount).toBe(0);
    expect(plan.joinableCount).toBe(3);
    expect(plan.words.every((entry) => !entry.joined)).toBe(true);
  });

  it('joins only as many simple final halants as needed, longest words first', () => {
    const plan = planPadavaliCells(issue158Words, 38);
    expect(plan.separateTotal).toBe(39);
    expect(plan.total).toBe(38);
    expect(plan.joinedCount).toBe(1);
    expect(plan.words.filter((entry) => entry.joined).map((entry) => entry.word)).toEqual([
      'रामप्रत्यागमनम्'
    ]);
  });

  it('fits the 6×6 issue #158 puzzle by joining its three simple -नम् endings', () => {
    const plan = planPadavaliCells(issue158Words, 36);
    expect(plan.separateTotal).toBe(39);
    expect(plan.total).toBe(36);
    expect(plan.joinedCount).toBe(3);
    expect(plan.unjoinableFinalHalantCount).toBe(0);
  });

  it('keeps heavy conjunct endings separate and tracks them as unjoinable', () => {
    const plan = planPadavaliCells(['भक्तम्', 'सत्यम्', 'अहम्'], 7);
    expect(plan.separateTotal).toBe(9);
    expect(plan.joinableCount).toBe(1);
    expect(plan.joinedCount).toBe(1);
    expect(plan.total).toBe(8);
    expect(plan.unjoinableFinalHalantCount).toBe(2);
    expect(plan.words[0]!.unjoinableFinalHalant).toBe(true);
    expect(plan.words[1]!.unjoinableFinalHalant).toBe(true);
    expect(plan.words[2]!.joined).toBe(true);
  });
});
