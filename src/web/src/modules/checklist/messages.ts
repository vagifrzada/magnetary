const en = {
  // The day page
  title: 'Checklist',
  templatesLink: 'Templates',
  statsLink: 'Stats',
  today: 'Today',
  yesterday: 'Yesterday',
  tomorrow: 'Tomorrow',
  backToToday: 'Back to today',
  goToDate: 'Go to date',
  daysOfTheWeek: 'Days of the week',
  todayAria: (heading: string) => `${heading}, today`,
  todos: 'To-dos',
  doneCount: (done: number, total: number) => `${done} of ${total} done`,
  loadDayError: 'Couldn’t load this day.',
  note: 'Note',
  nothingPlanned: 'Nothing was planned for this day.',
  noTodosToday: 'No to-dos yet. Add the first one for today.',
  nothingPlannedYet: 'Nothing planned yet. Add a to-do or fill from a template.',
  previewLine: 'Preview: templates add these when the day starts.',
  fillFromTemplate: 'Fill from template',

  // The streak tile
  streakTitle: 'Streak',
  streakDays: (n: number) => (n === 1 ? '1 day' : `${n} days`),
  streakBest: (n: number) => `best ${n}`,
  noStreaksYet: 'Fill a day from a template and tick its items to start a streak.',

  // A to-do row
  preview: 'Preview',
  from: (day: string) => `from ${day}`,
  subItemsOf: (label: string) => `${label}: sub-items`,
  editTodo: (text: string) => `Edit ${text}`,
  deleteTodo: (text: string) => `Delete ${text}`,
  todoDeleted: 'To-do deleted',
  deleteTodoFailed: 'Couldn’t delete the to-do. Try again.',
  addTodoFailed: 'Couldn’t add the to-do. Try again.',
  addTodo: 'Add a to-do',
  addTodoPlaceholder: 'Add a to-do…',
  add: 'Add',
  updateTodoFailed: 'Couldn’t update the to-do. Try again.',

  // Archive checklist
  archiveChecklist: 'Archive checklist',
  archiveChecklistAria: 'Archive this day’s checklist',
  archiving: 'Archiving…',
  checklistArchived: 'Checklist archived',
  archiveFailed: 'Couldn’t archive the checklist. Try again.',
  archivedChecklist: 'Archived checklist',
  archivedDone: 'done',
  restoreChecklist: 'Restore',
  restoring: 'Restoring…',
  checklistRestored: 'Checklist restored',
  restoreFailed: 'Couldn’t restore the checklist. Try again.',
  deleteArchived: 'Delete',
  deleteArchivedTitle: 'Delete the archived checklist?',
  deleteArchivedMessage: (count: number, heading: string) =>
    `${count === 1 ? 'The archived to-do' : `All ${count} archived to-dos`} from ${heading} will be deleted. This can’t be undone.`,
  deleting: 'Deleting…',
  deleteArchivedFailed: 'Couldn’t delete the archived checklist. Try again.',
  archivedDeleted: 'Archived checklist deleted',

  // Edit to-do
  editTodoTitle: 'Edit to-do',
  todoGone: 'That to-do no longer exists.',
  writeTodo: 'Write what the to-do is.',
  todoSaved: 'To-do saved',
  todo: 'To-do',
  save: 'Save',
  saving: 'Saving…',

  // Fill from template
  noTemplates: 'No templates yet.',
  addTemplate: 'Add a template',
  off: ' · Off',
  loadTemplatesFailed: 'Couldn’t load the templates.',
  nothingToAdd: (name: string) => `Nothing new to add from ${name}.`,
  filledFrom: (name: string) => `Filled from ${name}.`,
  fillFailed: 'Couldn’t fill from the template. Try again.',

  // Notes and order
  saveNoteFailed: 'Couldn’t save the note. Try again.',
  saveOrderFailed: 'Couldn’t save the order. Try again.',

  // Sub-items outline editor
  subItems: 'Sub-items',
  newNestedSubItem: 'New nested sub-item',
  newSubItem: 'New sub-item',
  /** `path` holds the number of each level, outermost first: [2] is "Sub-item 2", [2, 1] is "Sub-item 1 of sub-item 2". */
  subItemName: (path: number[]) =>
    [...path]
      .reverse()
      .map((n, i) => (i === 0 ? `Sub-item ${n}` : `of sub-item ${n}`))
      .join(' '),
  addNestedSubItem: 'Add a nested sub-item',
  addSubItem: 'Add a sub-item',
  dragToReorder: 'Drag to reorder',
  indent: (label: string) => `Indent ${label}`,
  indentTitle: 'Indent (Tab)',
  outdent: (label: string) => `Outdent ${label}`,
  outdentTitle: 'Outdent (Shift+Tab)',
  remove: (label: string) => `Remove ${label}`,
  moveUp: 'Move up',
  moveDown: 'Move down',

  // Home tiles
  greetingTitle: 'Greeting',
  hello: (part: 'morning' | 'afternoon' | 'evening', name: string) => `Good ${part}, ${name}.`,
  nothingOnList: 'Nothing on today’s list yet.',
  allDone: 'All done for today.',
  thingsLeft: (open: number) => {
    const words = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
    return open === 1 ? 'One thing left today.' : `${words[open - 1] ?? open} things left today.`;
  },
  noteTitle: 'Today’s note',
  noNote: 'No note yet. Write one on the Checklist page.',
  todayTitle: 'Today',
  todayProgress: (done: number, total: number) => `Today, ${done} of ${total} done`,
  noTodosYet: 'No to-dos yet. Add one on the Checklist page.',
  seeAll: (count: number) => `See all ${count}`,

  // Waiting to sync and Couldn’t sync (offline mode)
  offlineAddTodo: (text: string) => `Add to-do “${text}”`,
  offlineTick: (text: string, done: boolean) => (done ? `Tick “${text}”` : `Untick “${text}”`),
  offlineEditTodo: (text: string) => `Edit to-do “${text}”`,
  offlineDeleteTodo: (text: string) => `Delete to-do “${text}”`,
  offlineReorderTodos: (day: string) => `Order of to-dos for ${day}`,
  offlineReorderSubItems: (text: string) => `Order of sub-items of “${text}”`,
  offlineNote: (day: string) => `Note for ${day}`,
};

const az: typeof en = {
  title: 'Gündəlik',
  templatesLink: 'Şablonlar',
  statsLink: 'Statistika',
  today: 'Bu gün',
  yesterday: 'Dünən',
  tomorrow: 'Sabah',
  backToToday: 'Bu günə qayıt',
  goToDate: 'Tarixə keç',
  daysOfTheWeek: 'Həftənin günləri',
  todayAria: (heading) => `${heading}, bu gün`,
  todos: 'Tapşırıqlar',
  doneCount: (done, total) => `${done} / ${total} tamamlandı`,
  loadDayError: 'Bu tarixi yükləmək alınmadı.',
  note: 'Qeyd',
  nothingPlanned: 'Bu tarix üçün heç nə planlaşdırılmayıb.',
  noTodosToday: 'Hələ tapşırıq yoxdur. Bu gün üçün ilk tapşırığı əlavə edin.',
  nothingPlannedYet: 'Hələ heç nə planlaşdırılmayıb. Tapşırıq əlavə edin və ya şablondan doldurun.',
  previewLine: 'Önbaxış: şablonlar bunları gün başlayanda əlavə edəcək.',
  fillFromTemplate: 'Şablondan doldur',

  streakTitle: 'Seriya',
  streakDays: (n) => `${n} gün`,
  streakBest: (n) => `ən çox ${n}`,
  noStreaksYet: 'Seriyaya başlamaq üçün bir günü şablondan doldurun və maddələrini işarələyin.',

  preview: 'Önbaxış',
  from: (day) => `${day} tarixindən`,
  subItemsOf: (label) => `${label}: alt bəndlər`,
  editTodo: (text) => `Redaktə et: ${text}`,
  deleteTodo: (text) => `Sil: ${text}`,
  todoDeleted: 'Tapşırıq silindi',
  deleteTodoFailed: 'Tapşırığı silmək alınmadı. Yenidən cəhd edin.',
  addTodoFailed: 'Tapşırığı əlavə etmək alınmadı. Yenidən cəhd edin.',
  addTodo: 'Tapşırıq əlavə et',
  addTodoPlaceholder: 'Tapşırıq əlavə et…',
  add: 'Əlavə et',
  updateTodoFailed: 'Tapşırığı yeniləmək alınmadı. Yenidən cəhd edin.',

  archiveChecklist: 'Siyahını arxivlə',
  archiveChecklistAria: 'Bu günün siyahısını arxivlə',
  archiving: 'Arxivlənir…',
  checklistArchived: 'Siyahı arxivləndi',
  archiveFailed: 'Siyahını arxivləmək alınmadı. Yenidən cəhd edin.',
  archivedChecklist: 'Arxivdəki siyahı',
  archivedDone: 'edilib',
  restoreChecklist: 'Bərpa et',
  restoring: 'Bərpa olunur…',
  checklistRestored: 'Siyahı bərpa olundu',
  restoreFailed: 'Siyahını bərpa etmək alınmadı. Yenidən cəhd edin.',
  deleteArchived: 'Sil',
  deleteArchivedTitle: 'Arxivdəki siyahı silinsin?',
  deleteArchivedMessage: (count, heading) =>
    `${heading}: arxivdəki ${count === 1 ? 'tapşırıq' : `bütün ${count} tapşırıq`} silinəcək. Bunu geri qaytarmaq olmaz.`,
  deleting: 'Silinir…',
  deleteArchivedFailed: 'Arxivdəki siyahını silmək alınmadı. Yenidən cəhd edin.',
  archivedDeleted: 'Arxivdəki siyahı silindi',

  editTodoTitle: 'Tapşırığı redaktə et',
  todoGone: 'Bu tapşırıq artıq mövcud deyil.',
  writeTodo: 'Tapşırığın nə olduğunu yazın.',
  todoSaved: 'Tapşırıq yadda saxlanıldı',
  todo: 'Tapşırıq',
  save: 'Yadda saxla',
  saving: 'Saxlanılır…',

  noTemplates: 'Hələ şablon yoxdur.',
  addTemplate: 'Şablon əlavə et',
  off: ' · Söndürülüb',
  loadTemplatesFailed: 'Şablonları yükləmək alınmadı.',
  nothingToAdd: (name) => `${name}: əlavə ediləcək yeni tapşırıq yoxdur.`,
  filledFrom: (name) => `Dolduruldu: ${name}.`,
  fillFailed: 'Şablondan doldurmaq alınmadı. Yenidən cəhd edin.',

  saveNoteFailed: 'Qeydi yadda saxlamaq alınmadı. Yenidən cəhd edin.',
  saveOrderFailed: 'Sıranı yadda saxlamaq alınmadı. Yenidən cəhd edin.',

  subItems: 'Alt bəndlər',
  newNestedSubItem: 'Yeni daxili alt bənd',
  newSubItem: 'Yeni alt bənd',
  subItemName: (path) =>
    [...path]
      .reverse()
      .map((n, i) => (i === 0 ? `Alt bənd ${n}` : `alt bənd ${n} daxilində`))
      .join(', '),
  addNestedSubItem: 'Daxili alt bənd əlavə edin',
  addSubItem: 'Alt bənd əlavə edin',
  dragToReorder: 'Sıranı dəyişmək üçün sürüşdürün',
  indent: (label) => `Alt bənd et: ${label}`,
  indentTitle: 'Alt bənd et (Tab)',
  outdent: (label) => `Bir səviyyə çıxar: ${label}`,
  outdentTitle: 'Bir səviyyə çıxar (Shift+Tab)',
  remove: (label) => `Çıxar: ${label}`,
  moveUp: 'Yuxarı apar',
  moveDown: 'Aşağı apar',

  greetingTitle: 'Salamlama',
  hello: (part, name) =>
    `${{ morning: 'Sabahınız xeyir', afternoon: 'Günortanız xeyir', evening: 'Axşamınız xeyir' }[part]}, ${name}.`,
  nothingOnList: 'Bu günün siyahısında hələ heç nə yoxdur.',
  allDone: 'Bu gün üçün hər şey tamamdır.',
  thingsLeft: (open) => (open === 1 ? 'Bu gün bir tapşırıq qalıb.' : `Bu gün ${open} tapşırıq qalıb.`),
  noteTitle: 'Bu günün qeydi',
  noNote: 'Hələ qeyd yoxdur. Gündəlik səhifəsində yazın.',
  todayTitle: 'Bu gün',
  todayProgress: (done, total) => `Bu gün: ${done} / ${total} tamamlandı`,
  noTodosYet: 'Hələ tapşırıq yoxdur. Gündəlik səhifəsində əlavə edin.',
  seeAll: (count) => `Hamısına bax (${count})`,

  // Waiting to sync and Couldn’t sync (offline mode)
  offlineAddTodo: (text: string) => `Tapşırıq əlavə et: “${text}”`,
  offlineTick: (text: string, done: boolean) => (done ? `“${text}” tamamlandı` : `“${text}” tamamlanmadı`),
  offlineEditTodo: (text: string) => `Tapşırığı dəyiş: “${text}”`,
  offlineDeleteTodo: (text: string) => `Tapşırığı sil: “${text}”`,
  offlineReorderTodos: (day: string) => `${day} üçün tapşırıqların sırası`,
  offlineReorderSubItems: (text: string) => `“${text}” alt bəndlərinin sırası`,
  offlineNote: (day: string) => `${day} üçün qeyd`,
};

export const messages = { en, az };
