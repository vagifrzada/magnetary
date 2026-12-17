import { isIP } from 'node:net';
import { WeatherPlace } from '@magnetary/shared';
import { z } from 'zod';

const URL_BASE = 'https://ipwho.is/';
const FIELDS = 'fields=success,message,city,latitude,longitude,timezone';
const FETCH_TIMEOUT_MS = 5_000;
const FOUND_TTL_MS = 6 * 60 * 60 * 1000;
const MISSED_TTL_MS = 30 * 60 * 1000;

const replySchema = z.object({
  success: z.literal(true),
  city: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  timezone: z.object({ id: z.string() }),
});

/** True for an address that means "this machine or this network", which no IP service can place. */
function isLocalAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number) as [number, number];
    return (
      a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
    );
  }
  const first = parseInt(ip.split(':')[0] || '0', 16);
  return ip === '::1' || (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80;
}

/**
 * Finds the city of a request's IP address with ipwho.is (free, HTTPS, no key). With no usable address (none, or a
 * loopback or private one) it asks for the server's own public address, which is the user's connection when the app runs
 * at home. A found place is remembered for 6 hours and a miss for 30 minutes, per address, so a page load does not call
 * the service. Never throws: a failure is logged once and answers null.
 */
export function createLocator(fetchImpl: typeof fetch, now: () => number = Date.now) {
  const cache = new Map<string, { place: WeatherPlace | null; until: number }>();

  async function lookup(address: string | undefined): Promise<WeatherPlace | null> {
    const response = await fetchImpl(`${URL_BASE}${address ?? ''}?${FIELDS}`, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`ipwho.is answered ${response.status}`);
    const body: unknown = await response.json();
    const reply = replySchema.safeParse(body);
    if (!reply.success) {
      const message = (body as { message?: unknown } | null)?.message;
      throw new Error(typeof message === 'string' ? message : 'unexpected reply');
    }
    const place = WeatherPlace.safeParse({
      name: reply.data.city,
      latitude: reply.data.latitude,
      longitude: reply.data.longitude,
      timeZone: reply.data.timezone.id,
    });
    if (!place.success) throw new Error('unusable place');
    return place.data;
  }

  return async function locate(ip: string | undefined): Promise<WeatherPlace | null> {
    const plain = ip?.replace(/^::ffff:/i, '');
    const address = plain && isIP(plain) !== 0 && !isLocalAddress(plain) ? plain : undefined;
    const key = address ?? '';
    const cached = cache.get(key);
    if (cached && cached.until > now()) return cached.place;
    let place: WeatherPlace | null = null;
    try {
      place = await lookup(address);
    } catch (error) {
      console.error(`[locate] lookup for ${address ?? 'the server address'} failed:`, error);
    }
    cache.set(key, { place, until: now() + (place ? FOUND_TTL_MS : MISSED_TTL_MS) });
    return place;
  };
}
