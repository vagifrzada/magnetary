import request from 'supertest';
import { beforeEach, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { loggedInAgent, resetDb, testDeps } from './helpers';

// Each module router is replaced by one that answers a marker on a path it owns,
// so these tests pin the prefix every module is mounted at.
const { markerRouter } = vi.hoisted(() => ({
  markerRouter: async (module: string, path: string) => {
    const { Router } = await import('express');
    return () => Router().get(path, (_req, res) => void res.json({ module }));
  },
}));

vi.mock('../src/categories/routes', async () => ({ categoriesRouter: await markerRouter('categories', '/') }));
vi.mock('../src/accounts/routes', async () => ({ accountsRouter: await markerRouter('accounts', '/') }));
vi.mock('../src/transactions/routes', async () => ({ transactionsRouter: await markerRouter('transactions', '/transactions') }));
vi.mock('../src/days/routes', async () => ({ daysRouter: await markerRouter('days', '/days/:date') }));
vi.mock('../src/bills/routes', async () => ({ billsRouter: await markerRouter('bills', '/') }));
vi.mock('../src/board/routes', async () => ({ boardRouter: await markerRouter('board', '/') }));
vi.mock('../src/reports/routes', async () => ({ reportsRouter: await markerRouter('reports', '/spending') }));
vi.mock('../src/wallets/routes', async () => ({ walletsRouter: await markerRouter('wallets', '/wallets') }));

const mounts: [path: string, module: string][] = [
  ['/api/categories', 'categories'],
  ['/api/accounts', 'accounts'],
  ['/api/transactions', 'transactions'],
  ['/api/days/2026-12-08', 'days'],
  ['/api/bills', 'bills'],
  ['/api/board', 'board'],
  ['/api/spending', 'reports'],
  ['/api/wallets', 'wallets'],
];

beforeEach(async () => {
  await resetDb((await testDeps()).db);
});

it.each(mounts)('routes %s to the %s router for a logged-in user', async (path, module) => {
  const agent = await loggedInAgent(createApp(await testDeps()));
  const res = await agent.get(path);
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ module });
});

it.each(mounts)('guards %s behind the session check', async (path) => {
  const res = await request(createApp(await testDeps())).get(path);
  expect(res.status).toBe(401);
});
