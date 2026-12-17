import { useRef } from 'react';
import { Link } from 'react-router';
import { BottomSheet } from '../../components/BottomSheet';
import { LoadError, SkeletonRows } from '../../components/parts';
import { useT } from '../../lib/i18n';
import { useFillDay } from './hooks';
import { messages } from './messages';
import { templateSummary } from './templates/summary';
import { useTemplates } from './templates/hooks';

type FillSheetProps = { date: string; open: boolean; onClose: () => void };

/** Picks a template to fill the day from: its to-dos that the day does not have yet are added. */
export function FillSheet({ date, open, onClose }: FillSheetProps) {
  const t = useT(messages);
  return (
    <BottomSheet open={open} onClose={onClose} title={t.fillFromTemplate}>
      <Templates date={date} onClose={onClose} />
    </BottomSheet>
  );
}

/** The sheet's content, which only exists while the sheet is open, so the templates load when it is asked for. */
function Templates({ date, onClose }: { date: string; onClose: () => void }) {
  const t = useT(messages);
  const templates = useTemplates();
  const fill = useFillDay(date);
  // A ref, not the mutation state: a second tap can land before React has re-rendered.
  const sending = useRef(false);

  function choose(id: string, name: string) {
    if (sending.current) return;
    sending.current = true;
    fill.mutate(
      { templateId: id, name },
      {
        onSuccess: () => onClose(),
        onSettled: () => {
          sending.current = false;
        },
      },
    );
  }

  return templates.data ? (
    templates.data.length === 0 ? (
      <p className="text-base text-ink">
        {t.noTemplates}{' '}
        <Link
          to="/checklist/templates"
          className="inline-flex min-h-11 items-center font-semibold text-teal underline outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal"
        >
          {t.addTemplate}
        </Link>
      </p>
    ) : (
      <ul className="flex flex-col gap-2">
        {templates.data.map((template) => (
          <li key={template.id}>
            <button
              type="button"
              disabled={fill.isPending}
              onClick={() => choose(template.id, template.name)}
              className="flex min-h-14 w-full flex-col justify-center rounded-[18px] bg-mist px-4 py-2 text-left outline-offset-2 focus-visible:outline-2 focus-visible:outline-teal active:bg-track disabled:opacity-60"
            >
              <span className="truncate text-base font-medium text-ink">{template.name}</span>
              <span className="text-sm text-ink/72">
                {templateSummary(template)}
                {template.on || template.schedule.kind === 'none' ? '' : t.off}
              </span>
            </button>
          </li>
        ))}
      </ul>
    )
  ) : templates.isError ? (
    <LoadError
      message={t.loadTemplatesFailed}
      onRetry={() => void templates.refetch()}
      retrying={templates.isFetching}
    />
  ) : (
    <SkeletonRows count={3} />
  );
}
