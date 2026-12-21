import type { DayItemView } from './types';

export const CHECKLIST_TILES = {
  greeting: 'checklist-greeting',
  today: 'checklist-today',
  note: 'checklist-note',
  streak: 'checklist-streak',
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

/** The current streaks of the habits still in use, the longest first. */
export type StreakTile = {
  date: string;
  habits: { templateItemId: string; text: string; current: number; best: number }[];
};
