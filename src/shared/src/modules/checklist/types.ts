import type { DaySchedule } from '../../schedules';
import type { SubItemNode, SubItemView } from './subItems';

// Response views.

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
  /**
   * The to-dos put away with Archive checklist on this day, in their order; they show in the day's Archived fold, where
   * they are restored or deleted for good. Always sent by the server; absent in older test fixtures, meaning none.
   */
  archived?: DayItemView[];
  note: string;
  /** The note's last save (ISO), null when the day has no note. Offline saves send it back as `baseUpdatedAt`. Always sent by the server; absent in older test fixtures. */
  noteUpdatedAt?: string | null;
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
  subItems?: SubItemNode[];
};

/** Items: the active ones by position, then the archived ones by position. */
export type TemplateDetailView = TemplateView & { items: TemplateItemView[] };
