# Agent working agreement

## Before changing code
- Read `CLAUDE.md`, the relevant package documentation, tests, and migrations before proposing a design.
- Keep changes scoped to the linked issue. Preserve the existing domain model, schemas, PDF/Word rendering architecture, and localization conventions.
- Never use the real local database or production data for manual testing. Follow `CLAUDE.md` and use the isolated Playwright E2E database.
- Never print secrets, commit environment files, or run destructive data operations.
- The owner has given standing approval to merge finished work to `main`, which also migrates the production database and deploys. Ask first when a migration changes or deletes existing data, and before changing paid services or rotating credentials.

## Required verification
- Run the relevant checks and report exact commands and outcomes: `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` as applicable.
- Add regression tests for fixed bugs, including negative authorization/scope cases where relevant.
- For database changes, verify the clean-database baseline, migration path, Drizzle snapshot, and isolated test database behavior.
- For PDF/Word changes, inspect generated output, not only types or snapshots.
- For AI-related behavior, test missing providers, malformed output, limits, and safe fallback behavior.
- Never claim unrun tests passed; list missing fixtures or environmental blockers.

## Pull requests
- Link the issue and explain behavior before/after, implementation choices, tests, risks, migration/deployment steps, and rollback.
- Complete the PR template. Call out anything not tested and any manual verification required.
- Merge only with green CI and after the browser tests touching the change have run. Never bypass, skip or weaken a failing check.
- Read review comments, fix what is right, and answer in the PR why the rest was not done. A review may come after the merge; its findings are then fixed in a follow-up PR.
