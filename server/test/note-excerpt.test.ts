import { describe, expect, it } from 'vitest';
import { noteExcerpt } from '../src/modules/checklist/tiles';

describe('noteExcerpt', () => {
  it('gives the first three non-empty lines, trimmed, and says more was left out', () => {
    expect(noteExcerpt('  one  \n\ntwo\n   \nthree\nfour\nfive')).toEqual({ excerpt: 'one\ntwo\nthree', more: true });
  });

  it('gives a short note whole, with no more', () => {
    expect(noteExcerpt('Çay, şəkər\nğ, ı, ü')).toEqual({ excerpt: 'Çay, şəkər\nğ, ı, ü', more: false });
    expect(noteExcerpt('a\nb\nc')).toEqual({ excerpt: 'a\nb\nc', more: false });
  });

  it('cuts a long line at the last space within 160 characters and ends it with …', () => {
    const line = Array.from({ length: 40 }, (_, i) => `word${i}`.padEnd(4 + (i % 3), 'x')).join(' ');
    expect(line.length).toBeGreaterThan(200);
    const { excerpt, more } = noteExcerpt(line);

    expect(more).toBe(true);
    expect(excerpt.endsWith('…')).toBe(true);
    const kept = excerpt.slice(0, -1);
    expect(kept.length).toBeLessThanOrEqual(160);
    expect(line.startsWith(kept)).toBe(true);
    // It stopped at a word end: the next character of the note is the space.
    expect(line[kept.length]).toBe(' ');
    // And as late as it could: the next word would not have fit.
    expect(line.indexOf(' ', kept.length + 1) === -1 || line.indexOf(' ', kept.length + 1) > 160).toBe(true);
  });

  it('cuts a long word with no space at 160 characters', () => {
    expect(noteExcerpt('x'.repeat(200))).toEqual({ excerpt: `${'x'.repeat(160)}…`, more: true });
  });

  it('keeps a note of exactly 160 characters whole', () => {
    const exact = `${'a'.repeat(79)} ${'b'.repeat(80)}`;
    expect(exact).toHaveLength(160);
    expect(noteExcerpt(exact)).toEqual({ excerpt: exact, more: false });
  });

  it('gives nothing for an empty or blank note', () => {
    expect(noteExcerpt('')).toEqual({ excerpt: '', more: false });
    expect(noteExcerpt('  \n \n')).toEqual({ excerpt: '', more: false });
  });
});
