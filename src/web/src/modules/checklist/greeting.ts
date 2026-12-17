import { tr } from '../../lib/i18n';
import { messages } from './messages';

/** What Home says to open the day: a hello by name for the hour in the app’s time zone, and how many to-dos are left. */
export function greeting(hour: number, open: number, total: number, name: string): { hello: string; line: string } {
  const t = tr(messages);
  const part = hour >= 5 && hour <= 11 ? 'morning' : hour >= 12 && hour <= 17 ? 'afternoon' : 'evening';
  const hello = t.hello(part, name);
  if (total === 0) return { hello, line: t.nothingOnList };
  if (open === 0) return { hello, line: t.allDone };
  return { hello, line: t.thingsLeft(open) };
}
