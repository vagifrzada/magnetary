const en = {
  title: 'Home',
  loadFailed: 'Couldn’t load Home.',
  tileFailed: 'Couldn’t load this tile.',
  savedAt: (day: string, time: string) => `As of ${day}, ${time}`,
  trying: 'Trying…',
  tryAgain: 'Try again',
  clock: 'Clock',
  minutesLeft: (m: number) => `${m} min left`,
  hoursLeft: (h: number) => `${h} h left`,
  hoursMinutesLeft: (h: number, m: number) => `${h} h ${m} min left`,
};

const az: typeof en = {
  title: 'Əsas',
  loadFailed: 'Əsas səhifəni yükləmək alınmadı.',
  tileFailed: 'Bu kartı yükləmək alınmadı.',
  savedAt: (day, time) => `Son yenilənmə: ${day}, ${time}`,
  trying: 'Cəhd edilir…',
  tryAgain: 'Yenidən cəhd et',
  clock: 'Saat',
  minutesLeft: (m) => `${m} dəq qalıb`,
  hoursLeft: (h) => `${h} saat qalıb`,
  hoursMinutesLeft: (h, m) => `${h} saat ${m} dəq qalıb`,
};

export const messages = { en, az };
