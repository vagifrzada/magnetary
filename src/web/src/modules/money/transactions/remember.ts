import { readStorage, writeStorage } from '../../../lib/storage';

export const RECENT_CATEGORIES_KEY = 'magnetary.recentCategories';
const MAX_RECENT = 5;

/** The category ids used last, most recent first. Anything unreadable counts as nothing remembered. */
export function readRecentCategories(): string[] {
  try {
    const stored: unknown = JSON.parse(readStorage(RECENT_CATEGORIES_KEY) ?? '[]');
    return Array.isArray(stored)
      ? stored.filter((id): id is string => typeof id === 'string').slice(0, MAX_RECENT)
      : [];
  } catch {
    return [];
  }
}

export function rememberCategory(id: string): void {
  const rest = readRecentCategories().filter((recent) => recent !== id);
  writeStorage(RECENT_CATEGORIES_KEY, JSON.stringify([id, ...rest].slice(0, MAX_RECENT)));
}
