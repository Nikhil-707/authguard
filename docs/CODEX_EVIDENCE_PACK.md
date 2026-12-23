# AuthGuard Codex evidence pack

The project owner records **GPT-6.2 Sol** with **Light** and **Medium** reasoning across the AuthGuard work. The available project record does not map those settings to individual stages. The verification counts below come from the recorded runs for each stage. Document-only checks and reruns are listed separately from test-suite totals.

| Stage | Git Commit SHA | Model | Reasoning Effort | Review Focus | Key Decisions/Bugs Caught | Real Verification Proof |
| --- | --- | --- | --- | --- | --- | --- |
| 1 · Understand | `164282e315ae38f895a910c000df53d32550b5a6` | GPT-6.2 Sol | Unrecorded by stage | Cross-check policy normalization, dates, identity, clinical evidence, and privacy across three files. | Cataloged every policy and referral. Found that both brief-provided member IDs were absent and the forged override was in `REF-008`. Distinguished PT completion from symptom duration and kept the obsolete-code correction explicit. | 0 application tests run. PowerShell rule/referral table and whitespace check emitted `Verified 16 rule table rows and 8 verdict table rows; no trailing whitespace.` The demographic scan emitted `Verified 16 rule references and 8 referral references. No roster names, DOB values, or raw referral contact values found in the audit.` `git diff --check` emitted no findings. |
| 2 · Plan | `8f38e9fcc25660c900d1f976bdef5a5ecac5c9de` | GPT-6.2 Sol | Unrecorded by stage | Resolve audit behavior across cold starts, retries, and concurrent branches, along with security precedence and the evaluator's trust boundary. | Defined seven pure verdicts, planned quarantine for the adversarial preset while preserving its separate clinical finding, and specified signed client continuation with a durable single-head option. | 0 application tests run. PowerShell contract check against `AGENTS.md` and `docs/02_ARCHITECTURE_PLAN.md` emitted `Stage 2 contract check: 6 interfaces, 8 preset rows, 7 verdict identifiers.` `git diff --check` emitted no findings for tracked changes. |
| 3 · Build (3A core, 3B workbench) | 3A `174200568d4c57969ce94768e034017238a33906` · 3B `b63ef7d74f21b5a438fee5ab8eb9c918a2b7bc8e` | GPT-6.2 Sol | Unrecorded by stage | Integrate privacy boundaries, policy and eligibility gates, signed continuation, and the interactive evidence review. | Added eight supplemental presets alongside the originals. Kept Case 3 coverage failure primary and Case 4 quarantine independent of the clinical preview. Fixed a parser regression where “without contrast” suppressed a positive foot-drop finding. Added a four-tab workbench, validated health and policy routes, and an optional receipt-only SQLite mirror. | 3A recorded 14 passing tests and a two-entry production HTTP smoke. In 3B, `npm run test:unit` reported `Test Files  2 passed (2)` and `Tests  16 passed (16)`. `npm run lint` and `npm run typecheck` exited 0. `npm run build` compiled successfully and listed all four API routes. |
| 4 · Test | `3005832121af507d444193da486a6d0ea920f557` | GPT-6.2 Sol | Unrecorded by stage | Check exact golden dispositions, data boundaries, and signed audit integrity from the pure engine through the browser. | All eight presets matched the expected verdicts, ordered criterion statuses, and packet outcomes in both the direct pipeline and the triage route. Mutation testing caught a noncanonical Base64URL signature that decoded to the same bytes. Ledger entries and continuation tokens now require canonical signatures. | `npm run test:coverage` reported `Test Files  5 passed (5)` and `Tests  95 passed (95)`. Production Chrome smoke reported `2 passed (13.0s)`. `npm run lint`, `npm run typecheck`, and `npm run build` exited 0. |
| 5 · Review/Debug | `99975055acd646e5ddcb4e0115808e59cc829a04` | GPT-6.2 Sol | Unrecorded by stage | Trace failures through clinical criteria, the privacy boundary, stateless receipts, and in-flight browser state. | Reproduced and fixed 14 findings, covering false clinical passes, conflicting screening history, token truncation and duplication, incomplete PHI masking, multiline CSV, audit scope and chain limits, stale policy rows and verification, and a missing favicon. [Reproduction and root causes](05_SECURITY_AND_BUG_REVIEW.md) | Focused red runs exposed 19 Vitest and 3 Chrome failures. The final suite reported 116 Vitest passes, 5 dev Chrome passes, and 5 production Chrome passes. Lint, typecheck, build, and whitespace checks passed. |
| 6 · Refactor/Harden | `64a4f98a862020bb7b85feaecf2e1d6627823a96` | GPT-6.2 Sol | Unrecorded by stage | Verify the same deterministic receipt across cold starts, the browser session, and durable storage. | Added shared strict contracts, keyed receipt schema 3, transactional SQLite deduplication, API quotas and body guards, nonce-based CSP, JSON audit export, and live tamper verification. | 120 Vitest tests and 6 production Playwright checks passed. Lint, typecheck, production build, standalone Node import, and diff checks passed. SQLite tests retain Node's experimental-feature warning. |
| 7 · Deploy | `fcb8b0a8e842f1f82588d8258ec529e0d09ed6f3` | GPT-6.2 Sol | Unrecorded by stage | Validate the standalone artifact, synthetic demo boundary, and persistence across container replacement. | Added Node 24 Alpine packaging, a non-root health-checked container, standalone startup, a persistent Render Blueprint, a session-only Vercel option, and the judge walkthrough. | 121 Vitest passes, 6 reviewer Chrome passes, 1 standalone demo Chrome pass, and 1 Docker demo Chrome pass. Standalone and Docker builds passed. Two offline containers shared a volume and verified the same chain across replacement. |
| 8 · Automate | `f3b452d1ae2fbf3540605ac7d0bfbac172bc4aae` · `111df3fdedf1405da4a881793eeffbc8908603ec` | GPT-6.2 Sol | Unrecorded by stage | Verify the release checks on Windows and GitHub Linux runners, and exercise the session ledger without disk storage. | Added push and PR CI, a zero-PHI PR checklist, and a Free Render Docker Blueprint. Kept the generated signing secret stable across container replacements. | Locally, 121 Vitest tests, 6 reviewer smoke tests, and 1 demo smoke test passed. The high-severity npm audit reported zero vulnerabilities. Docker built successfully, and a no-volume cold-start retry reproduced the receipt and verified a two-entry chain. |

## Evidence conventions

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

## Stage 6 refactor and harden

### Retry and audit contracts

- The engine takes an explicit policy and roster snapshot. Native Node.js 24 can import the same TypeScript modules as Next.js without a transpiler. API and browser share strict Zod schemas. Clock, fixture I/O, credentials, HTTP, and persistence are handled at their respective boundaries.
- To retry a webhook, send the same `Idempotency-Key` and original valid request, including its chain ID, request reference, predecessor, continuation, and expected policy version when supplied. Keys are 1–128 ASCII characters using letters, digits, dots, underscores, tildes, or hyphens. Keep the installation signing key stable. AuthGuard signs a keyed payload fingerprint in receipt schema 3. Headerless callers keep schema 2 behavior. A signed continuation detects changed inputs for recent keys. With SQLite configured, a single transaction deduplicates receipts and reserves each keyed operation across processes sharing the database file. The keyed route returns a conflict for changed input and reports storage failure if the configured store is unavailable.
- Stateless cold starts can recreate a receipt for the same original request and stable snapshot. Detecting key reuse with changed input across independent requests requires the signed continuation or a common durable store. Separate serverless instances with isolated filesystems can independently extend the same signed head. The local SQLite option requires a shared durable filesystem to enforce cross-process deduplication.
- The ledger exports a JSON verification envelope containing only the chain ID, signed receipts, and expected head. The tamper demo changes one hex character in a copy of the first receipt's hash and submits that copy for live verification. The original ledger and its JSON export remain intact.

### HTTP protections

- The reviewer routes enforce 180,000-byte triage and 750,000-byte verification body limits, strict UTF-8 JSON, and Zod validation. APIs emit rate-limit headers and use a 120-request-per-minute fixed window per route and process. Reviewer traffic has a separate bucket from unauthorized traffic. These quotas reset on cold starts. An ingress or shared rate limiter is required for deployment-wide enforcement.
- The workbench uses a fresh CSP nonce on each document request. The production script policy requires the nonce and uses `strict-dynamic`. Other routes receive the deny-by-default CSP plus `nosniff`, `no-referrer`, and frame denial.

### Executed checks

- `npm run lint`, `npm run typecheck`, `npm run build`, and `git diff --cached --check` exited 0. The standalone Node.js 24.13.0 check imported the same evaluator and fixture loader and returned `DOCUMENTATION_DEFICIENT` for the synthetic note with missing member evidence.
- `npm test` reported **7 files passed, 120 tests passed, 0 failed, 0 skipped**. The new cases covered a cold-start retry, concurrent SQLite retries, a changed-payload conflict, streamed and declared byte limits, media type, UTF-8, and a rate-limit window reset. Node emitted its existing SQLite `ExperimentalWarning` in the two workers that exercised SQLite. The production workbench without a configured mirror emitted no such warning.
- `npm run test:smoke -- --workers=1 --output=test-results/stage6` reported **6 passed, 0 failed, 0 skipped** in 11.5 seconds against the local production build with an empty API key and a loopback-only Node network guard. Chrome confirmed fresh CSP nonces, acceptance of the same keyed submission after a simulated lost response, one ledger receipt, detection of the modified copy, and an unchanged JSON export. The four-tab and eight-preset gallery remained free of console and hydration errors. Hosted verification remains part of deployment.

## Stage 7 deploy

### Standalone and Docker verification

- `npm run lint`, `npm run typecheck`, and `npm run build` exited 0. The standalone build generated `.next/standalone/server.js` and build ID `3bb8a365-2de3-413e-9afa-894abaaeec5e`. `npm test` reported **7 files and 121 tests passed**, with zero failures or skips. Node 24.13 retained its existing SQLite experimental warning in the two workers that exercised the store.
- Production Chromium against standalone reported **6 reviewer smoke checks passed** in 13.4 seconds and **1 credential-free demo check passed** in 5.4 seconds. Demo mode rejected a request carrying extra free-text intake and accepted only canonical preset selections. The browser walkthrough verified all four judge presets and detected the simulated tamper.
- `docker compose config --quiet`, `docker compose build`, and `docker compose up --no-build --wait` passed. The Node 24 Alpine service ran as UID **1000** and became **healthy**. Its endpoint reported 21 local rules, a passing deterministic engine probe, a passing linked audit self-test, session-only storage, and `zeroExternalApiDependencies: true`. **1 Docker demo Chromium check passed** in 3.2 seconds.
- With `--network none` and an empty API key, two sequential containers shared a disposable volume configured like the Render disk. The replacement container reproduced the original receipt and continuation for an exact retry, returned HTTP 409 for the changed preset under the same operation key, appended a second receipt, and verified both links. SQLite held **2 receipts and 2 idempotency bindings**.

### Cloud configuration

- Stage 7 tested a Starter-style Docker deployment with a local volume and scoped SQLite receipts. Stage 8 replaces the paid disk configuration with Render Free and keeps the browser-carried audit chain. The optional SQLite adapter remains available for deployments that configure storage separately.
- Render provisioning remains pending. [Live URL placeholder](https://authguard.onrender.com)

## Stage 8 automate and finalize

### Local release verification

- On Node 24.13.0, `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` exited 0. Vitest reported **7 files and 121 tests passed**, with zero failures or skips. The clean install retained the ESLint 9 deprecation warning and the SQLite tests retained Node 24.13's experimental warning.
- Playwright against the standalone production build passed **6 reviewer smoke tests** and **1 demo smoke test**, with zero failures or skips. `npm audit --audit-level=high` reported **0 vulnerabilities**. `docker compose config --quiet` and `docker build .` exited 0.
- With networking disabled and no volume, two replacement containers used the same configured demo signing secret. The second reproduced the first receipt for the original request and used the browser continuation to append and verify a two-entry chain. The health route reported `session_only` storage.

### Hosted workflow and deployment configuration

- CI runs on pushes to `main` and pull requests targeting `main`. It installs Node 24 and locked dependencies, checks types and lint, runs Vitest, builds the standalone app, runs both Playwright smoke modes with the Ubuntu 24.04 runner's Chrome, and gates on high-severity npm advisories. Docker builds in a separate job.
- Both jobs passed on the final workflow implementation SHA `111df3fdedf1405da4a881793eeffbc8908603ec`. Hosted output reported **7 Vitest files, 121 Vitest tests, 6 reviewer smoke tests, and 1 demo smoke test passed**, with **0 npm vulnerabilities**. The first workflow run also passed. Using the runner's Chrome removed the separate browser and system-package installation step. [Final workflow verification](https://github.com/Nikhil-707/authguard/actions/runs/48793444504) · [Initial workflow verification](https://github.com/Nikhil-707/authguard/actions/runs/48792838361)
- The Render Blueprint uses the Free Docker service with a generated demo signing secret and no disk. The browser carries receipts and continuation, and exported JSON can be saved separately. Container-local files are ephemeral. [Render Free limits](https://render.com/docs/free)

## Submission polish

- Commit [`2cbfb2c`](https://github.com/Nikhil-707/authguard/commit/2cbfb2c) adds the guided simulation workbench and plain-language policy table, replaces the favorable-result appeal draft with a criteria summary, and distinguishes readiness from liveness. An unusable audit database returns 503 without being repaired or initialized by the probe.
- Local verification passed lint, the standalone build and its type check, 141 Vitest checks, six reviewer browser checks, and two public demo browser checks. The browser suite checks the policy labels and the guided simulation flow.
- A fresh Docker Compose build started successfully and reached healthy status in demo mode. The first clean GitHub CI run found a missing generated declaration for the workbench images. The typecheck command now generates Next.js declarations before running TypeScript. [Initial CI run](https://github.com/Nikhil-707/authguard/actions/runs/51395178305)
- The Free Docker service went live on Render. A fresh public browser session reviewed the lumbar MRI at zero and six completed PT weeks, displayed the changed result, and verified both signed receipts. [Public demo](https://authguard-47ay.onrender.com/)
