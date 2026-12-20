import type { Messages } from '../../lib/i18n';

const en = {
  assistant: 'Assistant',
  assistantDescription: 'Fill in an expense from one sentence',
  settings: 'Settings',
  notSetUp: 'The assistant isn’t set up on this server yet.',
  useAssistant: 'Use the assistant',
  whatIsSent: (provider: string) =>
    `When it’s on, what you type for the assistant and the parts of your data it needs are sent to ${provider}.`,
  nothingChanged: 'It never changes anything by itself, and no one else sees what you ask.',
  usage: (percent: number) => `This month: ${percent}% of your limit used`,
  usageLoadFailed: 'Couldn’t load this month’s use.',
  saveFailed: 'Couldn’t save the assistant setting. Try again.',
};

const az: typeof en = {
  assistant: 'Köməkçi',
  assistantDescription: 'Bir cümlədən xərci doldurun',
  settings: 'Ayarlar',
  notSetUp: 'Köməkçi bu serverdə hələ qurulmayıb.',
  useAssistant: 'Köməkçidən istifadə et',
  whatIsSent: (provider) =>
    `Açıq olanda köməkçi üçün yazdıqlarınız və onun lazım bildiyi məlumatlarınız ${provider} xidmətinə göndərilir.`,
  nothingChanged: 'O, heç nəyi özbaşına dəyişmir və soruşduqlarınızı başqa heç kim görmür.',
  usage: (percent) => `Bu ay: limitinizin ${percent}%-i istifadə olunub`,
  usageLoadFailed: 'Bu ayın istifadəsini yükləmək alınmadı.',
  saveFailed: 'Köməkçi ayarını saxlamaq alınmadı. Yenidən cəhd edin.',
};

export const messages: Messages<typeof en> = { en, az };
