# AuthGuard

AuthGuard helps referral coordinators spot avoidable prior authorization delays before they submit a case. It checks coverage on the requested service date, finds the applicable payer rule, and shows the evidence behind each result. When documentation is missing, it drafts a request the coordinator can send to the referring office.

A coordinator might see “PT ordered” in a lumbar MRI note and still need proof that six weeks of therapy were completed. An incomplete submission can lead to another round of requests and delay scheduling. In congressional testimony, the American Hospital Association estimated that prior authorization costs the U.S. health system about $35 billion a year. That figure describes the broader burden. AuthGuard focuses on the pre-submission work of checking coverage, evidence, and policy fit. [AHA congressional testimony](https://www.aha.org/testimony/2026-01-22-aha-statement-house-ec-subcommittee-hearing-lowering-health-care-costs#prior-authorization-and-coverage-denials)

**Live demo:** [Open AuthGuard on Render](https://authguard-47ay.onrender.com/). A first visit after inactivity may take about a minute while the Free instance wakes up.

## Watch the product demo

[![Play the captioned AuthGuard demo](docs/media/authguard-demo-poster.webp)](https://raw.githubusercontent.com/Nikhil-707/authguard/main/docs/media/authguard-demo.webm)

Follow one synthetic lumbar MRI referral through the evidence check, payer rules, authorization tracker, and signed audit history. The final scene shows both review outcomes reopening after a real restart of the local SQLite workspace.

## Try it locally

Requires Node.js 24. Install the locked dependencies and start the workbench.

```sh
npm ci
npm run dev:workspace
```

Open [the local SQLite workspace](http://127.0.0.1:3100). Node includes the SQLite support this app uses. No separate database server, reviewer credentials, or API keys are required. To preview the standard session-only demo, run `npm run dev` or `docker compose up --build`. For a standalone production build, run `npm run build && npm start`.

| Feature | GitHub checkout with local SQLite | Public Render demo |
| --- | --- | --- |
| Eight presets and guided simulations | Included | Included |
| Saved simulation drafts and review history | Stored across restarts in SQLite | Temporary browser session |
| Authorization expiry tracker | Edit and save expiration dates for the supplied synthetic records | Change **As of date** against sample records |
| Payer rules | View published rules and archive the exact rule set used by a saved review | View current published rules |
| Audit History | Verify and export signed receipts from the current session | Verify and export signed receipts from the current session |

### A 60-second walkthrough

1. In **Referrals**, select **Lumbar MRI**, then **Review referral**. The result shows why ordered therapy counts as zero completed weeks. Select **View information request** to see what the coordinator would ask for.
2. Select **New simulation** and review the default lumbar MRI. Change **Completed PT weeks** from zero to six and review again. Compare the previous and current outcomes, the payer rule, and the evidence in **Physical therapy minimum**.
3. Open **Audit history**, select **Verify chain**, and inspect the receipts. **Simulate Tamper Attack** demonstrates how verification rejects a modified copy.

The worklist contains eight example referrals. **Browse all 8 experiments** adds guided variations for coverage dates, documentation, screening intervals, enrollment, and other fixture rules. **Payer rules** shows effective dates and rule criteria. **Expiring authorizations** demonstrates renewal tracking against a selected date.

## How AI fits

OpenAI Codex assisted with implementation, review, tests, and deployment preparation. Image generation provided the workbench illustrations. During a referral review, the application itself uses a deterministic parser and versioned rules. Identical evidence, service date, and policy snapshot yield the same disposition. The application runs without model calls or AI credentials. [Codex evidence pack](docs/CODEX_EVIDENCE_PACK.md)

## What happens when you review a referral

```mermaid
flowchart TD
  A["Referrals workbench"] --> B["POST /api/triage"]
  B --> C{"Validate request and select access mode"}
  C -->|Public demo| D["Expand a preset or bounded simulation into synthetic intake"]
  C -->|Authorized reviewer| E["Accept validated referral and structured fields"]
  D --> F["Filter identifiers and check for embedded instructions"]
  E --> F
  F -->|Instruction flagged| G["Quarantine the referral"]
  F -->|Clear| H["Extract service date, codes, units, and evidence"]
  I["Versioned local roster and payer policies"] --> J["Check coverage and apply the matching rule"]
  H --> J
  J --> K["Create disposition and evidence checklist"]
  K --> L["Draft an information request or optional criteria summary"]
  L --> M["Append a signed decision receipt"]
  G --> M
  M --> N["Return result, receipt, and session continuation"]
  N --> O["Browser session ledger in both modes"]
  N --> W{"Local SQLite workspace enabled?"}
  W -->|Yes, saved simulation| S["SQLite: draft, reviewed inputs and outcome, policy version and rule snapshot"]
  W -->|No, public Render demo| T["Simulations and results stay in the browser session"]
  R["Expiring authorizations"] -->|Local workspace| U["Read or save synthetic expiry dates in SQLite"]
  R -->|Public Render demo| V["Read sample expiry dates and change As of date"]
  O --> P["POST /api/audit/verify"]
  P --> Q["Verify signatures, sequence, links, and supplied head"]
```

The evaluator uses the date of service to check coverage and policy validity. Named payer rules take precedence over the default, and missing evidence stays visible as a check. Results are internal review dispositions. Actual coverage, submission, and payer authorization are outside the demo. The public workspace accepts synthetic fixtures or bounded simulation fields. Raw notes and identifiers stay out of packet and receipt exports. Audit History displays the current session chain in both modes. Use **Export JSON** to retain a copy of the signed receipts. Saved local review history is a separate record of synthetic inputs, outcomes, and policy versions.

## Render deployment

The [Render Blueprint](render.yaml) defines a Free Docker web service and generates the signing secret. The service uses `/api/health` for readiness. A ready service returns 200, while missing configuration or degraded checks return 503. `/api/live` answers a lightweight liveness check. Render Free can pause when idle, so allow time for the first request. [Render Free limits](https://render.com/docs/free)

[Deploy the GitHub repository with Render](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2FNikhil-707%2Fauthguard)

### Why the public demo uses session storage

The Free web service has an ephemeral filesystem, and Free Render Postgres expires after 30 days. The Blueprint therefore runs the public demo without a database. The local workspace command binds to your own computer and writes its SQLite database under `.authguard/`. [Render Free limits](https://render.com/docs/free)

For a hosted persistent workspace, one path is to adapt the local workspace for deployment on a single authenticated service with a managed persistent volume for SQLite. On Render this requires a paid service with a persistent disk. For a multi-user or multi-instance deployment, add a database adapter and migrations for durable managed PostgreSQL, authenticate users, and enforce ownership on saved records. Both paths need backups and a tested restore. The current Blueprint does not provision these components. [Render persistent disks](https://render.com/docs/disks)

```mermaid
flowchart LR
  G["Same GitHub repository"] --> L["Local workspace on your computer"]
  G --> R["Render Free Docker demo"]
  L --> S["SQLite file persists across restarts"]
  R --> T["Browser session and downloadable audit receipts"]
  G -.-> C["Future authenticated cloud workspace"]
  C -.-> V["Persistent volume and SQLite for one instance"]
  C -.-> P["Managed PostgreSQL and a new adapter for shared workspaces"]
```

Dotted paths show deployment options that would require additional application work.

## Repository and verification

| Area | Location |
| --- | --- |
| Workbench, scenario editor, and API | [src/app](src/app) |
| Parser, evaluator, packet generator, and audit implementation | [src/engine](src/engine) |
| Local fixtures and simulation catalog | [src/data](src/data) |
| Unit, integration, and browser coverage | [tests](tests) |
| Technical design and evidence | [Architecture plan](docs/02_ARCHITECTURE_PLAN.md) · [Codex evidence pack](docs/CODEX_EVIDENCE_PACK.md) · [Security review](docs/05_SECURITY_AND_BUG_REVIEW.md) |

Run `npm run lint`, `npm run typecheck`, and `npm test`. To run the browser checks, build first, install Chromium with `npx playwright install chromium`, then run `npm run test:smoke`. [CI workflow](.github/workflows/ci.yml) · [Reviewer configuration](.env.example) · [Repository instructions](AGENTS.md)

### Test SQLite persistence locally

Run `npm ci`, then `npm run dev:workspace`. Open [the local workspace](http://127.0.0.1:3100). Select **New simulation**, edit the synthetic inputs, and use **Save simulation**. Running a review also saves the inputs and adds the verdict to **Saved review history**. Restart the app and reopen the case to verify persistence. The database lives in `.authguard/workspace.sqlite` by default. The public demo uses temporary session history.

In the local workspace, open **Expiring authorizations** to edit and save a sample authorization's expiration date. Change **As of date** to see how the saved expiration affects its status. Try saving December 11, 2026 for **AUTH-DEMO-014**. With **As of date** set to December 11, the row reads **Expires today**. With December 12, it reads **Expired**. Restart and confirm the saved date remains. Local reviews archive the exact payer rule set used, keyed by its version. The Payer Rules view shows the current published rules.
