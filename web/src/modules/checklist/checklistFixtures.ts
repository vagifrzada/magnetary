import type { DayItemView } from '@magnetary/shared';

/** A stored, open, own to-do; `extra` changes what a test is about (done, carried, a preview). */
export function dayItem(id: string, text: string, extra: Partial<DayItemView> = {}): DayItemView {
  return { id, text, done: false, carriedFrom: null, templateItemId: null, preview: false, ...extra };
}
