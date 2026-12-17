import { afterAll } from 'vitest';
import { closeTestDb } from './helpers';

afterAll(async () => {
  await closeTestDb();
});
