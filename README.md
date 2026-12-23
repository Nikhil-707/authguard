# AuthGuard

AuthGuard helps referral coordinators spot avoidable prior authorization delays before they submit a case. It checks coverage on the requested service date, finds the applicable payer rule, and shows the evidence behind each result. When documentation is missing, it drafts a request the coordinator can send to the referring office.

A coordinator might see “PT ordered” in a lumbar MRI note and still need proof that six weeks of therapy were completed. An incomplete submission can lead to another round of requests and delay scheduling. In congressional testimony, the American Hospital Association estimated that prior authorization costs the U.S. health system about $35 billion a year. That figure describes the broader burden. AuthGuard focuses on the pre-submission work of checking coverage, evidence, and policy fit. [AHA congressional testimony](https://www.aha.org/testimony/2026-01-22-aha-statement-house-ec-subcommittee-hearing-lowering-health-care-costs#prior-authorization-and-coverage-denials)

**Live demo:** [Open AuthGuard on Render](https://authguard-47ay.onrender.com/). A first visit after inactivity may take about a minute while the Free instance wakes up.

## Try it locally

Requires Node.js 24. Install the locked dependencies and start the workbench.

```sh
npm ci
npm run dev
```

Open [AuthGuard on localhost](http://localhost:3000). No reviewer credentials or API keys are required for the synthetic demo. For Docker, run `docker compose up --build`. For a standalone production build, run `npm run build && npm start`.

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
  N --> O["Browser session ledger"]
  O --> P["POST /api/audit/verify"]
  P --> Q["Verify signatures, sequence, links, and supplied head"]
```

The evaluator uses the date of service to check coverage and policy validity. Named payer rules take precedence over the default, and missing evidence stays visible as a check. Results are internal review dispositions. Actual coverage, submission, and payer authorization are outside the demo. The public workspace accepts synthetic fixtures or bounded simulation fields. Raw notes and identifiers stay out of packet and receipt exports. Browser drafts and receipts last for the open session. Use **Export JSON** to retain a copy of the signed receipts.

## Render deployment

The [Render Blueprint](render.yaml) defines a Free Docker web service and generates the signing secret. The service uses `/api/health` for readiness. A ready service returns 200, while missing configuration or degraded checks return 503. `/api/live` answers a lightweight liveness check. Render Free can pause when idle, so allow time for the first request. [Render Free limits](https://render.com/docs/free)

[Deploy the GitHub repository with Render](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2FNikhil-707%2Fauthguard)

## Repository and verification

| Area | Location |
| --- | --- |
| Workbench, scenario editor, and API | [src/app](src/app) |
| Parser, evaluator, packet generator, and audit implementation | [src/engine](src/engine) |
| Local fixtures and simulation catalog | [src/data](src/data) |
| Unit, integration, and browser coverage | [tests](tests) |
| Technical design and evidence | [Architecture plan](docs/02_ARCHITECTURE_PLAN.md) · [Codex evidence pack](docs/CODEX_EVIDENCE_PACK.md) · [Security review](docs/05_SECURITY_AND_BUG_REVIEW.md) |

Run `npm run lint`, `npm run typecheck`, and `npm test`. To run the browser checks, build first, install Chromium with `npx playwright install chromium`, then run `npm run test:smoke`. [CI workflow](.github/workflows/ci.yml) · [Reviewer configuration](.env.example) · [Repository instructions](AGENTS.md)
