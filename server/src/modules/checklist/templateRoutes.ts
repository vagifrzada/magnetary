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
import { scopeOf } from '../scope';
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
  const router = Router();

  router.get('/templates', async (req, res) => {
    const { all } = TemplatesQuery.parse(req.query);
    res.json(await listTemplates(scopeOf(req, deps), all === '1'));
  });

  router.post('/templates', async (req, res) => {
    const scope = scopeOf(req, deps);
    const { view, created } = await createTemplate(scope, scope.clock.today(), TemplateCreate.parse(req.body));
    res.status(created ? 201 : 200).json(view);
  });

  router.get('/templates/:id', async (req, res) => {
    res.json(await getTemplate(scopeOf(req, deps), IdParam.parse(req.params.id)));
  });

  router.patch('/templates/:id', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    const patch = TemplatePatch.parse(req.body);
    const scope = scopeOf(req, deps);
    res.json(await patchTemplate(scope, scope.clock.today(), id, patch));
  });

  router.delete('/templates/:id', async (req, res) => {
    const scope = scopeOf(req, deps);
    await deleteTemplate(scope, scope.clock.today(), IdParam.parse(req.params.id));
    res.status(204).end();
  });

  router.post('/templates/:id/items', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    const body = TemplateItemCreate.parse(req.body);
    const scope = scopeOf(req, deps);
    const { view, created } = await addTemplateItem(scope, scope.clock.today(), id, body);
    res.status(created ? 201 : 200).json(view);
  });

  router.post('/templates/:id/reorder', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    const { ids } = ReorderBody.parse(req.body);
    const scope = scopeOf(req, deps);
    await reorderTemplateItems(scope, scope.clock.today(), id, ids);
    res.status(204).end();
  });

  router.patch('/template-items/:id', async (req, res) => {
    const id = IdParam.parse(req.params.id);
    const patch = TemplateItemPatch.parse(req.body);
    const scope = scopeOf(req, deps);
    res.json(await patchTemplateItem(scope, scope.clock.today(), id, patch));
  });

  router.delete('/template-items/:id', async (req, res) => {
    const scope = scopeOf(req, deps);
    await deleteTemplateItem(scope, scope.clock.today(), IdParam.parse(req.params.id));
    res.status(204).end();
  });

  return router;
}
