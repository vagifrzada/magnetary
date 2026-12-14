import type { SubItemNode, TemplateDetailView, TemplateItemView } from '@magnetary/shared';
import { useId, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import {
  DANGER_PILL_CLASS,
  PAGE_ACTION_CLASS,
  PAGE_TITLE_CLASS,
  PRIMARY_BUTTON_CLASS,
} from '../../../components/formControls';
import { BackLink, LoadError, SkeletonRows } from '../../../components/parts';
import { ReorderList } from '../../../components/ReorderList';
import { Switch } from '../../../components/Switch';
import { TileFrame } from '../../../components/Tile';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api';
import { newId } from '../../../lib/newId';
import { scheduleLabel, startsLabel } from '../../../lib/schedule';
import { useToday } from '../../../lib/useToday';
import {
  useAddTemplateItem,
  useDeleteTemplate,
  useDeleteTemplateItem,
  usePatchTemplate,
  useReorderTemplate,
  useTemplate,
} from './hooks';
import { EditItemSheet } from './EditItemSheet';
import { failure, useSwitchTemplate } from './switching';
import { TemplateSheet } from './TemplateSheet';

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
  const { switchTo, pending: switching } = useSwitchTemplate(template.id);
  const [editing, setEditing] = useState(false);

  const starts = startsLabel(template.activeFrom, today);
  const switchHint = !template.on
    ? 'Switch on to start from tomorrow.'
    : starts !== null
      ? `${starts}.`
      : 'Adds its items to each day it repeats on.';

  function archive(archived: boolean) {
    patch.mutate(
      { archived },
      {
        onSuccess: () => {
          toast(archived ? 'Template archived' : 'Template restored');
          if (archived) void navigate('/checklist/templates');
        },
        onError: (error) =>
          toast(failure(error, `Couldn’t ${archived ? 'archive' : 'restore'} the template. Try again.`), 'error'),
      },
    );
  }

  const surface = template.archived ? 'bg-track' : template.on ? 'bg-butter' : 'bg-white';

  return (
    <>
      <section aria-label="Template" className={`flex flex-col gap-3 rounded-[26px] p-3.5 text-ink ${surface}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 px-0.5">
            <h1 className={`${PAGE_TITLE_CLASS} [overflow-wrap:anywhere]`}>{template.name}</h1>
            <p className="text-base text-ink/72">{scheduleLabel(template.schedule)}</p>
          </div>
          {!template.archived && (
            <button type="button" onClick={() => setEditing(true)} className={PAGE_ACTION_CLASS}>
              Edit
            </button>
          )}
        </div>

        {template.archived ? (
          <p className="px-0.5 text-base text-ink">This template is archived.</p>
        ) : template.schedule.kind === 'none' ? (
          <p className="px-0.5 text-base text-ink/72">Doesn’t fill days on its own. Use Fill from template on a day.</p>
        ) : (
          <div className="border-t border-ink/10 px-0.5 pt-1">
            <Switch
              label="Fills Checklist"
              hint={switchHint}
              checked={template.on}
              onChange={switchTo}
              disabled={patch.isPending || switching}
            />
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {template.archived ? (
            <button
              type="button"
              disabled={patch.isPending}
              onClick={() => archive(false)}
              className={PRIMARY_BUTTON_CLASS}
            >
              Restore template
            </button>
          ) : (
            <button
              type="button"
              disabled={patch.isPending}
              onClick={() => archive(true)}
              className={PAGE_ACTION_CLASS}
            >
              Archive template
            </button>
          )}
        </div>
      </section>

      <ItemsTile template={template} today={today} />

      <div>
        <DeleteTemplate template={template} />
      </div>
      <TemplateSheet open={editing} template={template} onClose={() => setEditing(false)} />
    </>
  );
}

/** Delete template, under the template, asks first: the template and its items go for good. */
function DeleteTemplate({ template }: { template: TemplateDetailView }) {
  const remove = useDeleteTemplate(template.id);
  const navigate = useNavigate();
  const toast = useToast();
  const [asking, setAsking] = useState(false);

  function confirm() {
    remove.mutate(undefined, {
      onSuccess: () => {
        toast('Template deleted');
        void navigate('/checklist/templates');
      },
    });
  }

  return (
    <>
      <button type="button" onClick={() => setAsking(true)} className={DANGER_PILL_CLASS}>
        Delete template
      </button>
      <ConfirmDialog
        open={asking}
        title={`Delete ${template.name}?`}
        message="The template and its items will be deleted for good. To-dos it already put on your checklist stay there."
        confirmLabel="Delete template"
        pendingLabel="Deleting…"
        pending={remove.isPending}
        error={remove.isError ? 'Couldn’t delete the template. Try again.' : null}
        onConfirm={confirm}
        onCancel={() => {
          if (remove.isPending) return;
          remove.reset();
          setAsking(false);
        }}
      />
    </>
  );
}

function ItemsTile({ template, today }: { template: TemplateDetailView; today: string }) {
  const reorder = useReorderTemplate(template.id);
  const removeItem = useDeleteTemplateItem(template.id);
  const toast = useToast();

  // Items are deleted, not archived; one archived before that is left out.
  const active = template.items.filter((item) => !item.archived);

  function remove(item: TemplateItemView) {
    removeItem.mutate(item.id, {
      onSuccess: () => toast('Item deleted'),
      onError: (error) => toast(failure(error, 'Couldn’t delete the item. Try again.'), 'error'),
    });
  }

  return (
    <TileFrame title="Items" tone="white" aside={`${active.length} ${active.length === 1 ? 'item' : 'items'}`}>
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
                  deleting={removeItem.isPending}
                  onDelete={() => remove(item)}
                />
              )}
            />
            <AddItem templateId={template.id} />
            <p className="px-2 pb-1 text-sm text-ink/72">
              New items start tomorrow. Use Fill from template on Checklist to add them today.
            </p>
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
  deleting: boolean;
  onDelete: () => void;
};

/** An item: its text and sub-items, which open Edit item, and a trash button that deletes it at once. */
function ItemRow({ item, templateId, today, deleting, onDelete }: ItemRowProps) {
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
        aria-label={`Delete ${item.text}`}
        disabled={deleting}
        onClick={onDelete}
        className="grid size-11 shrink-0 place-items-center rounded-full text-ink/72 outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal active:bg-teal/10 disabled:opacity-60"
      >
        <svg viewBox="0 0 20 20" aria-hidden="true" className="size-5">
          <path
            d="M4.5 6h11M8 6V4.5h4V6m-6.5 0 .8 9.5h7.4L14.5 6"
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

/** Sub-item texts under an item, each level indented under its parent. Spans, so they can sit inside a button. */
function SubItemTexts({ nodes }: { nodes: readonly SubItemNode[] }) {
  return (
    <span className="mt-1 flex flex-col gap-0.5 border-l-2 border-ink/15 pl-3">
      {nodes.map((sub, i) => (
        <span key={i} className="block">
          <span className="block text-sm text-ink/80">{sub.text}</span>
          {sub.subItems && sub.subItems.length > 0 && <SubItemTexts nodes={sub.subItems} />}
        </span>
      ))}
    </span>
  );
}

/** An item's text, with when it starts if that is still ahead. Made of spans, so it can sit inside a button. */
function ItemText({ item, today, startsId }: { item: TemplateItemView; today: string; startsId?: string }) {
  const starts = startsLabel(item.activeFrom, today);
  return (
    <span className="block min-h-12 px-2 py-2.5">
      <span className="block text-base text-ink">{item.text}</span>
      {item.subItems && item.subItems.length > 0 && <SubItemTexts nodes={item.subItems} />}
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
          toast('Couldn’t add the item. Try again.', 'error');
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
