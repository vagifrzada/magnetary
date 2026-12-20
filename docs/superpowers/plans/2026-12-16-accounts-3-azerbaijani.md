# Accounts phase 3: Azerbaijani interface

**Goal:** every screen of Magnetary in English or Azerbaijani, chosen per person in Settings → Appearance.

**Spec:** `docs/superpowers/specs/2026-12-15-accounts-design.md` (phase 3). Owner's answers (2026-12-15): start it now;
a new member starts in English; default categories stay English for everyone; I write the Azerbaijani and the owner
checks it in the app.

## Built first (the core, done before the lanes)

- `shared/src/settings.ts`: `LOCALES = ['en', 'az']`, `Locale`, `UserSettings.locale` (default `'en'`), in the patch.
- `web/src/lib/i18n.tsx`: `Messages<T>`, `useT(messages)`, `tr(messages)` outside components, `Localized` +
  `useText()`/`textOf()`, `useLocale()`, `appLocale()`, `dateLocale()`, `LocaleProvider`, `useStoredLocale()` and
  the browser copy `magnetary.locale` for the public pages.
- `MeProvider` wraps the session in `<LocaleProvider key={locale}>`, so a switch remounts everything inside (the
  query cache included), and module-level formatters read the new language on the next draw.
- `web/src/lib/format.ts`: dates follow the language (`az`: '8 dek', '8 dekabr, çərşənbə axşamı', 'Dekabr 2026').
  Numbers and money stay `en-US` in both languages (amounts are typed with a dot).
- `web/src/lib/i18n.test.ts`: every `messages.ts` has the same keys in both languages, and no Azerbaijani string
  equals its English one unless the word is in `SAME_IN_BOTH`.

## How a folder is translated

```ts
// <folder>/messages.ts
const en = { title: 'Goals', left: (n: number) => (n === 1 ? '1 goal left' : `${n} goals left`) };
const az: typeof en = { title: 'Hədəflər', left: (n) => `${n} hədəf qalıb` };
export const messages = { en, az };
```

- A component: `const t = useT(messages)`, then `t.title`, `t.left(n)`. A plain function or a hook's toast:
  `tr(messages)` at call time (never at module load).
- Static registrations (`nav.label`, `nav.children[].label`, `more[].label`, `settings[].label/description`, a tile's
  `title`) stay `string` in the types and become getters: `get label() { return textOf({ en: 'Goals', az: 'Hədəflər' }); }`.
- Translate everything a person reads or hears: text, placeholders, `aria-label`, `title`, `sr-only`, toasts, empty
  states, confirm dialogs, form errors, error-code messages. Never translate user data (category, account, wallet,
  template and goal names, notes, quotes, city names) or codes (USD, AZN).
- Whole sentences per key, with functions for numbers and names. Never glue translated fragments together; Azerbaijani
  word order differs ("Delete Groceries?" → "Groceries silinsin?").
- Plurals: English needs the `n === 1` branch; Azerbaijani nouns stay singular after a number ("3 tapşırıq").
- Azerbaijani suffixes on a user's name or a number: avoid them; rephrase so the name stands alone (a colon, or the name
  at the end), since vowel harmony depends on the word.
- Dates only through `web/src/lib/format.ts` or `dateLocale()`; never `'en-US'` for a date.
- English copy must stay exactly as it is, so the existing tests (all English) keep passing.

## Tone

Buttons and tabs: short imperative ("Yadda saxla", "Sil"). Sentences to the person: polite "siz" ("Adınızı daxil
edin.", "Yenidən cəhd edin."). "Couldn’t save. Try again." → "Yadda saxlamaq alınmadı. Yenidən cəhd edin."
Sentence case, as in English.

## Word list (use these everywhere)

| English | Azerbaijani |
| --- | --- |
| Home (nav) / Home page | Əsas |
| Expenses, Spending | Xərclər |
| expense / Add expense / Expense added | xərc / Xərc əlavə et / Xərc əlavə edildi |
| income / Add income / Income added | gəlir / Gəlir əlavə et / Gəlir əlavə edildi |
| Checklist (nav) | Gündəlik |
| To-dos / a to-do | Tapşırıqlar / tapşırıq |
| Templates / template | Şablonlar / şablon |
| sub-item | alt bənd |
| Goals / goal | Hədəflər / hədəf |
| More | Daha çox |
| Accounts / account | Hesablar / hesab |
| Transactions / transaction | Əməliyyatlar / əməliyyat |
| Settings | Ayarlar |
| Monthly bills / All bills / bill | Aylıq ödənişlər / Bütün ödənişlər / ödəniş |
| Mark paid / Paid / Unpaid | Ödənildi qeyd et / Ödənilib / Ödənilməyib |
| Varies (bill amount) | Dəyişkən |
| Due | Son tarix |
| Analytics | Analitika |
| Categories and limits / category / Uncategorized | Kateqoriyalar və limitlər / kateqoriya / Kateqoriyasız |
| limit / over the limit | limit / limiti keçib |
| Spending pace | Xərc tempi |
| Net worth | Xalis sərvət |
| Balance / Set balance | Balans / Balansı təyin et |
| Transfer | Köçürmə |
| Correction | Düzəliş |
| Wallet / crypto | Pul kisəsi / kripto |
| Exchange rate(s) | Məzənnə(lər) |
| Amount / Date / Note | Məbləğ / Tarix / Qeyd |
| Preview | Önbaxış |
| Today / Tomorrow / Yesterday | Bu gün / Sabah / Dünən |
| Week / Month / Year; This week / month / year | Həftə / Ay / İl; Bu həftə / Bu ay / Bu il |
| Save / Saving… / Saved | Yadda saxla / Saxlanılır… / Yadda saxlanıldı |
| Cancel / Delete / Edit / Archive / Restore | Ləğv et / Sil / Redaktə et / Arxivlə / Bərpa et |
| Add / Close / Back / Try again | Əlavə et / Bağla / Geri / Yenidən cəhd et |
| Archived | Arxivdə |
| Log in / Log out / Password / Email / Name | Daxil ol / Çıxış / Şifrə / E-poçt / Ad |
| Profile / Appearance / Region / Family / Language | Profil / Görünüş / Region / Ailə / Dil |
| Theme: System / Light / Dark | Sistem / Açıq / Tünd |
| Privacy mode | Məxfilik rejimi |
| Weather / Clock / Quote of the day | Hava / Saat / Günün sitatı |
| Good morning / afternoon / evening / night | Sabahınız xeyir / Günortanız xeyir / Axşamınız xeyir / Gecəniz xeyrə qalsın |
| Currency | Valyuta |
| Invite link / Reset link | Dəvət linki / Sıfırlama linki |
| Devices / This device | Cihazlar / Bu cihaz |
| English / Azerbaijani (language names) | English / Azərbaycanca (each in its own language) |
| Assistant (the LLM features) / Describe it / Fill in | Köməkçi / Təsvir edin / Doldur |

## Lanes (each owns its files; nobody else edits them)

- **A, shell:** `web/src/app/**`, `web/src/components/**`, `web/src/lib/**` (not `i18n.tsx` or `format.ts`), plus the
  Language card on Appearance (`save({ locale })`), a language switch on the login, join and reset pages
  (`useStoredLocale`, `LocaleProvider`), and the device names: `SessionView` gains `browser` and `system` (each a
  string or null; `device` stays for English), so the web writes "Chrome · macOS" and "Naməlum cihaz" itself.
  Owns `shared/src/auth.ts`, `server/src/auth/device.ts` and `server/test/account.test.ts`'s device cases.
- **B, money and crypto:** `web/src/modules/money/**`, `web/src/modules/crypto/**`.
- **C, expenses:** `web/src/modules/expenses/**`.
- **D, days and Home:** `web/src/modules/checklist/**`, `goals/**`, `home/**`, `quotes/**`, `weather/**`.

Each lane: `npm run typecheck` (fix errors in its own files only), its folders' tests, `src/lib/i18n.test.ts`, then
the whole `npm test -w web`. No commits.

## After the lanes

Full typecheck and tests, `npm run up`, then CLAUDE.md (a Language section under Web) and `docs/status.md`.
