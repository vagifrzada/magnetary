import type { Currency } from '@magnetary/shared';

/** AZN per 1 unit of `code`, as CBAR published it on `date` or the closest earlier bulletin. */
export async function fetchValyutaRate(
  code: Currency,
  date: string,
  fetchImpl: typeof fetch,
): Promise<{ date: string; aznPerUnit: number }> {
  const response = await fetchImpl(`https://valyuta.com/api/calculator/${code}/AZN/${date}`);
  if (!response.ok) throw new Error(`valyuta.com answered HTTP ${response.status} for ${code}`);
  // Unknown codes and bad dates also come back as HTTP 200, so the body decides.
  const payload = (await response.json()) as { error?: unknown; body?: unknown };
  if (payload.error !== undefined) throw new Error(`valyuta.com returned an error for ${code}`);
  const row = Array.isArray(payload.body) ? payload.body[0] : undefined;
  if (!row) throw new Error(`valyuta.com returned no rate for ${code}`);
  const { result, date: rateDate } = row as { result?: unknown; date?: unknown };
  if (
    typeof result !== 'number' ||
    !(result > 0) ||
    typeof rateDate !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(rateDate)
  ) {
    throw new Error(`valyuta.com returned an unusable rate for ${code}`);
  }
  return { date: rateDate, aznPerUnit: result };
}
