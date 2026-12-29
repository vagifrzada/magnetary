# Trading with the assistant: implementation plan

**Goal:** Fill the calculator from a chart's screenshot, and review a period's trades and notes.

**Spec:** `docs/superpowers/specs/2026-12-29-trading-ai-design.md`. Built in one session, by the owner's rules: no
check-ins, few tests, no commit until asked.

## Constraints

- The model is reached only through `scoped_llm`; no connection is held while it answers.
- Rust and `src/shared` hold the same types. Copy in English and Azerbaijani. No new colors.

## Review focus

- A stop or target left over from the last trade while the new one could not be read: the field is emptied.
- A paste while the Log result sheet is open: goes to the sheet only.
- `0,003158`, `49,130.5` and `1,500` as the model may write them.
- A review of a period without results: 409, and the page offers no button.
- A model that names trades that don't exist: the point is dropped.

## Tasks

- [x] 1. `LlmPart::Image { mime_type, base64 }` in `llm/types.rs` and both adapters (`image_url` data address; Gemini
      `inline_data`). Test: the OpenAI body in `openai_compatible.rs`.
- [x] 2. `trading/screenshot.rs`: `POST /api/trading/screenshots`, the file as the body, answers
      `ScreenshotView { side, entry, stop, targets }`; pure `clean(answer)`. Test: commas, sides, wrong targets, nothing read.
- [x] 3. Migration `0036_trading_reviews` (`user_id, kind, period` key, `body` jsonb, `basis`, `created_at`), the
      journal, the table lists in `modules/mod.rs` and `test/support/schema.ts`.
- [x] 4. `trading/review.rs`: `GET /api/trading/reviews?kind=&period=&currency=` and `POST` with the same query,
      answering `ReviewView { kind, period, currency, summary, review }`; 409 `nothing_to_review`. Test: pure cleaning of
      an answer; `isolation.test.ts` reads another user's.
- [x] 5. Shared types. The web: `useDroppedImages` taken out of `ImagesField`, `calculator/ScreenshotRow.tsx`,
      `calculator/screenshot.ts` (`filled`, tested).
- [x] 6. The web: `ReviewPage.tsx`, the route, the sidebar child, `TradingHeader`, copy in both languages, and what the
      Assistant page says is sent.
- [x] 7. A real review of the owner's month (read only) to judge the words and the time it takes; typecheck, the touched
      tests, `CLAUDE.md`, `docs/status.md`, `npm run up`, `make desktop-install`.
