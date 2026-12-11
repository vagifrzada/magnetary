import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { LoadError, Section, SkeletonRows } from '../../components/parts';
import { useDay } from '../../modules/checklist/hooks';
import { AddTodo, NoteField, TodoRow } from '../../modules/checklist/todos';

/** The day's to-dos (with the ones carried over from earlier days), a line to add one, and the day's note. */
export function TodayList({ date }: { date: string }) {
  const day = useDay(date);
  const reduceMotion = useReducedMotion();

  return (
    <Section title="Today" busy={day.isPending}>
      {day.data ? (
        <>
          {day.data.items.length === 0 && (
            <p className="px-2 py-3 text-base text-ink/72">
              No to-dos yet. Add the first one for today.
            </p>
          )}
          <ul>
            <AnimatePresence initial={false}>
              {day.data.items.map((item) => (
                <motion.li
                  key={item.id}
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' }}
                >
                  <TodoRow item={item} date={date} />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          <AddTodo date={date} />
          <NoteField date={date} saved={day.data.note} />
        </>
      ) : day.isError ? (
        <LoadError
          message="Couldn’t load this section."
          onRetry={() => void day.refetch()}
          retrying={day.isFetching}
        />
      ) : (
        <SkeletonRows count={3} />
      )}
    </Section>
  );
}
