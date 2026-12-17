import type { DayItemView } from './types';

export const CHECKLIST_TILES = {
  greeting: 'checklist-greeting',
  today: 'checklist-today',
  note: 'checklist-note',
} as const;

export type GreetingTile = {
  date: string;
  /** To-dos not ticked today, the carried ones included. */
  open: number;
  total: number;
};

export type TodayTile = { date: string; items: DayItemView[] };

export type NoteTile = {
  date: string;
  /** The note's first three non-empty lines, cut to 160 characters (a cut one ends with …). */
  excerpt: string;
  /** Something was left out. */
  more: boolean;
};
