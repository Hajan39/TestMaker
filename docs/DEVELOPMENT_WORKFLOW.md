# Development and review workflow

## Pull request lifecycle
1. Start from a GitHub issue with a clear problem statement and acceptance criteria.
2. Read `CLAUDE.md` and inspect the existing implementation before coding.
3. Implement on a feature branch and add regression coverage.
4. Open a PR using the repository template. Link the issue and report exact verification results.
5. Wait for the CI checks. An independent review is welcome but does not hold the merge up; findings that come later are fixed in a follow-up PR.
6. Resolve blocking findings and rerun affected checks after the final code change.
7. Merge once the checks pass — the owner's approval for this is standing. A merge to `main` migrates the production database and deploys. Migrations that change or delete existing data, other destructive operations and paid-service changes need the owner's explicit approval each time.
8. Verify critical flows after release.

## Review severity
- **Critical** — account compromise, cross-school data exposure, answer-key leakage, destructive data loss, or equivalent: block merge and release.
- **High** — exploitable authorization flaw, serious data-integrity failure, or material privacy breach: block merge.
- **Medium** — meaningful regression, missing guard, or incorrect domain behavior: fix before merge unless the owner explicitly accepts documented risk.
- **Low** — minor defect or maintainability concern: create/follow up with an issue when not fixed in the PR.
- **Info** — non-blocking observation.

Every finding should include the affected file/line, a reproducible scenario, impact, and a concrete remediation.

## TestMaker review focus
- School/user scope, ownership, authorization, and cross-tenant access denial.
- Question/test schemas, source material boundaries, and answer-key confidentiality.
- Edition identity, repeated printing, A/B variants, QR event limits, and concurrent requests.
- AI provider failures, untrusted model output, prompt/data boundaries, rate limits, and safe fallbacks.
- PDF and Word output parity, layout, fonts, and actual rendered artifacts.
- Database migrations, Drizzle snapshots, clean database creation, and isolated E2E data.
- Localization and accessible user-facing error states.

## Release gates
- CI is green; relevant tests cover both permitted and denied access.
- Rendering changes are inspected in generated PDF/Word output.
- Database changes work from a clean baseline and have a recovery plan.
- Nothing that changes or deletes existing production data happens without the owner's explicit approval.
- A successful build alone is not evidence that a change is secure or correct.
