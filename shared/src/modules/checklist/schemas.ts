import { z } from 'zod';
import { IsoDate, Uuid } from '../../schemas';
import { DaySchedule } from '../../schedules';

export const DayItemText = z.string().trim().min(1).max(200);

export const DayItemCreate = z.object({ text: DayItemText });
export type DayItemCreate = z.infer<typeof DayItemCreate>;

export const DayItemPatch = z.object({ text: DayItemText, done: z.boolean(), on: IsoDate }).partial();
export type DayItemPatch = z.infer<typeof DayItemPatch>;

export const ReorderBody = z.object({ ids: z.array(Uuid) });
export type ReorderBody = z.infer<typeof ReorderBody>;

/** The longest note, day or month. */
export const NOTE_MAX_LENGTH = 5000;

export const NoteBody = z.object({ body: z.string().max(NOTE_MAX_LENGTH) });
export type NoteBody = z.infer<typeof NoteBody>;

export const TemplateName = z.string().trim().min(1).max(60);

export const TemplateCreate = z.strictObject({
  id: Uuid.optional(),
  name: TemplateName,
  schedule: DaySchedule,
  items: z.array(DayItemText),
});
export type TemplateCreate = z.infer<typeof TemplateCreate>;

export const TemplatePatch = z
  .strictObject({ name: TemplateName, schedule: DaySchedule, on: z.boolean(), archived: z.boolean() })
  .partial();
export type TemplatePatch = z.infer<typeof TemplatePatch>;

export const TemplateItemCreate = z.strictObject({ id: Uuid.optional(), text: DayItemText });
export type TemplateItemCreate = z.infer<typeof TemplateItemCreate>;

export const TemplateItemPatch = z.strictObject({ text: DayItemText, archived: z.boolean() }).partial();
export type TemplateItemPatch = z.infer<typeof TemplateItemPatch>;

export const FillBody = z.strictObject({ templateId: Uuid });
export type FillBody = z.infer<typeof FillBody>;

export const TemplatesQuery = z.object({ all: z.literal('1').optional() });
export type TemplatesQuery = z.infer<typeof TemplatesQuery>;
