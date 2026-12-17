import type { ErrorRequestHandler } from 'express';
import { z } from 'zod';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details?: unknown,
  ) {
    super(code);
    this.name = new.target.name;
  }
}

/** Postgres reports a unique index violation as SQLSTATE 23505; Drizzle wraps it in `cause`. */
export function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } } | null;
  return (e?.cause?.code ?? e?.code) === '23505';
}

/** body-parser errors (malformed JSON, body too large) carry a 4xx status and a type. */
function bodyParserError(error: unknown): { status: number; code: string } | null {
  const e = error as { status?: unknown; type?: unknown; expose?: unknown } | null;
  if (typeof e?.status !== 'number' || e.status < 400 || e.status >= 500 || e.expose !== true) return null;
  return { status: e.status, code: e.type === 'entity.parse.failed' ? 'invalid_json' : 'bad_request' };
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof z.ZodError) {
    res.status(400).json({ error: 'validation', issues: error.issues });
    return;
  }
  if (error instanceof HttpError) {
    const body = error.details === undefined ? { error: error.code } : { error: error.code, details: error.details };
    res.status(error.status).json(body);
    return;
  }
  const clientError = bodyParserError(error);
  if (clientError) {
    res.status(clientError.status).json({ error: clientError.code });
    return;
  }
  console.error(error);
  res.status(500).json({ error: 'internal' });
};
