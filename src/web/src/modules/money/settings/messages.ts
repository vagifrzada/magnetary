const en = {
  settings: 'Settings',
  categoriesAndLimits: 'Categories & limits',
  newCategory: 'New category',
  editCategory: 'Edit category',
  loadFailed: 'Couldn’t load your categories.',
  noCategories: 'No categories yet.',
  expenses: 'Expenses',
  income: 'Income',
  expensesAndIncome: 'Expenses and income',
  unarchive: 'Unarchive',
  unarchiveNamed: (name: string) => `Unarchive ${name}`,
  deleteNamed: (name: string) => `Delete ${name}`,
  editNamed: (name: string) => `Edit ${name}`,
  delete: 'Delete',
  categoryUnarchived: 'Category unarchived',
  unarchiveFailed: 'Couldn’t unarchive. Try again.',
  noLimit: 'No limit',
  limitOf: (amount: string) => `Limit ${amount}`,

  // The category sheet
  name: 'Name',
  kind: 'Kind',
  kindExpense: 'Expense',
  kindIncome: 'Income',
  kindBoth: 'Both',
  limit: 'Limit',
  limitCurrency: 'Limit currency',
  addCategory: 'Add category',
  addingCategory: 'Adding category…',
  save: 'Save',
  saving: 'Saving…',
  removeLimit: 'Remove limit',
  archiveCategory: 'Archive category',
  categoryAdded: 'Category added',
  categorySaved: 'Category saved',
  categoryArchived: 'Category archived',
  limitRemoved: 'Limit removed',
  enterName: 'Enter a name.',
  nameTooLong: 'Use 40 characters or fewer.',
  limitInvalid: 'Enter an amount like 500.00.',
  duplicateName: 'A category with that name already exists.',
  systemCategory: 'That category can’t be changed.',
  categoryGone: 'That category no longer exists.',
  kindInUse: 'Transactions or bills of the kind you’re taking away still use this category. Pick Both instead.',

  // Deleting a category
  deleteTitle: (name: string) => `Delete ${name}?`,
  transactionsAndBills: (transactions: number, bills: number) => {
    const parts = [];
    if (transactions > 0) parts.push(`${transactions} ${transactions === 1 ? 'transaction' : 'transactions'}`);
    if (bills > 0) parts.push(`${bills} ${bills === 1 ? 'bill' : 'bills'}`);
    return parts.join(' and ');
  },
  checkFailed: (name: string) => `Couldn’t check what uses ${name}.`,
  checking: (name: string) => `Checking what uses ${name}…`,
  unused: (name: string) => `${name} will be deleted for good. Are you sure?`,
  needsTarget: (name: string, usage: string, kind: string) =>
    `${name} is used by ${usage}. Add another ${kind === 'both' ? 'expense and income' : kind} category to move them to, then delete it.`,
  willMove: (name: string, usage: string) =>
    `${name} is used by ${usage}. They move to the category you pick, then ${name} is deleted for good.`,
  deleteConfirm: 'Delete category',
  deleting: 'Deleting…',
  moveThemTo: 'Move them to',
  pickCategory: 'Pick a category',
  categoryDeleted: 'Category deleted',
  usedSince: 'Something new uses this category. Try again.',
  deleteFailed: 'Couldn’t delete the category. Try again.',
};

const az: typeof en = {
  settings: 'Ayarlar',
  categoriesAndLimits: 'Kateqoriyalar və limitlər',
  newCategory: 'Yeni kateqoriya',
  editCategory: 'Kateqoriyanı redaktə et',
  loadFailed: 'Kateqoriyalarınızı yükləmək alınmadı.',
  noCategories: 'Hələ kateqoriya yoxdur.',
  expenses: 'Xərclər',
  income: 'Gəlirlər',
  expensesAndIncome: 'Xərclər və gəlirlər',
  unarchive: 'Arxivdən çıxar',
  unarchiveNamed: (name) => `Arxivdən çıxar: ${name}`,
  deleteNamed: (name) => `Sil: ${name}`,
  editNamed: (name) => `Redaktə et: ${name}`,
  delete: 'Sil',
  categoryUnarchived: 'Kateqoriya arxivdən çıxarıldı',
  unarchiveFailed: 'Arxivdən çıxarmaq alınmadı. Yenidən cəhd edin.',
  noLimit: 'Limit yoxdur',
  limitOf: (amount) => `Limit ${amount}`,

  name: 'Ad',
  kind: 'Növ',
  kindExpense: 'Xərc',
  kindIncome: 'Gəlir',
  kindBoth: 'Hər ikisi',
  limit: 'Limit',
  limitCurrency: 'Limit valyutası',
  addCategory: 'Kateqoriya əlavə et',
  addingCategory: 'Kateqoriya əlavə edilir…',
  save: 'Yadda saxla',
  saving: 'Saxlanılır…',
  removeLimit: 'Limiti sil',
  archiveCategory: 'Kateqoriyanı arxivlə',
  categoryAdded: 'Kateqoriya əlavə edildi',
  categorySaved: 'Kateqoriya yadda saxlanıldı',
  categoryArchived: 'Kateqoriya arxivləndi',
  limitRemoved: 'Limit silindi',
  enterName: 'Adı daxil edin.',
  nameTooLong: '40 simvol və ya daha az istifadə edin.',
  limitInvalid: 'Məbləği 500.00 kimi daxil edin.',
  duplicateName: 'Bu adda kateqoriya artıq var.',
  systemCategory: 'Bu kateqoriyanı dəyişmək olmaz.',
  categoryGone: 'Bu kateqoriya artıq mövcud deyil.',
  kindInUse:
    'Çıxardığınız növdən olan əməliyyatlar və ya ödənişlər hələ bu kateqoriyadan istifadə edir. Əvəzinə «Hər ikisi» seçin.',

  deleteTitle: (name) => `${name} silinsin?`,
  transactionsAndBills: (transactions, bills) => {
    const parts = [];
    if (transactions > 0) parts.push(`${transactions} əməliyyat`);
    if (bills > 0) parts.push(`${bills} ödəniş`);
    return parts.join(' və ');
  },
  checkFailed: (name) => `${name} kateqoriyasının harada istifadə olunduğunu yoxlamaq alınmadı.`,
  checking: (name) => `${name} kateqoriyasının harada istifadə olunduğu yoxlanılır…`,
  unused: (name) => `${name} kateqoriyası həmişəlik silinəcək. Əminsiniz?`,
  needsTarget: (name, usage, kind) =>
    `${name} kateqoriyasından ${usage} istifadə edir. Onları köçürmək üçün başqa ${kind === 'income' ? 'gəlir' : kind === 'both' ? 'xərc və gəlir' : 'xərc'} kateqoriyası əlavə edin, sonra bunu silin.`,
  willMove: (name, usage) =>
    `${name} kateqoriyasından ${usage} istifadə edir. Onlar seçdiyiniz kateqoriyaya köçürüləcək, sonra ${name} kateqoriyası həmişəlik silinəcək.`,
  deleteConfirm: 'Kateqoriyanı sil',
  deleting: 'Silinir…',
  moveThemTo: 'Köçürüləcək kateqoriya',
  pickCategory: 'Kateqoriya seçin',
  categoryDeleted: 'Kateqoriya silindi',
  usedSince: 'Bu kateqoriyadan yeni bir şey istifadə edir. Yenidən cəhd edin.',
  deleteFailed: 'Kateqoriyanı silmək alınmadı. Yenidən cəhd edin.',
};

export const messages = { en, az };
