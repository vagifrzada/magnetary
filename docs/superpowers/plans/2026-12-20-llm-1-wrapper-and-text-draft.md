# LLM plan 1: the wrapper and text quick add — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A provider-agnostic LLM wrapper we wrote ourselves, the per-person Assistant switch with a monthly token cap,
and a "Describe it" box in Add expense / Add income that fills the sheet from one typed sentence.

**Architecture:** `src/server/src/llm/` holds everything provider-specific (config from `LLM_*`, two adapters, the tool
loop, JSON extraction) behind one `Llm` interface, injected as `deps.llm` (null without `LLM_PROVIDER`). A new `llm`
module owns the usage table, the gate every feature passes (`scopedLlm`) and `GET /api/llm/status`. Money adds
`POST /api/money/drafts`; the web adds the Assistant settings page and the Describe row.

**Tech Stack:** TypeScript, Express 5, Drizzle on PostgreSQL 17, zod 4 (`z.toJSONSchema`), React 19, TanStack Query,
plain `fetch` with server-sent events. No new npm dependency.

**Spec:** `docs/superpowers/specs/2026-12-20-llm-design.md` (read it first; this plan is its first plan).

## Global Constraints

- No LLM library or provider SDK in any `package.json`. The wrapper is ours, on the injected `fetchImpl`.
- Env keys are `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_AUDIO`, `LLM_MONTHLY_TOKENS`; code and
  folders say `llm`, never `ai`. The UI says "Assistant" (Azerbaijani from the word list in
  `docs/superpowers/plans/2026-12-16-accounts-3-azerbaijani.md`, likely "Köməkçi").
- Provider names, hosts and request formats exist only under `src/server/src/llm/`. Everything else imports only
  `src/server/src/llm/index.ts` (or `llm/types.ts`).
- No live model call in this plan: there is no key yet. **Never install or run a local model** (no Ollama; the owner).
- The API key and prompts are never printed or logged.
- Tests stay minimal (the owner): no new test files. Fix the existing tests a change breaks; the only new test is the
  isolation rule in `src/server/test/modules.test.ts`. Server tests need `npm run db:up`.
- Do not commit or push; the owner commits when they ask.
- TypeScript, single quotes, 120 columns, US English. Sentence-case copy with the typographic apostrophe (’). Every
  new string has an English and an Azerbaijani entry in a `messages.ts` (`src/lib/i18n.test.ts` checks them).
- Error codes: `llm_unavailable` (503, never 502), `llm_off` (409), `llm_limit_reached` (429),
  `llm_audio_unsupported` (400), `llm_bad_answer` (503).
- Every personal row carries `user_id` (`ownerId()`); reads and writes go through `Scope` and `mine()`.

## Review Focus

No tests pin these (the owner's rule); the reviewer checks each by reading the code.

1. The model answers an id that isn't the person's, is archived, or doesn't fit the sheet's kind: the draft drops it
   (Task 6, `cleanDraft`).
2. The model answers an amount as a number, with a comma, with a currency sign, zero or negative: it becomes a valid
   positive decimal string or null; nothing negative or unparsable reaches the sheet (Task 6).
3. The provider times out, refuses the key or answers garbage: the route answers 503 with its code, the sheet keeps
   everything the person already typed and says it couldn't read the sentence, and the log has neither key nor prompt
   (Tasks 1, 6, 8).
4. A bad `LLM_*` value stops the server at boot with a message naming the key; no `LLM_PROVIDER` boots normally with
   every assistant feature hidden and `me.llm.available` false (Tasks 1, 4, 5).
5. Pressing Enter in the Describe box fills the sheet and never submits the expense (Task 8).

---

### Task 1: The wrapper's core — config, types, SSE reader, tool loop, extraction

**Files:**
- Create: `src/server/src/llm/config.ts`, `src/server/src/llm/types.ts`, `src/server/src/llm/sse.ts`,
  `src/server/src/llm/loop.ts`, `src/server/src/llm/extract.ts`

**Interfaces:**
- Produces (used by Tasks 2–6):
  - `type LlmEnv = Readonly<Record<string, string | undefined>>` (own type; the wrapper imports nothing from
    `modules/`).
  - `type LlmProviderId = 'gemini' | 'openai-compatible'`
  - `type LlmConfig = { provider: LlmProviderId; model: string; apiKey: string; baseUrl: string; audio: boolean;
    monthlyTokens: number; label: string }`
  - `llmConfig(env: LlmEnv): LlmConfig | null`
  - In `types.ts`: `JsonSchema = Record<string, unknown>`, `LlmPart`, `LlmMessage`, `LlmToolCall` exactly as in the
    spec; `LlmUsage = { inputTokens: number; outputTokens: number }`; `LlmEvent = { type: 'text'; delta: string } |
    { type: 'tool-calls'; calls: LlmToolCall[] } | { type: 'usage'; usage: LlmUsage }`; `LlmTurnRequest = { system:
    string; messages: LlmMessage[]; tools?: { name: string; description: string; parameters: JsonSchema }[]; json?:
    JsonSchema; signal?: AbortSignal }`; `interface LlmAdapter { turn(req: LlmTurnRequest): AsyncIterable<LlmEvent> }`;
    `LlmTool = { name: string; description: string; parameters: z.ZodType; run(args: unknown): Promise<unknown> }`;
    `ChatRequest = { system: string; messages: LlmMessage[]; tools?: LlmTool[]; maxSteps?: number; signal?:
    AbortSignal }`; `ChatEvent = { type: 'text'; delta: string } | { type: 'tool'; name: string } | { type: 'usage';
    usage: LlmUsage }`; `ExtractRequest<T> = { system: string; parts: LlmPart[]; schema: z.ZodType<T>; signal?:
    AbortSignal }`; `WriteRequest = { system: string; parts: LlmPart[]; signal?: AbortSignal }`;
    `class LlmProviderError extends Error { constructor(readonly status: number | null, message: string) }`;
    `interface Llm { readonly label: string; readonly audio: boolean; readonly monthlyTokens: number; chat(req:
    ChatRequest): AsyncIterable<ChatEvent>; extract<T>(req: ExtractRequest<T>): Promise<{ value: T; usage: LlmUsage }>;
    write(req: WriteRequest): Promise<{ text: string; usage: LlmUsage }> }`
  - `sseData(body: ReadableStream<Uint8Array>): AsyncIterable<string>` — the `data:` payload of each event.
  - `runChat(adapter: LlmAdapter, req: ChatRequest): AsyncIterable<ChatEvent>`
  - `runExtract<T>(adapter: LlmAdapter, req: ExtractRequest<T>): Promise<{ value: T; usage: LlmUsage }>`
  - `runWrite(adapter: LlmAdapter, req: WriteRequest): Promise<{ text: string; usage: LlmUsage }>`

- [ ] **Step 1: Write `llmConfig` in `config.ts`.** Rules, each failure a thrown `Error` naming the key:
  - `LLM_PROVIDER` empty or unset → `null`. Not `gemini` / `openai-compatible` →
    `LLM_PROVIDER must be gemini or openai-compatible.`
  - `LLM_MODEL` and `LLM_API_KEY` required once a provider is set (trimmed).
  - `baseUrl`: `LLM_BASE_URL` trimmed, trailing `/` removed, must parse as an `http:` or `https:` URL. Default for
    `gemini`: `https://generativelanguage.googleapis.com/v1beta`. Required for `openai-compatible`.
  - `audio`: `LLM_AUDIO` empty → `provider === 'gemini'`; `on` → true; `off` → false; anything else throws.
  - `monthlyTokens`: `LLM_MONTHLY_TOKENS` empty → `2000000`; else a positive safe integer, or throw.
  - `label`: `'Google Gemini'` for gemini; the base URL's host for openai-compatible.
- [ ] **Step 2: Write `types.ts`** with the types listed above.
- [ ] **Step 3: Write `sseData` in `sse.ts`.** Decode UTF-8 across chunk boundaries, split events on a blank line,
  join multi-line `data:` fields with `\n`, skip comment lines (`:`) and events without data.
- [ ] **Step 4: Write `runChat` in `loop.ts`.** Algorithm:
  - Tool definitions: `{ name, description, parameters: jsonSchemaOf(tool.parameters) }`, where `jsonSchemaOf` is
    `z.toJSONSchema(schema)` without its `$schema` key (export `jsonSchemaOf(schema: z.ZodType): JsonSchema` from
    `loop.ts`; Task 1's `extract.ts` uses it too).
  - For `step` from 1 to `maxSteps` (default 8): call `adapter.turn` with the messages so far, and with the tools
    unless this is the last step (so the model must answer in words). Yield every `text` event as `text`, every
    `usage` event as `usage`; collect the turn's text and its `tool-calls`.
  - No tool calls → stop. Otherwise append `{ role: 'assistant', text, toolCalls }`, then for each call: yield
    `{ type: 'tool', name }`; find the tool (unknown → result `{ error: 'Unknown tool.' }`); `safeParse` the args
    (failure → `{ error: 'Invalid arguments: ' + issues }`); run it (a throw → log `[llm] tool <name> failed:` with the
    error and result `{ error: 'The tool failed.' }`); append `{ role: 'tool', callId, name, result }`.
- [ ] **Step 5: Write `runExtract` and `runWrite` in `extract.ts`.**
  - `runExtract`: the system text gets `\n\nAnswer with one JSON object and nothing else. It must match this JSON
    Schema:\n` plus the schema; call `turn` with `json` set to the schema; join the text; strip a surrounding
    Markdown code fence; `JSON.parse`; `schema.safeParse`. On failure, one retry with the bad answer appended as the
    assistant's message and a user message `That answer was not valid (<reason>). Answer again with only the JSON
    object.`; a second failure throws `new HttpError(503, 'llm_bad_answer')`. Usage is summed over both attempts.
  - `runWrite`: one turn, the joined text trimmed, its usage.
- [ ] **Step 6: Run `npm run typecheck -w src/server`.** Expected: no errors.

### Task 2: The Gemini adapter

**Files:**
- Create: `src/server/src/llm/adapters/gemini.ts`

**Interfaces:**
- Consumes: `LlmConfig`, `LlmAdapter`, `LlmTurnRequest`, `LlmEvent`, `LlmProviderError`, `sseData` (Task 1).
- Produces: `geminiAdapter(config: LlmConfig, fetchImpl: typeof fetch): LlmAdapter`

- [ ] **Step 1: Read Google's current REST docs** for streaming generation, function calling, structured output and
  audio (start at `https://ai.google.dev/gemini-api/docs/text-generation`; the pages may redirect to
  `aistudio.google.com/docs/`). Use the field names they give today.
- [ ] **Step 2: Write `geminiAdapter`.**
  - `POST {baseUrl}/models/{model}:streamGenerateContent?alt=sse`, header `x-goog-api-key: <apiKey>`, JSON body.
  - `system` → `systemInstruction`. Messages → `contents`: user → role `user` with text parts and audio as inline
    data (`mimeType`, base64); assistant → role `model` with its text and one function-call part per tool call;
    consecutive `tool` messages → one `user` content of function-response parts (a non-object result is wrapped as
    `{ result }`).
  - Tools → one function-declarations entry; the JSON Schema goes in the JSON-Schema field the docs name (strip keys
    the docs say the older OpenAPI-subset field rejects, if only that one exists).
  - `json` → JSON response MIME type plus the response schema field.
  - Read events with `sseData`: yield each text part as `text`; collect function calls (use the call's `id` when
    present, else `call_<n>`) and yield one `tool-calls` event when the stream ends; yield `usage` from the last
    usage metadata (prompt tokens as input; candidate plus thinking tokens as output).
  - A non-2xx answer throws `LlmProviderError(status, <the error message from the body, at most 300 characters>)`;
    never include the request or the key.
- [ ] **Step 3: Run `npm run typecheck -w src/server`.** Expected: no errors.

### Task 3: The OpenAI-compatible adapter

**Files:**
- Create: `src/server/src/llm/adapters/openai-compatible.ts`

**Interfaces:**
- Consumes: as Task 2.
- Produces: `openAiCompatibleAdapter(config: LlmConfig, fetchImpl: typeof fetch): LlmAdapter`

- [ ] **Step 1: Write `openAiCompatibleAdapter`.**
  - `POST {baseUrl}/chat/completions`, header `Authorization: Bearer <apiKey>`, body `{ model, stream: true,
    stream_options: { include_usage: true }, messages, tools?, response_format? }`.
  - Messages: `system` first; user content as text parts, audio as `input_audio` (`data`, `format` from the MIME
    subtype); assistant `{ role: 'assistant', content: text, tool_calls: [{ id, type: 'function', function: { name,
    arguments: JSON string } }] }`; tool `{ role: 'tool', tool_call_id, content: JSON string }`.
  - Tools `{ type: 'function', function: { name, description, parameters } }`. `json` → `response_format: { type:
    'json_object' }` (the schema is already in the prompt from Task 1).
  - Stream: stop at `data: [DONE]`; yield `choices[0].delta.content` as `text`; build tool calls from
    `delta.tool_calls` by `index` (id and name from the first fragment, `arguments` concatenated, parsed as JSON at the
    end, `{}` when empty or unparsable); one `tool-calls` event at the end; `usage` from the chunk that carries
    `usage.prompt_tokens` / `usage.completion_tokens`.
  - Errors as in Task 2.
- [ ] **Step 2: Run `npm run typecheck -w src/server`.** Expected: no errors.

### Task 4: `createLlm`, the deps, the env, the probe and the isolation rule

**Files:**
- Create: `src/server/src/llm/index.ts`, `src/server/scripts/llm-probe.ts`
- Modify: `src/server/src/app.ts` (`AppDeps`), `src/server/src/modules/types.ts` (`ModuleDeps`),
  `src/server/src/modules/runtime.ts` (`moduleDepsOf`), `src/server/src/index.ts`, `src/server/package.json`
  (scripts), `docker-compose.yml` (server environment), `.env.example`
- Test: `src/server/test/modules.test.ts`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  - `createLlm(env: LlmEnv, fetchImpl: typeof fetch): Llm | null`
  - `llmAvailability(env: LlmEnv): { available: boolean; audio: boolean }`
  - re-exports from `index.ts`: the types `Llm`, `LlmPart`, `LlmMessage`, `LlmTool`, `LlmUsage`, `ChatEvent`,
    `ChatRequest`, `ExtractRequest`, `WriteRequest`.
  - `AppDeps.llm?: Llm | null`; `ModuleDeps.llm: Llm | null` (`moduleDepsOf` fills `deps.llm ?? null`, so existing
    tests need no change).

- [ ] **Step 1: Write the isolation test** in `modules.test.ts`, a new `describe('llm isolation')`:
  `it('keeps every provider detail inside src/llm')` walks the `.ts` files of `src/server/src` (skipping
  `src/server/src/llm/`) and `src/server/scripts`, and expects the list of offenders to equal `[]`: a file whose
  relative import resolves under `src/llm/` to anything other than `src/llm`, `src/llm/index` or `src/llm/types`, or
  whose text contains `generativelanguage.googleapis.com` or `/chat/completions`.
- [ ] **Step 2: Run** `npm test -w src/server -- test/modules.test.ts`. Expected: PASS (nothing violates it yet;
  it guards the files the next steps add).
- [ ] **Step 3: Write `createLlm` and `llmAvailability` in `index.ts`.** `llmConfig(env)` null → null. Adapter by
  provider. The returned `Llm`:
  - `label`, `audio`, `monthlyTokens` from the config.
  - Any `audio` part while `audio` is false throws `HttpError(400, 'llm_audio_unsupported')` before calling out.
  - Each call gets `AbortSignal.any([req.signal, AbortSignal.timeout(ms)])` (60 000 ms for `chat`, 30 000 ms for
    `extract` and `write`; `req.signal` only when given).
  - An `HttpError` passes through; any other error (network, timeout, `LlmProviderError`) is logged as
    `[llm] <provider> failed: <status> <message>` and becomes `HttpError(503, 'llm_unavailable')`, mid-stream too.
- [ ] **Step 4: Wire the deps.** `AppDeps.llm?`, `ModuleDeps.llm` (comment: null without `LLM_PROVIDER`; features
  reach it only through the `llm` module's `scopedLlm`), `moduleDepsOf`, and `llm: createLlm(process.env, fetch)` in
  `src/server/src/index.ts` (a bad config throws there, at boot).
- [ ] **Step 5: Pass the keys through.** `docker-compose.yml` server environment: the six `LLM_*` keys as
  `${KEY:-}`. `.env.example`: a commented block — what each key does, the provider examples (`gemini`;
  `openai-compatible` with `https://api.deepseek.com` or `https://openrouter.ai/api/v1`), and that Gemini must run on
  a Cloud project with billing on and logging off or 7 days (the free tier lets Google use the data).
- [ ] **Step 6: Write `scripts/llm-probe.ts`** and the script `"llm:probe": "tsx scripts/llm-probe.ts"`. Usage:
  `npm run llm:probe -w src/server -- "<question>" [--audio <file>]`. It calls `loadEnv()` (`src/config.ts`),
  `createLlm(process.env, fetch)` (null → print `LLM_PROVIDER is not set in .env.` and exit 1), then:
  1. `chat` with the question and one tool `probe_today` (no parameters; answers `{ today: <YYYY-MM-DD> }`),
     printing the streamed text, each tool name and the usage;
  2. `extract` with `z.object({ amount: z.string().nullable(), currency: z.string().nullable(), note:
     z.string().nullable() })` on `taksi 12 manat dünən`, or on the audio file (MIME by extension: `m4a`→`audio/mp4`,
     `mp3`→`audio/mpeg`, `wav`→`audio/wav`, `ogg`→`audio/ogg`, `aac`→`audio/aac`) with the instruction to also
     return `heard`, printing the JSON and the usage. It never prints the key and never touches the database.
- [ ] **Step 7: Run** `npm run typecheck` and `npm test -w src/server -- test/modules.test.ts`. Expected: clean, PASS.

### Task 5: The `llm` module — setting, `me.llm`, usage, the gate, status

**Files:**
- Modify: `src/shared/src/settings.ts`, `src/shared/src/auth.ts`, `src/shared/src/modules/index.ts`,
  `src/server/src/auth/me.ts`, `src/server/src/db/schema.ts`, `src/server/src/modules/index.ts`
- Create: `src/shared/src/modules/llm/index.ts`, `src/server/src/modules/llm/schema.ts`,
  `src/server/src/modules/llm/usage.ts`, `src/server/src/modules/llm/public.ts`,
  `src/server/src/modules/llm/routes.ts`, `src/server/src/modules/llm/index.ts`, the migration
  `src/server/drizzle/0027_llm_usage.sql` (generated)

**Interfaces:**
- Consumes: `Llm`, `llmAvailability` (Task 4); `loadSettings` (`src/server/src/auth/settings.ts`); `Scope`, `mine`,
  `scopeOf`; `ownerId()`.
- Produces:
  - `UserSettings.llm: { enabled: boolean }`, default `{ enabled: false }`, patchable as `{ llm: { enabled } }`.
  - `type MeLlm = { available: boolean; audio: boolean }`; `MeView = { user: MeUser; llm: MeLlm } & SettingsView`.
  - `type LlmStatus = { available: boolean; enabled: boolean; audio: boolean; provider: string | null; usedTokens:
    number; monthlyTokens: number }` (shared).
  - `scopedLlm(deps: ModuleDeps, scope: Scope): Promise<Llm>` from `modules/llm/public.ts`.
  - `GET /api/llm/status` → `LlmStatus`.

- [ ] **Step 1: The setting.** In `settings.ts` add `llm` to `UserSettings`, `DEFAULT_SETTINGS`, `FIELDS`
  (`z.strictObject({ enabled: z.boolean() })`), `SettingsPatch` and `readSettings`.
- [ ] **Step 2: `me.llm`.** `MeLlm` and the new `MeView` in `auth.ts`; `loadMe` adds `llm: llmAvailability(env)`.
- [ ] **Step 3: `LlmStatus`** in `src/shared/src/modules/llm/index.ts`, exported from `src/shared/src/modules/index.ts`
  (no tiles yet, so `TILE_IDS` is unchanged).
- [ ] **Step 4: The table.** `llmUsage` in `modules/llm/schema.ts`: `user_id` (`ownerId()`), `month` (`text`,
  `YYYY-MM`), `input_tokens` and `output_tokens` (`bigint`, `mode: 'number'`, default 0), `requests` (`integer`,
  default 0), primary key `(user_id, month)`. Re-export it from `src/server/src/db/schema.ts`. Run
  `npm run db:generate -w src/server -- --name=llm_usage`; expected: `src/server/drizzle/0027_llm_usage.sql` creating
  only that table.
- [ ] **Step 5: `usage.ts`.** `monthTokens(scope: Scope): Promise<number>` (input plus output for
  `scope.clock.today().slice(0, 7)`, 0 without a row) and `addUsage(scope: Scope, usage: LlmUsage): Promise<void>`
  (insert or add on conflict of `(user_id, month)`, `requests + 1`).
- [ ] **Step 6: `scopedLlm` in `public.ts`.** `deps.llm` null → `HttpError(503, 'llm_unavailable')`; the person's
  `settings.llm.enabled` false → `HttpError(409, 'llm_off')`. Returns an `Llm` with the same `label`, `audio` and
  `monthlyTokens` whose `chat`, `extract` and `write` first throw `HttpError(429, 'llm_limit_reached')` when
  `monthTokens(scope) >= monthlyTokens`, then call through and `addUsage` with each call's usage (for `chat`, on every
  `usage` event as it passes).
- [ ] **Step 7: Route and registry.** `llmRouter(deps)` with `GET /status` building `LlmStatus` (`provider` is
  `deps.llm?.label ?? null`, `monthlyTokens` 0 without a provider). `llmModule: ServerModule = { id: 'llm', router:
  llmRouter }`, registered in `serverModules` just before `homeModule`.
- [ ] **Step 8: Run** `npm run typecheck`, then the server tests that read settings or `me`: `npm test -w src/server --
  $(cd src/server && grep -lE "weatherAuto|auth/me|DEFAULT_SETTINGS" test/*.ts | tr '\n' ' ') test/modules.test.ts`.
  Expected: PASS after updating any expectation that lists every settings key (add `llm: { enabled: false }`) or the
  whole `me` answer (add `llm: { available: false, audio: false }`).

### Task 6: `POST /api/money/drafts`

**Files:**
- Create: `src/shared/src/modules/money/drafts.ts`, `src/server/src/modules/money/tags/service.ts`,
  `src/server/src/modules/money/drafts/service.ts`, `src/server/src/modules/money/drafts/routes.ts`
- Modify: `src/shared/src/modules/money/index.ts` (export), `src/server/src/modules/money/tags/routes.ts` (import
  `listTags`), `src/server/src/modules/money/routes.ts` (mount `/drafts`)

**Interfaces:**
- Consumes: `scopedLlm` (Task 5), `Llm`, `LlmPart` (Task 4); `activeAccountViews`, `listCategoryViews` (money);
  `categoryFits`, `CURRENCIES` (`src/shared/src/money.ts`), `toMinor`, `fromMinor`, `isPeriodKey`,
  `MAX_EXTRA_CATEGORIES`, `MAX_TAGS` (shared).
- Produces:
  - `DraftRequest = z.strictObject({ kind: z.enum(['expense', 'income']), text: z.string().trim().min(1).max(500) })`
  - `type DraftView = { heard: string | null; amount: string | null; currency: Currency | null; accountId: string |
    null; categoryId: string | null; extraCategoryIds: string[]; tagIds: string[]; date: string | null; note: string |
    null }`
  - `listTags(scope: Scope, only?: string): Promise<TagView[]>` moved unchanged into `tags/service.ts`.
  - `draftTransaction(scope: Scope, llm: Llm, request: DraftRequest): Promise<DraftView>`
  - `type DraftLists = { accounts: { id: string; name: string; currency: Currency }[]; categories: { id: string; name:
    string }[]; tags: { id: string; name: string }[] }` (same file).
  - `cleanDraft(answer: DraftAnswer, lists: DraftLists): DraftView` (pure, same file; the lists are already filtered to
    the sheet's kind).
  - `POST /api/money/drafts` → `DraftView`.

- [ ] **Step 1: Shared types** in `drafts.ts`, exported from the money index.
- [ ] **Step 2: Move `listTags`** to `tags/service.ts`; `tags/routes.ts` imports it.
- [ ] **Step 3: Write `draftTransaction`.**
  - Lists: the person's active manual accounts (`id`, `name`, `currency`); categories that are not archived and
    `categoryFits(kind)`; tags (`id`, `name`).
  - Model answer schema `DraftAnswer` (every field nullable, so every provider's JSON mode can express "not said"):
    `amount: z.union([z.string(), z.number()]).nullable()`, `currency`, `accountId`, `categoryId`, `date`, `note`:
    `z.string().nullable()`, `extraCategoryIds`, `tagIds`: `z.array(z.string())`.
  - System prompt (English): it turns one sentence about an expense (or income) into a draft; today is
    `scope.clock.today()` with its weekday; the three lists as JSON; amount as a decimal string with a dot and no
    currency; currency only when the sentence names one, as an ISO code (manat AZN, dollar USD, euro EUR, lira TRY,
    ruble RUB, lari GEL, pound GBP); ids only from the lists; the best-fitting category, extra categories only when the
    sentence clearly names more; a date only when the sentence names a day, resolved against today (`dünən`,
    `yesterday`, weekdays); the note a short description in the sentence's own words without the amount, account or
    date; null for anything not said; the sentence may be Azerbaijani, English or Russian.
  - `llm.extract({ system, parts: [{ type: 'text', text }], schema: DraftAnswer })`, then `cleanDraft`.
- [ ] **Step 4: Write `cleanDraft`.**
  - `amount`: a number becomes its string; trim; drop spaces, currency symbols and codes; one comma with no dot becomes
    a dot; kept only when `toMinor` accepts it and it is above zero, normalized with `fromMinor`; else null.
  - `currency`: upper-cased, kept only when it is in `CURRENCIES`.
  - `accountId` kept only when in the accounts list. When it is null and `currency` is set and exactly one listed
    account has that currency, that account's id.
  - `categoryId` kept only when in the categories list; `extraCategoryIds` filtered to the list, without repeats or
    the main one, at most `MAX_EXTRA_CATEGORIES`; `tagIds` filtered to the tags list, at most `MAX_TAGS`.
  - `date` kept only when `isPeriodKey('day', date)`; `note` trimmed, at most 500 characters, empty → null;
    `heard: null`.
- [ ] **Step 5: Route.** `draftsRouter(deps)`: `POST /` parses `DraftRequest`, builds the scope, `await
  scopedLlm(deps, scope)`, answers `draftTransaction(...)`. Mount it in `moneyRouter` as `router.use('/drafts', …)`
  before `transactionsRouter`.
- [ ] **Step 6: Run** `npm run typecheck` and `npm test -w src/server -- test/modules.test.ts test/isolation.test.ts
  test/tags.test.ts` (whichever of these exist). Expected: PASS (the module-boundary test accepts money importing
  `llm/public`).

### Task 7: Web — `useMeLlm` and the Assistant settings page

**Files:**
- Modify: `src/web/src/lib/me.tsx`, `src/web/src/test-utils.ts` (`ME_FIXTURE`), `src/web/src/modules/index.ts`
- Create: `src/web/src/modules/llm/index.tsx`, `src/web/src/modules/llm/AssistantPage.tsx`,
  `src/web/src/modules/llm/hooks.ts`, `src/web/src/modules/llm/messages.ts`

**Interfaces:**
- Consumes: `MeLlm`, `LlmStatus`, `SettingsPatch` with `llm` (Task 5).
- Produces: `useMeLlm(): MeLlm` (from `lib/me.tsx`); `useLlmStatus(enabled: boolean)` (key `['llm', 'status']`);
  `llmModule: WebModule`.

- [ ] **Step 1: `useMeLlm`.** `MeContextValue` gains `llm: MeLlm`, filled from the `me` the provider got.
  `ME_FIXTURE` gets `llm: { available: false, audio: false }`.
- [ ] **Step 2: The module.** `llmModule = { id: 'llm', routes: [{ path: '/settings/assistant', element:
  <AssistantPage /> }], settings: [{ id: 'assistant', label, description, to: '/settings/assistant', order: 16, icon:
  AssistantIcon }] }` with getter labels (`textOf`), registered last in `webModules`. `AssistantIcon`: a small sparkle
  drawn with `currentColor`, like the other settings icons.
- [ ] **Step 3: `AssistantPage`.** Same frame as `HomeSettingsPage` (`BackLink` to Settings, title, a white card).
  - Not available (`useMeLlm().available` false): one line, "The assistant isn’t set up on this server yet."
  - Available: `Switch` "Use the assistant" bound to `useSettings().settings.llm.enabled`, saved with
    `useSaveSettings()({ llm: { enabled } })` (failure: toast "Couldn’t save the assistant setting" with `'error'`;
    success invalidates `['llm', 'status']`); two lines: "When it’s on, what you type for the assistant and the parts
    of your data it needs are sent to {provider}." and "It never changes anything by itself, and no one else sees what
    you ask."; this month's use from `useLlmStatus`: "This month: {percent}% of your limit used" with a thin bar
    (`track` behind `teal`), the percent marked `num-public`.
  - Azerbaijani for every string in `messages.ts`.
- [ ] **Step 4: Run** `npm run typecheck` and `npm test -w src/web -- src/app/settings src/modules/contract.test.tsx
  src/lib/i18n.test.ts`. Expected: PASS after updating a Settings hub test that counts or lists the cards.

### Task 8: Web — the Describe row in Add expense and Add income

**Files:**
- Create: `src/web/src/modules/money/transactions/DescribeRow.tsx`, `src/web/src/modules/money/transactions/draft.ts`
- Modify: `src/web/src/modules/money/transactions/QuickAddSheet.tsx`,
  `src/web/src/modules/money/transactions/hooks.ts`, `src/web/src/modules/money/transactions/messages.ts`

**Interfaces:**
- Consumes: `DraftRequest`, `DraftView` (Task 6); `useMeLlm` (Task 7); `useSettings`.
- Produces:
  - `useDraft()`: a mutation posting `DraftRequest` to `/api/money/drafts`, answering `DraftView` (not queueable).
  - `type DraftFields = { accountId: string; amount: string; currency: Currency | ''; paid: string; otherOpen:
    boolean; categoryId: string | null; extraCategoryIds: string[]; tagIds: string[]; date: string; note: string }`
  - `applyDraft(current: DraftFields, draft: DraftView, destinations: { id: string; currency: Currency }[]):
    DraftFields`
  - `DescribeRow({ kind, onDraft }: { kind: QuickAddKind; onDraft: (draft: DraftView) => void })`

- [ ] **Step 1: `applyDraft` in `draft.ts`.** Only a field the draft has (non-null, non-empty list) replaces the
  current one. `accountId` only when it is one of `destinations`. With the account settled: when the draft has an
  amount and a currency that differs from the account's, set `currency`, `paid` to the amount, `otherOpen: true` and
  `amount: ''` (the person types what the account paid); otherwise the draft's amount goes into `amount`. A
  `categoryId` brings its `extraCategoryIds` with it; `tagIds`, `date` and `note` as they come.
- [ ] **Step 2: `DescribeRow`.** A text box ("Describe it", placeholder "taksi 12 manat dünən") and a "Fill in" button
  (`type="button"`) in one row at the top of the sheet, spanning both columns on a desktop. Enter in the box calls
  `preventDefault()` and fills (it must never submit the expense). While waiting the button reads "Reading…" and is
  disabled. On success it calls `onDraft` and clears the box. On failure it shows one line under the row:
  `llm_limit_reached` → "You’ve used this month’s assistant limit."; `llm_off` → "Turn the assistant on in Settings
  first."; anything else → "Couldn’t read that. Fill it in yourself or try again." The fields the person already
  typed stay as they were. With offline mode on (`offlineEnabled` from `src/web/src/offline`) and TanStack's
  `onlineManager` offline, the button is disabled.
- [ ] **Step 3: Wire it into `QuickAddForm`.** Render `DescribeRow` first inside the form only when
  `useMeLlm().available && useSettings().settings.llm.enabled`. `onDraft` builds `DraftFields` from the form's state,
  calls `applyDraft` with `destinations`, and sets each piece of state from the result (the account through
  `changeAccount`).
- [ ] **Step 4: Copy.** English and Azerbaijani for every new string in the transactions `messages.ts`.
- [ ] **Step 5: Run** `npm run typecheck` and `npm test -w src/web -- src/modules/money/transactions
  src/lib/i18n.test.ts`. Expected: PASS (the row is hidden under `ME_FIXTURE`, so the sheet's tests see no change).

### Task 9: Docs, the full check and the rebuild

**Files:**
- Modify: `CLAUDE.md`, `docs/status.md`

- [ ] **Step 1: `CLAUDE.md`.** The module table gets `llm` (`/api/llm`: usage, the gate, status; later the chat and
  reviews). Under Server: the wrapper paragraph (`src/server/src/llm/`, `createLlm`, `deps.llm`, the two adapters, the
  `LLM_*` keys and their defaults, the isolation rule, never a local model), `scopedLlm` as the only way in, the
  `llm_usage` table, `POST /api/money/drafts`, the five error codes. Auth/settings: the `llm` setting and
  `MeView.llm`. Web: the `llm` module and its Settings card (order 16), the Describe row. Commands: `npm run
  llm:probe -w src/server -- "<question>" [--audio <file>]`.
- [ ] **Step 2: `docs/status.md`.** A section "LLM features, plan 1" (date built): what exists, that it is hidden
  until `LLM_*` is set, that there is no key yet, that the first live run is `llm:probe` on a paid Gemini key
  (billing on, logging off or 7 days), never a local model, and that voice, chat, reviews and the rest follow in later
  plans of the spec.
- [ ] **Step 3: Full check.** `npm run typecheck`; `npm test -w src/shared`; the server and web test files Tasks 4–8
  named. Expected: all clean.
- [ ] **Step 4: Rebuild.** `make backup` (migration `0027` adds one table; the backup is cheap insurance on data that
  has no other copy), then `npm run up`, then `curl -s localhost:7887/api/health` → `{"ok":true,"db":true}`.
- [ ] **Step 5: The Mac app.** `make desktop-install` as a background task; tell the owner the Mac app is updated and
  that the Assistant card says it isn’t set up until a key is added.
