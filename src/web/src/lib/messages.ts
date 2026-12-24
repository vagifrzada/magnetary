import type { Messages } from './i18n';

/** 1st, 2nd, 3rd, 4th, 11th, 21st. */
export function ordinal(n: number): string {
  const teens = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teens ? 'th' : (({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th');
  return `${n}${suffix}`;
}

/** The ending of an Azerbaijani ordinal ("-ci", "-cı", "-cü", "-cu") follows the vowel of the number's last word. */
const DAY_ENDING: Record<number, string> = {
  ...Object.fromEntries([1, 2, 5, 7, 8, 11, 12, 15, 17, 18, 20, 21, 22, 25, 27, 28, 31].map((n) => [n, 'ci'])),
  ...Object.fromEntries([3, 4, 13, 14, 23, 24].map((n) => [n, 'cü'])),
  ...Object.fromEntries([6, 16, 26].map((n) => [n, 'cı'])),
  ...Object.fromEntries([9, 10, 19, 29, 30].map((n) => [n, 'cu'])),
};

/** 1-ci, 3-cü, 6-cı, 9-cu: a day of the month, 1 to 31. */
export function ordinalAz(n: number): string {
  return `${n}-${DAY_ENDING[n] ?? 'ci'}`;
}

/** Shared copy: the lines a failed save shows, the schedule labels, and what the server's validation says. */
const en = {
  saveFailed: 'Couldn’t save. Try again.',
  deleteFailed: 'Couldn’t delete. Try again.',
  offline: 'You’re offline. Try again when you’re back online.',
  ratesMissing: 'Exchange rates aren’t loaded yet. Try again in a minute.',
  invalidValue: 'Enter a valid value.',
  amountMessage: 'Enter an amount like 12.50.',
  addressIssue: (family: string) => `Enter a valid ${family} address.`,
  /** The server's English validation messages in this language; English shows them as they come. */
  issues: {} as Record<string, string>,
  noRepeat: 'No repeat',
  everyDay: 'Every day',
  weekdays: 'Weekdays',
  weekends: 'Weekends',
  monthlyOn: (day: number) => `Monthly on the ${ordinal(day)}`,
  yearlyOn: (date: string) => `Yearly on ${date}`,
  startsTomorrow: 'Starts tomorrow',
  startsOn: (date: string) => `Starts ${date}`,
  doneStarting: (done: string, starts: string) => `${done}. ${starts}.`,
};

const az: typeof en = {
  saveFailed: 'Yadda saxlamaq alınmadı. Yenidən cəhd edin.',
  deleteFailed: 'Silmək alınmadı. Yenidən cəhd edin.',
  offline: 'İnternetə qoşulmamısınız. Qoşulduqdan sonra yenidən cəhd edin.',
  ratesMissing: 'Məzənnələr hələ yüklənməyib. Bir dəqiqədən sonra yenidən cəhd edin.',
  invalidValue: 'Düzgün dəyər daxil edin.',
  amountMessage: 'Məbləği belə daxil edin: 12.50.',
  addressIssue: (family) => `Düzgün ${family} ünvanı daxil edin.`,
  issues: {
    'Pick a time zone from the list.': 'Siyahıdan saat qurşağı seçin.',
    'Pick at least one day.': 'Ən azı bir gün seçin.',
    'List each day once, Monday first.': 'Hər günü bir dəfə göstərin, Bazar ertəsindən başlayaraq.',
    'Enter a valid email.': 'Düzgün e-poçt daxil edin.',
    'Use at least 8 characters.': 'Ən azı 8 simvol istifadə edin.',
    'Use at most 72 bytes.': 'Ən çoxu 72 bayt istifadə edin.',
    'Enter a name.': 'Ad daxil edin.',
    'Give the goal a title.': 'Hədəfə başlıq verin.',
    'Use a number with up to 2 decimals.': 'Ondalıq hissəsi ən çox 2 rəqəm olan ədəd daxil edin.',
    'Use a positive number with up to 2 decimals.':
      'Ondalıq hissəsi ən çox 2 rəqəm olan müsbət ədəd daxil edin.',
    'Use YYYY-MM.': 'Ayı belə yazın: 2026-12.',
    'Use a number from 0 to 999,999,999.99, with up to 2 decimals.':
      'Ədəd daxil edin: 0 ilə 999,999,999.99 arasında, ondalıq hissəsi ən çox 2 rəqəm.',
    'Use a week like 2026-W50.': 'Həftəni belə yazın: 2026-W50.',
    'Use a month like 2026-12.': 'Ayı belə yazın: 2026-12.',
    'Use a year like 2026.': 'İli belə yazın: 2026.',
    'Add a target first.': 'Əvvəlcə hədəf rəqəmi əlavə edin.',
    'Set both the limit amount and its currency, or neither.':
      'Limit məbləğini və valyutasını birlikdə göstərin, ya da heç birini.',
    'Give both the original amount and its currency, or neither.':
      'İlkin məbləği və valyutanı birlikdə göstərin, ya da heç birini.',
    'Pick a different account to move the money to.': 'Pulu köçürmək üçün başqa hesab seçin.',
    'Say whether the sub-item is done.': 'Alt bəndin tamamlanıb-tamamlanmadığını göstərin.',
    'That looks like a private key or seed phrase. Paste the public address instead.':
      'Bu, şəxsi açar və ya bərpa ifadəsinə bənzəyir. Əvəzinə açıq ünvanı yapışdırın.',
    'Nothing to change.': 'Dəyişdiriləcək heç nə yoxdur.',
    'Use an amount up to 999,999,999.99, with up to 2 decimals.':
      'Ən çoxu 999,999,999.99 olan, ondalıq hissəsi ən çox 2 rəqəmli məbləğ daxil edin.',
    'Must be more than zero.': 'Sıfırdan böyük olmalıdır.',
    'Enter a coin, like BTC.': 'Koini yazın, məsələn BTC.',
    'Pick long or short.': 'Long və ya short seçin.',
  },
  noRepeat: 'Təkrarlanmır',
  everyDay: 'Hər gün',
  weekdays: 'İş günləri',
  weekends: 'Həftəsonu',
  monthlyOn: (day) => `Aylıq: ayın ${ordinalAz(day)} günü`,
  yearlyOn: (date) => `İllik: ${date}`,
  startsTomorrow: 'Sabah başlayır',
  startsOn: (date) => `${date} tarixindən başlayır`,
  doneStarting: (done, starts) => `${done}. ${starts}.`,
};

export const messages: Messages<typeof en> = { en, az };
