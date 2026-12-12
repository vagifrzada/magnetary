import { z } from 'zod';
import { IsoDate, Uuid } from '../../schemas';
import { DaySchedule } from '../../schedules';

export const DayItemText = z.string().trim().min(1).max(200);

export const DayItemCreate = z.object({ text: DayItemText });
export type DayItemCreate = z.infer<typeof DayItemCreate>;

/** Most sub-items one to-do can have. */
export const MAX_SUB_ITEMS = 30;
/** A to-do's sub-items, one level deep, in order. */
export const SubItemTexts = z.array(DayItemText).max(MAX_SUB_ITEMS);

/**
 * With `sub`, `done` ticks that one sub-item; without it, `done` ticks the to-do and all its sub-items. `subItems`
 * replaces the day's sub-items: one kept with the same text keeps its tick, a new one starts unticked.
 */
export const DayItemPatch = z
  .object({
    text: DayItemText,
    subItems: SubItemTexts,
    done: z.boolean(),
    on: IsoDate,
    sub: z
      .number()
      .int()
      .min(0)
      .max(MAX_SUB_ITEMS - 1),
  })
  .partial()
  .refine((patch) => patch.sub === undefined || patch.done !== undefined, {
    message: 'Say whether the sub-item is done.',
    path: ['done'],
  });
export type DayItemPatch = z.infer<typeof DayItemPatch>;

export const ReorderBody = z.object({ ids: z.array(Uuid) });
export type ReorderBody = z.infer<typeof ReorderBody>;

export const TemplateName = z.string().trim().min(1).max(60);

/** A new template's item: its text alone, or its text with sub-items. */
export const TemplateItemInput = z.union([DayItemText, z.strictObject({ text: DayItemText, subItems: SubItemTexts })]);
export type TemplateItemInput = z.infer<typeof TemplateItemInput>;

export const TemplateCreate = z.strictObject({
  id: Uuid.optional(),
  name: TemplateName,
  schedule: DaySchedule,
  items: z.array(TemplateItemInput),
});
export type TemplateCreate = z.infer<typeof TemplateCreate>;

export const TemplatePatch = z
  .strictObject({ name: TemplateName, schedule: DaySchedule, on: z.boolean(), archived: z.boolean() })
  .partial();
export type TemplatePatch = z.infer<typeof TemplatePatch>;

export const TemplateItemCreate = z.strictObject({
  id: Uuid.optional(),
  text: DayItemText,
  subItems: SubItemTexts.optional(),
});
export type TemplateItemCreate = z.infer<typeof TemplateItemCreate>;

export const TemplateItemPatch = z
  .strictObject({ text: DayItemText, subItems: SubItemTexts, archived: z.boolean() })
  .partial();
export type TemplateItemPatch = z.infer<typeof TemplateItemPatch>;

export const FillBody = z.strictObject({ templateId: Uuid });
export type FillBody = z.infer<typeof FillBody>;

export const TemplatesQuery = z.object({ all: z.literal('1').optional() });
export type TemplatesQuery = z.infer<typeof TemplatesQuery>;

/** The text and sub-items of a new template's item, whichever form it was sent in. */
export function templateItemParts(item: TemplateItemInput): { text: string; subItems: string[] } {
  return typeof item === 'string' ? { text: item, subItems: [] } : item;
}
