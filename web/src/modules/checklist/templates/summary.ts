import type { TemplateView } from '@magnetary/shared';
import { scheduleLabel } from '../../../lib/schedule';

/** 'Every day · 2 items': when the template repeats and how many items it has. */
export function templateSummary(template: TemplateView): string {
  return `${scheduleLabel(template.schedule)} · ${template.itemCount} ${template.itemCount === 1 ? 'item' : 'items'}`;
}
