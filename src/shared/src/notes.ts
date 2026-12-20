import { z } from 'zod';

export const NOTE_MAX_LENGTH = 5000;
/**
 * `baseUpdatedAt` is the note's `updatedAt` the text was typed over (null: there was no note). Only offline mode sends
 * it; when the stored note's `updatedAt` differs, the save answers 409 `note_conflict` with `{ body, updatedAt }` of
 * the stored note, so a queued save never overwrites a newer note silently. Without it the save always wins.
 */
export const NoteBody = z.object({
  body: z.string().max(NOTE_MAX_LENGTH),
  baseUpdatedAt: z.string().datetime({ offset: true }).nullable().optional(),
});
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
const HEADING_CLOSE = /\s+#+$/;
const SETEXT = /^(?:=+|-+)$/;
const TABLE_DELIMITER = /^\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?$/;

/** An HTML tag or comment with the spaces around it. Angle brackets that are not tag-shaped stay as typed. */
const TAG = /( ?)(?:<\/?[A-Za-z][\w-]*(?:\s[^<>]*)?\/?>|<!--.*?-->)( ?)/g;

/** Block marks at the start of a line: quotes, then a list marker and its task box, then a heading. */
function stripBlockMarks(line: string): string {
  let rest = line;
  while (QUOTE.test(rest)) rest = rest.replace(QUOTE, '').trimStart();
  if (LIST_MARKER.test(rest)) rest = rest.replace(LIST_MARKER, '').replace(TASK_MARKER, '');
  return HEADING.test(rest) ? rest.replace(HEADING, '').replace(HEADING_CLOSE, '') : rest;
}

/** Emphasis, code and link marks inside a line. A single `*` or `_` counts only when it wraps text at word edges. */
function stripInlineMarks(line: string): string {
  return line
    .replace(/!\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
    .replace(/\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
    .replace(/<([A-Za-z][A-Za-z0-9+.-]*:[^\s<>]*)>/g, '$1')
    .replace(/<([^\s<>@]+@[^\s<>@]+)>/g, '$1')
    .replace(TAG, (_tag, before: string, after: string) => (before && after ? ' ' : before + after))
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
  line.replace(/[\ue000-\ue0ff]/g, (char) => ESCAPABLE[char.charCodeAt(0) - ESCAPE_BASE] ?? char);

/** The inline marks of one line or table cell, with escapes undone. */
const cleanInline = (text: string): string => unescape(stripInlineMarks(text)).trim();

/** A table row's cells, each cleaned and joined with a space. Escaped pipes are already swapped out. */
const tableCells = (line: string): string =>
  line
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cleanInline(cell.trim()))
    .filter((cell) => cell !== '')
    .join(' ');

/**
 * The note's non-empty lines as plain text: heading, list, task and quote markers, emphasis and code marks, link
 * targets and HTML tags removed; fence, rule, setext underline and table delimiter lines dropped; table cells joined
 * with a space; backslash escapes undone.
 */
export function noteLines(markdown: string): string[] {
  const lines: string[] = [];
  const raws = markdown.split('\n').map((raw) => raw.trim());
  let fenced = false;
  let inTable = false;
  let afterText = false;
  raws.forEach((line, index) => {
    if (FENCE.test(line)) {
      fenced = !fenced;
      afterText = false;
      return;
    }
    if (fenced) {
      if (line !== '') lines.push(line);
      return;
    }
    const escaped = escape(line);
    const isDelimiter = escaped.includes('|') && TABLE_DELIMITER.test(escaped);
    const next = escape(raws[index + 1] ?? '');
    const startsTable = escaped.includes('|') && next.includes('|') && TABLE_DELIMITER.test(next);
    const wasText = afterText;
    afterText = false;
    if (isDelimiter) {
      inTable = true;
      return;
    }
    if (inTable && !escaped.includes('|')) inTable = false;
    if (RULE.test(line) || (wasText && SETEXT.test(line))) return;
    inTable ||= startsTable;
    const text =
      inTable && escaped.includes('|')
        ? tableCells(escaped)
        : unescape(stripInlineMarks(stripBlockMarks(escaped).trim())).trim();
    if (text === '') return;
    lines.push(text);
    afterText = true;
  });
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
