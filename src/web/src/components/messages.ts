import type { Messages } from '../lib/i18n';

const en = {
  // Navigation
  mainNav: 'Main',
  more: 'More',
  expandSidebar: 'Expand sidebar',
  collapseSidebar: 'Collapse sidebar',
  subPages: (section: string) => `${section} pages`,
  // Controls in the top bar
  switchToLight: 'Switch to light theme',
  switchToDark: 'Switch to dark theme',
  showAmounts: 'Show amounts',
  hideAmounts: 'Hide amounts',
  displayCurrency: 'Display currency',
  // Dialogs and sheets
  cancel: 'Cancel',
  close: 'Close',
  // Lists
  archived: 'Archived',
  moveUp: 'Move up',
  moveDown: 'Move down',
  trying: 'Trying…',
  tryAgain: 'Try again',
  // A limit bar's spoken value
  limitClose: ', close to the limit',
  limitOver: ', over the limit',
  overTheLimit: 'Over the limit',
  percentUsed: (percent: number) => `${percent}% used`,
  // Notes
  write: 'Write',
  preview: 'Preview',
  writeOrPreview: 'Write or preview',
  note: 'Note',
  notePlaceholder: 'Anything to remember',
  nothingToPreview: 'Nothing to preview yet.',
  image: 'Image',
  done: 'Done',
  notDone: 'Not done',
  // Date picker
  chooseDate: 'Choose a date',
  pickADate: 'Pick a date',
  previousMonth: 'Previous month',
  nextMonth: 'Next month',
};

const az: typeof en = {
  mainNav: 'Naviqasiya',
  more: 'Daha çox',
  expandSidebar: 'Yan paneli aç',
  collapseSidebar: 'Yan paneli yığ',
  subPages: (section) => `${section}: səhifələr`,
  switchToLight: 'Açıq temaya keç',
  switchToDark: 'Tünd temaya keç',
  showAmounts: 'Məbləğləri göstər',
  hideAmounts: 'Məbləğləri gizlət',
  displayCurrency: 'Göstərilən valyuta',
  cancel: 'Ləğv et',
  close: 'Bağla',
  archived: 'Arxivdə',
  moveUp: 'Yuxarı daşı',
  moveDown: 'Aşağı daşı',
  trying: 'Cəhd edilir…',
  tryAgain: 'Yenidən cəhd et',
  limitClose: ', limitə yaxındır',
  limitOver: ', limiti keçib',
  overTheLimit: 'Limiti keçib',
  percentUsed: (percent) => `${percent}% istifadə olunub`,
  write: 'Yaz',
  preview: 'Önbaxış',
  writeOrPreview: 'Yazı və ya önbaxış',
  note: 'Qeyd',
  notePlaceholder: 'Yadda saxlamaq istədiyiniz hər şey',
  nothingToPreview: 'Önbaxış üçün hələ heç nə yoxdur.',
  image: 'Şəkil',
  done: 'Tamamlanıb',
  notDone: 'Tamamlanmayıb',
  chooseDate: 'Tarixi seçin',
  pickADate: 'Tarix seçin',
  previousMonth: 'Əvvəlki ay',
  nextMonth: 'Növbəti ay',
};

export const messages: Messages<typeof en> = { en, az };
