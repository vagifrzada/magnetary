import type { GoalKind } from '@magnetary/shared';

type ByKind = Record<GoalKind, string>;

const cap = (text: string) => text.charAt(0).toLocaleUpperCase('az') + text.slice(1);

const en = {
  title: 'Goals',
  goalPeriod: 'Goal period',
  tabs: { week: 'This week', month: 'This month', year: 'This year' } as ByKind,
  previous: { week: 'Previous week', month: 'Previous month', year: 'Previous year' } as ByKind,
  next: { week: 'Next week', month: 'Next month', year: 'Next year' } as ByKind,

  // Periods
  thisPeriod: { week: 'This week', month: 'This month', year: 'This year' } as ByKind,
  lastPeriod: { week: 'Last week', month: 'Last month', year: 'Last year' } as ByKind,
  nextPeriod: { week: 'Next week', month: 'Next month', year: 'Next year' } as ByKind,
  thatPeriod: { week: 'that week', month: 'that month', year: 'that year' } as ByKind,
  addGoalFor: (when: string) => `Add goal for ${when}`,
  noGoalsWereSet: (that: string) => `No goals were set for ${that}.`,
  noGoalsYet: (when: string) => `No goals for ${when} yet. Add the first one.`,
  progressOf: (so: string, target: string) => `${so} of ${target}`,

  // The list
  loadFailed: 'Couldn’t load these goals.',
  doneOf: (done: number, total: number) => `${done} of ${total}`,
  doneSr: ' done',
  addGoal: 'Add goal',
  goalRestored: 'Goal restored',
  restoreFailed: 'Couldn’t restore the goal. Try again.',
  restore: 'Restore',
  restoreAria: (title: string) => `Restore ${title}`,

  // A row
  fromLast: { week: 'From last week', month: 'From last month', year: 'From last year' } as ByKind,
  movedToNext: { week: 'Moved to next week', month: 'Moved to next month', year: 'Moved to next year' } as ByKind,
  editGoalAria: (title: string) => `Edit ${title}`,
  updateProgressFor: (title: string) => `Update progress for ${title}: `,
  progressBar: (title: string) => `${title} progress`,
  editGoal: 'Edit goal',

  // The sheets
  goalArchived: 'This goal is archived. Restore it first.',
  earlierTry: 'An earlier try may have been saved. Check the list, then add the goal again.',
  giveTitle: 'Give the goal a title.',
  goalAdded: 'Goal added',
  goalSaved: 'Goal saved',
  goalArchivedToast: 'Goal archived',
  archiveFailed: 'Couldn’t archive the goal. Try again.',
  archiveGoal: 'Archive goal',
  movedNote: {
    week: 'Moved to next week. Update the copy there; this one stays as it was.',
    month: 'Moved to next month. Update the copy there; this one stays as it was.',
    year: 'Moved to next year. Update the copy there; this one stays as it was.',
  } as ByKind,
  moveToNext: { week: 'Move to next week', month: 'Move to next month', year: 'Move to next year' } as ByKind,
  movedToast: { week: 'Moved to next week', month: 'Moved to next month', year: 'Moved to next year' } as ByKind,
  moveFailed: 'Couldn’t move the goal. Try again.',
  titleLabel: 'Title',
  target: 'Target (optional)',
  targetHint: 'A number to reach, like 2500 or 4.',
  unit: 'Unit (optional)',
  unitHint: 'Like $ or books.',
  soFar: 'So far',
  saveGoal: 'Save goal',
  addingGoal: 'Adding goal…',
  savingGoal: 'Saving goal…',
  updateProgress: 'Update progress',
  progressUpdated: 'Progress updated',
  updatingProgress: 'Updating progress…',
  ofTarget: (amount: string) => `of ${amount}`,

  // Numbers
  negative: 'Use a number of 0 or more.',
  tooLarge: 'Use a number under 1,000,000,000.',
  invalid: 'Enter a number like 2500 or 12.5.',
  zeroTarget: 'The target must be more than zero.',
  targetFirst: 'Add a target first.',

  // The Home tile
  tileNoGoals: 'No goals for this week yet. Add one on the Goals page.',
  tileThisWeek: 'This week',
  none: 'None yet',
  weekDone: 'This week’s goals done',

  // Hooks
  tickFailed: 'Couldn’t update the goal. Try again.',
  orderFailed: 'Couldn’t save the order. Try again.',

  // Waiting to sync and Couldn’t sync (offline mode)
  offlineAddGoal: (title: string) => `Add goal “${title}”`,
  offlineEditGoal: (title: string) => `Goal “${title}”`,
  offlineTickGoal: (title: string, done: boolean) => (done ? `Tick goal “${title}”` : `Untick goal “${title}”`),
  offlineProgress: (title: string) => `Progress of goal “${title}”`,
  offlineReorderGoals: 'Order of goals',
};

const az: typeof en = {
  title: 'Hədəflər',
  goalPeriod: 'Hədəf dövrü',
  tabs: { week: 'Bu həftə', month: 'Bu ay', year: 'Bu il' },
  previous: { week: 'Əvvəlki həftə', month: 'Əvvəlki ay', year: 'Əvvəlki il' },
  next: { week: 'Növbəti həftə', month: 'Növbəti ay', year: 'Növbəti il' },

  thisPeriod: { week: 'Bu həftə', month: 'Bu ay', year: 'Bu il' },
  lastPeriod: { week: 'Keçən həftə', month: 'Keçən ay', year: 'Keçən il' },
  nextPeriod: { week: 'Növbəti həftə', month: 'Növbəti ay', year: 'Növbəti il' },
  thatPeriod: { week: 'həmin həftə', month: 'həmin ay', year: 'həmin il' },
  addGoalFor: (when) => `${cap(when)} üçün hədəf əlavə et`,
  noGoalsWereSet: (that) => `${cap(that)} üçün hədəf qoyulmayıb.`,
  noGoalsYet: (when) => `${cap(when)} üçün hələ hədəf yoxdur. İlkini əlavə edin.`,
  progressOf: (so, target) => `${so} / ${target}`,

  loadFailed: 'Hədəfləri yükləmək alınmadı.',
  doneOf: (done, total) => `${done} / ${total}`,
  doneSr: ' tamamlandı',
  addGoal: 'Hədəf əlavə et',
  goalRestored: 'Hədəf bərpa edildi',
  restoreFailed: 'Hədəfi bərpa etmək alınmadı. Yenidən cəhd edin.',
  restore: 'Bərpa et',
  restoreAria: (title) => `Bərpa et: ${title}`,

  fromLast: { week: 'Keçən həftədən', month: 'Keçən aydan', year: 'Keçən ildən' },
  movedToNext: { week: 'Növbəti həftəyə köçürülüb', month: 'Növbəti aya köçürülüb', year: 'Növbəti ilə köçürülüb' },
  editGoalAria: (title) => `Redaktə et: ${title}`,
  updateProgressFor: (title) => `İrəliləyişi yenilə, ${title}: `,
  progressBar: (title) => `${title}: irəliləyiş`,
  editGoal: 'Hədəfi redaktə et',

  goalArchived: 'Bu hədəf arxivdədir. Əvvəlcə onu bərpa edin.',
  earlierTry: 'Əvvəlki cəhd yadda saxlanılmış ola bilər. Siyahını yoxlayın, sonra hədəfi yenidən əlavə edin.',
  giveTitle: 'Hədəfə başlıq verin.',
  goalAdded: 'Hədəf əlavə edildi',
  goalSaved: 'Hədəf yadda saxlanıldı',
  goalArchivedToast: 'Hədəf arxivləndi',
  archiveFailed: 'Hədəfi arxivləmək alınmadı. Yenidən cəhd edin.',
  archiveGoal: 'Hədəfi arxivlə',
  movedNote: {
    week: 'Növbəti həftəyə köçürülüb. Dəyişiklikləri orada edin; bu hədəf olduğu kimi qalır.',
    month: 'Növbəti aya köçürülüb. Dəyişiklikləri orada edin; bu hədəf olduğu kimi qalır.',
    year: 'Növbəti ilə köçürülüb. Dəyişiklikləri orada edin; bu hədəf olduğu kimi qalır.',
  },
  moveToNext: { week: 'Növbəti həftəyə köçür', month: 'Növbəti aya köçür', year: 'Növbəti ilə köçür' },
  movedToast: { week: 'Növbəti həftəyə köçürüldü', month: 'Növbəti aya köçürüldü', year: 'Növbəti ilə köçürüldü' },
  moveFailed: 'Hədəfi köçürmək alınmadı. Yenidən cəhd edin.',
  titleLabel: 'Başlıq',
  target: 'Çatılacaq rəqəm (könüllü)',
  targetHint: 'Çatmaq istədiyiniz rəqəm, məsələn 2500 və ya 4.',
  unit: 'Vahid (könüllü)',
  unitHint: 'Məsələn, $ və ya kitab.',
  soFar: 'İndiyə qədər',
  saveGoal: 'Hədəfi yadda saxla',
  addingGoal: 'Hədəf əlavə edilir…',
  savingGoal: 'Hədəf saxlanılır…',
  updateProgress: 'İrəliləyişi yenilə',
  progressUpdated: 'İrəliləyiş yeniləndi',
  updatingProgress: 'İrəliləyiş yenilənir…',
  ofTarget: (amount) => `/ ${amount}`,

  negative: '0 və ya daha böyük rəqəm yazın.',
  tooLarge: 'Rəqəm 1,000,000,000 həddindən kiçik olmalıdır.',
  invalid: 'Rəqəm daxil edin, məsələn 2500 və ya 12.5.',
  zeroTarget: 'Çatılacaq rəqəm sıfırdan böyük olmalıdır.',
  targetFirst: 'Əvvəlcə çatılacaq rəqəmi əlavə edin.',

  tileNoGoals: 'Bu həftə üçün hələ hədəf yoxdur. Hədəflər səhifəsində əlavə edin.',
  tileThisWeek: 'Bu həftə',
  none: 'Hələ yoxdur',
  weekDone: 'Bu həftənin tamamlanan hədəfləri',

  tickFailed: 'Hədəfi yeniləmək alınmadı. Yenidən cəhd edin.',
  orderFailed: 'Sıranı yadda saxlamaq alınmadı. Yenidən cəhd edin.',

  // Waiting to sync and Couldn’t sync (offline mode)
  offlineAddGoal: (title: string) => `Hədəf əlavə et: “${title}”`,
  offlineEditGoal: (title: string) => `Hədəf: “${title}”`,
  offlineTickGoal: (title: string, done: boolean) =>
    done ? `Hədəf tamamlandı: “${title}”` : `Hədəf tamamlanmadı: “${title}”`,
  offlineProgress: (title: string) => `Hədəfin irəliləyişi: “${title}”`,
  offlineReorderGoals: 'Hədəflərin sırası',
};

export const messages = { en, az };
