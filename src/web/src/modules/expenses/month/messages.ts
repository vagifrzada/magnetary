const en = {
  // The filters.
  show: 'Show',
  category: 'Category',
  statusAll: 'All',
  statusUnpaid: 'To pay',
  statusPaid: 'Paid',
  everyCategory: 'Every category',

  // The list.
  monthBills: (month: string) => `${month} bills`,
  paidOf: (paid: number, total: number) => `${paid} of ${total} paid`,
  preview: (month: string) => `Preview: these bills join ${month} when it starts.`,
  noneListed: (month: string) => `No bills were listed for ${month}.`,
  noneDue: (month: string) =>
    `No bills due in ${month}. Add one for this month, or set up the ones you pay every month in All bills.`,
  loadFailed: 'Couldn’t load this month’s bills.',
  addFor: (month: string) => `Add a bill for ${month}`,
  noMatches: 'No bills match these filters.',
  noBills: 'No bills.',
  showAll: 'Show all bills',

  // The note.
  note: 'Note',
  notePlaceholder: 'Anything to remember this month',

  // A row.
  paidOn: (date: string) => `Paid ${date}`,
  paidFrom: (account: string) => `Paid from ${account}`,
  dueOn: (date: string) => `Due ${date}`,
  previewTag: 'Preview',
  oneOff: 'One-off',
  overdue: 'Overdue',
  undoAfterSync: 'You can undo this once it has synced.',
  tapAgainTo: (name: string) => `Tap again to remove ${name}`,
  removeFrom: (name: string, month: string) => `Remove ${name} from ${month}`,
  tapAgain: 'Tap again',

  // The one-off sheet.
  dueDate: 'Due date',
  addBill: 'Add bill',
  addingBill: 'Adding bill…',
  pickDay: (month: string) => `Pick a day in ${month}.`,
  billAdded: (month: string) => `Bill added to ${month}`,
};

const az: typeof en = {
  show: 'Göstər',
  category: 'Kateqoriya',
  statusAll: 'Hamısı',
  statusUnpaid: 'Ödəniləcək',
  statusPaid: 'Ödənilib',
  everyCategory: 'Bütün kateqoriyalar',

  monthBills: (month) => `${month} ödənişləri`,
  paidOf: (paid, total) => `${paid} / ${total} ödənilib`,
  preview: (month) => `Önbaxış: bu ödənişlər ${month} başlayanda siyahıya əlavə olunacaq.`,
  noneListed: (month) => `${month} üçün ödəniş siyahıya salınmayıb.`,
  noneDue: (month) =>
    `${month} üçün ödəniş yoxdur. Bu ay üçün ödəniş əlavə edin və ya hər ay ödədiklərinizi Bütün ödənişlər bölməsində qurun.`,
  loadFailed: 'Bu ayın ödənişlərini yükləmək alınmadı.',
  addFor: (month) => `${month} üçün ödəniş əlavə et`,
  noMatches: 'Bu filtrlərə uyğun ödəniş yoxdur.',
  noBills: 'Ödəniş yoxdur.',
  showAll: 'Bütün ödənişləri göstər',

  note: 'Qeyd',
  notePlaceholder: 'Bu ay üçün yadda saxlamaq istədiyiniz hər şey',

  paidOn: (date) => `${date} tarixində ödənilib`,
  paidFrom: (account) => `Ödənilən hesab: ${account}`,
  dueOn: (date) => `Son tarix: ${date}`,
  previewTag: 'Önbaxış',
  oneOff: 'Birdəfəlik',
  overdue: 'Gecikib',
  undoAfterSync: 'Bunu sinxronlaşandan sonra geri qaytara bilərsiniz.',
  tapAgainTo: (name) => `Çıxarmaq üçün yenidən toxunun: ${name}`,
  removeFrom: (name, month) => `${month} siyahısından çıxar: ${name}`,
  tapAgain: 'Yenidən toxunun',

  dueDate: 'Son tarix',
  addBill: 'Ödəniş əlavə et',
  addingBill: 'Ödəniş əlavə edilir…',
  pickDay: (month) => `${month} ayı daxilində gün seçin.`,
  billAdded: (month) => `Ödəniş ${month} siyahısına əlavə edildi`,
};

export const messages = { en, az };
