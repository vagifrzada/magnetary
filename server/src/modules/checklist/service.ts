import type { DayView } from '@board/shared';
import { eq, lte } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { dayView } from './dayview';
import { dayItems, dayNotes } from './schema';

/** The checklist and note of one day, as `GET /days/:date` answers it. */
export async function dayFor(db: Db, date: string, today: string): Promise<DayView> {
  const items = await db.select().from(dayItems).where(lte(dayItems.createdFor, date));
  const [note] = await db.select().from(dayNotes).where(eq(dayNotes.date, date));
  return { date, items: dayView(items, date, today), note: note?.body ?? '' };
}
