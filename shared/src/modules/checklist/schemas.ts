import { z } from 'zod';
import { IsoDate, Uuid } from '../../schemas';

const DayItemText = z.string().trim().min(1).max(200);

export const DayItemCreate = z.object({ text: DayItemText });
export type DayItemCreate = z.infer<typeof DayItemCreate>;

export const DayItemPatch = z.object({ text: DayItemText, done: z.boolean(), on: IsoDate }).partial();
export type DayItemPatch = z.infer<typeof DayItemPatch>;

export const ReorderBody = z.object({ ids: z.array(Uuid) });
export type ReorderBody = z.infer<typeof ReorderBody>;

export const NoteBody = z.object({ body: z.string().max(5000) });
export type NoteBody = z.infer<typeof NoteBody>;
