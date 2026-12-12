/** The account an expense or bill was last paid from, offered first next time. */
export const LAST_ACCOUNT_KEY = 'magnetary.lastAccount';

/** localStorage can throw (private mode, disabled storage, full quota), so reads and writes never do. */
export function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // The choice still applies for this session; it just isn't remembered.
  }
}
