import type { Messages } from '../lib/i18n';

const unsynced = (n: number) => (n === 1 ? '1 change hasn’t synced yet' : `${n} changes haven’t synced yet`);

const en = {
  sheetTitle: 'Sync',
  waitingTitle: 'Waiting to sync',
  waitingEmpty: 'Nothing is waiting.',
  failedTitle: 'Couldn’t sync',
  failedEmpty: 'Every change reached the server.',
  failedHint: 'The server refused these changes. Nothing was applied.',
  copy: 'Copy',
  copied: 'Copied',
  dismiss: 'Dismiss',
  keptText: 'Your text',
  // The pill in the top bar.
  pillOffline: 'Offline',
  pillOfflineWaiting: (n: number) => `Offline · ${n} waiting`,
  // The same on a phone, where the pill stands in for the date.
  pillOfflineShort: (n: number) => `Offline · ${n}`,
  pillFailedShort: (n: number) => `${n} failed`,
  pillSyncing: 'Syncing…',
  pillFailed: (n: number) => `${n} couldn’t sync`,
  queuedToast: 'Saved. It syncs when the server is back.',
  // Why a change was refused, in plain words.
  reasonNoteConflict: 'This note was changed somewhere else after you started typing.',
  reasonGone: 'It no longer exists, or it was changed somewhere else.',
  reasonInvalid: 'The server didn’t accept it.',
  reasonConflict: 'It conflicts with a newer change.',
  reasonForbidden: 'You can’t change this any more.',
  reasonServer: 'The server had a problem with it.',
  reasonOther: 'The server refused it.',
  unknownChange: 'A change from an older version',
  // Log out with changes waiting.
  logOutTitle: 'Log out?',
  logOutMessage: (n: number) => `${unsynced(n)} and will be lost.`,
  logOut: 'Log out',
};

const unsyncedAz = (n: number) => `${n} dəyişiklik hələ sinxronlaşdırılmayıb`;

const az: typeof en = {
  sheetTitle: 'Sinxronlaşma',
  waitingTitle: 'Sinxronlaşmanı gözləyir',
  waitingEmpty: 'Heç nə gözləmir.',
  failedTitle: 'Sinxronlaşmadı',
  failedEmpty: 'Bütün dəyişikliklər serverə çatdı.',
  failedHint: 'Server bu dəyişiklikləri qəbul etmədi. Heç nə tətbiq olunmadı.',
  copy: 'Kopyala',
  copied: 'Kopyalandı',
  dismiss: 'Bağla',
  keptText: 'Yazdığınız mətn',
  pillOffline: 'Oflayn',
  pillOfflineWaiting: (n) => `Oflayn · ${n} gözləyir`,
  pillOfflineShort: (n) => `Oflayn · ${n}`,
  pillFailedShort: (n) => `${n} alınmadı`,
  pillSyncing: 'Sinxronlaşır…',
  pillFailed: (n) => `${n} sinxronlaşmadı`,
  queuedToast: 'Yadda saxlandı. Server qayıdanda sinxronlaşacaq.',
  reasonNoteConflict: 'Siz yazmağa başlayandan sonra bu qeyd başqa yerdə dəyişdirilib.',
  reasonGone: 'Artıq mövcud deyil və ya başqa yerdə dəyişdirilib.',
  reasonInvalid: 'Server bunu qəbul etmədi.',
  reasonConflict: 'Daha yeni bir dəyişiklik ilə ziddiyyət təşkil edir.',
  reasonForbidden: 'Bunu artıq dəyişə bilməzsiniz.',
  reasonServer: 'Serverdə bununla bağlı problem oldu.',
  reasonOther: 'Server bunu rədd etdi.',
  unknownChange: 'Köhnə versiyadan bir dəyişiklik',
  logOutTitle: 'Çıxış edilsin?',
  logOutMessage: (n) => `${unsyncedAz(n)} və itiriləcək.`,
  logOut: 'Çıxış',
};

export const messages: Messages<typeof en> = { en, az };
