import { and, asc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { HttpError } from '../../errors';
import { ensureDay, insertMissingDayRows } from './lists';
import { checklistTemplateItems as items, checklistTemplates as templates, dayItems } from './schema';

/**
 * Pours a template's to-dos onto `date` by hand, whatever its schedule, switch or the items' starts: the items not
 * archived, in their order. Items already on the day are skipped; dropped ones come back where they were, unticked.
 * Answers how many to-dos were added or brought back. The day is stored first, so a future day is stored too.
 */
export async function fillFromTemplate(db: Db, date: string, today: string, templateId: string): Promise<number> {
  if (date < today) throw new HttpError(400, 'day_in_past');
  const [template] = await db.select().from(templates).where(eq(templates.id, templateId));
  if (!template) throw new HttpError(404, 'not_found');
  if (template.archivedAt !== null) throw new HttpError(409, 'template_archived');

  await ensureDay(db, date, today, 'act');
  const rows = await db
    .select({ templateItemId: items.id, text: items.text })
    .from(items)
    .where(and(eq(items.templateId, templateId), isNull(items.archivedAt)))
    .orderBy(asc(items.position), asc(items.id));
  const added = await insertMissingDayRows(db, date, rows);
  if (rows.length === 0) return added;
  const restored = await db
    .update(dayItems)
    .set({ droppedAt: null, completedOn: null })
    .where(
      and(
        eq(dayItems.createdFor, date),
        isNotNull(dayItems.droppedAt),
        inArray(
          dayItems.templateItemId,
          rows.map((row) => row.templateItemId),
        ),
      ),
    )
    .returning({ id: dayItems.id });
  return added + restored.length;
}
