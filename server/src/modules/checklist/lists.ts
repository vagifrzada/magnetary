import { untickedSubItems, type SubItemNode } from '@magnetary/shared';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import {
  type EnsureMode,
  type EnsureResult,
  ensurePeriod,
  type ListCandidate,
  type PeriodListStore,
} from '../../lists/ensure';
import { mine, type Scope } from '../scope';
import { checklistTemplateItems as items, checklistTemplates as templates, dayItems } from './schema';

export type DayCandidate = ListCandidate & { text: string; subItems: readonly (string | SubItemNode)[] };

/**
 * Stores a day row for each template item that has none on `date` (a dropped row counts as one), after the day's
 * highest position, dropped rows included, in one statement: the unique (template_item_id, created_for) index decides
 * which of several concurrent callers stores a row. Answers how many rows this call stored.
 */
export async function insertMissingDayRows(
  scope: Scope,
  date: string,
  rows: readonly { templateItemId: string; text: string; subItems: readonly (string | SubItemNode)[] }[],
): Promise<number> {
  if (rows.length === 0) return 0;
  const stored = await scope.db
    .insert(dayItems)
    .values(
      rows.map(({ templateItemId, text, subItems }, index) => ({
        userId: scope.userId,
        createdFor: date,
        templateItemId,
        text,
        subItems: untickedSubItems(subItems),
        position: sql`(select coalesce(max(${dayItems.position}), -1) + 1 from ${dayItems} where ${dayItems.userId} = ${scope.userId} and ${dayItems.createdFor} = ${date}) + ${index}`,
      })),
    )
    .onConflictDoNothing({ target: [dayItems.templateItemId, dayItems.createdFor] })
    .returning({ id: dayItems.id });
  return stored.length;
}

/**
 * The day lists' store for the list toolkit. Candidates are the items and templates not archived, ordered by template
 * (created_at, id) then item (position, id); new rows are stored by `insertMissingDayRows`.
 */
export function checklistStore(scope: Scope): PeriodListStore<DayCandidate> {
  return {
    kind: 'day',
    async candidates() {
      const rows = await scope.db
        .select({
          templateItemId: items.id,
          text: items.text,
          subItems: items.subItems,
          schedule: templates.schedule,
          templateFrom: templates.activeFrom,
          itemFrom: items.activeFrom,
        })
        .from(items)
        .innerJoin(templates, and(eq(items.templateId, templates.id), eq(items.userId, templates.userId)))
        .where(
          and(
            mine(items, scope),
            isNull(items.archivedAt),
            isNull(items.deletedAt),
            isNull(templates.archivedAt),
            isNull(templates.deletedAt),
          ),
        )
        .orderBy(asc(templates.createdAt), asc(templates.id), asc(items.position), asc(items.id));
      return rows.map(({ templateFrom, itemFrom, ...row }) => ({
        ...row,
        activeFrom: templateFrom === null ? null : templateFrom > itemFrom ? templateFrom : itemFrom,
      }));
    },
    insertMissing: (key, due) => insertMissingDayRows(scope, key, due),
  };
}

/** Stores the day's missing template to-dos when the day is today (or, when acting, a future day). */
export function ensureDay(
  scope: Scope,
  date: string,
  today: string,
  mode: EnsureMode,
): Promise<EnsureResult<DayCandidate>> {
  return ensurePeriod(checklistStore(scope), date, today, mode);
}
