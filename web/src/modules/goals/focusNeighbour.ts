import { useLayoutEffect, useRef, type RefObject } from 'react';

/** Marks a row for `useFocusNeighbourOnRemoval`; its value is the row's id. */
const FOCUS_ROW = 'data-focus-row';

/**
 * Keeps the keyboard in the list when a row goes (a goal archived, or restored out of the Archived group): if focus
 * was in the row, or in a sheet the row had open, it moves to the next row's `target` (a CSS selector), else the
 * previous row's, else `fallback`. Each row's element carries `data-focus-row` with its id. The neighbour is picked as
 * the row unmounts, while it is still in the page (so after any exit animation), and focused by its id once the commit
 * is over, since the list may have drawn its rows anew. Focus that has meanwhile moved somewhere else is left alone.
 */
export function useFocusNeighbourOnRemoval(
  row: RefObject<HTMLElement | null>,
  target: string,
  fallback: RefObject<HTMLElement | null>,
  sheetOpen = false,
) {
  const ownSheet = useRef(sheetOpen);
  useLayoutEffect(() => {
    ownSheet.current = sheetOpen;
  }, [sheetOpen]);

  useLayoutEffect(() => {
    const element = row.current;
    return () => {
      const list = element?.closest('ul');
      if (!element || !list) return;
      const active = document.activeElement;
      const inOwnSheet = ownSheet.current && active?.closest('[role="dialog"]') != null;
      if (active && active !== document.body && !element.contains(active) && !inOwnSheet) return;
      const rows = [...list.querySelectorAll<HTMLElement>(`[${FOCUS_ROW}]`)];
      const here = rows.indexOf(element);
      const ids = [rows[here + 1], rows[here - 1]].flatMap((other) => other?.getAttribute(FOCUS_ROW) ?? []);
      queueMicrotask(() => {
        // Focus that went to the page as the row left is lost; anywhere else, the person moved it.
        if (document.activeElement !== document.body && document.activeElement !== null) return;
        const neighbour = ids
          .map((id) => document.querySelector<HTMLElement>(`[${FOCUS_ROW}="${id}"] ${target}`))
          .find((found) => found !== null);
        (neighbour ?? fallback.current)?.focus();
      });
    };
  }, [row, target, fallback]);
}
