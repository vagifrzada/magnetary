import { TagName, type TagView } from '@magnetary/shared';
import { useId, useState, type FormEvent } from 'react';
import { BottomSheet } from '../../../components/BottomSheet';
import { CardIconButton, PencilIcon, TrashIcon } from '../../../components/CardActions';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { PlusIcon, SaveAlert, SubmitButton, TextField, TILE_PILL_CLASS } from '../../../components/formControls';
import { BackLink, LoadError, SkeletonRows } from '../../../components/parts';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api';
import { useT } from '../../../lib/i18n';
import { newId } from '../../../lib/newId';
import { useWhenQueued } from '../../../offline';
import { useTags } from '../hooks';
import { useCreateTag, useDeleteTag, useRenameTag } from './hooks';
import { messages } from './messages';

/** Settings → Tags: every tag with how many entries carry it, to add, rename or delete. */
export function TagsPage() {
  const t = useT(messages);
  const tags = useTags();
  const titleId = useId();
  // The sheet: a tag to rename, or 'new'.
  const [target, setTarget] = useState<TagView | 'new'>('new');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [deleting, setDeleting] = useState<TagView | null>(null);

  function openSheet(next: TagView | 'new') {
    setTarget(next);
    setSheetOpen(true);
  }

  return (
    <div className="flex flex-col gap-3">
      <BackLink to="/settings">{t.settings}</BackLink>
      <section
        aria-labelledby={titleId}
        aria-busy={tags.isPending || undefined}
        className="rounded-[26px] bg-white p-3.5"
      >
        <div className="flex min-h-10 items-center justify-between gap-3">
          <h2 id={titleId} className="text-xl font-extrabold tracking-[-0.01em] text-ink">
            {t.tags}
          </h2>
          {tags.data !== undefined && (
            <button type="button" onClick={() => openSheet('new')} className={TILE_PILL_CLASS}>
              <PlusIcon />
              {t.newTag}
            </button>
          )}
        </div>
        {tags.data === undefined ? (
          tags.isError ? (
            <LoadError message={t.loadFailed} onRetry={() => void tags.refetch()} retrying={tags.isFetching} />
          ) : (
            <SkeletonRows count={3} />
          )
        ) : tags.data.length === 0 ? (
          <p className="py-3 text-base text-ink/72">{t.empty}</p>
        ) : (
          <ul className="mt-2 divide-y divide-ink/10">
            {tags.data.map((tag) => (
              <li key={tag.id} aria-label={`#${tag.name}`} className="flex min-h-14 items-center gap-3 py-1.5 pl-1">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-semibold text-teal">#{tag.name}</span>
                  <span className="num num-public block text-xs font-semibold text-ink/72">{t.uses(tag.uses)}</span>
                </span>
                <CardIconButton label={t.renameNamed(tag.name)} onClick={() => openSheet(tag)}>
                  <PencilIcon />
                </CardIconButton>
                <CardIconButton label={t.deleteNamed(tag.name)} onClick={() => setDeleting(tag)}>
                  <TrashIcon />
                </CardIconButton>
              </li>
            ))}
          </ul>
        )}
      </section>

      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={target === 'new' ? t.newTag : t.renameTag}
      >
        <TagForm key={target === 'new' ? 'new' : target.id} target={target} onDone={() => setSheetOpen(false)} />
      </BottomSheet>
      <DeleteTagDialog tag={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}

/** The name of a new tag, or a new name for one. */
function TagForm({ target, onDone }: { target: TagView | 'new'; onDone: () => void }) {
  const t = useT(messages);
  const toast = useToast();
  const create = useCreateTag();
  const rename = useRenameTag();
  const mutation = target === 'new' ? create : rename;
  const [name, setName] = useState(target === 'new' ? '' : target.name);
  const [attempted, setAttempted] = useState(false);

  const parsed = TagName.safeParse(name);
  const error = mutation.error;
  const fieldError =
    attempted && !parsed.success
      ? t.nameInvalid
      : error instanceof ApiError && error.code === 'duplicate_name'
        ? t.nameTaken
        : null;
  const general =
    error !== null && fieldError === null && !(error instanceof ApiError && error.code === 'validation')
      ? t.saveFailed
      : null;

  function saved(message: string) {
    toast(message);
    onDone();
  }

  // A change that waits in the offline queue closes the sheet at once (the toast comes from the hook).
  useWhenQueued(mutation, onDone);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempted(true);
    if (!parsed.success || mutation.isPending) return;
    if (target === 'new') {
      create.mutate({ id: newId(), name: parsed.data }, { onSuccess: () => saved(t.tagCreated) });
    } else if (parsed.data === target.name) {
      onDone();
    } else {
      rename.mutate({ id: target.id, patch: { name: parsed.data } }, { onSuccess: () => saved(t.tagRenamed) });
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <TextField
        label={t.name}
        value={name}
        onChange={(next) => {
          setName(next);
          mutation.reset();
        }}
        error={fieldError}
      />
      <SubmitButton
        pending={mutation.isPending}
        label={target === 'new' ? t.create : t.save}
        pendingLabel={target === 'new' ? t.creating : t.saving}
      />
      <SaveAlert message={general} />
    </form>
  );
}

function DeleteTagDialog({ tag, onClose }: { tag: TagView | null; onClose: () => void }) {
  const t = useT(messages);
  const toast = useToast();
  const remove = useDeleteTag();
  // The dialog keeps showing the tag while it closes.
  const [shown, setShown] = useState<TagView | null>(tag);
  if (tag !== null && tag !== shown) setShown(tag);

  return (
    <ConfirmDialog
      open={tag !== null}
      title={shown ? t.deleteTitle(shown.name) : ''}
      message={shown ? t.deleteMessage(shown.uses) : ''}
      confirmLabel={t.delete}
      pendingLabel={t.deleting}
      pending={remove.isPending}
      error={remove.isError ? t.deleteFailed : null}
      onConfirm={() => {
        if (!tag || remove.isPending) return;
        remove.mutate(tag.id, {
          onSuccess: () => {
            toast(t.tagDeleted);
            onClose();
          },
        });
      }}
      onCancel={() => {
        remove.reset();
        onClose();
      }}
    />
  );
}
