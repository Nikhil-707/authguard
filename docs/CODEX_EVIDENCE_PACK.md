# AuthGuard Codex evidence pack

Record one row per lifecycle stage. Use the full commit SHA once the stage is committed. The tracker defaults to `gpt-5.6-luna`. Replace the default with the actual model when session metadata confirms it. Effort values below are the recorded planning choices for the work. Actual model and effort telemetry for Stages 1 and 2 was unavailable. Verification entries distinguish document checks from executable tests.

| Stage | Git Commit SHA | Model | Reasoning Effort | Why That Effort Was Chosen | Key Decisions/Bugs Caught | Real Verification Proof |
| --- | --- | --- | --- | --- | --- | --- |
| 1 · Understand | `164282e315ae38f895a910c000df53d32550b5a6` | `gpt-5.6-luna` (default) | high | Cross-check policy normalization, dates, identity, clinical evidence, and privacy across three files. | Cataloged every policy and referral. Found that both brief-provided member IDs were absent and the forged override was in `REF-008`. Distinguished PT completion from symptom duration and kept the obsolete-code correction explicit. | 0 application tests run. PowerShell rule/referral table and whitespace check emitted `Verified 16 rule table rows and 8 verdict table rows; no trailing whitespace.` The demographic scan emitted `Verified 16 rule references and 8 referral references. No roster names, DOB values, or raw referral contact values found in the audit.` `git diff --check` emitted no findings. |
| 2 · Plan | Pending commit | `gpt-5.6-luna` (default) | high | Resolve audit behavior across cold starts, retries, and concurrent branches, along with security precedence and the evaluator's trust boundary. | Defined seven pure verdicts, planned quarantine for the adversarial preset while preserving its separate clinical finding, and specified signed client continuation with a durable single-head option. | 0 application tests run. PowerShell contract check against `AGENTS.md` and `docs/02_ARCHITECTURE_PLAN.md` emitted `Stage 2 contract check: 6 interfaces, 8 preset rows, 7 verdict identifiers.` `git diff --check` emitted no findings for tracked changes. |
| 3 · Build | Pending | `gpt-5.6-luna` (default) | Pending | Pending | Pending | Pending |
| 4 · Test | Pending | `gpt-5.6-luna` (default) | Pending | Pending | Pending | Pending |
| 5 · Review/Debug | Pending | `gpt-5.6-luna` (default) | Pending | Pending | Pending | Pending |
| 6 · Refactor/Harden | Pending | `gpt-5.6-luna` (default) | Pending | Pending | Pending | Pending |
| 7 · Deploy | Pending | `gpt-5.6-luna` (default) | Pending | Pending | Pending | Pending |
| 8 · Automate | Pending | `gpt-5.6-luna` (default) | Pending | Pending | Pending | Pending |

## Evidence to collect as work progresses

- **Build and Test** · Record exact install, lint, typecheck, Vitest, Playwright, and build commands with exit status. Record total, passed, failed, and skipped test counts from the runner.
- **Review/Debug and Refactor/Harden** · Record the observed failure, the protecting test or reproduction, and the rerun output. Capture code preservation, sanitized exports, authorization, signature tampering, and cold-start replay results.
- **Deploy and Automate** · Record cold-start and no-external-network verification, policy-drift input versions, exact CLI result and exit code, and the outcome of the first configured automation run when applicable.

Keep proof limited to synthetic fixture references, reason codes, and sanitized output. Record missing evidence as pending until captured.
