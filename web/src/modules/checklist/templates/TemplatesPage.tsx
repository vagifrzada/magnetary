import type { TemplateView } from '@magnetary/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { ArchivedGroup } from '../../../components/ArchivedGroup';
import { PRIMARY_BUTTON_CLASS, TILE_PILL_CLASS } from '../../../components/formControls';
import { BackLink, LoadError, SkeletonRows } from '../../../components/parts';
import { TileFrame } from '../../../components/Tile';
import { useToast } from '../../../components/Toast';
import { startsLabel } from '../../../lib/schedule';
import { useToday } from '../../../lib/useToday';
import { usePatchTemplate, useTemplates } from './hooks';
import { templateSummary } from './summary';
import { TemplateSheet } from './TemplateSheet';

const pathOf = (template: TemplateView) => `/checklist/templates/${template.id}`;

/** The checklist templates: what each repeats on and whether it is on, with the archived ones folded away. */
export function TemplatesPage() {
  const templates = useTemplates(true);
  const today = useToday().date;
  const [adding, setAdding] = useState(false);

  const active = templates.data?.filter((template) => !template.archived);
  const archived = templates.data?.filter((template) => template.archived) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <BackLink to="/checklist">Checklist</BackLink>
      <h1 className="text-[32px] leading-tight font-extrabold tracking-[-0.02em] text-ink">Templates</h1>
      <button type="button" onClick={() => setAdding(true)} className={`self-start ${PRIMARY_BUTTON_CLASS}`}>
        Add template
      </button>

      <TileFrame title="Your templates" hideTitle tone="butter" busy={templates.isPending}>
        <div className="-mx-2">
          {active === undefined ? (
            templates.isError ? (
              <LoadError
                message="Couldn’t load your templates."
                onRetry={() => void templates.refetch()}
                retrying={templates.isFetching}
              />
            ) : (
              <SkeletonRows count={3} />
            )
          ) : active.length === 0 ? (
            <p className="px-2 py-3 text-base text-ink">
              No templates yet. Add one for the things you do on a schedule.
            </p>
          ) : (
            <ul>
              {active.map((template) => {
                const tag =
                  template.schedule.kind === 'none'
                    ? null
                    : template.on
                      ? startsLabel(template.activeFrom, today)
                      : 'Off';
                return (
                  <li key={template.id} aria-label={template.name} className="border-b border-ink/10 last:border-b-0">
                    <Link
                      to={pathOf(template)}
                      className="flex min-h-14 items-center justify-between gap-3 rounded-xl px-2 py-2 outline-offset-[-2px] focus-visible:outline-2 focus-visible:outline-teal active:bg-teal/5"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-base font-medium text-ink">{template.name}</span>
                        <span className="block text-sm text-ink/72">{templateSummary(template)}</span>
                      </span>
                      {tag && (
                        <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-ink">
                          {tag}
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </TileFrame>

      {archived.length > 0 && (
        <ArchivedGroup count={archived.length} listClassName="flex flex-col gap-2.5">
          {archived.map((template) => (
            <ArchivedRow key={template.id} template={template} />
          ))}
        </ArchivedGroup>
      )}

      <TemplateSheet open={adding} template={null} onClose={() => setAdding(false)} />
    </div>
  );
}

function ArchivedRow({ template }: { template: TemplateView }) {
  const patch = usePatchTemplate(template.id);
  const toast = useToast();

  return (
    <li aria-label={template.name} className="flex items-center justify-between gap-3 rounded-[26px] bg-white p-3.5">
      <Link
        to={pathOf(template)}
        className="min-w-0 rounded-xl outline-offset-4 focus-visible:outline-2 focus-visible:outline-teal"
      >
        <span className="block truncate text-base font-medium text-ink">{template.name}</span>
        <span className="block text-sm text-ink/72">{templateSummary(template)}</span>
      </Link>
      <button
        type="button"
        aria-label={`Restore ${template.name}`}
        disabled={patch.isPending}
        onClick={() =>
          patch.mutate(
            { archived: false },
            {
              onSuccess: () => toast('Template restored'),
              onError: () => toast('Couldn’t restore the template. Try again.'),
            },
          )
        }
        className={`shrink-0 ${TILE_PILL_CLASS}`}
      >
        Restore
      </button>
    </li>
  );
}
