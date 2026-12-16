import type { TemplateView } from '@magnetary/shared';
import { tr } from '../../../lib/i18n';
import { scheduleLabel } from '../../../lib/schedule';
import { messages } from './messages';

/** 'Every day · 2 items': when the template repeats and how many items it has. */
export function templateSummary(template: TemplateView): string {
  return `${scheduleLabel(template.schedule)} · ${tr(messages).itemCount(template.itemCount)}`;
}
