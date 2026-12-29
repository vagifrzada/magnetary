import type { Messages } from '../../lib/i18n';

const en = {
  assistant: 'Assistant',
  assistantDescription: 'Expenses from a sentence, trades from a chart, trading reviews',
  settings: 'Settings',
  notSetUp: 'The assistant isn’t set up on this server yet.',
  enableAssistant: 'Enable assistant',
  nothingChanged: 'It never changes anything by itself.',
  features: {
    reviews: { name: 'Trading reviews', what: 'What works and what to fix, from your results and notes' },
    screenshots: { name: 'Calculator from a screenshot', what: 'Fills in side, entry, stop and target from a chart' },
    expenses: { name: 'Expenses and income from a sentence', what: 'Fills in the form from what you describe' },
  },
  usage: (percent: number) => `This month: ${percent}% of your limit used`,
  usageLoadFailed: 'Couldn’t load this month’s use.',
  saveFailed: 'Couldn’t save the assistant setting. Try again.',
};

const az: typeof en = {
  assistant: 'Köməkçi',
  assistantDescription: 'Cümlədən xərc, qrafikdən treyd, treydinq təhlili',
  settings: 'Ayarlar',
  notSetUp: 'Köməkçi bu serverdə hələ qurulmayıb.',
  enableAssistant: 'Köməkçini aktiv et',
  nothingChanged: 'O, heç nəyi özbaşına dəyişmir.',
  features: {
    reviews: { name: 'Treydinq təhlili', what: 'Nəticə və qeydlərinizdən nəyin işlədiyi və nəyi düzəltməli' },
    screenshots: { name: 'Skrinşotdan kalkulyator', what: 'İstiqamət, giriş, stop və hədəfi qrafikdən doldurur' },
    expenses: { name: 'Cümlədən xərc və gəlir', what: 'Yazdığınız cümlədən formanı doldurur' },
  },
  usage: (percent) => `Bu ay: limitinizin ${percent}%-i istifadə olunub`,
  usageLoadFailed: 'Bu ayın istifadəsini yükləmək alınmadı.',
  saveFailed: 'Köməkçi ayarını saxlamaq alınmadı. Yenidən cəhd edin.',
};

export const messages: Messages<typeof en> = { en, az };
