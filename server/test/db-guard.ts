/**
 * Why `url` is not a database that may be emptied, or null when it is one: its name must start with magnetary_test
 * and its host must be this machine. Everything that truncates tables (the test helpers, the test global setup,
 * the e2e reset script) asks first.
 */
export function testDatabaseRefusal(url: string): string | null {
  const { hostname, pathname } = new URL(url);
  const name = decodeURIComponent(pathname.slice(1));
  const reasons = [
    ...(name.startsWith('magnetary_test') ? [] : ['the name does not start with magnetary_test']),
    ...(hostname === 'localhost' || hostname === '127.0.0.1' ? [] : ['the host is somewhere else']),
  ];
  if (reasons.length === 0) return null;
  return `Refusing to reset "${name}" on ${hostname}: this empties every table, so it only runs on a database whose name starts with magnetary_test on localhost or 127.0.0.1 (${reasons.join('; ')}). Point TEST_DATABASE_URL (E2E_DATABASE_URL for npm run e2e) at one.`;
}

/** Throws the refusal for `url`, if there is one. */
export function assertTestDatabase(url: string): void {
  const refusal = testDatabaseRefusal(url);
  if (refusal) throw new Error(refusal);
}
