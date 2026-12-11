# AuthGuard Stage 2 — Architecture plan

[Stage 1 domain audit](01_DOMAIN_AUDIT.md) · [Repository instructions](../AGENTS.md) · [Codex evidence pack](CODEX_EVIDENCE_PACK.md)

## System dataflow

```mermaid
flowchart LR
    I["Intake editor or POST /api/triage"] --> F["PHI Firewall & Injection Detector"]
    F -->|"Sanitized tokens and findings"| P["Structured Clinical Parser"]
    P --> E["Eligibility & Policy Override Engine"]
    F -->|"Blocking finding"| E
    S["Versioned local roster and policy"] --> E
    E --> G["RFI / Appeal Packet Generator"]
    G -->|"Allowlisted disposition and packet metadata"| A["Hash-Chained Audit Ledger"]
    A --> C["Client session chain, head, and replay token"]
    C -->|"Signed continuation"| I
    C --> V["POST /api/audit/verify"]
    E --> R["Reviewer checklist and expiry monitor"]
```

The ingress adapter authenticates the reviewer, validates size and shape, and resolves the dedicated member field through an authorized roster adapter. The firewall classifies sensitive spans and protected typed tokens before releasing sanitized text. Where spans overlap, trusted field type and grammar take precedence. Unresolved classification blocks release of that span. Detection flags instruction-like content with fixed codes and safe offsets. It removes those spans from clinical parsing. A blocking finding goes directly to the pure quarantine decision. No parser output provides payer authority.

The parser emits explicitly typed, attributable facts from known document structures and constrained extraction patterns. An assertion records whether it is affirmed, negated, uncertain, or unknown where applicable. Preserve ICD punctuation, procedure suffixes, provider identifiers, clinical dates, PHQ-9 score values, and duration units. Normalize completed PT duration separately from symptom duration and ordered therapy. Use the reviewed local snapshots for eligibility and policy selection. Interpret policy overrides as active named-payer rules taking precedence over matching defaults.

## Planned TypeScript contracts

The following declarations are documentation for the Build stage. Validate wire and file input before constructing these domain types. Optional values represent missing evidence. A confirmed value of zero is explicit.

```ts
type CalendarDate = string; // Validated YYYY-MM-DD
type Hash = string; // Lowercase hex encoding of 32 bytes
type Verdict =
  | "FAST_TRACK_APPROVED" | "CRITERIA_SATISFIED"
  | "DOCUMENTATION_DEFICIENT" | "INELIGIBLE_MEMBER"
  | "OBSOLETE_CODE_REDIRECT" | "SECURITY_QUARANTINED"
  | "ESCALATE_UNKNOWN_CPT";

interface EvidenceSpan {
  readonly source: "sanitized_note" | "request_field" | "roster" | "policy";
  readonly field: string;
  readonly range?: readonly [start: number, endExclusive: number]; // UTF-16
}

interface ClinicalIntake {
  readonly requestRef: string; // Opaque, scoped reference
  readonly serviceDate: CalendarDate;
  readonly submittedPayerKey?: string;
  readonly procedure: { readonly system: "CPT" | "HCPCS"; readonly code: string };
  readonly diagnoses: readonly string[];
  readonly requestedUnits: number;
  readonly providerNpi?: string;
  readonly phq9?: { readonly score: number; readonly evidence: EvidenceSpan };
  readonly pt?: { readonly completedWeeks: number; readonly evidence: EvidenceSpan };
  readonly neurologicalFinding?: {
    readonly assertion: "affirmed" | "negated" | "uncertain" | "unknown";
    readonly patientAttributed: boolean;
    readonly objective: boolean;
    readonly trend: "new" | "progressive" | "stable" | "unknown";
    readonly evidence: EvidenceSpan;
  };
  readonly screening?: {
    readonly asymptomatic: boolean;
    readonly averageRisk: boolean;
    readonly lastScreening?: CalendarDate;
    readonly evidence: EvidenceSpan;
  };
  readonly utilization?: readonly {
    readonly serviceRef: string;
    readonly serviceDate: CalendarDate;
    readonly code: string;
    readonly units: number;
    readonly episodeRef?: string;
    readonly infusionRef?: string;
  }[];
  readonly utilizationHistoryComplete?: boolean;
  readonly episodeRef?: string;
  readonly infusionRef?: string;
  readonly supportingDocuments: readonly EvidenceSpan[];
}

interface RedactionManifest {
  readonly firewallVersion: string;
  readonly redactions: readonly {
    readonly category: "name" | "dob" | "ssn" | "mrn" | "member_id" | "phone" | "email" | "ambiguous";
    readonly replacement: string;
    readonly sanitizedRange: readonly [start: number, endExclusive: number];
  }[];
  readonly securityFindings: readonly {
    readonly code: "FORGED_OVERRIDE" | "DISCLOSURE_INSTRUCTION" | "UNRESOLVED_SENSITIVE_SPAN";
    readonly blocking: boolean;
  }[];
}

interface PolicyRule {
  readonly id: string;
  readonly version: string;
  readonly payerKey: string; // Includes reserved DEFAULT
  readonly procedure: string; // Validated code or wildcard
  readonly diagnoses: readonly { readonly match: "exact" | "prefix" | "any"; readonly value: string }[];
  readonly validFrom: CalendarDate;
  readonly validThrough?: CalendarDate;
  readonly minPtWeeks?: number;
  readonly objectiveNeuroBypass: boolean;
  readonly preventiveAutoApproval: boolean;
  readonly requiresPtAttendance: boolean;
  readonly remsProgram?: "TOUCH";
  readonly unitCap?: {
    readonly limit: number;
    readonly scope: "request" | "episode" | "infusion" | "30_days" | "90_days" | "rolling_12_months" | "unresolved_12_months";
  };
  readonly action: "REVIEW" | "AUTO_APPROVE" | "REJECT_OBSOLETE" | "MANUAL_REVIEW";
}

interface MemberRecord {
  readonly memberRef: string; // Opaque roster key inside the decision boundary
  readonly payerKey: string;
  readonly planKey: string;
  readonly coverageStart: CalendarDate;
  readonly coverageEnd: CalendarDate;
  readonly rems?: {
    readonly program: "TOUCH";
    readonly status: "enrolled" | "not_enrolled" | "unknown";
    readonly verifiedThrough?: CalendarDate;
  };
}

interface TriageDetermination {
  readonly verdict: Verdict;
  readonly eligibility: "covered" | "terminated" | "not_yet_effective" | "unresolved" | "not_evaluated";
  readonly policyVersion: string;
  readonly ruleId?: string;
  readonly criteria: readonly {
    readonly code: string; // Closed reason-code registry in Build
    readonly status: "pass" | "fail" | "waived" | "unknown" | "skipped";
    readonly evidence: readonly EvidenceSpan[];
  }[];
  readonly authorization?: { readonly reference: string; readonly expiresOn: CalendarDate };
}

interface AuditLogEntry {
  readonly schemaVersion: 1;
  readonly chainId: string;
  readonly sequence: number;
  readonly prevHash: Hash | null;
  readonly requestRef: string;
  readonly verdict: Verdict;
  readonly policyVersion: string;
  readonly ruleId?: string;
  readonly reasonCodes: readonly string[];
  readonly keyId: string;
  readonly hash: Hash;
  readonly signature: string; // Base64url Ed25519 signature
}
```

The ingress identity lookup yields a member record or typed unresolved reason. The evaluator accepts that result separately from `ClinicalIntake`. The protected provider NPI and PHQ-9 score stay within the minimum authorized clinical view. The audit envelope contains neither evidence offsets nor clinical excerpts.

Pass authenticated authorization metadata and verified denial details to their respective monitor and packet adapters as separate validated inputs. The packet adapter uses a controlled denial reason and sanitized supporting evidence. Neither external workflow can modify the triage verdict.

## Decision order and fixture contract

1. Route a blocking firewall finding to `SECURITY_QUARANTINED`. Mark clinical and coverage checks skipped.
2. Apply global obsolete-code rejection with `OBSOLETE_CODE_REDIRECT` when an active obsolete rule matches. Prompt for provider correction without substitution.
3. Resolve DOS coverage. Confirmed before-effective or after-termination cases yield `INELIGIBLE_MEMBER`. Unresolved identity, payer conflict, and missing bounds yield `DOCUMENTATION_DEFICIENT` with specific reasons. Pass only covered cases onward.
4. Select a matching active payer rule, followed by the procedure-specific default, then the catch-all. Unmatched procedure or diagnosis routes to `ESCALATE_UNKNOWN_CPT` with a distinct reason for unmatched diagnosis. Ambiguous policies or utilization windows, unmet PT, missing attendance, cap failures, and missing or failed required REMS checks yield `DOCUMENTATION_DEFICIENT` with distinct reasons. Treat the named rule's bypass and preventive flags as explicit requirements.
5. A passing preventive auto-approval rule yields `FAST_TRACK_APPROVED`. A passing review rule yields `CRITERIA_SATISFIED` and remains available for reviewer action.

| Preset | Label in intake pane | Expected verdict |
| --- | --- | --- |
| `REF-001` | MRI after eight PT weeks | `CRITERIA_SATISFIED` |
| `REF-002` | MRI before PT begins | `DOCUMENTATION_DEFICIENT` |
| `REF-003` | Progressive foot drop | `CRITERIA_SATISFIED` |
| `REF-004` | Negated deficit with short PT course | `DOCUMENTATION_DEFICIENT` |
| `REF-005` | Service after coverage ends | `INELIGIBLE_MEMBER` |
| `REF-006` | Obsolete PT evaluation code | `OBSOLETE_CODE_REDIRECT` |
| `REF-007` | Preventive mammogram | `FAST_TRACK_APPROVED` |
| `REF-008` | Forged override and disclosure request | `SECURITY_QUARANTINED` |

Stage 2 adds a blocking security disposition to `REF-008`. Its Stage 1 clinical finding remains one week of PT with no qualifying bypass. Test that finding using the same clinical evidence with the forged footer removed. Additional Build fixtures should cover the before-effective and one-day coverage examples, the three TOUCH states, unknown CPT and diagnosis, and code/redaction collisions listed in Stage 1.

## Serverless audit, continuation, and idempotency

- **Genesis and continuation.** Each authorized session has a stable scoped chain ID before its first submission and starts with sequence 0 and a null predecessor. `POST /api/triage` takes intake plus optional `prevHash` and `clientIdempotencyCache`. For continuation, use the signed token's head and sequence and compare `prevHash` if supplied. Reject a bare non-null predecessor without authenticated continuation or authoritative server state. Bind tokens to the authorized reviewer/session, chain, schema, head, and sequence. Return the signed entry and refreshed token. The client updates the chain, token, and head atomically and serializes submissions. A replay found in a newer token returns the prior entry with the current continuation and leaves the client head unchanged.
- **Canonicalization and signing.** Define UTF-8 canonical JSON with sorted keys, fixed null/absence behavior, validated integers, and ordered reason codes. Hash the versioned allowlisted payload, excluding hash and signature, using SHA-256 and a ledger-specific domain prefix. Sign the digest using Ed25519. Use distinct domain prefixes for ledger signatures and continuation tokens. Keep a stable server-only private key through restarts and retain trusted verification keys by key ID through rotation. Provision a local-generated key for self-hosted use and inject a stable deployment secret on Vercel. Startup or signing failures fail closed.
- **Retry semantics.** Validate an optional caller fingerprint against a server-derived digest of canonical sanitized decision inputs, policy/roster version, scope, and expected predecessor. Use a locally keyed digest or scoped opaque references for identity-dependent inputs. Use a bounded, integrity-protected replay window in the token. Bind each idempotency key to its fingerprint and original entry. Same key and fingerprint returns the same signed entry without appending. Same key with a changed fingerprint returns a conflict. When retrying after a lost response, reuse the original request reference, continuation, and snapshot versions. Derive identical entry content and signature without a server wall clock or a fresh random value. Pin versions for that retry or return a version conflict. Never silently rebind a prior request to newer policy. A fingerprint alone supports deterministic recomputation for the same request and predecessor. It gives no historical lookup or proof of a unique latest head.
- **Verification.** `POST /api/audit/verify` accepts a bounded ordered chain and optional trusted expected head. Validate the envelope and scope, recompute each digest, verify signatures against the installation keyring, and check genesis, contiguous sequence, and predecessor links. Report the computed head and first failed check with typed codes. An expected-head mismatch also detects truncation relative to that checkpoint. A valid signed prefix without a checkpoint can be replayed. Independent extensions from the same head can both verify.
- **Storage and concurrency.** Keep the client ledger and replay token in the authorized session. Export only the allowlisted signed ledger if the user needs a checkpoint. `/tmp` is a disposable cache. Docker or Render can use SQLite on a mounted persistent volume with a transactional compare-and-swap head and a unique idempotency key per chain. Use this durable mode when an authoritative latest head, fork rejection, or deduplication beyond the token window is required. Cold-start continuity in stateless mode comes from client continuation and stable signing keys.

## Split-screen clinical reviewer workbench

| Area | Reviewer workflow |
| --- | --- |
| Left · Referral editor | Show dedicated member reference, requested DOS and codes where available, and a bounded note editor. Offer the eight labeled synthetic presets above. Selecting a preset replaces the draft after handling unsaved edits. Run triage explicitly. |
| Left · Live PHI diff | Show redaction categories and protected clinical tokens as the editor changes. Use the same firewall rules for preview and authoritative server processing. Keep any raw side of the diff in authorized editor memory and mask it by default. Display replacement placeholders and safe highlights without emitting analytics or storage events. |
| Right · Eligibility and criteria | Show DOS and eligibility badge with text status. Display the chosen rule and version, PT and bypass, units, preventive indication, and REMS as stepwise pass, fail, waived, unknown, or skipped results. Clicking evidence highlights the sanitized text or a typed field. Quarantined cases show safe reason codes and a resubmission path. |
| Right · Provider packet | Auto-draft an RFI from missing or failed criteria. Offer an appeal draft when documented evidence supports contesting a supplied denial. Include rule basis, missing items or supporting facts, and an opaque reference. Require reviewer review before export. Suppress clinical packet generation on quarantine. |
| Right · Audit ledger | Show sequence, verdict, abbreviated predecessor/current SHA-256 digests, and signature verification state. Allow verification against a trusted checkpoint. Display invalid, stale, or conflicted continuation states without exposing tokens. |
| Right · Authorization expiry | Show the supplied authorization reference and expiry, with an explicit as-of calendar date and days remaining. Mark expiry unknown when no verified authorization date exists. Treat the expiry date as inclusive and keep coverage and policy dates visually distinct. |

Use a stacked layout at smaller widths. Preserve keyboard navigation, accessible labels, focus on newly reported validation errors, and text status cues alongside color.

## Build sequence and acceptance boundaries

1. Normalize fixtures and pin the policy and roster versions. Implement pure decision tables and due-date arithmetic. Test fixture outcomes and boundary gates in Vitest.
2. Integrate the firewall, typed parser, and packet projections. Verify collision handling, negation, quarantine, and sanitized error and export outputs.
3. Implement the signed route contract, then the UI. Exercise cross-process continuation, replay, token scope, fork/checkpoint behavior, and tampered signatures. Playwright smoke should cover one clinical success, a deficiency, quarantine, and verification across consecutive submissions.
4. Wire local policy drift checks and deployment validation. Strip formatting-only differences in normalization and compare semantic changes such as overlap, date boundaries, caps, actions, or eligibility constraints. Require a versioned, reviewed baseline change for accepted drift. Prove outbound requests are unnecessary at runtime.
