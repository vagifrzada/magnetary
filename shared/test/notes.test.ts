import { describe, expect, it } from 'vitest';
import { NOTE_MAX_LENGTH, NoteBody, noteExcerpt, noteLines } from '../src/notes';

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

describe('noteExcerpt on markdown', () => {
  it('shows a note as plain text, three lines at most', () => {
    expect(noteExcerpt('**Buy** milk\n- Call [Elvin](https://x.az)')).toEqual({
      excerpt: 'Buy milk\nCall Elvin',
      more: false,
    });
    expect(noteExcerpt('# Plan\n- a\n- b\n- c')).toEqual({ excerpt: 'Plan\na\nb', more: true });
  });
});

describe('noteLines', () => {
  it('keeps a plain note as it was', () => {
    expect(noteLines('Çay, şəkər, ğ, ı, ü\nCall Elvin')).toEqual(['Çay, şəkər, ğ, ı, ü', 'Call Elvin']);
  });

  it('reads markdown as plain text', () => {
    expect(noteLines('# Plan\n\n- [x] **Call** Elvin\n> Rent goes up in [January](https://bank.az)\n')).toEqual([
      'Plan',
      'Call Elvin',
      'Rent goes up in January',
    ]);
    expect(noteLines('1. ~~Old~~ new\n* `code` here\n---\n![receipt](r.png) and <https://x.az>')).toEqual([
      'Old new',
      'code here',
      'receipt and https://x.az',
    ]);
    expect(noteLines('```js\nconst a = 1;\n```')).toEqual(['const a = 1;']);
    expect(noteLines('Hi <b>there</b>')).toEqual(['Hi there']);
    expect(noteLines('*one* and _two_ and \\*three\\*')).toEqual(['one and two and *three*']);
  });

  it('unwraps an autolink to its address and removes any other angle brackets as a tag', () => {
    expect(noteLines('<mailto:a@b.az> and <https://x.az/a?b=1> and <br/> and <span class="x">y</span>')).toEqual([
      'mailto:a@b.az and https://x.az/a?b=1 and and y',
    ]);
    expect(noteLines('3 < 4 and 5 > 2')).toEqual(['3 < 4 and 5 > 2']);
  });

  it('unwraps an email autolink, removes only tag-shaped input and keeps other angle brackets as typed', () => {
    expect(noteLines('Mail Elvin <elvin@x.az> today')).toEqual(['Mail Elvin elvin@x.az today']);
    expect(noteLines('a <b>bold</b> c')).toEqual(['a bold c']);
    expect(noteLines('x < y and z > w')).toEqual(['x < y and z > w']);
    expect(noteLines('<!-- hidden -->')).toEqual([]);
    expect(noteLines('a <!-- hidden --> b')).toEqual(['a b']);
  });

  it('drops a setext underline, so the line above stays as the heading text', () => {
    expect(noteLines('Plan\n====\nRent\n---\nCall\n--')).toEqual(['Plan', 'Rent', 'Call']);
  });

  it('turns table rows into cells joined with a space and drops the delimiter row', () => {
    expect(noteLines('| Item | Cost |\n|---|---|\n| Rent | **400** |')).toEqual(['Item Cost', 'Rent 400']);
    expect(noteLines('Item | Cost\n:--|--:\nRent | 400\nafter')).toEqual(['Item Cost', 'Rent 400', 'after']);
    expect(noteLines('a \\| b')).toEqual(['a | b']);
  });

  it('removes a closing run of # on a heading and keeps a trailing # in a word', () => {
    expect(noteLines('## Plan ##\n# Big #\n## C#\n#hash #')).toEqual(['Plan', 'Big', 'C#', '#hash #']);
  });

  it('keeps a link whose address has balanced parentheses in one piece', () => {
    expect(noteLines('[doc](https://x.az/a_(b)) next')).toEqual(['doc next']);
    expect(noteLines('![pic](https://x.az/a_(b).png) next')).toEqual(['pic next']);
  });

  it('drops fence and rule lines and strips quote, heading, numbered and task markers', () => {
    expect(noteLines('~~~\ncode\n~~~\n***\n> > deep\n###### Six\n2) two\n+ plus\n- [ ] open\n  - nested')).toEqual([
      'code',
      'deep',
      'Six',
      'two',
      'plus',
      'open',
      'nested',
    ]);
    expect(noteLines('#hashtag and #1')).toEqual(['#hashtag and #1']);
  });

  it('undoes backslash escapes, so an escaped marker stays text', () => {
    expect(noteLines('\\# not a heading\n\\- not a list\na \\\\ b')).toEqual([
      '# not a heading',
      '- not a list',
      'a \\ b',
    ]);
  });

  it('leaves underscores and stars inside words alone', () => {
    expect(noteLines('snake_case_name and 2*3*4')).toEqual(['snake_case_name and 2*3*4']);
  });

  it('gives no lines for a blank note', () => {
    expect(noteLines('   \n\n')).toEqual([]);
    expect(noteLines('')).toEqual([]);
  });
});

describe('NoteBody', () => {
  it('takes up to 5000 characters', () => {
    expect(NOTE_MAX_LENGTH).toBe(5000);
    expect(NoteBody.safeParse({ body: '' }).success).toBe(true);
    expect(NoteBody.safeParse({ body: 'x'.repeat(5000) }).success).toBe(true);
    expect(NoteBody.safeParse({ body: 'x'.repeat(5001) }).success).toBe(false);
  });
});
