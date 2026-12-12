import type { DaySchedule } from '../../schedules';

// Response views.

/** One sub-item of a to-do: ticked on its own, and all of them ticked tick the to-do. */
export type SubItemView = { text: string; done: boolean };

export type DayItemView = {
  id: string;
  text: string;
  done: boolean;
  /** The date the item was created for when it is carried over from an earlier day. */
  carriedFrom: string | null;
  /** The template item this row was copied from; null for a one-off to-do. */
  templateItemId: string | null;
  /** Not stored yet: a future day's item computed from the templates. Its id is `preview:<templateItemId>`. */
  preview: boolean;
  /** Left out when the to-do has none. */
  subItems?: SubItemView[];
};

export type DayView = {
  date: string;
  items: DayItemView[];
  note: string;
};

/** What filling a day from a template answers: how many to-dos it added or brought back, and the day after. */
export type FillResult = { added: number; day: DayView };

export type TemplateView = {
  id: string;
  name: string;
  schedule: DaySchedule;
  /** Switched on: activeFrom is not null. */
  on: boolean;
  /** Later than today right after switching on; null while switched off. */
  activeFrom: string | null;
  archived: boolean;
  /** Items that are not archived. */
  itemCount: number;
};

export type TemplateItemView = {
  id: string;
  text: string;
  activeFrom: string;
  archived: boolean;
  /** Left out when the item has none. */
  subItems?: string[];
};

/** Items: the active ones by position, then the archived ones by position. */
export type TemplateDetailView = TemplateView & { items: TemplateItemView[] };
