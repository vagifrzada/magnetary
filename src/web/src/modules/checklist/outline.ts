import { MAX_SUB_ITEMS, type SubItemNode } from '@magnetary/shared';

/** One box of an outline editor: its text and how far it is indented (0 is the outermost level). */
export type OutlineRow = { key: number; text: string; level: number };

/** Nodes as rows, each indented one level more than its parent, starting at `level`. */
export function rowsOfNodes(nodes: readonly SubItemNode[], nextKey: () => number, level = 0): OutlineRow[] {
  return nodes.flatMap((node) => [
    { key: nextKey(), text: node.text, level },
    ...rowsOfNodes(node.subItems ?? [], nextKey, level + 1),
  ]);
}

/**
 * The tree the rows stand for: spaces around each text go and blank rows are no node. A row belongs under the
 * nearest row above it that is one level out; one indented further than that is moved out to fit. A list that is full
 * (MAX_SUB_ITEMS) takes no more: the row joins the level above instead.
 */
export function nodesOfRows(rows: readonly OutlineRow[]): SubItemNode[] {
  const top: SubItemNode[] = [];
  // The open node at each level, which takes the rows indented under it.
  const open: SubItemNode[] = [];
  for (const row of rows) {
    const text = row.text.trim();
    if (text === '') continue;
    let level = Math.min(row.level, open.length);
    while (level > 0 && (open[level - 1]!.subItems?.length ?? 0) >= MAX_SUB_ITEMS) level -= 1;
    const node: SubItemNode = { text };
    if (level === 0) top.push(node);
    else (open[level - 1]!.subItems ??= []).push(node);
    open.length = level;
    open.push(node);
  }
  return top;
}

/**
 * The rows with the row at `index` and the rows under it moved `delta` levels in or out. Null when that can't be done:
 * the row would go further in than one level past the row above it, or out past the edge, or a row under it would go
 * past `maxLevel`.
 */
export function shiftRow(
  rows: readonly OutlineRow[],
  index: number,
  delta: number,
  maxLevel: number,
): OutlineRow[] | null {
  const row = rows[index];
  if (!row || index === 0) return null;
  const level = row.level + delta;
  if (level < 0 || level > rows[index - 1]!.level + 1) return null;
  // The rows under it go with it, but not the empty box at the end, which only waits for the next row.
  const last = rows.at(-1)!.text === '' ? rows.length - 1 : rows.length;
  let end = index + 1;
  while (end < last && rows[end]!.level > row.level) end += 1;
  const branch = rows.slice(index, end);
  if (branch.some((r) => r.level + delta > maxLevel)) return null;
  return [...rows.slice(0, index), ...branch.map((r) => ({ ...r, level: r.level + delta })), ...rows.slice(end)];
}

/** Each row at most one level further in than the row above it, and the first at the outermost level. */
export function settleLevels(rows: readonly OutlineRow[]): OutlineRow[] {
  let previous = -1;
  return rows.map((row) => {
    const level = Math.max(0, Math.min(row.level, previous + 1));
    previous = level;
    return level === row.level ? row : { ...row, level };
  });
}

/** A row with the rows nested under it. */
export type OutlineBranch = { row: OutlineRow; children: OutlineBranch[] };

/** The rows as the tree they draw: each row with the rows under it. The levels must be settled. */
export function branchesOf(rows: readonly OutlineRow[]): OutlineBranch[] {
  const top: OutlineBranch[] = [];
  const open: OutlineBranch[] = [];
  for (const row of rows) {
    const level = Math.min(row.level, open.length);
    const branch: OutlineBranch = { row, children: [] };
    (level === 0 ? top : open[level - 1]!.children).push(branch);
    open.length = level;
    open.push(branch);
  }
  return top;
}

function rowsOfBranches(branches: readonly OutlineBranch[]): OutlineRow[] {
  return branches.flatMap((branch) => [branch.row, ...rowsOfBranches(branch.children)]);
}

/** The list of branches the row with `key` is one of, or null when no row has that key. */
function siblingsOf(branches: OutlineBranch[], key: number): OutlineBranch[] | null {
  if (branches.some((branch) => branch.row.key === key)) return branches;
  for (const branch of branches) {
    const found = siblingsOf(branch.children, key);
    if (found) return found;
  }
  return null;
}

/**
 * The rows with the siblings of the row with `key` put in the order `keys` gives (siblings it leaves out keep their
 * place after them), each taking the rows under it along. The rows as they were when `key` is unknown.
 */
export function reorderSiblings(rows: readonly OutlineRow[], key: number, keys: readonly number[]): OutlineRow[] {
  const top = branchesOf(rows);
  const list = siblingsOf(top, key);
  if (!list) return [...rows];
  const byKey = new Map(list.map((branch) => [branch.row.key, branch]));
  const ordered = [
    ...keys.flatMap((k) => byKey.get(k) ?? []),
    ...list.filter((branch) => !keys.includes(branch.row.key)),
  ];
  list.splice(0, list.length, ...ordered);
  return rowsOfBranches(top);
}

/**
 * The rows with the row at `index`, and the rows under it, swapped with the sibling before it (-1) or after it (1).
 * Null when it has no sibling there.
 */
export function moveRow(rows: readonly OutlineRow[], index: number, by: -1 | 1): OutlineRow[] | null {
  const row = rows[index];
  if (!row) return null;
  const top = branchesOf(rows);
  const list = siblingsOf(top, row.key)!;
  const at = list.findIndex((branch) => branch.row.key === row.key);
  const other = at + by;
  if (other < 0 || other >= list.length) return null;
  [list[at], list[other]] = [list[other]!, list[at]!];
  return rowsOfBranches(top);
}

/**
 * Names for sub-items among their siblings that stay the same when they are reordered: the text, and which one of
 * that text it is. The server keeps ticks the same way, so two sub-items with one text never trade places.
 */
export function siblingIds(list: readonly { text: string }[]): string[] {
  const seen = new Map<string, number>();
  return list.map((sub) => {
    const n = seen.get(sub.text) ?? 0;
    seen.set(sub.text, n + 1);
    return `${n}:${sub.text}`;
  });
}
