# Board Playground: decisions taken during the build

Every ruling the build made on the owner's behalf, in the order made, each with what it costs if wrong. Copied from the build ledgers before they were deleted.

## Phase 1-foundation

## Rulings
- Ruling R1: implementers stage only their own files, not `git add -A` as the plan says — Phase 2–4 plan files are written into docs/superpowers/plans/ in parallel and would be swept into task commits — costs nothing.
- Ruling R2: execution method is subagent-driven, no plan review stop — the owner said "just implement everything at once … report back shortly" — costs a rework round if the owner dislikes a call; every call is in the ledger and the design doc.
- Ruling R3: font is Onest, not Bricolage Grotesque (planner found Bricolage lacks ə/Ə, which check-font.ts requires) — the design allows a fallback grotesk that passes — costs a font swap if the owner prefers another.
- Pre-flight scan: table in preflight.md; 10 findings (F1–F10). Rulings, as amendments per task in amendments.md (appended to each brief at dispatch):
- Ruling R4 (F1, F2, F3, F4, F6, F7, F8): the plan's file lists miss test files/specs that import moved code or old routes; each is assigned to the task that moves the code, cases moved not dropped — otherwise tasks end red — costs nothing.
- Ruling R5 (F5): export walletLabel from crypto/public, move useNetworth to money/hooks, boundary walk skips tests and fixtures — keeps the boundary test meaningful for app code — costs a small move.
- Ruling R6 (F9): record in the spec two exceptions to "modules never touch each other's tables": schema-level FK imports, and Crypto owning `accounts` rows of type wallet (spec commit after 95436cd) — routing every wallet query through money/public would be heavy for no gain — costs a refactor if a later module needs stricter isolation.
- Ruling R7 (F10): vacuous registry tests accepted at Task 2 only; activeAccountViews lives in money/public; Task 14 restyle verified by screenshots, behaviour changes still test-first — costs nothing.
- Ruling R8: Task 2 minors 1–2 join Task 6's brief (Task 6 adds the crypto→accounts entry to ALLOWED_CROSS_IMPORTS, so it documents the format and adds a deny-path fixture test) — the boundary test must be able to fail before later tasks lean on it — costs one small fixture.
- Ruling R9: fold Task 3 minors 1,4,5,6 into Tasks 5/6 (they own that code next) — avoids the internal-import bypass spreading and pins the new seed rule — costs a few lines each.
- Ruling R10: Task 6 minors 1 and 3 join Task 7 (it edits crypto tests and testModules next) — the partial-override hazard can make a future test build real providers — costs a few lines.
- Ruling R11: lane A server tests use board_test_p1, lane B board_test_p2, both prefixed per command — the collision shows one lane ran on the default — nothing if both comply.
- Ruling R12: Task 8 minors 1, 2, 4, 5 join Task 9 (next web task, same files) — Phase 4 relies on the order sort; Phase 3's month switcher needs merged query params — small tests.
- Ruling R15: Task 14 (restyle More: money/crypto pages) runs in a third lane — worktree /Users/vagif/Workspace/projects/budget-tracker-p3, branch feat/playground-p3 from 491d0ab, TEST_DATABASE_URL board_test_p3, no e2e — in parallel with Task 12 (expenses tiles) because their files don't overlap; merged into feat/playground between lane-A tasks; e2e and screenshots run in lane A after the merge — cost if wrong: a merge conflict in shared web files.
- Ruling R16: Task 13 (restyle Checklist/Expenses/Login) runs in a fourth lane — worktree /Users/vagif/Workspace/projects/budget-tracker-p4, branch feat/playground-p4 from 8989dc5, board_test_p4, no e2e — while Task 12 is in review, because it is the critical path for Phases 2–4 web work and doesn't touch the tile files; lane A runs e2e after merging — cost if wrong: merge conflicts with a Task 12 fix in expenses/index.tsx.
- Ruling P1-R15: the four phase plans ship as one branch, so their final whole-branch reviews run once, after the integration merge, as one review (opus) holding all four plans and ledgers — cost if wrong: a phase-specific defect gets less attention in a bigger diff.
- Ruling P1-R15b (revises P1-R15): the final review runs as four parallel opus reviews of the integrated branch (2fe53ab..2824b29), one per phase, each with its plan, ledger and a production-code diff scoped to its paths (.superpowers/sdd/integration/final-<phase>.diff) — the whole-branch diff is 47k lines, too big for one careful read — cost: cross-phase seams get less attention (P1 reviewer owns the contracts and registries).
- Final: parked — overlapping note saves (an earlier save's onSuccess can overwrite a later optimistic note) — Ruling: real, minor, narrow; follow-up.
- Final: parked — storing a future month at the same moment as a bill edit can insert the pre-edit copy (lists.ts candidates/insert unlocked) — Ruling: real, needs two simultaneous requests in a single-user app; follow-up.
- Final: parked — goals reorderGoals locks FOR UPDATE without ORDER BY id (possible deadlock) — Ruling: real, minor; follow-up with the P2-2 pattern.
- Final: parked — a paid future row unpaid later keeps its stale copy until the next bill edit — Ruling: real, minor, P3-R10 doesn't cover it; follow-up.
- Final: parked — webkit e2e flake in board.spec.ts expectFocusInClear (~1 in 3 runs, reproduces at 2824b29) — Ruling: pre-existing, not caused by this branch; needs its own fix.
- Final: parked — CLAUDE.md says a reorder undoes only the failed item (it restores the earlier order) — Ruling: doc nit.

## Phase 2-checklist

- Ruling P2-R1: lane B runs typecheck, npm test (server on TEST_DATABASE_URL=board_test_p2) and the contrast/font checks, but not e2e, whose ports collide with lane A; the controller runs e2e after merging lane B into feat/playground — the user asked for parallel work — a lane-B e2e break shows up one merge later.
- Preflight (preflight.md): 22 findings, all folded into amendments.md. Ruling P2-R2: Task 5 keeps web typecheck green with minimal literal edits at today's paths; dayItem() and wider fixtures move to Task 10 — Phase 1 Tasks 9–11 move those files — a merge conflict on them costs minutes.
- Ruling P2-R3: merge lane B into feat/playground after each lane-B review, only while lane A is between tasks (before its next BASE) — keeps lanes close, Phase 1 Tasks 9–11 see the new DayItemView — a bad merge shows in the next lane-A run.
- Ruling P2-R4: fold Task 2 minors into Tasks 3 and 4 (next to touch schedules and forms) — cheap insurance on date edges — a few test rows.
- Ruling P2-R5: TEST_DATABASE_URL prefixed per command (a lane collided on board_test during Task 4).
- Ruling P2-R6: templates follow CLAUDE.md's idempotent-create invariant (optional client `id`, same id + same body → stored row, different body → 409 id_conflict) and archived means frozen (reorder → 409 template_archived); added to Task 6 — the web forms in Task 9 send newId() and a double tap must not duplicate — small server change.
- Ruling P2-R7: a stored future day keeps its template rows after later template changes — that is the spec's "acting on a preview stores it" (D1) — if the owner dislikes it, a later tweak re-syncs untouched stored future days.
- Ruling P2-R8: a filled-back to-do comes back unticked — the person asked to add it — trivial to reverse.
- Ruling P2-R9: noteLines unwraps <…@…> email autolinks and strips only tag-shaped <…> (and HTML comments); other angle-bracket text stays — the owner's words are never dropped — cost if wrong: an odd `<y and z>` still dropped as tag-shaped.
- Ruling P2-R10: Task 8 runs in lane D (worktree budget-tracker-p4, board_test_p4, no e2e; lane A runs e2e after merge). Task 8: dispatched implementer, BASE 687a174
- Ruling P2-R11: Task 9 runs in lane E (worktree budget-tracker-p5 from 687a174, board_test_p5, no e2e) in parallel with Task 8 review — it is the critical path for Phase 3 web (Switch, templates). Task 9: dispatched implementer, BASE 687a174
- Ruling P2-R12: Task 10 waits for Task 9 to be reviewed and merged into lane D, then is re-dispatched on top of it — stand-ins would guess Task 9 and conflict at merge — cost: lane D idles until Task 9 lands.
- Ruling P2-R13: a to-do revived by Fill comes back unticked (Fill means "add these to-dos"; spec silent) — server fill.ts restore also clears the completion; carried to Task 11 — cost if wrong: one column in the restore update.
- Ruling P2-R14: Task 11 splits — 11a in lane D (all code follow-ups from Tasks 8–10, docs, and the e2e spec written but not run); 11b in lane A after the lane merges (run e2e + screenshots, fix what fails) — lane A owns the e2e ports — cost: e2e failures surface one step later.

## Phase 3-expenses

- Preflight (preflight.md) folded into amendments.md. Ruling P3-R1: server tasks run in lane B after Phase 4 Tasks 1–2; Task 2 splits 2a/2b and Task 4 4a/4b only if Phase 1 Tasks 10/12 have not landed when they start — avoids waiting on lane A — a split costs one extra small task.
- Ruling P3-R2: D5 stores a bill into a month only if it was switched on by that month (active_from <= month start) or paid that month — matches isActiveIn — a past month may lose a bill Phase 1 displayed but that did not exist then.
- Ruling P3-R3: limits keep counting the whole month (with future-dated rows), because a limit answers "how much can I still spend this month" and already counts unpaid bills, i.e. planned commitments; the Spent total and Analytics count through today (D9) — cost if wrong: a one-line change in tiles.ts plus test expectations.
- Ruling P3-R3b (revises P3-R3): limits' spent/state count through today; future-dated rows only reduce remaining, like unpaid bills — the reviewer showed state counts spent only, so whole-month would flag over early and disagree with Analytics — cost if wrong: small, one function input.
- Ruling P3-R5: Task 5 (bills pages, web) runs in lane E (worktree budget-tracker-p5 at e98d924, which has P2 Task 9 Switch/ArchivedGroup/scheduleLabel; board_test_p5; no e2e) in parallel with Task 7 review in lane B — cost: ExpensesPage merge conflicts with Task 7.
- Task 7: review — spec ✅ (switcher on Analytics only: correct until Task 6; foldCategories 3 of 9: implementer right, brief's example miscounted — Ruling P3-R6), quality Approved.
- Task 8: review — spec ✅, quality Approved. Rulings (reviewer, accepted): negative comparison share is only reachable as "up from -5%" (true; add a test); a split side rounding to 0% is dropped (dollar lines show both); repeated "Nothing spent in December yet." acceptable.
- Ruling P3-R7: `GET /api/expenses/bills/checklist` answering 400 `validation` is accepted — CLAUDE.md's 404 rule covers the old top-level paths (`/api/bills/checklist` still 404s); under the live module `/bills/:id` owns the segment and a malformed id is 400 app-wide; a dead stub route would live forever — cost if wrong: one stub route.
- Ruling P3-R8: Task 9 splits like Phase 2's Task 11 — 9a in lane E (all code follow-ups, docs left to integration stage 2, e2e/screenshot edits written but not run); 9b (run e2e, screenshots, look) in lane A during integration stage 2 — cost: e2e failures surface one step later.
- Ruling P3-R9: the e2e selector fix is carried by integration stage 2 (already running in lane A, which owns running and fixing every spec), not a lane E fix round — a lane E fix would collide with stage 2's own spec fix on re-merge. Verify in the stage 2 report that `expenses.spec.ts` passes all 8 tests with `{ name: 'More', exact: true }` — cost if wrong: one more spec-fix commit in lane A.
- Ruling P3-R10: bill changes reach the bill's unpaid, not-dropped rows in stored months after the current one (fields updated; removed when switched off, archived or rescheduled out) — a month stored early only because something was paid ahead has not started, and a reasonable owner expects switching a bill off to take it off next month; past and current months stay history — cost if wrong: one server path to revert and its tests.

## Phase 4-goals

- Preflight (preflight.md) folded into amendments.md. Ruling P4-R1: goals migration generated now as 0004 (lane B, Tasks 1–2 before Phase 3); Phase 3 renumbers to 0005–0008 — keeps lane B busy while Phase 1 finishes — merge order fixed: goals lands first.
- Ruling P4-R2: retried archive/restore are 200 no-ops; an archived moved copy is returned as is; tabs copied inline, not extracted — matches Review Focus idempotency; small.
- Ruling P4-R3: keep `current` refused whenever there is no target (even '0'); the web form omits `current` then (Task 4) — a goal without a target is tick-only — loosening later is one line.
- Ruling P4-R4: Phase 4 web tasks run in lane C (worktree budget-tracker-p3, board_test_p3, no e2e; lane A runs e2e after merge). Task 3: dispatched implementer, BASE 687a174
- Ruling P4-R2: Goals tile wide at order 65 (after pace, before spent) — no grid holes — cost if wrong: one spec line and the tile layout.
- Ruling INT-R1: integration runs in two stages in lane A — stage 1 merges lane C (goals, done) now while Phase 3 Task 6 is in its fix round; stage 2 merges lane E and runs the full e2e — cost: two agents rebuild context.
