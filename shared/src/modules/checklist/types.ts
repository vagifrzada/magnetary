// Response views.

export type DayItemView = {
  id: string;
  text: string;
  done: boolean;
  /** The date the item was created for when it is carried over from an earlier day. */
  carriedFrom: string | null;
};

export type DayView = {
  date: string;
  items: DayItemView[];
  note: string;
};
