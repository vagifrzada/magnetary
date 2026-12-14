import {
  ReorderBody,
  TemplateCreate,
  TemplateItemCreate,
  TemplateItemPatch,
  TemplatePatch,
  TemplatesQuery,
} from '@magnetary/shared';
import { Router } from 'express';
import { z } from 'zod';
import type { ModuleDeps } from '../types';
import {
  addTemplateItem,
  createTemplate,
  deleteTemplate,
  deleteTemplateItem,
  getTemplate,
  listTemplates,
  patchTemplate,
  patchTemplateItem,
  reorderTemplateItems,
} from './templates';

const IdParam = z.uuid();

/** Mounted by checklistRouter under /api/checklist; owns /templates/... and /template-items/... */
export function templateRoutes(deps: ModuleDeps): Router {
  const { db, clock } = deps;
  const router = Router();

  router.get('/templates', async (req, res) => {
    const { all } = TemplatesQuery.parse(req.query);
    res.json(await listTemplates(db, all === '1'));
  });

  router.post('/templates', async (req, res) => {
    const { view, created } = await createTemplate(db, clock.today(), TemplateCreate.parse(req.body));
    res.status(created ? 201 : 200).json(view);
  });

  router.get('/templates/:id', async (req, res) => {
    res.json(await getTemplate(db, IdParam.parse(req.params.id)));
  });

  router.patch('/templates/:id', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    const patch = TemplatePatch.parse(req.body);
    res.json(await patchTemplate(db, clock.today(), id, patch));
  });

  router.delete('/templates/:id', async (req, res) => {
    await deleteTemplate(db, clock.today(), IdParam.parse(req.params.id));
    res.status(204).end();
  });

  router.post('/templates/:id/items', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    const body = TemplateItemCreate.parse(req.body);
    const { view, created } = await addTemplateItem(db, clock.today(), id, body);
    res.status(created ? 201 : 200).json(view);
  });

  router.post('/templates/:id/reorder', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    const { ids } = ReorderBody.parse(req.body);
    await reorderTemplateItems(db, clock.today(), id, ids);
    res.status(204).end();
  });

  router.patch('/template-items/:id', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    const patch = TemplateItemPatch.parse(req.body);
    res.json(await patchTemplateItem(db, clock.today(), id, patch));
  });

  router.delete('/template-items/:id', async (req, res) => {
    await deleteTemplateItem(db, clock.today(), IdParam.parse(req.params.id));
    res.status(204).end();
  });

  return router;
}
