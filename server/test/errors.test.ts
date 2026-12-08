import express from 'express';
import request from 'supertest';
import { afterEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { errorHandler, HttpError } from '../src/errors';

function appThrowing(error: unknown) {
  const app = express();
  app.use(express.json());
  app.post('/boom', async () => {
    throw error;
  });
  app.use(errorHandler);
  return app;
}

afterEach(() => {
  vi.restoreAllMocks();
});

it('maps a ZodError to 400 with its issues', async () => {
  const parsed = z.object({ name: z.string() }).safeParse({});
  const res = await request(appThrowing(parsed.error)).post('/boom');
  expect(res.status).toBe(400);
  expect(res.body.error).toBe('validation');
  expect(res.body.issues).toEqual([expect.objectContaining({ path: ['name'] })]);
});

it('maps an HttpError to its status and code', async () => {
  const res = await request(appThrowing(new HttpError(409, 'duplicate_name'))).post('/boom');
  expect(res.status).toBe(409);
  expect(res.body).toEqual({ error: 'duplicate_name' });
});

it('includes HttpError details when given', async () => {
  const res = await request(appThrowing(new HttpError(400, 'bad_thing', { field: 'x' }))).post('/boom');
  expect(res.status).toBe(400);
  expect(res.body).toEqual({ error: 'bad_thing', details: { field: 'x' } });
});

it('keeps the HttpError status and code on subclasses', () => {
  class RatesMissing extends HttpError {
    constructor() {
      super(503, 'rates_missing');
    }
  }
  const error = new RatesMissing();
  expect(error).toBeInstanceOf(HttpError);
  expect(error.status).toBe(503);
  expect(error.code).toBe('rates_missing');
  expect(error.name).toBe('RatesMissing');
});

it('maps an unknown error to 500 and logs it', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const res = await request(appThrowing(new Error('kaboom'))).post('/boom');
  expect(res.status).toBe(500);
  expect(res.body).toEqual({ error: 'internal' });
  expect(log).toHaveBeenCalledOnce();
});

it('answers 400 for a malformed JSON body', async () => {
  const res = await request(appThrowing(new Error('unreachable')))
    .post('/boom')
    .set('content-type', 'application/json')
    .send('{"name":');
  expect(res.status).toBe(400);
  expect(res.body).toEqual({ error: 'invalid_json' });
});
