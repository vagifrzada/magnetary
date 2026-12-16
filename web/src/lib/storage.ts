/** Where the account an expense or bill was last paid from is kept, offered first next time. One key for each user, since two people can share a browser. */
export function lastAccountKey(userId: string): string {
  return `magnetary.lastAccount.${userId}`;
}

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
