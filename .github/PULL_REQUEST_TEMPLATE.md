## Change

Describe the behavior that changed and why.

## Verification

- [ ] Lint, typecheck, Vitest, Playwright smoke, dependency audit, and Docker build pass. Note any skipped check and why.
- [ ] Intentional clinical verdict or policy changes have a regression test and evidence-pack entry.
- [ ] Changes to audit or triage cover replay, verification, and the affected authorization boundaries.

## Zero PHI and offline runtime

- [ ] Test inputs, screenshots, and examples use synthetic data. Review notes and artifacts contain no patient identifiers, raw intake, secrets, or replay tokens.
- [ ] Any changed response, log, packet, or export exposes only its allowlisted fields. Runtime triage and audit verification remain offline and require no external API key.
