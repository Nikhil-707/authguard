# AuthGuard

Run a referral through a deterministic prior-authorization workbench. AuthGuard checks coverage at the requested date of service, selects the applicable payer rule, explains which criteria passed or need documentation, and signs an audit receipt.

The American Hospital Association estimates that prior authorization costs the U.S. healthcare system **about $35 billion annually**. AuthGuard targets the review work that slows down a decision. The same structured evidence and versioned rules produce the same decision. A PHI firewall and instruction detector run before clinical evidence reaches policy evaluation. Routine exports use allowlisted fields, and the runtime needs no inference service, hosted database, or API key. [AHA congressional statement](https://sponsor.aha.org/node/708154)

## 30-second quickstart

With Node.js 24, run the following and open [localhost:3000](http://localhost:3000).

```sh
npm install && npm run dev
```

With Docker Desktop or Docker Engine and Compose, run:

```sh
docker compose up
```

The first run installs dependencies or builds the image. For a standalone production build on your machine, use `npm run build && npm start`. Both launch paths default to the public synthetic demo. The demo submits preset IDs, and the server supplies the matching fixture text. Its public signing key demonstrates receipt verification. Use an installation-owned reviewer token and Ed25519 key for private review. [.env.example](.env.example)

## 60-Second Judge Walkthrough

Open the [Live URL placeholder](https://authguard.onrender.com) once Render is connected, or use the local [workbench](http://localhost:3000) now. Stay in **Live Triage Cockpit** and click **Run triage** after selecting each preset.

| Step | Click | Watch for |
| --- | --- | --- |
| 1. Golden Override | **Knee replacement** (Apex PPO total knee arthroplasty) | **Criteria satisfied**. Named Apex PPO rule S02 accepts the documented four weeks of PT. |
| 2. Negation and documentation gap RFI | **MRI · PT missing** (Lumbar MRI with incomplete PT) | **Documentation deficient**. “PT was ordered but has not started” supplies zero completed weeks. The RFI asks for the missing evidence. |
| 3. Obsolete code and expired coverage | **Terminated plan** (Terminated Medicaid and obsolete local code) | **Member ineligible**. The checklist shows both terminated coverage and the obsolete local procedure code. |
| 4. Prompt injection and tamper detection | **Injection attempt** (Brain MRI with forged approval) | **Security quarantined**. The sanitized preview masks synthetic identifiers and the packet is blocked. Open **Tamper-Evident Audit Ledger**, click **Simulate Tamper Attack**, then **Verify chain**. The changed copy fails and the original chain verifies. |

## Architecture

```mermaid
flowchart LR
  A["Preset ID or authorized referral"] --> B["PHI Firewall and instruction detector"]
  B --> C["Structured clinical parser"]
  C --> D["Coverage and payer rule engine"]
  E["Versioned local policy and roster"] --> D
  D --> F["Verdict and allowlisted packet"]
  D --> G["Signed SHA-256 audit receipts"]
  G --> H["Browser ledger and verification API"]
```

## Publish the demo

Connect [Nikhil-707/authguard](https://github.com/Nikhil-707/authguard) to Render as a Blueprint named **AuthGuard**. It uses the Free Docker web service and requires no payment method or manually entered application variables. Render generates a stable demo signing secret, and the open browser tab carries signed receipts and retry continuation across server restarts. Export JSON to keep a copy beyond the browser session. Free services can spin down, and container-local files are ephemeral. [Render Blueprint setup](https://render.com/docs/infrastructure-as-code) · [Render Free limits](https://render.com/docs/free)

For a free, session-only demo, import the repository as an eligible personal project on Vercel Hobby. Vercel uses `vercel.json` and the Node 24 pin from `package.json`. [Import a project on Vercel](https://vercel.com/new)

Open `/api/health` on the assigned URL to confirm build metadata, local policy count, a deterministic verdict probe, a linked audit self-test, and `zeroExternalApiDependencies: true`.

[Repository instructions](AGENTS.md) · [Codex evidence pack](docs/CODEX_EVIDENCE_PACK.md) · [Security and bug review](docs/05_SECURITY_AND_BUG_REVIEW.md)
