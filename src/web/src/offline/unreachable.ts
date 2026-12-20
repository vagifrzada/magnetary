import { ApiError } from '../lib/api';

/** The server can't be reached: no answer at all, or a proxy answering for it (502, 504, or a 503 without our code). */
export function isUnreachable(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (error.status === 0) return true;
  if (error.status === 502 || error.status === 504) return true;
  return error.status === 503 && error.code === 'unknown';
}
