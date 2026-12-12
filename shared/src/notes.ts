import { z } from 'zod';

export const NOTE_MAX_LENGTH = 5000;
export const NoteBody = z.object({ body: z.string().max(NOTE_MAX_LENGTH) });
export type NoteBody = z.infer<typeof NoteBody>;

/** The first lines of a note shown on its tile. */
const EXCERPT_LINES = 3;
const EXCERPT_CHARS = 160;

/** What a backslash can escape. Each is swapped for a private-use character while the marks are read. */
const ESCAPABLE = '\\`*_{}[]()#+-.!~>|<';
const ESCAPE_BASE = 0xe000;

const FENCE = /^(```|~~~)/;
const RULE = /^([-*_])( *\1){2,}$/;
const QUOTE = /^> ?/;
const LIST_MARKER = /^(?:[-*+]|\d+[.)])\s+/;
const TASK_MARKER = /^\[[ xX]\]\s+/;
const HEADING = /^#{1,6}(?:\s+|$)/;

/** Block marks at the start of a line: quotes, then a list marker and its task box, then a heading. */
function stripBlockMarks(line: string): string {
  let rest = line;
  while (QUOTE.test(rest)) rest = rest.replace(QUOTE, '').trimStart();
  if (LIST_MARKER.test(rest)) rest = rest.replace(LIST_MARKER, '').replace(TASK_MARKER, '');
  return rest.replace(HEADING, '');
}

/** Emphasis, code and link marks inside a line. A single `*` or `_` counts only when it wraps text at word edges. */
function stripInlineMarks(line: string): string {
  return line
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<([A-Za-z][A-Za-z0-9+.-]*:[^\s<>]*)>/g, '$1')
    .replace(/( ?)<\/?[A-Za-z][^<>]*>( ?)/g, (_tag, before: string, after: string) =>
      before && after ? ' ' : before + after,
    )
    .replace(/`+([^`]+)`+/g, '$1')
    .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, '$1')
    .replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, '$1')
    .replace(/(?<!\w)__(?=\S)(.+?)(?<=\S)__(?!\w)/g, '$1')
    .replace(/(?<![\w*])\*(?=\S)(.+?)(?<=\S)\*(?![\w*])/g, '$1')
    .replace(/(?<![\w_])_(?=\S)(.+?)(?<=\S)_(?![\w_])/g, '$1');
}

const escape = (line: string): string =>
  line.replace(/\\(.)/g, (whole, char: string) =>
    ESCAPABLE.includes(char) ? String.fromCharCode(ESCAPE_BASE + ESCAPABLE.indexOf(char)) : whole,
  );

const unescape = (line: string): string =>
  line.replace(/[-]/g, (char) => ESCAPABLE[char.charCodeAt(0) - ESCAPE_BASE] ?? char);

/**
 * The note's non-empty lines as plain text: heading, list, task and quote markers, emphasis and code marks, link
 * targets and HTML tags removed; fence and rule lines dropped; backslash escapes undone.
 */
export function noteLines(markdown: string): string[] {
  const lines: string[] = [];
  let fenced = false;
  for (const raw of markdown.split('\n')) {
    const line = raw.trim();
    if (FENCE.test(line)) {
      fenced = !fenced;
      continue;
    }
    const text = fenced ? line : unescape(stripInlineMarks(stripBlockMarks(escape(line)).trim())).trim();
    if (text === '' || (!fenced && RULE.test(line))) continue;
    lines.push(text);
  }
  return lines;
}

/**
 * The first three lines of `noteLines`, joined with a newline, cut to 160 characters at the last space (and ended with
 * …) when longer. `more` is true when anything was left out.
 */
export function noteExcerpt(markdown: string): { excerpt: string; more: boolean } {
  const lines = noteLines(markdown);
  const joined = lines.slice(0, EXCERPT_LINES).join('\n');
  const leftOut = lines.length > EXCERPT_LINES;
  if (joined.length <= EXCERPT_CHARS) return { excerpt: joined, more: leftOut };
  // One character past the limit, so a space right at the limit ends the cut there.
  const head = joined.slice(0, EXCERPT_CHARS + 1);
  const space = Math.max(head.lastIndexOf(' '), head.lastIndexOf('\n'));
  return { excerpt: `${joined.slice(0, space > 0 ? space : EXCERPT_CHARS).trimEnd()}…`, more: true };
}
