import { mine, type Scope } from '../scope';
import { checklistTemplateItems, checklistTemplates, dayItems } from './schema';
import type { StatsInput } from './stats';

/**
 * Everything the stats count, for one user: every template and item (archived and deleted ones too, which end the
 * days they count on) and every day row. Moments are read as days and minutes in the scope's zone.
 */
export async function loadStatsInput(scope: Scope): Promise<StatsInput> {
  const { clock } = scope;
  const dayOf = (moment: Date | null) => (moment === null ? null : clock.dayOf(moment));
  const earliest = (...moments: (Date | null)[]) => {
    const days = moments.map(dayOf).filter((day): day is string => day !== null);
    return days.length === 0 ? null : days.sort()[0]!;
  };

  const [templates, items, rows] = await Promise.all([
    scope.db
      .select({
        id: checklistTemplates.id,
        name: checklistTemplates.name,
        schedule: checklistTemplates.schedule,
        archivedAt: checklistTemplates.archivedAt,
        deletedAt: checklistTemplates.deletedAt,
      })
      .from(checklistTemplates)
      .where(mine(checklistTemplates, scope)),
    scope.db
      .select({
        id: checklistTemplateItems.id,
        templateId: checklistTemplateItems.templateId,
        text: checklistTemplateItems.text,
        position: checklistTemplateItems.position,
        archivedAt: checklistTemplateItems.archivedAt,
        deletedAt: checklistTemplateItems.deletedAt,
      })
      .from(checklistTemplateItems)
      .where(mine(checklistTemplateItems, scope)),
    scope.db
      .select({
        createdFor: dayItems.createdFor,
        completedOn: dayItems.completedOn,
        completedAt: dayItems.completedAt,
        templateItemId: dayItems.templateItemId,
        droppedAt: dayItems.droppedAt,
        archivedFor: dayItems.archivedFor,
        subItems: dayItems.subItems,
      })
      .from(dayItems)
      .where(mine(dayItems, scope)),
  ]);

  return {
    today: clock.today(),
    templates: templates.map((t) => ({
      id: t.id,
      name: t.name,
      schedule: t.schedule,
      endsOn: earliest(t.archivedAt, t.deletedAt),
    })),
    habits: items.map((item) => ({
      id: item.id,
      templateId: item.templateId,
      text: item.text,
      position: item.position,
      // Items are no longer archived, but rows archived before still end there.
      endsOn: earliest(item.archivedAt, item.deletedAt),
    })),
    rows: rows.map((row) => ({
      createdFor: row.createdFor,
      completedOn: row.completedOn,
      templateItemId: row.templateItemId,
      dropped: row.droppedAt !== null,
      archived: row.archivedFor !== null,
      subItems: row.subItems,
      tickedDay: dayOf(row.completedAt),
      tickedMinute: row.completedAt === null ? null : clock.minuteOf(row.completedAt),
    })),
  };
}
