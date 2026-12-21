import type { HabitCellState } from '@magnetary/shared';
import type { WeekMonthYear } from '../../../lib/periodLabel';

type ByKind = Record<WeekMonthYear, string>;

const en = {
  title: 'Stats',
  statsPeriod: 'Stats period',
  tabs: { week: 'Week', month: 'Month', year: 'Year' } as ByKind,
  previous: { week: 'Previous week', month: 'Previous month', year: 'Previous year' } as ByKind,
  next: { week: 'Next week', month: 'Next month', year: 'Next year' } as ByKind,
  loadError: 'Couldn’t load the stats.',

  // Summary
  dayScore: 'Day score',
  vsPrevious: { week: 'than last week', month: 'than last month', year: 'than last year' } as ByKind,
  points: (signed: string) => `${signed} pts`,
  noScoreYet: 'No days scored yet',
  perfectDays: 'Perfect days',
  everythingDone: 'Everything on the list done',
  bestDay: 'Best day',
  worstDay: (weekday: string) => `Weakest: ${weekday}`,
  notEnoughDays: 'Needs a few more days',
  longestStreak: 'Longest streak',
  days: (n: number) => (n === 1 ? '1 day' : `${n} days`),
  keepGoing: 'Current, across your habits',

  // Habits
  habits: 'Habits',
  noHabits: 'No habits here yet. Fill a day from a template and its items show up as habits.',
  usually: (time: string) => `usually ${time}`,
  doneRate: 'Done',
  streak: (current: number, best: number) => `${current} now · best ${best}`,
  streakAria: (current: number, best: number) => `Current streak ${current}, best ${best}`,
  state: {
    done: 'Done',
    partial: 'Partly done',
    rest: 'Removed that day',
    miss: 'Missed',
    pending: 'Today, not done yet',
    not_due: 'Not due',
    none: 'Not tracked',
  } as Record<HabitCellState, string>,
  habitsCaption: (period: string) => `Habits, ${period}`,
  habit: 'Habit',
  day: 'Day',
  week: 'Week',
  rate: 'Done rate',
  current: 'Current streak',
  best: 'Best streak',
  usualTime: 'Usual time',

  // Day score
  dayScoreTitle: 'Day score',
  dayScoreLine: 'How much of each day’s list got done. Blank days had nothing on the list.',
  score: 'Score',
  inProgress: 'so far',
  noScore: 'Nothing on the list',
  dayCaption: (period: string) => `Day score, ${period}`,
  weekdayLetters: ['M', 'T', 'W', 'T', 'F', 'S', 'S'],

  // Tick times
  whenYouTick: 'When you tick',
  noTimesYet: 'Tick times show from now on: tick a to-do and it lands here.',
  busiest: (hours: string) => `Most ticks between ${hours}`,
  ticks: 'Ticks',
  hour: 'Hour',
  hoursCaption: (period: string) => `Ticks by hour, ${period}`,
};

const az: typeof en = {
  title: 'Statistika',
  statsPeriod: 'Statistika dövrü',
  tabs: { week: 'Həftə', month: 'Ay', year: 'İl' },
  previous: { week: 'Əvvəlki həftə', month: 'Əvvəlki ay', year: 'Əvvəlki il' },
  next: { week: 'Növbəti həftə', month: 'Növbəti ay', year: 'Növbəti il' },
  loadError: 'Statistikanı yükləmək olmadı.',

  dayScore: 'Günün balı',
  vsPrevious: { week: 'keçən həftəyə görə', month: 'keçən aya görə', year: 'keçən ilə görə' },
  points: (signed) => `${signed} bal`,
  noScoreYet: 'Hələ qiymətləndirilən gün yoxdur',
  perfectDays: 'Mükəmməl günlər',
  everythingDone: 'Siyahıdakı hər şey edilib',
  bestDay: 'Ən yaxşı gün',
  worstDay: (weekday) => `Ən zəif: ${weekday}`,
  notEnoughDays: 'Bir neçə gün də lazımdır',
  longestStreak: 'Ən uzun seriya',
  days: (n) => `${n} gün`,
  keepGoing: 'Hazırkı, bütün vərdişlər üzrə',

  habits: 'Vərdişlər',
  noHabits: 'Hələ vərdiş yoxdur. Bir günü şablondan doldurun, onun maddələri vərdiş kimi görünəcək.',
  usually: (time) => `adətən ${time}`,
  doneRate: 'Edilib',
  streak: (current, best) => `indi ${current} · ən çox ${best}`,
  streakAria: (current, best) => `Hazırkı seriya ${current}, ən uzun ${best}`,
  state: {
    done: 'Edilib',
    partial: 'Qismən edilib',
    rest: 'Həmin gün silinib',
    miss: 'Buraxılıb',
    pending: 'Bu gün, hələ edilməyib',
    not_due: 'Vaxtı deyil',
    none: 'İzlənmir',
  },
  habitsCaption: (period) => `Vərdişlər, ${period}`,
  habit: 'Vərdiş',
  day: 'Gün',
  week: 'Həftə',
  rate: 'İcra faizi',
  current: 'Hazırkı seriya',
  best: 'Ən uzun seriya',
  usualTime: 'Adi vaxt',

  dayScoreTitle: 'Günün balı',
  dayScoreLine: 'Hər günün siyahısının nə qədəri edilib. Boş günlərdə siyahıda heç nə olmayıb.',
  score: 'Bal',
  inProgress: 'indiyədək',
  noScore: 'Siyahıda heç nə yoxdur',
  dayCaption: (period) => `Günün balı, ${period}`,
  weekdayLetters: ['B', 'Ç', 'Ç', 'C', 'C', 'Ş', 'B'],

  whenYouTick: 'Nə vaxt işarələyirsiniz',
  noTimesYet: 'İşarələmə vaxtları indidən görünəcək: bir tapşırığı işarələyin, burada çıxacaq.',
  busiest: (hours) => `Ən çox işarə ${hours} arası`,
  ticks: 'İşarələr',
  hour: 'Saat',
  hoursCaption: (period) => `Saatlara görə işarələr, ${period}`,
};

export const messages = { en, az };
