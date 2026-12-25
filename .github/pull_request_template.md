## Summary
<!-- What changed and why? -->

## Related issue
Closes #

## Scope and impact
- [ ] Change is limited to the linked issue.
- [ ] Existing domain schemas and rendering architecture are preserved.
- [ ] User-facing behavior, API, database, and permission impacts are described.

## Verification
- [ ] `pnpm typecheck` passed (when applicable).
- [ ] `pnpm lint` passed (when applicable).
- [ ] `pnpm test` passed (when applicable).
- [ ] `pnpm build` passed (when applicable).
- [ ] Relevant E2E tests use the isolated test database.
- [ ] Added regression tests for the bug or risk being addressed.
- [ ] I have listed checks that could not be run.

Commands and results:
<!-- Paste exact commands and concise results. -->

## Data, privacy, and integrity
- [ ] School/user scope and ownership are enforced server-side.
- [ ] Unauthorized cross-user/school access is tested where relevant.
- [ ] No real local or production database was used for testing.
- [ ] AI inputs/outputs, secrets, student/teacher data, and answer keys are handled safely.
- [ ] Concurrency, duplicate requests, edition identity, and repeated printing were considered where relevant.

## Database / rendering / deployment
- [ ] No migration or infrastructure change.
- [ ] Migration baseline, Drizzle snapshot, clean install, and rollback implications are documented.
- [ ] PDF/Word output was inspected when rendering changed.
- [ ] No existing data is changed or deleted, or the owner approved it for this PR.

## Reviewer notes
**Known risks / limitations:**

**Manual verification still required:**

**Rollback / recovery:**
