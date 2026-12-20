import {
  categoryFits,
  CURRENCIES,
  fromMinor,
  isPeriodKey,
  MAX_EXTRA_CATEGORIES,
  MAX_TAGS,
  toMinor,
  type Currency,
  type DraftRequest,
  type DraftView,
} from '@magnetary/shared';
import { z } from 'zod';
import type { Llm } from '../../../llm';
import type { Scope } from '../../scope';
import { activeAccountViews } from '../accounts/service';
import { listCategoryViews } from '../categories/service';
import { listTags } from '../tags/service';

/** What the person has to pick from, already narrowed to the sheet's kind. */
export type DraftLists = {
  accounts: { id: string; name: string; currency: Currency }[];
  categories: { id: string; name: string }[];
  tags: { id: string; name: string }[];
};

/**
 * The model's answer. Every field may be null or left out, so any provider's JSON mode can say "not said" its own way
 * (DeepSeek's `json_object` doesn't enforce the schema).
 */
const DraftAnswer = z.object({
  amount: z.union([z.string(), z.number()]).nullish(),
  currency: z.string().nullish(),
  accountId: z.string().nullish(),
  categoryId: z.string().nullish(),
  extraCategoryIds: z.array(z.string()).nullish(),
  tagIds: z.array(z.string()).nullish(),
  date: z.string().nullish(),
  note: z.string().nullish(),
});
export type DraftAnswer = z.infer<typeof DraftAnswer>;

const NOTE_MAX = 500;
const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' });

const SIGNS: Record<string, Currency> = {
  '₼': 'AZN',
  $: 'USD',
  '€': 'EUR',
  '£': 'GBP',
  '₺': 'TRY',
  '₽': 'RUB',
  '₾': 'GEL',
};

/**
 * A positive amount as a decimal string ('12.50'), or null for anything else, and the currency its code or sign names
 * ('$12' is 12 USD), if any.
 */
function amountOf(raw: string | number | null | undefined): { amount: string | null; currency: Currency | null } {
  if (raw === null || raw === undefined) return { amount: null, currency: null };
  let text = String(raw).trim().toUpperCase();
  let currency: Currency | null = null;
  for (const code of CURRENCIES) {
    if (text.includes(code)) currency ??= code;
    text = text.replaceAll(code, '');
  }
  for (const [sign, code] of Object.entries(SIGNS)) if (text.includes(sign)) currency ??= code;
  text = text.replace(/[\s₼$€£₺₽₾]/g, '');
  // '1,234.50' and '1,500' have thousands separators; a comma before one or two digits ('12,50') is the decimal point.
  if (text.includes(',') && text.includes('.')) text = text.replaceAll(',', '');
  else if (/^\d{1,3}(,\d{3})+$/.test(text)) text = text.replaceAll(',', '');
  else if (/^\d+,\d{1,2}$/.test(text)) text = text.replace(',', '.');
  try {
    const minor = toMinor(text);
    return { amount: minor > 0 ? fromMinor(minor) : null, currency };
  } catch {
    return { amount: null, currency };
  }
}

/** The draft the sheet may fill in: only the person's own ids of the right kind, and only well-formed values. */
export function cleanDraft(answer: DraftAnswer, lists: DraftLists): DraftView {
  const categoryIds = new Set(lists.categories.map((category) => category.id));
  const tagIds = new Set(lists.tags.map((tag) => tag.id));
  const upper = answer.currency?.trim().toUpperCase();
  const { amount, currency: signed } = amountOf(answer.amount);
  const currency = CURRENCIES.find((code) => code === upper) ?? (amount ? signed : null);

  let accountId = lists.accounts.some((account) => account.id === answer.accountId) ? answer.accountId! : null;
  if (accountId === null && currency !== null) {
    const inCurrency = lists.accounts.filter((account) => account.currency === currency);
    if (inCurrency.length === 1) accountId = inCurrency[0]!.id;
  }

  // As the picker does: with no main category the first extra one becomes it.
  const named = answer.categoryId && categoryIds.has(answer.categoryId) ? answer.categoryId : null;
  const extras = [...new Set(answer.extraCategoryIds ?? [])].filter((id) => categoryIds.has(id) && id !== named);
  const categoryId = named ?? extras.shift() ?? null;
  const extraCategoryIds = extras.slice(0, MAX_EXTRA_CATEGORIES);
  const note = answer.note?.trim().slice(0, NOTE_MAX) || null;

  return {
    heard: null,
    amount,
    currency,
    accountId,
    categoryId,
    extraCategoryIds,
    tagIds: [...new Set(answer.tagIds ?? [])].filter((id) => tagIds.has(id)).slice(0, MAX_TAGS),
    date: answer.date && isPeriodKey('day', answer.date) ? answer.date : null,
    note,
  };
}

function systemPrompt(kind: DraftRequest['kind'], today: string, lists: DraftLists): string {
  return [
    `You turn one sentence about an ${kind} into a draft for a money app.`,
    `Today is ${today}, a ${WEEKDAY.format(new Date(`${today}T00:00:00Z`))}.`,
    `Accounts: ${JSON.stringify(lists.accounts)}`,
    `Categories: ${JSON.stringify(lists.categories)}`,
    `Tags: ${JSON.stringify(lists.tags)}`,
    'Rules:',
    '- amount: a decimal string with a dot and no currency, for example "12.50".',
    '- currency: only when the sentence names one, as an ISO code: manat AZN, dollar USD, euro EUR, lira TRY, ruble RUB, lari GEL, pound GBP.',
    '- accountId, categoryId, extraCategoryIds, tagIds: ids from the lists above only.',
    '- categoryId: the category that fits best; extraCategoryIds only when the sentence clearly names more.',
    '- accountId and tagIds: only when the sentence names them.',
    '- date: only when the sentence names a day, as YYYY-MM-DD resolved against today ("dünən" and "yesterday" are the day before today; a weekday is the latest one up to today).',
    '- note: a short description in the sentence’s own words and language, without the amount, account or date.',
    '- null (or an empty list) for anything the sentence does not say.',
    'The sentence may be in Azerbaijani, English or Russian.',
  ].join('\n');
}

/** One sentence turned into a draft for Add expense or Add income. Nothing is saved. */
export async function draftTransaction(scope: Scope, llm: Llm, request: DraftRequest): Promise<DraftView> {
  const [accounts, categories, tags] = await Promise.all([
    activeAccountViews(scope),
    listCategoryViews(scope),
    listTags(scope),
  ]);
  const lists: DraftLists = {
    accounts: accounts.map(({ id, name, currency }) => ({ id, name, currency })),
    categories: categories
      .filter((category) => !category.archived && categoryFits(category.kind, request.kind))
      .map(({ id, name }) => ({ id, name })),
    tags: tags.map(({ id, name }) => ({ id, name })),
  };
  const { value } = await llm.extract({
    system: systemPrompt(request.kind, scope.clock.today(), lists),
    parts: [{ type: 'text', text: request.text }],
    schema: DraftAnswer,
  });
  return cleanDraft(value, lists);
}
