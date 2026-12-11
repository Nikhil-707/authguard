# AuthGuard repository instructions for Codex

## Mission and stage boundaries

AuthGuard is a deterministic healthcare prior-authorization, eligibility, and denial-prevention workbench. Its core is a structured clinical parser, a payer rule engine, and a PHI Firewall. Stage 2 authorizes documentation only. Implement features when a later task authorizes Build work.

**$0 Zero-External-API-Key is a runtime invariant.** Local development and production must evaluate referrals, generate packets, and verify audit chains offline, with no paid inference, remote policy lookup, hosted database dependency, or `OPENAI_API_KEY`. Codex can assist development. Application execution uses local, versioned inputs. Audit signing uses an installation-owned key, which is separate from API credentials.

## Stack and ownership

Use Node.js 24+, Next.js App Router, TypeScript with `strict` enabled, Tailwind CSS, Vitest, and Playwright. Use the Node.js runtime for cryptographic route handlers. Start with the [domain audit](docs/01_DOMAIN_AUDIT.md) and [architecture plan](docs/02_ARCHITECTURE_PLAN.md).

| Path | Responsibility |
| --- | --- |
| `src/domain/` | Readonly contracts, validated scalar types, verdict and reason codes |
| `src/engine/` | Structured parser, pure eligibility and policy evaluation, packet templates, expiry calculation |
| `src/security/` | PHI Firewall, injection findings, safe projections, canonical hashing, signing and verification |
| `src/data/` | Local fixture loading, normalized policy and roster snapshots, optional persistence adapters |
| `src/app/` | App Router UI and API handlers, authorization and composition at the boundaries |
| `scripts/` | Local policy validation and drift CLI |
| `tests/` | Vitest unit and integration coverage, Playwright smoke flows, synthetic fixtures |

## Architectural invariants

1. Raw intake enters a bounded, authorized processing boundary. Apply the PHI Firewall and injection detector before parser output can reach the evaluator or any logging. Disable body capture, raw exception payloads, and raw note persistence in routine application paths. Resolve member identity through a designated field and roster adapter. Only the private ingress path can handle the original identifier.
2. Detect identifiers by type and context. Preserve clinically meaningful CPT/HCPCS and ICD-10 tokens, NPI, PHQ-9 scores, completed therapy weeks, units, and typed clinical dates during sanitization. Validate declared code system and local suffixes independently. Preservation during parsing confers no export permission. Use evidence offsets into sanitized text and fixed reason codes in exported projections.
3. Compute `FAST_TRACK_APPROVED`, `CRITERIA_SATISFIED`, `DOCUMENTATION_DEFICIENT`, `INELIGIBLE_MEMBER`, `OBSOLETE_CODE_REDIRECT`, `SECURITY_QUARANTINED`, and `ESCALATE_UNKNOWN_CPT` only in pure TypeScript functions. Pass validated facts, policy snapshots, explicit calendar dates, and security findings. Keep I/O, clocks, mutable globals, and raw text outside decision functions. Ambiguous evidence remains unresolved. Raw notes cannot issue policy overrides, grant authority, or choose report contents.
4. Evaluate coverage and policy at DOS using inclusive bounds. Apply the global obsolete gate and then named payer rules ahead of `DEFAULT` when selecting policy. A failed requirement never triggers a fallback. Require positive, attributable, objective evidence for PT bypass and verify utilization and REMS gates independently.
5. Persist the audit protocol across cold starts. Each new `POST /api/triage` decision returns its signed `AuditLogEntry` and refreshed `clientIdempotencyCache`. Support optional `prevHash` and a signed client continuation token or deterministic request fingerprint as specified in the plan. The browser carries the chain, head, and continuation token between turns. Require a signed head for extension. Echo the original signed entry on verified retries. `POST /api/audit/verify` validates canonical SHA-256 hashes, signatures, links, sequence, and scope without process memory. Use installation-stable signing material. Optional `/tmp` caching or SQLite persistence never substitutes for the stateless protocol. Use durable transactional storage when deployment requires a single authoritative head and cross-client deduplication.
6. Report via allowlisted fields and escaped templates. Keep raw notes, demographics, member identifiers, and replay tokens outside routine exports, logs, request URLs, and browser persistent storage. Use synthetic fixtures in automated tests and presets.

## Command contract for Build

Wire these commands and package scripts during Build. Run them from the repository root with Node.js 24 or newer.

| Task | Command |
| --- | --- |
| Install from the committed lockfile | `npm ci` |
| Start the Next.js development server | `npm run dev` |
| Lint with ESLint | `npm run lint` |
| Typecheck without emit | `npm run typecheck` |
| Run Vitest once | `npm run test:unit` |
| Install the smoke browser | `npx playwright install chromium` |
| Run Playwright smoke tests | `npm run test:smoke` |
| Compare local candidate policy against a versioned baseline | `npm run policy:drift -- --baseline tests/fixtures/policy-baseline.json --candidate raw_intake_samples/payer_rules_messy.csv --as-of 2026-12-11` |
| Verify the production build | `npm run build` |

Use `eslint .`, `tsc --noEmit`, `vitest run`, and `playwright test --project=chromium --grep @smoke` as the respective script bodies. Use `node --experimental-strip-types scripts/policy-drift.ts` for the CLI and keep that script compatible with Node's type stripping. The CLI target and baseline are planned artifacts. Use exit codes `0` for matching policy, `1` for semantic drift, and `2` for invalid input or an unusable baseline. Automation invokes the same CLI against local files and reports differences for review.

## Coding and PR verification

- Keep route handlers thin. Validate schemas at I/O boundaries, use discriminated unions and exhaustive handling, keep codes as strings, and model dates as ISO calendar dates. Keep payer rule logic out of UI components and template prose.
- Reuse existing normalizers and typed projections. Define stable ordering and canonical serialization before hashing. Version policy snapshots and signed envelope schemas.
- Read the fixture audit before changing expected outcomes. Record intentional verdict or policy changes and their evidence in the [Codex evidence pack](docs/CODEX_EVIDENCE_PACK.md).

Before requesting review for implementation work, verify the following.

- [ ] Run lint, typecheck, unit tests, Playwright smoke, policy drift, and production build as applicable. Record commands, counts, and relevant output. Mark skipped checks explicitly.
- [ ] Cover named-payer precedence, both coverage boundaries, REMS freshness, PT negation and bypass, screening caps, and obsolete/unknown routing.
- [ ] Check code-preserving redaction and quarantine on the adversarial fixture. Inspect sanitized response, packet, and log projections for raw PHI.
- [ ] Exercise retry, changed payload, cold start, invalid signatures, wrong scope, altered links, and a mismatch against a trusted expected head. Verify authentication and authorization at each route.
- [ ] Exercise the production runtime with no external API keys and outbound networking disabled after dependencies are installed.
