# LLM features: design

Date: 2026-12-20. Status: approved by the owner on 2026-12-20. This replaces "Phase 4: LLM
insights" in `2026-12-15-accounts-design.md` (postponed on 2026-12-16, brought back by the owner on 2026-12-20).

## Why

The owner wants an LLM to help each person understand and handle their own money, days and goals: ask questions about
their data, add an expense by voice, get a monthly and a weekly review, break a goal down and turn a messy day note into
to-dos. The original phase 4 goal stays: "an LLM that analyzes a person's spending and suggests how to spend more
wisely". An LLM only ever sees one person's data.

The owner also wants the LLM **provider-agnostic and isolated**: swapping the model or the provider is a `.env` change
and a restart, never a code change, and the integration is a wrapper we write ourselves, with no LLM library installed.

## Goals

1. **Voice and text quick add.** In Add expense and Add income, speak ("taksi on iki manat dünən kapital") or type a
   sentence; the sheet's fields fill in as a draft; the person checks it and saves as today. Nothing saves itself.
2. **Chat with your data, answer only.** A chat that can read everything the app shows the person (money, bills,
   to-dos, notes, goals, crypto) and answers questions. It never changes anything. Spoken questions work too.
3. **Monthly review** of spending and **weekly review** of to-dos, goals and the week's spending.
4. **Home insight tile**: one or two lines a day about the person's month ("Food: 80% of limit, 11 days left").
5. **Break a goal down** into smaller goals of the next period.
6. **Turn a day note into to-dos.**
7. **Provider-agnostic, our own wrapper.** Every provider detail lives in one folder; features see only our interface.

## Non-goals

- The chat never writes: no "add 12 manat taxi" in the chat (the owner chose answer-only). Voice writing happens only
  through the quick add sheet, as a draft the person saves.
- Chats are not kept: closing the chat forgets it (the owner: "forgotten for now"). No chat history table.
- No LLM library or provider SDK in `package.json` (the owner wants the wrapper written by us).
- No LLM call from the web app or the Mac app straight to a provider; every call goes through our server.
- No embeddings, no vector search, no fine-tuning, no image input.
- No admin view of anyone's chats, reviews or usage beyond what they see themselves.

## Anti-goals (a failure even if it works)

- One person's data reaching a prompt built for another person.
- A provider name, URL or request format leaking outside the wrapper folder, so a swap needs a code edit.
- Data sent on the free tier of a provider that trains on it (Gemini's unpaid tier does; see Provider).
- The chat or a tool changing data.

## Decisions the owner made (2026-12-20)

- Use cases: voice quick add, chat with data, monthly and weekly reviews, goal breakdown, note to to-dos. The Home
  tile was explained and not refused; it is in, as the cheapest part of the reviews.
- Chat: answer only, and conversations forgotten on close.
- How the chat gets data: **tools** (the model asks for what it needs; our server runs it scoped to the person), not a
  fixed snapshot and not model-written SQL.
- Naming: `LLM` / `llm` in env keys, folder names and code, not `AI`.
- Isolation: our own wrapper code, no external library.
- Order: voice quick add first (it is small, daily, and tests Azerbaijani speech early), then chat, then reviews and
  the tile, then goal breakdown and note to to-dos.
- No Gemini key yet (2026-12-20). So the first plan is the wrapper (both adapters), the settings switch, the cap and
  **text** quick add, built without a live model: checked by typecheck and the existing tests, with `deps.llm` null
  (the features stay hidden) until a key is in `.env`. The first live run is `llm:probe` once a paid key exists.
  **No model is ever run locally** (no Ollama or similar; the owner). Voice (the spike, the mic, recording, the
  signing certificate below) becomes its own plan once a paid Gemini key exists, then the chat, reviews and the rest
  follow as above.
- The Mac app must remember the microphone permission across rebuilds (owner). An ad-hoc signed build gets a new
  identity on every `make desktop-install`, so macOS asks again; the voice plan therefore adds a stable self-signed
  code-signing certificate: a one-time `make desktop-cert` that creates it in the login keychain (the owner types the
  Mac password once), and the Tauri build signs with it instead of ad-hoc (Tauri's macOS signing identity setting).
  The same fix makes macOS remember the location permission.

## Provider

The default is **Google Gemini on the paid tier** (billing on the Cloud project), the cheapest Flash-Lite model. Why:
it is the only shortlisted provider whose models take audio directly, so voice is one call; it is cheap (Flash-Lite
about $0.25–0.30 per 1M input tokens, cents a month for a family); and on the paid tier Google does not use prompts or
answers to improve its products.

Facts checked on 2026-12-20 (Gemini API terms, logs policy, pricing; DeepSeek and Claude docs):

- Gemini **free tier**: prompts and answers are used to improve Google's products, and human reviewers may read them;
  the terms say not to send personal information. **Never run this app on it.**
- Gemini **paid tier**: no training on prompts or answers. Developer logs are kept 55 days by default, settable to 7,
  14, 28 or 55, and can be turned off; separate abuse-monitoring logs have no stated period. Data may be processed in
  any country. No zero-retention option.
- DeepSeek: OpenAI-format API, tools and streaming, JSON only as `json_object` (no schema), no audio input, servers in
  China.
- Claude API: no training on API data without permission; no audio input.
- Gemini also offers an OpenAI-format endpoint (beta) with tools, streaming, structured output and audio.

Setup notes for the owner (not code): turn billing on in the Google Cloud project behind the key, and set its logging
to off or 7 days.

## Configuration

All in the root `.env`, read only by the wrapper. Changing provider or model is an edit here and `npm run up`.

```sh
LLM_PROVIDER=gemini          # gemini | openai-compatible; empty: every LLM feature is hidden
LLM_MODEL=gemini-…-flash-lite  # the provider's own model id (the exact id is checked when building)
LLM_API_KEY=…                # never printed or logged
LLM_BASE_URL=                # openai-compatible only: https://api.deepseek.com, https://openrouter.ai/api/v1, …
LLM_AUDIO=                   # empty: on for gemini, off for openai-compatible; off hides every mic
LLM_MONTHLY_TOKENS=2000000   # per person per month, input plus output
```

- `gemini` uses Gemini's native API. `openai-compatible` covers DeepSeek, OpenAI, OpenRouter and any other
  service that speaks the OpenAI chat-completions format, so most swaps need no new code at all. A provider with its
  own unusual API needs one new adapter file inside the wrapper; no feature changes.
- A bad value (unknown provider, `openai-compatible` without `LLM_BASE_URL`, a non-number token cap) throws at boot,
  like `weatherConfig`. A missing `LLM_PROVIDER` is not an error: `deps.llm` is null and the web hides the features.
- **The cap is in tokens, not money** (the owner asked why prices would be needed; they were only for a dollar cap).
  Tokens need no price table, so a model swap never needs new numbers. At about 2M tokens the cap costs cents to a
  dollar a month on Flash-Lite. The cap is there to stop a bug or a runaway loop, not to ration normal use.

## Approaches considered

### How the chat gets data

| Approach | Trade-off | Verdict |
|---|---|---|
| **Tools**: the model calls read functions; our server runs them scoped to the person | Answers anything the app knows and sends only what the question needs; 2–5 s per answer; more to build | **Chosen** |
| Snapshot: every question carries a fixed bundle (12 months of totals, accounts, bills, goals, this month's rows) | One call and simple; sends far more data every time and can't answer outside the bundle | Not chosen |
| The model writes SQL | Most flexible; per-person separation would hang on SQL the model wrote, against the app's isolation design | Dropped |

### How the provider is isolated

| Approach | Trade-off | Verdict |
|---|---|---|
| **Our own wrapper with our own adapters** (`gemini`, `openai-compatible`), plain `fetch` | No dependency, full control, testable through the injected `fetchImpl`; we write each provider's request, streaming and tool-call translation | **Chosen** (owner) |
| A library (Vercel AI SDK) behind our wrapper | Less code; a dependency with frequent major versions | Not chosen: the owner wants no library |
| OpenAI format only, every provider by base URL | Least code; limited to the weakest provider (Gemini's layer is beta, DeepSeek can't enforce a schema) | Folded in: it is one of our two adapters |

## The wrapper: `src/server/src/llm/`

Knows nothing about money, days or goals. It is the only place that knows a provider exists.

```
src/server/src/llm/
  config.ts             reads LLM_* into LlmConfig (throws on bad values)
  types.ts              the provider-neutral types below
  index.ts              createLlm(env, fetchImpl): Llm | null — the only export features use
  loop.ts               the tool loop and streaming (provider-neutral)
  extract.ts            JSON drafts: ask for JSON, validate with zod, retry once
  adapters/gemini.ts            Gemini's native REST API
  adapters/openai-compatible.ts the OpenAI chat-completions format
```

The shape (TypeScript, the builder may refine names):

```ts
export type LlmPart = { type: 'text'; text: string } | { type: 'audio'; mimeType: string; base64: string };

export type LlmMessage =
  | { role: 'user'; parts: LlmPart[] }
  | { role: 'assistant'; text: string; toolCalls?: LlmToolCall[] }
  | { role: 'tool'; callId: string; name: string; result: unknown };

export type LlmToolCall = { id: string; name: string; args: unknown };

export type LlmEvent =
  | { type: 'text'; delta: string }
  | { type: 'tool-calls'; calls: LlmToolCall[] }
  | { type: 'usage'; inputTokens: number; outputTokens: number };

/** One model turn in the provider's format. Adapters only translate; they never loop or run tools. */
export interface LlmAdapter {
  turn(req: {
    system: string;
    messages: LlmMessage[];
    tools?: { name: string; description: string; parameters: JsonSchema }[];
    json?: JsonSchema; // ask for one JSON object of this shape
    signal?: AbortSignal;
  }): AsyncIterable<LlmEvent>;
}

/** What features get through ModuleDeps. */
export interface Llm {
  readonly audio: boolean;
  /** The tool loop: streams text, runs tool calls through `runTool`, stops after `maxSteps` model turns. */
  chat(req: ChatRequest): AsyncIterable<ChatEvent>;
  /** One JSON answer validated by `schema` (zod); one retry with the validation error, then `llm_bad_answer`. */
  extract<T>(req: { system: string; parts: LlmPart[]; schema: z.ZodType<T> }): Promise<{ value: T; usage: Usage }>;
  /** One plain text answer (reviews, the tile). */
  write(req: { system: string; parts: LlmPart[] }): Promise<{ text: string; usage: Usage }>;
}
```

- Tool parameter schemas are zod in the modules and become JSON Schema with zod 4's `z.toJSONSchema`; tool arguments
  coming back are parsed with the same zod schema (a bad argument goes back to the model as a tool error, it never
  throws into the route).
- JSON drafts work the same on every provider: the adapter asks for JSON mode where the provider has it (Gemini's
  response schema; `json_object` in the OpenAI format) and the schema is also written into the prompt; zod has the final
  word.
- Streaming: both adapters read server-sent events from `fetchImpl`'s response body. Usage comes from the provider's
  usage fields (OpenAI format: `stream_options.include_usage`).
- Timeouts: a whole chat answer gives up after 60 s, a draft after 30 s (`AbortSignal`).
- Errors from a provider (network, 4xx, 5xx, unreadable reply) become `HttpError(503, 'llm_unavailable')`; the
  provider's message is logged without the key or the prompt.
- **Isolation is enforced**: a rule in `src/server/test/modules.test.ts` fails when a file outside
  `src/server/src/llm/` imports anything under `llm/adapters/` or names a provider host. Features import only
  `llm/index.ts` and `llm/types.ts`.
- `npm run llm:probe -w src/server -- "<question>"` (like `crypto:probe`) runs one chat turn with a dummy tool and one
  draft against the `.env` config, so after a swap the owner sees at once whether the new model handles tools, JSON
  and (with `--audio <file>`) audio.

## How the app uses it

### Server contract

- `ModuleDeps` and `AppDeps` gain `llm: Llm | null`, wired in `src/server/src/index.ts` from `createLlm(env,
  fetchImpl)`. Tests pass null or a scripted fake.
- `ServerModule` gains `llmTools?: readonly LlmToolSpec[]`, beside `tiles`:

  ```ts
  type LlmToolSpec<A = unknown> = {
    name: string;            // '<module>_<action>', unique across modules (checked by assertModules)
    description: string;     // English, written for the model
    label: { en: string; az: string }; // shown while it runs: "Reading your spending…"
    parameters: z.ZodType<A>;
    run(scope: Scope, args: A, ctx: { currency: DisplayCurrency; today: string }): Promise<unknown>;
  };
  ```
- A new module **`llm`** (`/api/llm`, registered last before `home`) owns the chat, the reviews, the Home tile, the usage
  table and the status endpoint. Voice drafts belong to money, goal breakdown to goals, note to to-dos to checklist.
- **Every feature reaches the model through `llm/public.ts`'s `scopedLlm(deps, scope)`**, never `deps.llm` directly: it
  answers `llm_unavailable` without a provider, `llm_off` while the person's switch is off and `llm_limit_reached` at
  the cap, and adds each call's usage to the person's month. Money, goals and checklist import it like any other
  module's public (my call: one gate, so no route can skip the switch or the cap).
- Per person: `settings.llm = { enabled: boolean }`, default false (a new settings key, no migration). Every LLM route
  answers 409 `llm_off` while it is off, 503 `llm_unavailable` while the server has no `LLM_PROVIDER`.
- `MeView` gains `llm: { available: boolean; audio: boolean }`, so the web knows at load whether to show anything.
- Usage: table `llm_usage (user_id, month, input_tokens, output_tokens, requests)`, primary key `(user_id, month)`,
  the month in the person's own zone. Every call adds its usage; a call when the month's total is at
  `LLM_MONTHLY_TOKENS` answers 429 `llm_limit_reached` (checked before the call; one call may run past the cap).
- `GET /api/llm/status` answers `{ available, enabled, audio, provider, usedTokens, monthlyTokens }`, where `provider`
  is a label for the Settings page ("Google Gemini", or the base URL's host).

### Privacy rules

- Only the person's own data, always through their `Scope`. A tool never takes a user id.
- **Tools are read-only, enforced by Postgres**: every chat tool runs inside a transaction started with
  `SET TRANSACTION READ ONLY`, so a write throws. Because reading the current day or month stores its missing rows
  (`ensurePeriod`), the chat route first ensures today's day and the current month outside that transaction, through
  checklist's and expenses' `public.ts`, then runs the loop.
- Sent per feature: a draft sends the sentence or audio plus the person's category, tag and account names and ids; the
  chat sends the question, the earlier turns of the open chat and the tool results the model asks for; reviews and the
  tile send aggregates (totals, counts, limits, pace), never raw notes; note to to-dos sends that one note; goal
  breakdown sends that goal and the period's other goal titles. The person's name and email are never sent.
- Prompt injection from the person's own notes can only change the answer's text, since nothing in the chat writes.
- Settings explain this in two plain sentences, with the provider label, before the switch is turned on.

### Language and numbers

The system prompts are English; each tells the model to answer in the person's `locale` (English or Azerbaijani), to
give money in the display currency with two decimals, and that today is `scope.clock.today()` in their zone. Tools
return amounts as decimal strings with currency codes (never floats in the app's own math; the model only reads them).

## Features

### 1. Voice and text quick add (text in the first plan; voice in its own plan once a Gemini key exists)

- **Web**: `QuickAddSheet` gets a row at the top: a text box "Describe it" and a mic button (`VoiceButton`, a shared
  component in `src/web/src/components/`, used by the chat too). Tap the mic, speak, tap again (or stop at 30 s). The
  sheet shows "Listening…", then "Reading…", then fills amount, currency (when not the account's), account, date, main
  and extra categories, tags and note, and shows what was heard in small text under the box. The person checks and
  taps Add expense / Add income as today. The row is hidden when `me.llm.available` is false or `settings.llm.enabled`
  is false; the mic alone is hidden when `me.llm.audio` is false.
- **Server**: `POST /api/money/drafts { kind: 'expense' | 'income', text?: string, audio?: { mimeType, base64 } }`
  (exactly one of text or audio; audio at most ~1 MB, this route's own `express.json` limit) answers a `Draft`:
  `{ heard: string | null, amount, currency, accountId, categoryId, extraCategoryIds, tagIds, date, note }`, every
  field optional. The prompt lists the person's active accounts, the categories of that kind and the tags, with ids.
  The server drops any id that isn't the person's or doesn't fit the kind; it never creates a category or tag (the
  sheet's own Create stays the way to do that). A spoken date ("dünən", "yesterday") is resolved against the person's
  today.
- **A spoken currency that isn't the account's** ("10 dollars" while the sheet's account is in manat): when the person
  named no account and they have one active account in that currency, the draft picks it; otherwise the draft fills
  the other-currency amount and leaves the account amount empty for the person to type. Nothing is ever converted by
  the draft (my call: a money figure the person didn't say or type is never filled in).
- **Mac app**: microphone permission (`NSMicrophoneUsageDescription` in `src/desktop/src-tauri/Info.plist`, and
  whatever Tauri 2 and WKWebView need for `getUserMedia`), remembered across rebuilds through the stable signing
  certificate (see Decisions). Recording uses `MediaRecorder`; the format it gives in
  WKWebView (likely AAC in MP4) must be one the provider accepts, else convert on the server.
- **Spike first** (throwaway, after the wrapper and `llm:probe` exist, before any web or Mac work): the owner records
  five Azerbaijani and five English expense sentences as files on the Mac (Voice Memos gives AAC in `.m4a`, the same
  kind of audio WKWebView's `MediaRecorder` is expected to give), and `llm:probe --audio <file>` sends each through the
  Gemini adapter, on the paid key only. If Flash-Lite hears Azerbaijani poorly, try the next Gemini Flash model the same
  way; if it is clearly better, `LLM_MODEL` moves to it for everything (still cents a month; no separate voice model
  setting). If neither is good enough, voice ships English-only or is dropped, and the text box still ships. The owner
  sees the transcripts before the rest of the plan goes on.
- Offline mode: the row needs the server; it is disabled while the app is offline.

### 2. Chat (second plan)

- **Web**: an Ask button in the top bar (desktop beside Add income; phone in the top bar too) opens the chat: a panel
  on the right on a desktop (about 400 px, the page stays usable), a full-height sheet on a phone. The conversation
  lives in `AppShell` state, so it survives moving between pages and is forgotten when the panel is closed or the app
  reloads. Input box with the mic; answers render with `Markdown` as they stream; while a tool runs the panel shows its
  label ("Reading your spending…"). An empty chat shows three example questions in the person's language. This needs a
  new optional slot in the web contract (`WebModule.panel`), which `AppShell` renders as the top-bar button and panel.
- **Server**: `POST /api/llm/chat { messages: { role: 'user' | 'assistant'; text: string }[], audio?, currency }`
  answers `text/event-stream`: `heard {text}` (first, only for a spoken question: the panel shows it as the person's
  message and later turns send that text), `status {label}`, `text {delta}`, `done {usage}`, `error {code}`. The server is
  stateless: the web sends the open chat's turns each time (at most the last 20). Tool calls and results stay inside
  one answer and are not sent back to the web. At most 8 model turns per answer; tool results are trimmed (for
  example at most 200 transactions, newest first, with totals). Caddy's `encode` must not buffer the stream (exclude
  `text/event-stream` in `docker/Caddyfile` if needed); Express sends `Cache-Control: no-cache` and flushes per event.
  The web reads it with `fetch` and a stream reader (`EventSource` can't POST or send the bearer header); this is a
  streaming sibling of `api()` in `src/web/src/lib/api.ts`.
- **First tool list** (the builder may merge or split): money `money_accounts`, `money_transactions` (dates, kind,
  category, tag, account, note text), `money_categories` (with limits), `money_net_worth`; expenses
  `expenses_spending` (a month's totals by category, pace, limits), `expenses_month_bills`, `expenses_bills`;
  checklist `checklist_day` (to-dos and note), `checklist_days` (a range's done counts), `checklist_templates`; goals
  `goals_list`; crypto `crypto_wallets`.

### 3. Reviews and the Home tile (third plan)

- **Monthly review**: a card on Analytics, "Month in review", with Write review / Write again. The server gathers the
  month's figures by running the expenses and money tools itself (no loop), and the model writes a short review: what
  changed against earlier months, limits gone over, and two or three concrete suggestions. **Weekly review**: the same
  card on the Goals page's week tab: to-dos done and missed, goals moved forward or behind, the week's spending against
  usual.
- Reviews are stored in `llm_reviews (user_id, kind 'month' | 'week', period_key, body, created_at)`, unique on
  `(user_id, kind, period_key)`, so reopening costs nothing; Write again replaces it.
- **Home tile** `llm-insight` (wide, white, order 17, after the quote): one or two lines about today and the month.
  A job (every 15 minutes, `forEachUser`, only people with LLM on, once their clock is past 06:00) writes today's line once per person per day into
  `llm_insights (user_id, date, body)`; the tile only reads the table, like the quote tile, and shows "On its way"
  until the first one exists. Hidden for people with LLM off.

### 4. Goal breakdown and note to to-dos (fourth plan)

- **Goal breakdown**: the goal sheet of a year or month goal gets Break it down. The server suggests three to six goals
  for one period of the next smaller kind inside the goal's own period: the current one when the goal's period is
  current (a year goal: this month; a month goal: this week), else its first (a goal for 2027: January 2027; a goal
  for next month: that month's first week). A goal of a past period, a moved goal and a week goal have no button. The
  suggestions get a target when the parent has one. The sheet lists them with checkboxes; Add selected creates them
  through the existing goal create. No link from child to parent is stored (no schema change).
- **Note to to-dos**: the day's note card gets Make to-dos (when the note has text). The server suggests to-dos with
  sub-items from that note; the person ticks which to keep; Add selected adds them as the day's own to-dos through the
  existing add.
- Both: `POST /api/goals/:id/breakdown` and `POST /api/checklist/days/:date/note-todos` answer suggestions only and
  store nothing; another person's goal answers like an unknown id (404, as `isolation.test.ts` expects).

### Settings

A Settings card **Assistant** (order 16, from the `llm` web module; Azerbaijani per the word list, likely "Köməkçi"):
the switch, the two sentences on what is sent and to whom, and this month's use as a bar against the cap. When the
server has no provider the card still shows and its page says the assistant isn't set up on this server yet (a
Settings card is a static registration; hiding it would need a contract change for one card). The UI says
"Assistant", not "LLM"; `llm` is the code's name.

## Errors

| Code | Status | When |
|---|---|---|
| `llm_unavailable` | 503 | no provider configured, or the provider failed. Always 503 with this code, never 502: offline mode reads a 502 or a code-less 503 as "server unreachable" |
| `llm_off` | 409 | the person has not turned the assistant on |
| `llm_limit_reached` | 429 | the month's tokens are used up |
| `llm_audio_unsupported` | 400 | audio sent while `LLM_AUDIO` is off |
| `llm_bad_answer` | 503 | the model's JSON failed validation twice (503 with a code, for the same reason) |

The web maps each to a plain message in both languages.

## Testing

The owner keeps tests minimal. Required: the existing contract tests pass with the new module (`modules.test.ts`
including the new import rule, `isolation.test.ts` for the new routes, `TILE_IDS` for `llm-insight`), and the
existing tests the change breaks are fixed. Adapters are checked live with `llm:probe`, not with new suites, unless
the owner asks for tests.

## Docs to update as each plan lands

- `CLAUDE.md`: the module table (`llm`), the server contract (`llmTools`, `deps.llm`), Auth and settings (`llm`
  setting, `MeView.llm`), the env keys, the web contract (`WebModule.panel`), the tile list.
- `.env.example`: the `LLM_*` keys with comments.
- `docs/status.md`: what was built, and that the Google project must be on billing with logs short or off.
- Each plan goes to `docs/superpowers/plans/` through the writing-plans skill.

## Left to the builder

Exact model id; the Gemini REST field names (read Google's current docs); the tool list's final shape and trimming;
prompt wording; the panel's exact look within the Playground tokens; how `VoiceButton` shows recording; whether audio
needs converting.
