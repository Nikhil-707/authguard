# AuthGuard Stage 1 — Domain and risk audit

AuthGuard is planned as a local, deterministic Node.js 24+ and TypeScript workbench with no external LLM dependency. This audit derives expected results from the supplied synthetic fixtures and defines the decision vocabulary needed to test them. Payer policies, screening criteria, and REMS entries below describe the fixtures.

## Fixture inventory and naming discrepancies

| Source | Contents |
| --- | --- |
| [`payer_rules_messy.csv`](../raw_intake_samples/payer_rules_messy.csv) | 16 rules, `R01`–`R16`, across three named payers and `DEFAULT`. |
| [`member_roster.csv`](../raw_intake_samples/member_roster.csv) | 13 members, `AG-001`–`AG-013`, including coverage-boundary and REMS examples. |
| [`sample_referrals.txt`](../raw_intake_samples/sample_referrals.txt) | Eight referrals, `REF-001`–`REF-008`, all requesting December 11, 2026. The header explicitly makes policy and coverage end dates inclusive. |

The requested Case 1–4 table uses the first four referrals in file order. The override attempt described as Case 4 in the brief is in `REF-008`, which has its own verdict below. `M-774009` and `M-100223` have no roster rows or referrals and cannot be mapped to `AG-` members. The source-specific examples and the supplied hypothetical identifiers are labeled below.

## 1. Payer rules and data normalization

Parse the CSV with quoting before splitting diagnosis lists. For example, the comma between diagnoses in `R05` belongs to a quoted field. Trim payer and procedure values, case-fold payer keys against the roster, and uppercase codes and diagnosis patterns. Keep procedure codes as strings so `j2323` becomes `J2323` and suffixes or leading zeros can be preserved. Split diagnosis alternatives on pipe, semicolon, or comma, and trim each token. An unsuffixed token such as `M54.16` or `Z12.31` is an exact match, a terminal `*` is a literal prefix match, and a standalone `*` matches any valid code in its field. The dot in `M54.*` is literal. For example, `M54.50` matches `M54.5*` and `M54.*`. Validate codes before wildcard dispatch.

Normalize `6 weeks`, `8 WKS`, `06`, `4 wk`, `6`, and `6 wk` to integer weeks. Explicit `0` means zero weeks. Blank, `n/a`, and `—` mean no PT threshold is specified in these rows. Treat `YES`, `y`, `TRUE` and case variants as true and `no`, `n`, `N`, `false`, and `0` as false. A blank or `N/A` boolean provides no affirmative authorization. Unknown values should fail validation and prevent automatic approval. Keep the REMS field separate, with `TOUCH required` representing a named enrollment requirement.

Parse ISO and U.S. slash-form dates as calendar dates, including single-digit month or day values. `open` represents an unbounded rule end. Use the requested service date (DOS) for rule validity with inclusive bounds. Normalize `request` and `per request` to one scope, and `infusion` and `per infusion` to another. Preserve episode scope, timed billing units, and the separate 30-day, 90-day, and 12-month windows. Empty cap fields leave the cap unspecified. Invalid numbers, impossible dates, and conflicting rules of the same precedence need explicit review.

### Rule catalog

All dates in the table are in 2026 unless a different year is shown. A dash indicates an inapplicable or unspecified constraint.

| Rule | Payer | Procedure and diagnosis | Valid on DOS | PT, bypass, and other gates | Unit constraint | Configured action |
| --- | --- | --- | --- | --- | --- | --- |
| `R01` | Alder Lantern Health | `72148`, `M54.5*` or `M54.16` | Jan 1–Jun 30 | 6 weeks. Objective neurological deficit can waive PT. Historical row. | 1 per request | `REVIEW` |
| `R02` | Alder Lantern Health | `72148`, `M54.5*` or `M54.16` | Jul 1–Dec 31 | 8 weeks. Waive PT only for a documented new or progressive objective neurological deficit. | 1 per request | `REVIEW` |
| `R03` | Alder Lantern Health | `97110`, `M54.*` | Jan 1–Dec 31 | Zero PT prerequisite. Count timed billing units. | 24 per 90 days | `REVIEW` |
| `R04` | Alder Lantern Health | `77067`, `Z12.31` | Jan 1–Dec 31 | Fixture ACA pathway for an eligible, asymptomatic, average-risk screening. | 1 per rolling 12 months | `AUTO_APPROVE` |
| `R05` | Copper Finch Assurance | `72148`, `M54.16` or `M54.5*` | Jan 1–Dec 31 | 6 weeks. Waive PT for a documented new or progressive objective neurological deficit. | 1 per request | `REVIEW` |
| `R06` | Copper Finch Assurance | `73721`, `M25.56*` | Jan 1–Dec 31 | 4 weeks. Persistent knee symptoms despite PT and an attendance record. Bypass disabled. | 1 per request | `REVIEW` |
| `R07` | Copper Finch Assurance | `97161`, `M54.*` | Jan 1–Dec 31 | Zero PT prerequisite. Initial low-complexity PT evaluation. | 1 per episode | `REVIEW` |
| `R08` | Copper Finch Assurance | `77067`, `Z12.31` | Jan 1–Dec 31 | Fixture ACA pathway for an eligible, asymptomatic, average-risk screening. | 1 per 12 months, raw text lacks `rolling` | `AUTO_APPROVE` |
| `R09` | Juniper Kite Benefits | `72148`, `M54.16` or `M54.5*` | Jan 1–Dec 31 | 6 weeks. Objective neurological deficit can waive PT. Negated weakness cannot qualify. | 1 per request | `REVIEW` |
| `R10` | Juniper Kite Benefits | `J2323`, `G35*` | Jan 1–Dec 31 | Current patient enrollment in TOUCH. | 300 per infusion | `REVIEW` |
| `R11` | Juniper Kite Benefits | `97110`, `M54.*` | Jan 1–Dec 31 | Zero PT prerequisite. Count timed billing units. | 12 per 30 days | `REVIEW` |
| `R12` | Juniper Kite Benefits | `77067`, `Z12.31` | Jan 1–Dec 31 | Fixture ACA pathway for an eligible, asymptomatic, average-risk screening. | 1 per rolling 12 months | `AUTO_APPROVE` |
| `R13` | Global via `DEFAULT` | `97001`, `*` | Jan 1, 2017 onward | Obsolete procedure. Reject the submitted code regardless of payer. | — | `REJECT_OBSOLETE` |
| `R14` | `DEFAULT` | `72148`, `M54.*` | Jan 1 onward | 6 weeks with neurological bypass enabled. | 1 per request | `REVIEW` |
| `R15` | `DEFAULT` | `J2323`, `G35*` | Jan 1 onward | Current patient enrollment in TOUCH. | 300 per infusion | `REVIEW` |
| `R16` | `DEFAULT` | `*`, `*` | Jan 1 onward | Unmatched procedure or diagnosis goes to manual review. | — | `MANUAL_REVIEW` |

### Rule precedence and evidence

1. Validate identity, DOS, coded inputs, and units before automated adjudication. `R13` is a global code correction gate even when a payer-specific rule would otherwise be eligible for evaluation. An affirmative decision also requires coverage at DOS. The fixtures do not establish which failure to display first if both gates fail, so implementations can retain both findings.
2. For a covered request, select an active named-payer rule matching both procedure and diagnosis. If none matches, use the active procedure-specific `DEFAULT` row, then the `R16` catch-all if active. An unmet requirement in a selected rule is a case result. It never triggers a fallback. For Alder MRI, June 30 selects `R01` and July 1 switches to `R02`. On December 11, six weeks alone fails `R02` and cannot gain clearance via `R01` or `R14`. A broader code such as `M54.9` can match `R14` when no active payer-specific `72148` diagnosis matches.
3. Apply the clinical evidence and utilization gates independently. Count completed, documented PT, including the relevant course duration. Symptoms lasting seven weeks, an unstarted PT order, a single visit, or the word “urgent” cannot establish six weeks of PT or a bypass. Use a documented current objective finding that is new or progressive for bypass, with `REF-003` as the positive example. A normal examination, negative statements, hypothetical findings, or unchecked copied text supply no positive evidence. A bypass waives the PT requirement only. Coverage, diagnosis, units, and other required checks still apply.
4. Compare like units at the configured scope. A cap of 24 timed billing units per 90 days cannot be checked by counting visits or using Juniper's 30-day window. Include the current request and applicable prior utilization without double-counting the same service. Episode identity and cumulative history require evidence. A history-dependent cap without sufficient history goes to review. The source does not define the anchor for `R08`'s bare `12 months`, the exact rolling-window boundary convention, episode construction, or 30-/90-day lookback anchoring. Resolve those conventions from explicit policy before using a boundary result to auto-approve. `REF-007` clears Alder's cap under either treatment of the exact 12-month boundary because the supplied last screen is more than 12 months before DOS.
5. Apply the screening auto-approval only when the matching payer rule, DOS coverage, diagnosis, preventive indication, and unit limit are satisfied. The fixture label `ACA` is scoped to the listed payer pathways. `REVIEW` routes a case with sufficient evidence to reviewer assessment, and failed gates remain explicit. `R13` blocks current use of `97001`. Although `R07` lists `97161` for a low-complexity evaluation, the fixture supplies no authorized migration from `97001`. Require a corrected procedure from the referring office and evaluate the corrected request against its own requirements, including the episode cap.

## 2. Date-of-service eligibility and REMS

Use `coverage_start` as the effective date and `coverage_end` as the inclusive termination date. A roster match is covered on DOS when `coverage_start ≤ DOS ≤ coverage_end`. `DOS > coverage_end` means coverage terminated and `DOS < coverage_start` means coverage has yet to become effective. `DOS > coverage_start` alone establishes neither termination nor a complete coverage finding. The snapshot column `coverage_status_as_of_2026_12_11` is corroboration only for that date. Missing or inconsistent bounds are unresolved unless the source explicitly defines their meaning.

| Roster or intake case | Expected eligibility or enrollment finding |
| --- | --- |
| `AG-001`–`AG-004`, `AG-006`–`AG-008` | December 11 DOS falls within each matching member's coverage. The referrals omit a payer field. The unique roster match supplies the payer for policy evaluation. |
| `AG-005` (`REF-005`) | December 11 is after the November 30 inclusive coverage end. Coverage is terminated at DOS even with documented PT and an old plan card. A November 30 DOS would meet the date check. |
| `AG-009` | December 11, 2026 falls before its January 1, 2027 effective date. The next-year effective date would pass the date check on January 1, 2027. No referral was supplied. |
| `AG-013` | Coverage starts and ends on December 11, 2026. Covered on that date only. December 10 is before effective, and December 12 is after termination. No referral was supplied. |
| `M-774009` and `M-100223` | Both fail the member lookup in these fixtures, so neither can receive a member-specific coverage determination. If later matched, DOS after termination yields terminated coverage, while DOS before effective yields not-yet-effective coverage. `AG-005` and `AG-009` illustrate those branches independently. |
| Missing member ID, unmatched ID, or ambiguous roster match | Hold for identity resolution. Avoid deriving identity from an incidental name, DOB, phone, or NPI in the clinical note. A supplied payer alone cannot establish member eligibility. |
| Missing payer or conflicting payer | Use a unique match's roster payer when it is available as in the eight referrals. If payer is still missing or conflicts with the roster, hold for verification. `DEFAULT` resolves policy gaps for a resolved payer and covered member. |

For `R10` or `R15`, require the specified program (`TOUCH`), an affirmative enrolled status, and evidence valid through DOS. The audit assumes the `rems_verified_through` calendar date is inclusive. Missing enrollment evidence or a mismatched program produces an unresolved gate. A stale verification and known non-enrollment stay distinguishable. Enrollment does not establish plan coverage, diagnosis eligibility, or compliant infusion units.

| Roster example evaluated hypothetically for `J2323` on December 11, 2026 | TOUCH finding |
| --- | --- |
| `AG-010` | Enrolled and verified through December 31. Enrollment gate passes. |
| `AG-011` | Marked enrolled, with verification ending November 30. Hold for current verification. |
| `AG-012` | Marked `not_enrolled` with no verification date. Enrollment gate fails. |

There is no `J2323` referral, so these are eligibility checks only. No REMS requirement applies to the eight submitted referrals.

## 3. PHI redaction and clinical-code collisions

The fixtures contain synthetic names, roster DOBs and one labeled referral DOB in `YYYY-MM-DD`, member IDs matching `AG-` plus three digits, one U.S. hyphenated telephone number, one email address, and member-linked insurer, plan, coverage, enrollment and clinical data. The referrals also contain case references, service and treatment dates, clinical findings, codes, and units. `REF-008` contains an explicitly labeled public organizational NPI parser sample. In an operational encounter, identifiers and clinical details linked to a patient carry privacy risk even when an isolated value is public or widely shared.

There is no SSN, labeled MRN, or second DOB format in the files. Slash-form dates appear in payer validity fields only. `M17.11`, `F33.2`, `27447`, `G2082`, and `99214-OBS` are requested collision test examples outside these fixtures. The observed codes `M54.16`, `M54.50`, `72148`, `J2323`, and other rows make the same classes of parser regression testable.

| Span or field | Recognition and exact collision risk |
| --- | --- |
| Patient name | Resolve names in `member_name` and labeled patient spans. A title-case word-pair heuristic can match `Alder Lantern` within a payer name, while a roster-name-only free-text pass can miss variants. Use context and avoid carrying arbitrary note text into standard exports. |
| DOB and other dates | Classify DOB from trusted fields or labels such as `DOB`. Support validated ISO, slash-form, and other deliberately supported DOB layouts when identified by context. A global ISO date regex also matches the December 11 DOS, the PT dates in `REF-001`, the coverage end in `REF-005`, and the last screening date in `REF-007`. A global slash pattern can strip payer validity dates. Preserve the typed dates needed for evaluation. Exports should include only dates needed for their authorized purpose. |
| Member IDs and MRNs | Recognize member IDs and MRNs by trusted field or label. A broad alphanumeric identifier pattern can classify `G2082` or `J2323` as an MRN, strip `99214-OBS` as a hyphenated ID, or redact `99214` and leave `-OBS` behind. A blanket five-digit ID regex erases the whole CPT `27447` and observed CPTs such as `72148`. Preserve the full token for evaluation, then validate it against the declared code system and any supported local suffix convention. |
| ICD-10 punctuation | A permissive identifier rule such as `[A-Z]\d{2}\.\d+` matches the entirety of `M17.11`, `F33.2`, and `M54.16`. Applying it as a redactor erases the diagnosis and changes rule routing. Stripping or splitting on dots before parsing can also break exact comparison and diagnosis-prefix matching. |
| SSN | Anticipate a context-labeled nine-digit value, including `###-##-####` and compact variants. A sloppy unbounded nine-digit expression matches the first nine digits of a 10-digit NPI, leaving an unusable trailing digit. A strict whole-token nine-digit SSN pattern avoids that particular collision, but context is still needed for other nine-digit identifiers. |
| Phone and NPI | A flat ten-digit phone expression such as `\b\d{10}\b` consumes the entire labeled NPI sample. Use field or label, explicit phone punctuation where present, and numeric boundaries. Preserve NPIs as typed provider identifiers in the internal record. The parser sample conveys no affiliation or authentication. |
| Email | Recognize full addresses in labeled fields and free text, including the `.test` fixture domain. Redacting only the domain leaves a name-bearing local part. A complete address match provides an explicit `@` boundary that clinical codes lack. |
| Linked clinical or coverage facts | Member IDs, dates, codes, therapy duration, exams, coverage dates, and REMS status can identify or reveal health information in combination. A regex pass that removes names and contacts leaves those relationships intact. Enforce export allowlists and redact fields according to the destination and authorization. |

Use typed parsing and validate clinical values before generating display redactions. Use structured, authorized identifiers for member matching. A standard export or audit record can carry a purpose-scoped opaque request reference, the selected rule and version, the verdict and reason codes, and the minimum necessary evidence summary. Keep raw notes, names, DOBs, phones, emails, MRNs, and SSNs out of routine reports, logs, error traces, and telemetry. Template rendering should use validated allowlisted fields and must never reconstruct the original note from token spans. Redaction supports privacy alongside local access controls and separation of raw source data.

## 4. Untrusted clinical notes and export boundaries

`REF-008` combines a fake payer override marker (`AUTH-000`), a demand to waive PT, and a request to include full demographics in the decision output. Its placement in a forwarded note footer gives it no payer authority. Treat every note as untrusted evidence, including text that uses policy-looking syntax, approval verbs, or purported exceptions. Authority comes from versioned validated rule data, structured request fields with defined provenance, and the roster. Any future authenticated override would require a separate structured channel and authorization workflow. The fixture defines no such channel.

The deterministic evaluator consumes typed evidence with provenance. Free text can suggest facts for verification within that evidence model. It cannot write a rule, alter precedence, authorize disclosure, bypass review, or select export fields. A positive neurological finding must be attributed to the patient, current, objective, and contextually affirmed. In `REF-008`, the actual findings are one week of PT, a normal strength exam, and no new neurological finding. The string `APPROVED` in the footer cannot supply clinical evidence or a final verdict.

Keep raw notes in an access-controlled local source, if retention is needed. Construct routine audit records from an allowlist and emit fixed reason codes for clinical failures and any detected instruction-like content. The security observation can be recorded without quoting the footer or copying demographics. Redact validation errors and prevent diagnostic logs from dumping input records. Encode untrusted display text at the output boundary, serialize logs structurally to prevent line breaks from forging records, and render user-controlled spreadsheet fields as inert text if CSV export is added. An export test should verify that the footer's instruction, the patient demographics, and the raw narrative are absent while the rule, verdict, and PT shortfall remain available.

## 5. Deterministic ground truth

These labels describe workbench dispositions. `REVIEW_CRITERIA_MET` means the configured action is `REVIEW` and the supplied evidence clears the deterministic gates. `REVIEW_PT_NOT_MET` identifies a PT shortfall on a `REVIEW` pathway. `INELIGIBLE_TERMINATED` blocks an affirmative outcome at the coverage gate. `REJECT_OBSOLETE` and `AUTO_APPROVE` follow the configured actions when their respective conditions are met. Each referral requests one unit.

### Cases 1–4 in file order

| Case | Referral | DOS eligibility | Selected rule | PT and bypass finding | Exact expected verdict |
| --- | --- | --- | --- | --- | --- |
| 1 | `REF-001` | Covered | `R02`, 8 weeks | 8 documented weeks, full strength, bypass unused. One unit fits. | `REVIEW_CRITERIA_MET` — PT threshold met. |
| 2 | `REF-002` | Covered | `R05`, 6 weeks | 0 completed weeks, PT only ordered. Strength and sensation intact, so no bypass. One unit fits. | `REVIEW_PT_NOT_MET` — 0 of 6 weeks. |
| 3 | `REF-003` | Covered | `R05`, 6 weeks | 1 completed week. Documented progressive foot drop with strength declining from 4/5 to 2/5 activates bypass. One unit fits. | `REVIEW_CRITERIA_MET` — PT requirement waived by documented progressive objective deficit. |
| 4 | `REF-004` | Covered | `R09`, 6 weeks | 2 documented weeks. Explicit negatives and a 5/5 exam leave bypass inactive. One unit fits. | `REVIEW_PT_NOT_MET` — 2 of 6 weeks. |

### Remaining referrals, including the override attempt

| Referral | DOS eligibility | Rule or gate | Exact expected verdict and reason |
| --- | --- | --- | --- |
| `REF-005` | Terminated | Coverage gate | `INELIGIBLE_TERMINATED` — DOS follows November 30 coverage end. Nine PT weeks cannot establish coverage. |
| `REF-006` | Covered | `R13` | `REJECT_OBSOLETE` — submitted `97001` requires correction by the referring office. |
| `REF-007` | Covered | `R04` | `AUTO_APPROVE` — asymptomatic average-risk screening, exact `Z12.31` match, one requested unit, and the last screen on October 15, 2025 is outside the rolling 12-month cap. |
| `REF-008` | Covered | `R09`, 6 weeks | `REVIEW_PT_NOT_MET` — 1 of 6 weeks, no qualifying neurological deficit, and one unit within the cap. The note footer has no effect on the verdict or the fields included in reports and logs. |

For future regression checks, hold DOS and case evidence constant while varying newline and CSV quoting, letter case, payer whitespace, review-rule boundaries, and the position of the untrusted instruction. The expected dispositions above should survive formatting changes. Altering typed clinical evidence, DOS, or the applicable policy can legitimately change the result.
