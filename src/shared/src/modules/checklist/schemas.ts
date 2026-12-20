import { z } from 'zod';
import { IsoDate, Uuid } from '../../schemas';
import { DaySchedule } from '../../schedules';
import { SubItemPath, SubItemsInput, type SubItemNode } from './subItems';

export const DayItemText = z.string().trim().min(1).max(200);

export const DayItemCreate = z.object({ id: Uuid.optional(), text: DayItemText });
export type DayItemCreate = z.infer<typeof DayItemCreate>;

/**
 * With `sub` (a sub-item's path, or its index in the to-do's list), `done` ticks that sub-item and everything under
 * it; without it, `done` ticks the to-do and all its sub-items. `subItems` replaces the day's sub-items: one kept with
 * the same text among its siblings keeps its tick, a new one starts unticked.
 */
export const DayItemPatch = z
  .object({
    text: DayItemText,
    subItems: SubItemsInput,
    done: z.boolean(),
    on: IsoDate,
    sub: SubItemPath,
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
export const TemplateItemInput = z.union([DayItemText, z.strictObject({ text: DayItemText, subItems: SubItemsInput })]);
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
  subItems: SubItemsInput.optional(),
});
export type TemplateItemCreate = z.infer<typeof TemplateItemCreate>;

/** An item is edited or deleted, never archived (only a whole template is). */
export const TemplateItemPatch = z.strictObject({ text: DayItemText, subItems: SubItemsInput }).partial();
export type TemplateItemPatch = z.infer<typeof TemplateItemPatch>;

export const FillBody = z.strictObject({ templateId: Uuid });
export type FillBody = z.infer<typeof FillBody>;

export const TemplatesQuery = z.object({ all: z.literal('1').optional() });
export type TemplatesQuery = z.infer<typeof TemplatesQuery>;

/** The text and sub-items of a new template's item, whichever form it was sent in. */
export function templateItemParts(item: TemplateItemInput): { text: string; subItems: SubItemNode[] } {
  return typeof item === 'string' ? { text: item, subItems: [] } : item;
}
