# Agent working agreement

## Before changing code
- Read `CLAUDE.md`, the relevant package documentation, tests, and migrations before proposing a design.
- Keep changes scoped to the linked issue. Preserve the existing domain model, schemas, PDF/Word rendering architecture, and localization conventions.
- Never use the real local database or production data for manual testing. Follow `CLAUDE.md` and use the isolated Playwright E2E database.
- Never print secrets, commit environment files, or run destructive data operations.
- Do not apply production migrations, change paid services, rotate credentials, or deploy production without explicit human approval.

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
- Do not self-approve, merge, or bypass failing checks. Leave final approval and production decisions to the repository owner.
