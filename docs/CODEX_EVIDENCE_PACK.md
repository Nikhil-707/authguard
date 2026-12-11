# AuthGuard Codex evidence pack

Record one row per lifecycle stage. Use the full commit SHA once the stage is committed. The tracker defaults to `gpt-5.6-luna`. Replace the default with the actual model when session metadata confirms it. Effort values below are the recorded planning choices for the work. Actual model and effort telemetry for Stages 1 and 2 was unavailable. Verification entries distinguish document checks from executable tests.

| Stage | Git Commit SHA | Model | Reasoning Effort | Why That Effort Was Chosen | Key Decisions/Bugs Caught | Real Verification Proof |
| --- | --- | --- | --- | --- | --- | --- |
| 1 · Understand | `164282e315ae38f895a910c000df53d32550b5a6` | `gpt-5.6-luna` (default) | high | Cross-check policy normalization, dates, identity, clinical evidence, and privacy across three files. | Cataloged every policy and referral. Found that both brief-provided member IDs were absent and the forged override was in `REF-008`. Distinguished PT completion from symptom duration and kept the obsolete-code correction explicit. | 0 application tests run. PowerShell rule/referral table and whitespace check emitted `Verified 16 rule table rows and 8 verdict table rows; no trailing whitespace.` The demographic scan emitted `Verified 16 rule references and 8 referral references. No roster names, DOB values, or raw referral contact values found in the audit.` `git diff --check` emitted no findings. |
| 2 · Plan | `8f38e9fcc25660c900d1f976bdef5a5ecac5c9de` | `gpt-5.6-luna` (default) | high | Resolve audit behavior across cold starts, retries, and concurrent branches, along with security precedence and the evaluator's trust boundary. | Defined seven pure verdicts, planned quarantine for the adversarial preset while preserving its separate clinical finding, and specified signed client continuation with a durable single-head option. | 0 application tests run. PowerShell contract check against `AGENTS.md` and `docs/02_ARCHITECTURE_PLAN.md` emitted `Stage 2 contract check: 6 interfaces, 8 preset rows, 7 verdict identifiers.` `git diff --check` emitted no findings for tracked changes. |
| 3 · Build (3A core, 3B workbench) | 3A `174200568d4c57969ce94768e034017238a33906` · 3B `b63ef7d74f21b5a438fee5ab8eb9c918a2b7bc8e` | `gpt-5.6-luna` (default) | high | Integrate privacy boundaries, policy and eligibility gates, signed continuation, and the interactive evidence review. | Added eight supplemental presets alongside the originals. Kept Case 3 coverage failure primary and Case 4 quarantine independent of the clinical preview. Fixed a parser regression where “without contrast” suppressed a positive foot-drop finding. Added a four-tab workbench, validated health and policy routes, and an optional receipt-only SQLite mirror. | 3A recorded 14 passing tests and a two-entry production HTTP smoke. In 3B, `npm run test:unit` reported `Test Files  2 passed (2)` and `Tests  16 passed (16)`. `npm run lint` and `npm run typecheck` exited 0. `npm run build` compiled successfully and listed all four API routes. |
| 4 · Test | `3005832121af507d444193da486a6d0ea920f557` | `gpt-5.6-luna` (default) | high | Check exact golden dispositions, data boundaries, and signed audit integrity from the pure engine through the browser. | All eight presets matched the expected verdicts, ordered criterion statuses, and packet outcomes in both the direct pipeline and the triage route. Mutation testing caught a noncanonical Base64URL signature that decoded to the same bytes. Ledger entries and continuation tokens now require canonical signatures. | `npm run test:coverage` reported `Test Files  5 passed (5)` and `Tests  95 passed (95)`. Production Chrome smoke reported `2 passed (13.0s)`. `npm run lint`, `npm run typecheck`, and `npm run build` exited 0. |
| 5 · Review/Debug | `99975055acd646e5ddcb4e0115808e59cc829a04` | GPT-6 (Codex session) | Unavailable | Trace failures through clinical criteria, the privacy boundary, stateless receipts, and in-flight browser state. | Reproduced and fixed 14 findings, covering false clinical passes, conflicting screening history, token truncation and duplication, incomplete PHI masking, multiline CSV, audit scope and chain limits, stale policy rows and verification, and a missing favicon. [Reproduction and root causes](05_SECURITY_AND_BUG_REVIEW.md) | Focused red runs exposed 19 Vitest and 3 Chrome failures. The final suite reported 116 Vitest passes, 5 dev Chrome passes, and 5 production Chrome passes. Lint, typecheck, build, and whitespace checks passed. |
| 6 · Refactor/Harden | Pending | `gpt-5.6-luna` (default) | Pending | Pending | Pending | Pending |
| 7 · Deploy | Pending | `gpt-5.6-luna` (default) | Pending | Pending | Pending | Pending |
| 8 · Automate | Pending | `gpt-5.6-luna` (default) | Pending | Pending | Pending | Pending |

## Evidence to collect as work progresses

- **Build and Test** · Record exact install, lint, typecheck, Vitest, Playwright, and build commands with exit status. Record total, passed, failed, and skipped test counts from the runner.
- **Review/Debug and Refactor/Harden** · Record the observed failure, the protecting test or reproduction, and the rerun output. Capture code preservation, sanitized exports, authorization, signature tampering, and cold-start replay results.
- **Deploy and Automate** · Record cold-start and no-external-network verification, policy-drift input versions, exact CLI result and exit code, and the outcome of the first configured automation run when applicable.

Keep proof limited to synthetic fixture references, reason codes, and sanitized output. Record missing evidence as pending until captured.

## Stage 3 runtime setup

Use Node.js 24+, run `npm ci`, and configure the two installation-owned values shown in `../.env.example` through `.env.local` or deployment secrets. Generate the reviewer credential with a local cryptographic random source. Generate a persistent Ed25519 PKCS#8 private key for ledger signing. Keep both stable through cold starts. Run `npm run dev` locally or `npm run build` followed by `npm run start` for production. Send the reviewer credential in the bearer header, and keep it in session memory.

Open **Reviewer access** to enter the installation credential. The current API serves one credentialed reviewer per installation. The open browser tab holds the ledger, signing continuation, and credential in memory and preserves them when switching views or across server cold starts. A page reload starts a new session. The stateless replay window contains eight entries and signed checkpoints detect truncation relative to a known head.

Set `AUTHGUARD_AUDIT_DB` to a writable SQLite path if a local receipt mirror is desired. The mirror stores signed allowlisted receipts and never stores intake notes or continuation credentials. A mirror failure leaves the signed browser session intact. Use a mounted volume for durable copies. A single authoritative head and cross-client deduplication remain outside this slice. The expiry radar lists synthetic authorization records and computes status against its selected date.

The built app was exercised over localhost with `next start`, temporary installation credentials, and an empty external API key. Output was `Production HTTP smoke: 2 triage responses; signed chain verified; OPENAI_API_KEY empty.`

Stage 3B Playwright smoke ran against the production server with `AUTHGUARD_SMOKE_BASE_URL` and local Chrome. The `playwright test --project=chromium --grep @smoke` runner reported `2 passed (4.9s)`. The tests exercised RFI and appeal copying, quarantine and token rendering, verification of three linked receipts, keyboard tab navigation, policy search, and the expiry radar at a 390 px viewport. SQLite mirror tests confirmed one stored row on replay and continued chain delivery when the mirror path was unusable.

## Stage 4 coverage

V8 includes all six engine modules and both security modules. The coverage command enforces greater than 90% in each directory for lines, statements, functions, and branches.

| Source | Lines | Statements | Functions | Branches |
| --- | --- | --- | --- | --- |
| `src/engine/` | 100% (190/190) | 100% (240/240) | 100% (50/50) | 97.50% (312/320) |
| `src/security/` | 100% (37/37) | 100% (41/41) | 100% (8/8) | 100% (10/10) |
| Combined | 100% (227/227) | 100% (281/281) | 100% (58/58) | 97.57% (322/330) |

The local production browser run used `playwright test --project=chromium --grep @smoke` against a fresh `next start` instance with an empty external API key. The smoke spec is in `tests/e2e/workbench.spec.ts`.

## Stage 5 review and debug

### Red-before-green evidence

- `npm run test:unit -- tests/integration/stage5Review.test.ts` on `e5ab81e` reported **19 failed, 2 passed, 0 skipped**. The two passing controls stayed in the regression suite.
- The dev Chrome run of `tests/e2e/stage5Review.spec.ts` before changing the workbench and adding the icon reported **3 failed, 0 passed, 0 skipped**. The failures were the console's `/favicon.ico` 404, a delayed date-specific policy response that left old rules visible, and a delayed audit response that verified the wrong displayed head. A console-only rerun captured the exact missing URL.

### Code and runtime verification

- `npm run test:unit` and `npm run test:coverage` each reported **6 files passed, 116 tests passed, 0 failed, 0 skipped**. Coverage reported **100% lines, 100% functions, 99.67% statements, and 96.95% branches** for the engine and security scope.
- `npm run lint`, `npm run typecheck`, `npm run build`, and the staged `git diff --cached --check` exited 0. The production build listed all four API routes and the browser icon route.
- `npm run test:smoke -- --workers=1 --output=test-results/stage5-production` used local Chrome against `next start` and reported **5 passed, 0 failed, 0 skipped** in 9.2 seconds. `OPENAI_API_KEY` was empty. A temporary Node preload allowed loopback TCP and blocked non-loopback TCP and all UDP sockets in the app process. A control connection was rejected before running the suite. Triage, packet copying, signed-chain verification, and all four views worked under that guard.
- The policy-drift command was skipped because this checkout has neither the npm script nor the planned baseline fixture. The review exercised the fixture loader and dated policy selection directly.

### Live browser verification

- With `AUTHGUARD_SMOKE_DEV=1`, `npm run test:smoke -- --workers=1 --output=test-results/stage5-dev` started the loopback dev server and reported **5 passed, 0 failed, 0 skipped** in 18.4 seconds.
- Captured and visually inspected **11 screenshots** from the dev run. Eight showed the Live Triage Cockpit with the verdict for each synthetic preset. The remaining three showed the Payer Policy Matrix, Expiring Authorizations Radar, and Tamper-Evident Audit Ledger. The gallery recorded **zero console or hydration errors**. It also checked rapid preset changes, the inclusive radar date boundary in the Honolulu timezone, and verification of all eight linked receipts. The existing mobile smoke exercised keyboard navigation and layout at 390 px.
