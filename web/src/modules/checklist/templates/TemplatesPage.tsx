import type { TemplateView } from '@magnetary/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { ArchivedGroup } from '../../../components/ArchivedGroup';
import {
  CARD_ACTIONS_CLASS,
  CardIconButton,
  PencilIcon,
  RestoreIcon,
  TrashIcon,
} from '../../../components/CardActions';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { PAGE_ACTION_CLASS, PAGE_TITLE_CLASS, PlusIcon } from '../../../components/formControls';
import { AddCard, BackLink, CARD_GRID, LoadError, SkeletonRows } from '../../../components/parts';
import { Switch } from '../../../components/Switch';
import { useToast } from '../../../components/Toast';
import { scheduleLabel, startsLabel } from '../../../lib/schedule';
import { useToday } from '../../../lib/useToday';
import { useDeleteTemplate, usePatchTemplate, useTemplate, useTemplates } from './hooks';
import { useSwitchTemplate } from './switching';
import { TemplateSheet } from './TemplateSheet';

const pathOf = (template: TemplateView) => `/checklist/templates/${template.id}`;

/** How many items a card names before it says how many more there are. */
const PREVIEW_ITEMS = 3;

/** The checklist templates as cards: what each repeats on, whether it is on and its first items, archived ones folded away. */
export function TemplatesPage() {
  const templates = useTemplates(true);
  const [adding, setAdding] = useState(false);

  const active = templates.data?.filter((template) => !template.archived);
  const archived = templates.data?.filter((template) => template.archived) ?? [];

  return (
    <div className="flex flex-col gap-4">
      <BackLink to="/checklist">Checklist</BackLink>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className={`${PAGE_TITLE_CLASS} pl-1`}>Templates</h1>
        <button type="button" onClick={() => setAdding(true)} className={PAGE_ACTION_CLASS}>
          <PlusIcon />
          Add template
        </button>
      </div>

      <section aria-label="Your templates" aria-busy={templates.isPending || undefined} className="flex flex-col gap-3">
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
        ) : (
          <>
            {active.length === 0 && (
              <p className="px-1 text-base text-ink">No templates yet. Add one for the things you do on a schedule.</p>
            )}
            <ul className={CARD_GRID}>
              {active.map((template) => (
                <TemplateCard key={template.id} template={template} />
              ))}
              <li>
                <AddCard onClick={() => setAdding(true)}>Add template</AddCard>
              </li>
            </ul>
          </>
        )}
      </section>

      {archived.length > 0 && (
        <ArchivedGroup count={archived.length} listClassName={CARD_GRID}>
          {archived.map((template) => (
            <TemplateCard key={template.id} template={template} />
          ))}
        </ArchivedGroup>
      )}

      <TemplateSheet open={adding} template={null} onClose={() => setAdding(false)} />
    </div>
  );
}

/** The first items of a template, from its own page's data; nothing shows until that has loaded. */
function ItemsPreview({ template }: { template: TemplateView }) {
  const detail = useTemplate(template.id);

  if (template.itemCount === 0) return <p className="text-sm text-ink/72">No items yet</p>;
  const items = detail.data?.items.filter((item) => !item.archived);
  if (items === undefined) return null;

  const more = items.length - PREVIEW_ITEMS;
  return (
    <div>
      <ul className="flex flex-col gap-1">
        {items.slice(0, PREVIEW_ITEMS).map((item) => (
          <li key={item.id} className="flex items-center gap-2 text-sm text-ink">
            <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-ink/30" />
            <span className="min-w-0 truncate">{item.text}</span>
          </li>
        ))}
      </ul>
      {more > 0 && <p className="mt-1 text-xs font-semibold text-ink/72">+{more} more</p>}
    </div>
  );
}

/** One template: butter while it is on, white while it is off, gray when archived. The whole card opens its page. */
function TemplateCard({ template }: { template: TemplateView }) {
  const today = useToday().date;
  const count = `${template.itemCount} ${template.itemCount === 1 ? 'item' : 'items'}`;
  const surface = template.archived ? 'bg-track' : template.on ? 'bg-butter' : 'bg-white';

  return (
    <li
      aria-label={template.name}
      className={`card-link relative flex min-h-[196px] min-w-0 flex-col gap-3 rounded-[20px] p-[18px] text-ink ${surface}`}
    >
      <div>
        <div className="flex items-start justify-between gap-2">
          <h2 className="min-w-0 text-lg leading-tight font-bold [overflow-wrap:anywhere]">
            <Link
              to={pathOf(template)}
              className="card-link-target outline-offset-4 after:absolute after:inset-0 after:rounded-[inherit] focus-visible:outline-2 focus-visible:outline-teal"
            >
              {template.name}
            </Link>
          </h2>
          <CardActions template={template} />
        </div>
        <p className="mt-1 text-xs font-semibold text-ink/72">
          {scheduleLabel(template.schedule)} · {count}
        </p>
      </div>
      <ItemsPreview template={template} />
      <div className="relative z-10 mt-auto flex min-h-12 items-center">
        {template.archived ? (
          <p className="text-sm text-ink/72">Archived. Restore it to use it again.</p>
        ) : template.schedule.kind === 'none' ? (
          <p className="text-sm text-ink/72">Doesn’t fill days on its own.</p>
        ) : (
          <div className="w-full">
            <CardSwitch template={template} starts={startsLabel(template.activeFrom, today)} />
          </div>
        )}
      </div>
    </li>
  );
}

/** Edit (name and schedule) and Delete at the card's top right; an archived card has Restore and Delete instead. */
function CardActions({ template }: { template: TemplateView }) {
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const patch = usePatchTemplate(template.id);
  const remove = useDeleteTemplate(template.id);
  const toast = useToast();

  function restore() {
    patch.mutate(
      { archived: false },
      {
        onSuccess: () => toast('Template restored'),
        onError: () => toast('Couldn’t restore the template. Try again.', 'error'),
      },
    );
  }

  // The icons stand 44 px tall; the negative bottom margin keeps them from pushing the meta line down.
  return (
    <div className={`${CARD_ACTIONS_CLASS} -mb-3`}>
      {template.archived ? (
        <CardIconButton label={`Restore ${template.name}`} disabled={patch.isPending} onClick={restore}>
          <RestoreIcon />
        </CardIconButton>
      ) : (
        <CardIconButton label={`Edit ${template.name}`} onClick={() => setEditing(true)}>
          <PencilIcon />
        </CardIconButton>
      )}
      <CardIconButton label={`Delete ${template.name}`} onClick={() => setAsking(true)}>
        <TrashIcon />
      </CardIconButton>
      <TemplateSheet open={editing} template={template} onClose={() => setEditing(false)} />
      <ConfirmDialog
        open={asking}
        title={`Delete ${template.name}?`}
        message="The template and its items will be deleted for good. To-dos it already put on your checklist stay there."
        confirmLabel="Delete template"
        pendingLabel="Deleting…"
        pending={remove.isPending}
        error={remove.isError ? 'Couldn’t delete the template. Try again.' : null}
        onConfirm={() => remove.mutate(undefined, { onSuccess: () => toast('Template deleted') })}
        onCancel={() => {
          if (remove.isPending) return;
          remove.reset();
          setAsking(false);
        }}
      />
    </div>
  );
}

function CardSwitch({ template, starts }: { template: TemplateView; starts: string | null }) {
  const { switchTo, pending } = useSwitchTemplate(template.id);
  return (
    <Switch
      label="Fills Checklist"
      hint={template.on ? starts : null}
      checked={template.on}
      onChange={switchTo}
      disabled={pending}
    />
  );
}
