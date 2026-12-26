import { z } from 'zod';

// A to-do's sub-items form a tree: a sub-item can have sub-items of its own, down to MAX_SUB_DEPTH levels under the
// to-do, so a list is at most three levels deep with the to-do itself. Ticks follow the tree: ticking a node ticks
// everything under it, and a node with sub-items is done exactly while all of them are.

/** Most sub-items one list (a to-do's, or a sub-item's) can have. */
export const MAX_SUB_ITEMS = 30;
/** Levels of sub-items under a to-do: a sub-item and its own sub-items. */
export const MAX_SUB_DEPTH = 2;

const SubText = z.string().trim().min(1).max(200);

/** A sub-item as a template stores it and an edit sends it: its text and its own sub-items. */
export type SubItemNode = { text: string; subItems?: SubItemNode[] };

/** A sub-item of a day's to-do, with its tick. */
export type SubItemView = { text: string; done: boolean; subItems?: SubItemView[] };

function subItemList(depth: number): z.ZodType<SubItemNode[]> {
  const node = z.union([
    SubText.transform((text): SubItemNode => ({ text })),
    z
      .strictObject({
        text: SubText,
        subItems: (depth > 1 ? subItemList(depth - 1) : z.array(z.never()).max(0)).optional(),
      })
      .transform(({ text, subItems }): SubItemNode => (subItems?.length ? { text, subItems } : { text })),
  ]);
  return z.array(node).max(MAX_SUB_ITEMS) as unknown as z.ZodType<SubItemNode[]>;
}

/** A to-do's sub-items, each its text or `{ text, subItems }`, nested at most MAX_SUB_DEPTH levels. */
export const SubItemsInput = /* @__PURE__ */ subItemList(MAX_SUB_DEPTH);

/** Where a sub-item is: its index in the to-do's list, then in that sub-item's list. */
export const SubItemPath = z.union([
  z
    .number()
    .int()
    .min(0)
    .max(MAX_SUB_ITEMS - 1)
    .transform((index) => [index]),
  z
    .array(
      z
        .number()
        .int()
        .min(0)
        .max(MAX_SUB_ITEMS - 1),
    )
    .min(1)
    .max(MAX_SUB_DEPTH),
]);

/** Sub-items as a template stored them, once a flat list of texts, as nodes. */
export function toSubItemNodes(stored: readonly (string | SubItemNode)[] | undefined): SubItemNode[] {
  return (stored ?? []).map((item) => {
    if (typeof item === 'string') return { text: item };
    const children = toSubItemNodes(item.subItems);
    return children.length > 0 ? { text: item.text, subItems: children } : { text: item.text };
  });
}

/** A day's sub-items without their ticks, as an edit starts from them. */
export function subItemNodesOf(views: readonly SubItemView[] | undefined): SubItemNode[] {
  return (views ?? []).map(({ text, subItems }) =>
    subItems?.length ? { text, subItems: subItemNodesOf(subItems) } : { text },
  );
}

/** Nodes as a day's sub-items, none ticked. */
export function untickedSubItems(nodes: readonly (string | SubItemNode)[] | undefined): SubItemView[] {
  return toSubItemNodes(nodes).map(({ text, subItems }) =>
    subItems?.length ? { text, done: false, subItems: untickedSubItems(subItems) } : { text, done: false },
  );
}

/** Whether two lists have the same texts in the same shape. */
export function sameSubItems(a: readonly SubItemNode[], b: readonly SubItemNode[]): boolean {
  return (
    a.length === b.length &&
    a.every((node, i) => node.text === b[i]!.text && sameSubItems(node.subItems ?? [], b[i]!.subItems ?? []))
  );
}

/** A node with sub-items is done exactly while all of them are; worked out from the leaves up. */
function settle(views: SubItemView[]): SubItemView[] {
  return views.map((view) => {
    if (!view.subItems?.length) return view;
    const subItems = settle(view.subItems);
    return { ...view, subItems, done: subItems.every((sub) => sub.done) };
  });
}

/** Every node ticked or unticked. */
export function tickAll(views: readonly SubItemView[], done: boolean): SubItemView[] {
  return views.map((view) =>
    view.subItems?.length ? { ...view, done, subItems: tickAll(view.subItems, done) } : { ...view, done },
  );
}

/**
 * The node at `path` ticked or unticked with everything under it, and the nodes above it settled. Null when there is
 * no node at `path`.
 */
export function tickSubItem(
  views: readonly SubItemView[],
  path: readonly number[],
  done: boolean,
): SubItemView[] | null {
  const [index, ...rest] = path;
  const target = index === undefined ? undefined : views[index];
  if (!target) return null;
  let changed: SubItemView;
  if (rest.length === 0) {
    changed = target.subItems?.length
      ? { ...target, done, subItems: tickAll(target.subItems, done) }
      : { ...target, done };
  } else {
    const subItems = tickSubItem(target.subItems ?? [], rest, done);
    if (!subItems) return null;
    changed = { ...target, subItems, done: subItems.every((sub) => sub.done) };
  }
  return views.map((view, i) => (i === index ? changed : view));
}

/**
 * The new sub-items, each kept one taking the tick of an old one with the same text among its siblings (and the same
 * for its own sub-items), in order; then the nodes with sub-items are settled.
 */
export function keepSubItemTicks(old: readonly SubItemView[], nodes: readonly SubItemNode[]): SubItemView[] {
  const unused = [...old];
  const kept = nodes.map(({ text, subItems }): SubItemView => {
    const at = unused.findIndex((item) => item.text === text);
    const before = at >= 0 ? unused.splice(at, 1)[0]! : undefined;
    const done = before?.done ?? false;
    if (!subItems?.length) return { text, done };
    return { text, done, subItems: keepSubItemTicks(before?.subItems ?? [], subItems) };
  });
  return settle(kept);
}
