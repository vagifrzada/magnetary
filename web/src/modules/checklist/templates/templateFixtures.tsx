import type { TemplateDetailView, TemplateItemView, TemplateView } from '@magnetary/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MotionConfig } from 'motion/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { ToastProvider } from '../../../components/Toast';
import { createQueryClient } from '../../../lib/queryClient';
import { jsonResponse, type Route as ApiRoute } from '../../../test-utils';
import { TemplatePage } from './TemplatePage';
import { TemplatesPage } from './TemplatesPage';

/** "Now" is Tuesday 2026-12-08, 13:00 in Baku. */
export const NOW = new Date('2026-12-08T09:00:00Z');
export const TODAY = '2026-12-08';

export const URLS = {
  all: 'GET /api/checklist/templates?all=1',
  create: 'POST /api/checklist/templates',
  one: (id: string) => `GET /api/checklist/templates/${id}`,
  patch: (id: string) => `PATCH /api/checklist/templates/${id}`,
  addItem: (id: string) => `POST /api/checklist/templates/${id}/items`,
  patchItem: (id: string) => `PATCH /api/checklist/template-items/${id}`,
  removeItem: (id: string) => `DELETE /api/checklist/template-items/${id}`,
  remove: (id: string) => `DELETE /api/checklist/templates/${id}`,
  reorder: (id: string) => `POST /api/checklist/templates/${id}/reorder`,
};

export const MORNING: TemplateView = {
  id: 't-morning',
  name: 'Morning routine',
  schedule: { kind: 'daily' },
  on: true,
  activeFrom: '2026-12-01',
  archived: false,
  itemCount: 2,
};
export const CHORES: TemplateView = {
  id: 't-chores',
  name: 'Weekend chores',
  schedule: { kind: 'weekends' },
  on: false,
  activeFrom: null,
  archived: false,
  itemCount: 1,
};
export const READING: TemplateView = {
  id: 't-reading',
  name: 'Reading',
  schedule: { kind: 'days', days: [1, 3, 5] },
  on: true,
  activeFrom: '2026-12-09',
  archived: false,
  itemCount: 3,
};
export const OLD: TemplateView = {
  id: 't-old',
  name: 'Old routine',
  schedule: { kind: 'weekdays' },
  on: false,
  activeFrom: null,
  archived: true,
  itemCount: 0,
};

export const STRETCH: TemplateItemView = {
  id: 'i-stretch',
  text: 'Stretch',
  activeFrom: '2026-12-01',
  archived: false,
};
export const WATER: TemplateItemView = {
  id: 'i-water',
  text: 'Water the plants',
  activeFrom: '2026-12-01',
  archived: false,
};
export const READ: TemplateItemView = { id: 'i-read', text: 'Read', activeFrom: '2026-12-01', archived: false };

const MORE_ITEMS: TemplateItemView[] = [
  { id: 'i-tidy', text: 'Tidy the desk', activeFrom: '2026-12-01', archived: false },
  { id: 'i-plan', text: 'Plan the day', activeFrom: '2026-12-01', archived: false },
];

/**
 * What every card of the Templates page asks for to preview its items: the template's own page, with as many items
 * as its `itemCount` says (Stretch, Water the plants, Read, Tidy the desk, Plan the day, in that order).
 */
export function previewRoutes(views: TemplateView[]): Record<string, ApiRoute> {
  const pool = [STRETCH, WATER, READ, ...MORE_ITEMS];
  return Object.fromEntries(
    views.map((view) => [URLS.one(view.id), jsonResponse(200, detailOf(view, pool.slice(0, view.itemCount)))]),
  );
}

export function detailOf(view: TemplateView, items: TemplateItemView[]): TemplateDetailView {
  return { ...view, items };
}

/** A detail route that answers with what the test last set, as the server would. */
export function detailServer(initial: TemplateDetailView) {
  let current = initial;
  return {
    route: (() => jsonResponse(200, current)) as ApiRoute,
    set(change: Partial<TemplateDetailView>) {
      current = { ...current, ...change };
    },
  };
}

function Where() {
  const { pathname } = useLocation();
  return <output data-testid="location">{pathname}</output>;
}

export const location = () => screen.getByTestId('location').textContent;

/** The Templates pages under their real addresses, with a stand-in for the Checklist page they link back to. */
export function renderTemplates(entry: string) {
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { ...client.getDefaultOptions().queries, retry: false } });
  return render(
    <QueryClientProvider client={client}>
      <MotionConfig reducedMotion="user">
        <ToastProvider>
          <MemoryRouter initialEntries={[entry]}>
            <Routes>
              <Route path="/checklist" element={<h1>Checklist</h1>} />
              <Route path="/checklist/templates" element={<TemplatesPage />} />
              <Route path="/checklist/templates/:id" element={<TemplatePage />} />
            </Routes>
            <Where />
          </MemoryRouter>
        </ToastProvider>
      </MotionConfig>
    </QueryClientProvider>,
  );
}
