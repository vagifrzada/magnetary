import type { TagView } from '@magnetary/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import { mine, type Scope } from '../../scope';
import { tags } from '../schema';

/** The user's tags, each with how many of their transactions carry it. */
export async function listTags(scope: Scope, only?: string): Promise<TagView[]> {
  // Written out in full: inside a subquery Drizzle would print `${tags.id}` unqualified, and it would read as the row's own id.
  const uses = sql<number>`(select count(*) from transactions t where t.user_id = tags.user_id and tags.id = any(t.tag_ids))`;
  const rows = await scope.db
    .select({ id: tags.id, name: tags.name, uses: uses.mapWith(Number) })
    .from(tags)
    .where(and(mine(tags, scope), only ? eq(tags.id, only) : undefined))
    .orderBy(asc(sql`lower(${tags.name})`));
  return rows;
}
