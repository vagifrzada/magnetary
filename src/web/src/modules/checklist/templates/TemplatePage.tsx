import type { SubItemNode, TemplateDetailView, TemplateItemView } from '@magnetary/shared';
import { Fragment, useId, useRef, useState, type FormEvent } from 'react';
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
import { useT } from '../../../lib/i18n';
import { newId } from '../../../lib/newId';
import { scheduleLabel, startsLabel } from '../../../lib/schedule';
import { useToday } from '../../../lib/useToday';
import {
  useAddTemplateItem,
  useDeleteTemplate,
  useDeleteTemplateItem,
  usePatchTemplate,
  usePatchTemplateItem,
  useReorderTemplate,
  useTemplate,
} from './hooks';
import { messages as dayMessages } from '../messages';
import { siblingIds } from '../outline';
import { EditItemSheet } from './EditItemSheet';
import { messages } from './messages';
import { failure, useSwitchTemplate } from './switching';
import { TemplateSheet } from './TemplateSheet';

/** One template: its schedule, whether it fills the Checklist, and its items. */
export function TemplatePage() {
  const t = useT(messages);
  const { id = '' } = useParams();
  const template = useTemplate(id);

  return (
    <div className="flex flex-col gap-4">
      <BackLink to="/checklist/templates">{t.title}</BackLink>
      {template.data ? (
        <TemplateDetail template={template.data} />
      ) : template.isError ? (
        // An address that is no template id (400) is as missing as an id that is gone (404).
        template.error instanceof ApiError && (template.error.status === 404 || template.error.status === 400) ? (
          <p className="text-base text-ink">{t.notFound}</p>
        ) : (
          <LoadError message={t.loadFailed} onRetry={() => void template.refetch()} retrying={template.isFetching} />
        )
      ) : (
        <SkeletonRows count={3} />
      )}
    </div>
  );
}

function TemplateDetail({ template }: { template: TemplateDetailView }) {
  const t = useT(messages);
  const today = useToday().date;
  const navigate = useNavigate();
  const toast = useToast();
  const patch = usePatchTemplate(template.id);
  const { switchTo, pending: switching } = useSwitchTemplate(template.id);
  const [editing, setEditing] = useState(false);

  const starts = startsLabel(template.activeFrom, today);
  const switchHint = !template.on ? t.switchOnHint : starts !== null ? `${starts}.` : t.addsItems;

  function archive(archived: boolean) {
    patch.mutate(
      { archived },
      {
        onSuccess: () => {
          toast(archived ? t.templateArchivedToast : t.templateRestored);
          if (archived) void navigate('/checklist/templates');
        },
        onError: (error) => toast(failure(error, archived ? t.archiveFailed : t.restoreFailed), 'error'),
      },
    );
  }

  const surface = template.archived ? 'bg-track' : template.on ? 'bg-butter' : 'bg-white';

  return (
    <>
      <section aria-label={t.templateLabel} className={`flex flex-col gap-3 rounded-[26px] p-3.5 text-ink ${surface}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 px-0.5">
            <h1 className={`${PAGE_TITLE_CLASS} [overflow-wrap:anywhere]`}>{template.name}</h1>
            <p className="text-base text-ink/72">{scheduleLabel(template.schedule)}</p>
          </div>
          {!template.archived && (
            <button type="button" onClick={() => setEditing(true)} className={PAGE_ACTION_CLASS}>
              {t.editButton}
            </button>
          )}
        </div>

        {template.archived ? (
          <p className="px-0.5 text-base text-ink">{t.thisArchived}</p>
        ) : template.schedule.kind === 'none' ? (
          <p className="px-0.5 text-base text-ink/72">{t.fillByHand}</p>
        ) : (
          <div className="border-t border-ink/10 px-0.5 pt-1">
            <Switch
              label={t.fillsChecklist}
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
              {t.restoreTemplate}
            </button>
          ) : (
            <button
              type="button"
              disabled={patch.isPending}
              onClick={() => archive(true)}
              className={PAGE_ACTION_CLASS}
            >
              {t.archiveTemplate}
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
  const t = useT(messages);
  const remove = useDeleteTemplate(template.id);
  const navigate = useNavigate();
  const toast = useToast();
  const [asking, setAsking] = useState(false);

  function confirm() {
    remove.mutate(undefined, {
      onSuccess: () => {
        toast(t.templateDeleted);
        void navigate('/checklist/templates');
      },
    });
  }

  return (
    <>
      <button type="button" onClick={() => setAsking(true)} className={DANGER_PILL_CLASS}>
        {t.deleteTemplate}
      </button>
      <ConfirmDialog
        open={asking}
        title={t.deleteTitle(template.name)}
        message={t.deleteMessage}
        confirmLabel={t.deleteTemplate}
        pendingLabel={t.deleting}
        pending={remove.isPending}
        error={remove.isError ? t.deleteFailed : null}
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
  const t = useT(messages);
  const reorder = useReorderTemplate(template.id);
  const removeItem = useDeleteTemplateItem(template.id);
  const toast = useToast();

  // Items are deleted, not archived; one archived before that is left out.
  const active = template.items.filter((item) => !item.archived);

  function remove(item: TemplateItemView) {
    removeItem.mutate(item.id, {
      onSuccess: () => toast(t.itemDeleted),
      onError: (error) => toast(failure(error, t.deleteItemFailed), 'error'),
    });
  }

  return (
    <TileFrame title={t.items} tone="white" aside={t.itemCount(active.length)}>
      {/* Rows sit 8 px in from their own edge, so the list steps out to line them up with the title. */}
      <div className="-mx-2 mt-1">
        {template.archived ? (
          <ul>
            {active.map((item) => (
              <li key={item.id}>
                <ItemText item={item} today={today} />
                <SubItemTree label={item.text} nodes={item.subItems ?? []} className="mr-2 mb-2 ml-2" />
              </li>
            ))}
          </ul>
        ) : (
          <>
            {active.length === 0 && <p className="px-2 py-3 text-base text-ink">{t.noItemsAddFirst}</p>}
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
            <p className="px-2 pb-1 text-sm text-ink/72">{t.newItemsStart}</p>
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

/**
 * An item: its text, which opens Edit item, and a trash button that deletes it at once. Its sub-items sit under it,
 * each level reordered among its siblings like the day's to-dos.
 */
function ItemRow({ item, templateId, today, deleting, onDelete }: ItemRowProps) {
  const t = useT(messages);
  const [renaming, setRenaming] = useState(false);
  const startsId = useId();
  const patch = usePatchTemplateItem(templateId);
  const toast = useToast();
  const subItems = item.subItems ?? [];
  return (
    <div>
      <div className="flex items-center">
        <button
          type="button"
          aria-label={t.editItemAria(item.text)}
          aria-describedby={startsLabel(item.activeFrom, today) === null ? undefined : startsId}
          onClick={() => setRenaming(true)}
          className="min-w-0 flex-1 rounded-xl text-left outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal active:bg-ink/5"
        >
          <ItemText item={item} today={today} startsId={startsId} />
        </button>
        <button
          type="button"
          aria-label={t.deleteItemAria(item.text)}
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
      </div>
      {subItems.length > 0 && (
        <SubItemTree
          label={item.text}
          nodes={subItems}
          className="mr-11 mb-2 ml-2"
          onReorder={(path, list) =>
            patch.mutateAsync({ id: item.id, patch: { subItems: withListAt(subItems, path, list) } }).catch((error) => {
              toast(failure(error, t.reorderSubItemsFailed), 'error');
              throw error;
            })
          }
        />
      )}
      <EditItemSheet open={renaming} templateId={templateId} item={item} onClose={() => setRenaming(false)} />
    </div>
  );
}

/** The sub-items with the list at `path` (the item's own list for `[]`) replaced by `list`. */
function withListAt(nodes: readonly SubItemNode[], path: readonly number[], list: SubItemNode[]): SubItemNode[] {
  const [head, ...rest] = path;
  if (head === undefined) return list;
  return nodes.map((node, i) =>
    i === head ? { ...node, subItems: withListAt(node.subItems ?? [], rest, list) } : node,
  );
}

/**
 * Sub-item texts under an item, each level indented under its parent. With `onReorder` each level is reordered among
 * its siblings like the day's to-dos: a press held on a row drags it (an inner row lifts only itself), or its Move up
 * and Move down buttons. `path` is where this list sits under the item.
 */
function SubItemTree({
  label,
  nodes,
  path = [],
  onReorder,
  className = '',
}: {
  label: string;
  nodes: readonly SubItemNode[];
  path?: number[];
  onReorder?: (path: number[], list: SubItemNode[]) => Promise<unknown>;
  className?: string;
}) {
  const listLabel = useT(dayMessages).subItemsOf(label);
  const listClass = `border-l-2 border-ink/15 pl-3 ${className}`;

  function renderRow(node: SubItemNode, index: number) {
    return (
      <Fragment>
        <span className="flex min-h-11 items-center py-1 text-sm text-ink/80">{node.text}</span>
        {node.subItems && node.subItems.length > 0 && (
          <SubItemTree
            label={node.text}
            nodes={node.subItems}
            path={[...path, index]}
            onReorder={onReorder}
            className="ml-1"
          />
        )}
      </Fragment>
    );
  }

  if (!onReorder) {
    return (
      <ul aria-label={listLabel} className={listClass}>
        {nodes.map((node, index) => (
          <li key={index}>{renderRow(node, index)}</li>
        ))}
      </ul>
    );
  }

  const ids = siblingIds(nodes);
  const idOf = new Map(nodes.map((node, i) => [node, ids[i]!]));
  const byId = new Map(nodes.map((node, i) => [ids[i]!, node]));
  return (
    <ReorderList
      items={nodes}
      idOf={(node) => idOf.get(node)!}
      labelOf={(node) => node.text}
      onReorder={(order) =>
        onReorder(
          path,
          order.flatMap((id) => byId.get(id) ?? []),
        )
      }
      renderRow={(node) => renderRow(node, nodes.indexOf(node))}
      trailingButtons={0}
      label={listLabel}
      className={listClass}
    />
  );
}

/** An item's text, with when it starts if that is still ahead. Made of spans, so it can sit inside a button. */
function ItemText({ item, today, startsId }: { item: TemplateItemView; today: string; startsId?: string }) {
  const starts = startsLabel(item.activeFrom, today);
  return (
    <span className="block min-h-12 px-2 py-2.5">
      <span className="block text-base text-ink">{item.text}</span>
      {starts && (
        <span id={startsId} className="block text-sm text-ink/72">
          {starts}
        </span>
      )}
    </span>
  );
}

function AddItem({ templateId }: { templateId: string }) {
  const t = useT(messages);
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
          toast(t.addItemFailed, 'error');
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
        aria-label={t.addItem}
        placeholder={t.addItem}
        value={text}
        onChange={(event) => setText(event.target.value)}
        maxLength={200}
        enterKeyHint="done"
        className="min-w-0 flex-1 bg-transparent py-2.5 text-base text-ink placeholder:text-ink/72 focus:outline-none"
      />
    </form>
  );
}
