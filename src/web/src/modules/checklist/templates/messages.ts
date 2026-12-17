const en = {
  title: 'Templates',
  backToChecklist: 'Checklist',
  addTemplate: 'Add template',
  editTemplate: 'Edit template',
  yourTemplates: 'Your templates',
  loadTemplatesFailed: 'Couldn’t load your templates.',
  noTemplates: 'No templates yet. Add one for the things you do on a schedule.',
  noItemsYet: 'No items yet',
  more: (count: number) => `+${count} more`,
  itemCount: (count: number) => `${count} ${count === 1 ? 'item' : 'items'}`,
  archivedCard: 'Archived. Restore it to use it again.',
  doesntFill: 'Doesn’t fill days on its own.',
  restore: (name: string) => `Restore ${name}`,
  edit: (name: string) => `Edit ${name}`,
  delete: (name: string) => `Delete ${name}`,
  deleteTitle: (name: string) => `Delete ${name}?`,
  deleteMessage:
    'The template and its items will be deleted for good. To-dos it already put on your checklist stay there.',
  deleteTemplate: 'Delete template',
  deleting: 'Deleting…',
  deleteFailed: 'Couldn’t delete the template. Try again.',
  templateDeleted: 'Template deleted',
  templateRestored: 'Template restored',
  restoreFailed: 'Couldn’t restore the template. Try again.',
  fillsChecklist: 'Fills Checklist',

  // The switch
  switchedOn: 'Template switched on. Starts tomorrow.',
  switchedOff: 'Template switched off',
  switchFailed: 'Couldn’t switch the template. Try again.',

  // The template's page
  templateLabel: 'Template',
  notFound: 'Template not found.',
  loadFailed: 'Couldn’t load this template.',
  switchOnHint: 'Switch on to start from tomorrow.',
  addsItems: 'Adds its items to each day it repeats on.',
  templateArchivedToast: 'Template archived',
  archiveFailed: 'Couldn’t archive the template. Try again.',
  editButton: 'Edit',
  thisArchived: 'This template is archived.',
  fillByHand: 'Doesn’t fill days on its own. Use Fill from template on a day.',
  restoreTemplate: 'Restore template',
  archiveTemplate: 'Archive template',
  items: 'Items',
  itemDeleted: 'Item deleted',
  deleteItemFailed: 'Couldn’t delete the item. Try again.',
  noItemsAddFirst: 'No items yet. Add the first one.',
  newItemsStart: 'New items start tomorrow. Use Fill from template on Checklist to add them today.',
  addItem: 'Add an item',
  addItemFailed: 'Couldn’t add the item. Try again.',
  editItemAria: (text: string) => `Edit ${text}`,
  deleteItemAria: (text: string) => `Delete ${text}`,

  // The sheets
  templateArchived: 'This template is archived. Restore it to change it.',
  earlierTry: 'An earlier try may have been saved. Check the list, then save again.',
  itemTooLong: 'Keep each item to 200 characters.',
  enterName: 'Enter a name.',
  nameTooLong: 'Use 60 characters or fewer.',
  name: 'Name',
  addingTemplate: 'Adding template…',
  templateAdded: 'Template added',
  templateSaved: 'Template saved',
  save: 'Save',
  saving: 'Saving…',
  editItem: 'Edit item',
  itemGone: 'That item no longer exists.',
  writeItem: 'Write what the item is.',
  itemSaved: 'Item saved',
  item: 'Item',
  tickedOneByOne: 'Ticked one by one on the day.',

  // The schedule picker
  repeats: 'Repeats',
  days: 'Days',
  kinds: {
    none: 'No repeat',
    daily: 'Every day',
    weekdays: 'Weekdays',
    weekends: 'Weekends',
    days: 'Chosen days',
  },
  weekdayNames: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  weekdayShort: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],

  // The items editor
  itemsLabel: 'Items',
  itemsHint: 'Enter adds the next one, Tab makes a sub-item.',
  newItem: 'New item',
  newSubItem: 'New sub-item',
  newNestedSubItem: 'New nested sub-item',
  /** `path` holds the number of each level, outermost first: [2] is "Item 2", [2, 1] is "Sub-item 1 of item 2". */
  rowName: (path: number[]) =>
    [...path]
      .reverse()
      .map((n, i) => {
        const level = path.length - 1 - i;
        const kind = level === 0 ? 'item' : 'sub-item';
        return i === 0 ? `${level === 0 ? 'Item' : 'Sub-item'} ${n}` : `of ${kind} ${n}`;
      })
      .join(' '),
  thisRow: 'this row',
  addFirstItem: 'Add the first item',
  addSubItem: 'Add a sub-item',
  addAnotherItem: 'Add another item',
  indent: (label: string) => `Indent ${label}`,
  indentTitle: 'Make it a sub-item (Tab)',
  outdent: (label: string) => `Outdent ${label}`,
  outdentTitle: 'Move it out a level (Shift+Tab)',
  remove: (label: string) => `Remove ${label}`,
};

const az: typeof en = {
  title: 'Şablonlar',
  backToChecklist: 'Gündəlik',
  addTemplate: 'Şablon əlavə et',
  editTemplate: 'Şablonu redaktə et',
  yourTemplates: 'Şablonlarınız',
  loadTemplatesFailed: 'Şablonlarınızı yükləmək alınmadı.',
  noTemplates: 'Hələ şablon yoxdur. Cədvəl üzrə etdiyiniz işlər üçün şablon əlavə edin.',
  noItemsYet: 'Hələ bənd yoxdur',
  more: (count) => `+${count} daha`,
  itemCount: (count) => `${count} bənd`,
  archivedCard: 'Arxivdədir. Yenidən istifadə üçün bərpa edin.',
  doesntFill: 'Günləri özü doldurmur.',
  restore: (name) => `Bərpa et: ${name}`,
  edit: (name) => `Redaktə et: ${name}`,
  delete: (name) => `Sil: ${name}`,
  deleteTitle: (name) => `${name} silinsin?`,
  deleteMessage:
    'Şablon və onun bəndləri birdəfəlik silinəcək. Şablonun gündəliyinizə artıq əlavə etdiyi tapşırıqlar qalacaq.',
  deleteTemplate: 'Şablonu sil',
  deleting: 'Silinir…',
  deleteFailed: 'Şablonu silmək alınmadı. Yenidən cəhd edin.',
  templateDeleted: 'Şablon silindi',
  templateRestored: 'Şablon bərpa edildi',
  restoreFailed: 'Şablonu bərpa etmək alınmadı. Yenidən cəhd edin.',
  fillsChecklist: 'Gündəliyi doldurur',

  switchedOn: 'Şablon işə salındı. Sabahdan başlayır.',
  switchedOff: 'Şablon söndürüldü',
  switchFailed: 'Şablonu dəyişmək alınmadı. Yenidən cəhd edin.',

  templateLabel: 'Şablon',
  notFound: 'Şablon tapılmadı.',
  loadFailed: 'Bu şablonu yükləmək alınmadı.',
  switchOnHint: 'Sabahdan başlamaq üçün işə salın.',
  addsItems: 'Bəndlərini təkrarlandığı hər günə əlavə edir.',
  templateArchivedToast: 'Şablon arxivləndi',
  archiveFailed: 'Şablonu arxivləmək alınmadı. Yenidən cəhd edin.',
  editButton: 'Redaktə et',
  thisArchived: 'Bu şablon arxivdədir.',
  fillByHand: 'Günləri özü doldurmur. İstənilən gündə “Şablondan doldur” düyməsindən istifadə edin.',
  restoreTemplate: 'Şablonu bərpa et',
  archiveTemplate: 'Şablonu arxivlə',
  items: 'Bəndlər',
  itemDeleted: 'Bənd silindi',
  deleteItemFailed: 'Bəndi silmək alınmadı. Yenidən cəhd edin.',
  noItemsAddFirst: 'Hələ bənd yoxdur. İlkini əlavə edin.',
  newItemsStart:
    'Yeni bəndlər sabahdan başlayır. Bu gün əlavə etmək üçün Gündəlikdə “Şablondan doldur” düyməsindən istifadə edin.',
  addItem: 'Bənd əlavə et',
  addItemFailed: 'Bəndi əlavə etmək alınmadı. Yenidən cəhd edin.',
  editItemAria: (text) => `Redaktə et: ${text}`,
  deleteItemAria: (text) => `Sil: ${text}`,

  templateArchived: 'Bu şablon arxivdədir. Dəyişmək üçün onu bərpa edin.',
  earlierTry: 'Əvvəlki cəhd yadda saxlanılmış ola bilər. Siyahını yoxlayın, sonra yenidən yadda saxlayın.',
  itemTooLong: 'Hər bənd ən çox 200 simvol ola bilər.',
  enterName: 'Ad daxil edin.',
  nameTooLong: 'Ən çox 60 simvol istifadə edin.',
  name: 'Ad',
  addingTemplate: 'Şablon əlavə edilir…',
  templateAdded: 'Şablon əlavə edildi',
  templateSaved: 'Şablon yadda saxlanıldı',
  save: 'Yadda saxla',
  saving: 'Saxlanılır…',
  editItem: 'Bəndi redaktə et',
  itemGone: 'Bu bənd artıq mövcud deyil.',
  writeItem: 'Bəndin nə olduğunu yazın.',
  itemSaved: 'Bənd yadda saxlanıldı',
  item: 'Bənd',
  tickedOneByOne: 'Gün ərzində ayrı-ayrılıqda işarələnir.',

  repeats: 'Təkrarlanır',
  days: 'Günlər',
  kinds: {
    none: 'Təkrarlanmır',
    daily: 'Hər gün',
    weekdays: 'İş günləri',
    weekends: 'Həftə sonları',
    days: 'Seçilmiş günlər',
  },
  weekdayNames: ['Bazar ertəsi', 'Çərşənbə axşamı', 'Çərşənbə', 'Cümə axşamı', 'Cümə', 'Şənbə', 'Bazar'],
  weekdayShort: ['B.e.', 'Ç.a.', 'Çrş', 'C.a.', 'Cüm', 'Şnb', 'Baz'],

  itemsLabel: 'Bəndlər',
  itemsHint: 'Enter növbətini əlavə edir, Tab alt bənd yaradır.',
  newItem: 'Yeni bənd',
  newSubItem: 'Yeni alt bənd',
  newNestedSubItem: 'Yeni daxili alt bənd',
  rowName: (path) =>
    [...path]
      .reverse()
      .map((n, i) => {
        const level = path.length - 1 - i;
        const kind = level === 0 ? 'bənd' : 'alt bənd';
        return i === 0 ? `${level === 0 ? 'Bənd' : 'Alt bənd'} ${n}` : `${kind} ${n} daxilində`;
      })
      .join(', '),
  thisRow: 'bu sətir',
  addFirstItem: 'İlk bəndi əlavə edin',
  addSubItem: 'Alt bənd əlavə edin',
  addAnotherItem: 'Başqa bənd əlavə edin',
  indent: (label) => `Alt bənd et: ${label}`,
  indentTitle: 'Alt bənd et (Tab)',
  outdent: (label) => `Bir səviyyə çıxar: ${label}`,
  outdentTitle: 'Bir səviyyə çıxar (Shift+Tab)',
  remove: (label) => `Çıxar: ${label}`,
};

export const messages = { en, az };
