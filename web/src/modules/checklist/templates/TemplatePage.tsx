import type { TemplateDetailView, TemplateItemView } from '@magnetary/shared';
import { useId, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ArchivedGroup } from '../../../components/ArchivedGroup';
import { PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS, TILE_PILL_CLASS } from '../../../components/formControls';
import { BackLink, LoadError, SkeletonRows } from '../../../components/parts';
import { ReorderList } from '../../../components/ReorderList';
import { Switch } from '../../../components/Switch';
import { TileFrame } from '../../../components/Tile';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api';
import { newId } from '../../../lib/newId';
import { scheduleLabel, startsLabel } from '../../../lib/schedule';
import { useToday } from '../../../lib/useToday';
import { useAddTemplateItem, usePatchTemplate, usePatchTemplateItem, useReorderTemplate, useTemplate } from './hooks';
import { EditItemSheet } from './EditItemSheet';
import { TEMPLATE_ARCHIVED, TemplateSheet } from './TemplateSheet';

/** The server's own reason when the template was archived meanwhile (on another device), else the usual advice. */
const failure = (error: unknown, fallback: string) =>
  error instanceof ApiError && error.code === 'template_archived' ? TEMPLATE_ARCHIVED : fallback;

/** One template: its schedule, whether it fills the Checklist, and its items. */
export function TemplatePage() {
  const { id = '' } = useParams();
  const template = useTemplate(id);

  return (
    <div className="flex flex-col gap-4">
      <BackLink to="/checklist/templates">Templates</BackLink>
      {template.data ? (
        <TemplateDetail template={template.data} />
      ) : template.isError ? (
        // An address that is no template id (400) is as missing as an id that is gone (404).
        template.error instanceof ApiError && (template.error.status === 404 || template.error.status === 400) ? (
          <p className="text-base text-ink">Template not found.</p>
        ) : (
          <LoadError
            message="Couldn’t load this template."
            onRetry={() => void template.refetch()}
            retrying={template.isFetching}
          />
        )
      ) : (
        <SkeletonRows count={3} />
      )}
    </div>
  );
}

function TemplateDetail({ template }: { template: TemplateDetailView }) {
  const today = useToday().date;
  const navigate = useNavigate();
  const toast = useToast();
  const patch = usePatchTemplate(template.id);
  const [editing, setEditing] = useState(false);

  const starts = startsLabel(template.activeFrom, today);
  const switchHint = !template.on
    ? 'Switch on to start from tomorrow.'
    : starts !== null
      ? `${starts}.`
      : 'Adds its items to each day it repeats on.';

  function switchTo(on: boolean) {
    patch.mutate(
      { on },
      {
        onSuccess: () => toast(on ? 'Template switched on. Starts tomorrow.' : 'Template switched off'),
        onError: (error) => toast(failure(error, 'Couldn’t switch the template. Try again.')),
      },
    );
  }

  function archive(archived: boolean) {
    patch.mutate(
      { archived },
      {
        onSuccess: () => {
          toast(archived ? 'Template archived' : 'Template restored');
          if (archived) void navigate('/checklist/templates');
        },
        onError: (error) =>
          toast(failure(error, `Couldn’t ${archived ? 'archive' : 'restore'} the template. Try again.`)),
      },
    );
  }

  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[32px] leading-tight font-extrabold tracking-[-0.02em] [overflow-wrap:anywhere] text-ink">
            {template.name}
          </h1>
          <p className="text-base text-ink/72">{scheduleLabel(template.schedule)}</p>
        </div>
        {!template.archived && (
          <button type="button" onClick={() => setEditing(true)} className={`shrink-0 ${SECONDARY_BUTTON_CLASS}`}>
            Edit
          </button>
        )}
      </div>

      {template.archived ? (
        <>
          <p className="text-base text-ink">This template is archived.</p>
          <button
            type="button"
            disabled={patch.isPending}
            onClick={() => archive(false)}
            className={`self-start ${PRIMARY_BUTTON_CLASS}`}
          >
            Restore template
          </button>
        </>
      ) : template.schedule.kind === 'none' ? (
        <p className="text-base text-ink/72">Doesn’t fill days on its own. Use Fill from template on a day.</p>
      ) : (
        <div className="rounded-[26px] bg-white p-3.5">
          <Switch
            label="Fills Checklist"
            hint={switchHint}
            checked={template.on}
            onChange={switchTo}
            disabled={patch.isPending}
          />
        </div>
      )}

      <ItemsTile template={template} today={today} />

      {!template.archived && (
        <button
          type="button"
          disabled={patch.isPending}
          onClick={() => archive(true)}
          className={`self-start ${SECONDARY_BUTTON_CLASS}`}
        >
          Archive template
        </button>
      )}
      <TemplateSheet open={editing} template={template} onClose={() => setEditing(false)} />
    </>
  );
}

function ItemsTile({ template, today }: { template: TemplateDetailView; today: string }) {
  const reorder = useReorderTemplate(template.id);
  const patchItem = usePatchTemplateItem(template.id);
  const toast = useToast();

  const active = template.items.filter((item) => !item.archived);
  const archived = template.items.filter((item) => item.archived);

  function setArchived(item: TemplateItemView, archivedNow: boolean) {
    patchItem.mutate(
      { id: item.id, patch: { archived: archivedNow } },
      {
        onSuccess: () => toast(archivedNow ? 'Item archived' : 'Item restored'),
        onError: (error) =>
          toast(failure(error, `Couldn’t ${archivedNow ? 'archive' : 'restore'} the item. Try again.`)),
      },
    );
  }

  return (
    <TileFrame title="Items" tone="white">
      {/* Rows sit 8 px in from their own edge, so the list steps out to line them up with the title. */}
      <div className="-mx-2 mt-1">
        {template.archived ? (
          <ul>
            {active.map((item) => (
              <li key={item.id}>
                <ItemText item={item} today={today} />
              </li>
            ))}
          </ul>
        ) : (
          <>
            {active.length === 0 && <p className="px-2 py-3 text-base text-ink">No items yet. Add the first one.</p>}
            <ReorderList
              items={active}
              idOf={(item) => item.id}
              labelOf={(item) => item.text}
              onReorder={(ids) => reorder.mutateAsync(ids)}
              renderRow={(item) => (
                <ItemRow
                  item={item}
                  templateId={template.id}
                  today={today}
                  archiving={patchItem.isPending}
                  onArchive={() => setArchived(item, true)}
                />
              )}
            />
            <AddItem templateId={template.id} />
            <p className="px-2 pb-1 text-sm text-ink/72">
              New items start tomorrow. Use Fill from template on Checklist to add them today.
            </p>
            {archived.length > 0 && (
              <ArchivedGroup count={archived.length}>
                {archived.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 px-2">
                    <span className="min-w-0 text-base text-ink/72">{item.text}</span>
                    <button
                      type="button"
                      aria-label={`Restore ${item.text}`}
                      disabled={patchItem.isPending}
                      onClick={() => setArchived(item, false)}
                      className={`shrink-0 ${TILE_PILL_CLASS}`}
                    >
                      Restore
                    </button>
                  </li>
                ))}
              </ArchivedGroup>
            )}
          </>
        )}
      </div>
    </TileFrame>
  );
}

type ItemRowProps = {
  item: TemplateItemView;
  templateId: string;
  today: string;
  archiving: boolean;
  onArchive: () => void;
};

/** An active item: its text and sub-items, which open Edit item, and its Archive button. */
function ItemRow({ item, templateId, today, archiving, onArchive }: ItemRowProps) {
  const [renaming, setRenaming] = useState(false);
  const startsId = useId();
  return (
    <div className="flex items-center">
      <button
        type="button"
        aria-label={`Edit ${item.text}`}
        aria-describedby={startsLabel(item.activeFrom, today) === null ? undefined : startsId}
        onClick={() => setRenaming(true)}
        className="min-w-0 flex-1 rounded-xl text-left outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal active:bg-ink/5"
      >
        <ItemText item={item} today={today} startsId={startsId} />
      </button>
      <button
        type="button"
        aria-label={`Archive ${item.text}`}
        disabled={archiving}
        onClick={onArchive}
        className="grid size-11 shrink-0 place-items-center rounded-full text-ink/72 outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal active:bg-teal/10 disabled:opacity-60"
      >
        <svg viewBox="0 0 20 20" aria-hidden="true" className="size-5">
          <path
            d="M3.5 5.5h13v3h-13zM4.5 8.5v7h11v-7M8 12h4"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <EditItemSheet open={renaming} templateId={templateId} item={item} onClose={() => setRenaming(false)} />
    </div>
  );
}

/** An item's text, with when it starts if that is still ahead. Made of spans, so it can sit inside a button. */
function ItemText({ item, today, startsId }: { item: TemplateItemView; today: string; startsId?: string }) {
  const starts = startsLabel(item.activeFrom, today);
  return (
    <span className="block min-h-12 px-2 py-2.5">
      <span className="block text-base text-ink">{item.text}</span>
      {item.subItems && item.subItems.length > 0 && (
        <span className="mt-1 flex flex-col gap-0.5 border-l-2 border-ink/15 pl-3">
          {item.subItems.map((sub, i) => (
            <span key={i} className="block text-sm text-ink/80">
              {sub}
            </span>
          ))}
        </span>
      )}
      {starts && (
        <span id={startsId} className="block text-sm text-ink/72">
          {starts}
        </span>
      )}
    </span>
  );
}

function AddItem({ templateId }: { templateId: string }) {
  const [text, setText] = useState('');
  // The id belongs to this item, not to one request, so a retry cannot add it twice.
  const [id, setId] = useState(newId);
  const add = useAddTemplateItem(templateId);
  const toast = useToast();
  // A ref, not the mutation state: a second Enter can land before React has re-rendered.
  const sending = useRef(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = text.trim();
    if (trimmed === '' || sending.current) return;
    sending.current = true;
    add.mutate(
      { id, text: trimmed },
      {
        onSuccess: () => {
          setText('');
          setId(newId());
        },
        onError: (error) => {
          // The server knows this id with other text: the next try is a new item.
          if (error instanceof ApiError && error.code === 'id_conflict') setId(newId());
          toast('Couldn’t add the item. Try again.');
        },
        onSettled: () => {
          sending.current = false;
        },
      },
    );
  }

  return (
    <form
      onSubmit={submit}
      className="flex min-h-12 items-center gap-3 rounded-xl px-2 outline-offset-2 focus-within:outline-2 focus-within:outline-teal"
    >
      <span
        aria-hidden="true"
        className="grid size-6 shrink-0 place-items-center rounded-md border-2 border-dashed border-teal/60 text-teal"
      >
        <svg viewBox="0 0 20 20" className="size-3.5">
          <path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" />
        </svg>
      </span>
      <input
        type="text"
        aria-label="Add an item"
        placeholder="Add an item"
        value={text}
        onChange={(event) => setText(event.target.value)}
        maxLength={200}
        enterKeyHint="done"
        className="min-w-0 flex-1 bg-transparent py-2.5 text-base text-ink placeholder:text-ink/72 focus:outline-none"
      />
    </form>
  );
}
