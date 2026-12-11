# AuthGuard Stage 5 security and bug review

Baseline commit: `e5ab81e`. All inputs in this review are synthetic. Each clinical reproduction below replaces the body of the named preset while retaining its original service date, codes, requested units, and member reference. Full sentences and runnable reproductions are in [stage5Review.test.ts](../tests/integration/stage5Review.test.ts). The focused Vitest run on the baseline recorded **19 failed, 2 passed** before any implementation edits.

## Clinical parsing and policy outcomes

| Finding | Failing baseline reproduction | Root cause |
| --- | --- | --- |
| Negated persistent symptoms pass the knee gate | Case 1 with the otherwise sufficient note and “No persistent symptoms despite PT.” returned `CRITERIA_SATISFIED`. | The parser looks for the symptom phrase anywhere and discards its assertion context. |
| Unrelated radiology fragments satisfy the joint disease gate | Case 1 with its joint finding replaced by “No end-stage osteoarthritis. Prior films showed bone-on-bone changes.” returned `CRITERIA_SATISFIED`. | Two independent keyword checks combine a negated diagnosis and a separate historical finding. |
| Refused therapy is counted as completed | Case 2 with “Six weeks of PT were declined.” returned `CRITERIA_SATISFIED`. | The duration recognizes a bare PT phrase and the trailing qualifier list omits refusal. |
| Family history and unrelated exams waive the PT minimum | Case 6 returned `CRITERIA_SATISFIED` for “The patient's mother has progressive right foot drop and dorsiflexion is 2/5. Patient has no PT completed.” and for “Examination did not reveal progressive right foot drop. An old note lists dorsiflexion 2/5.” | The negative prefix requires a restricted word list, and the nearby strength search can borrow a result from a different sentence. There is no attribution check for relatives. |
| Canceled or negated screening can fast-track | Case 5 with “Routine bilateral screening was canceled. Patient is not asymptomatic, average-risk.” followed by the original screening history returned `FAST_TRACK_APPROVED`. | Two independent keyword matches ignore the canceled screening and negated risk statement. |
| Conflicting screening dates can fast-track | Case 5 with last mammograms dated both `2025-10-15` and `2026-06-01` returned `FAST_TRACK_APPROVED` for the December 11, 2026 service date. | The parser takes the first match and feeds its older date to the rolling utilization cap. |
| Punctuation lets malformed tokens reach policy; repeated diagnoses reach the UI | The parser yielded `72148` from `CPT 72148-ABCDEFGH9 x1`, `M54.1600` from `ICD-10 M54.16000`, and one requested unit from `CPT 72148 x1.5`. `ICD-10 M54.16, M54.16` returned the same code twice. | The capture expressions match prefixes before validation and treat punctuation as a token boundary. The parser never normalizes duplicates before the UI uses the diagnosis as a React key. |

The existing parser already held “Completed 5.5 weeks of PT.” and a note with “PT attendance record was not attached.” Both passed the expected deficiency checks on the baseline.

## PHI preview and CSV

| Finding | Failing baseline reproduction | Root cause |
| --- | --- | --- |
| Labeled synthetic identifiers remain visible in the sanitized note | The firewall leaves values visible for `Patient:Synthetic Example`, `DOB: 1980/01/02`, `SSN: 000 13 0042`, and `Member ID: 00123456`. It redacts only `TEST` in `MRN: TEST–12345`, leaving the numeric suffix. Each case uses adjacent procedure, diagnosis, and NPI tokens to check collisions. | The name requires whitespace after the colon, DOB excludes year-first slash dates, labeled SSNs exclude grouped spaces, member IDs require an alphabetic prefix and a hyphen, and MRNs only recognize ASCII hyphens. |
| A valid multiline policy field makes the snapshot unavailable | In a temporary fixture copy, change R05's quoted diagnosis field from `"M54.16, M54.5*"` to `"M54.16,\r\n M54.5*"`. The loader throws `Invalid fixture CSV`. | The reader splits into physical lines before interpreting quotes. |

## Audit protocol

| Finding | Failing baseline reproduction | Root cause |
| --- | --- | --- |
| Verification ignores the current reviewer scope | Sign a synthetic receipt using an installation key and a reviewer credential. Change the credential while retaining the key. The authenticated verification request still reports `valid: true` for the old reviewer's receipt. | The verify route discards the boundary-provided scope. The receipt authenticates its chain ID and contents but carries no signed scope binding. |
| A session can grow beyond the verification endpoint's limit | Append 500 signed entries using the stateless continuation, reconstruct the ledger, and append one more. Append succeeds even though the verify endpoint's schema accepts a maximum of 500 entries. | The entry limit only exists in the verifier route. The signer has no corresponding bound. A retry of entry 500 is valid and must remain available. |

## Live browser state

| Finding | Failing browser reproduction | Root cause |
| --- | --- | --- |
| The policy matrix displays old rules under a new date | Load December 11, 2026 with R02 active. Hold the request for June 30, 2026 in Playwright and change the date field. The December table stays visible while the date field reads June 30. The expected loading state never appears. | The component stores one untagged snapshot and calculates loading from whether it has ever loaded a response. Aborting an earlier fetch does not remove its previously displayed rows. |
| A stale verification marks a newer audit head as verified | Sign one receipt and start verification from the ledger. Delay the verification response while submitting a second decision from the cockpit. Return to the ledger and release the first verification response. The two-receipt ledger incorrectly shows “Chain verified.” | The response handler updates an unscoped message after awaiting the verification of the previous head. Appending clears the message only at that moment. |
| The browser console logs a missing icon on page load | Chrome reports `GET /favicon.ico 404` while reviewing the eight presets and four tabs. The gallery test fails its zero-console-errors assertion. | The App Router page declares no icon metadata or file, so Chrome requests the missing default favicon. |

## Compatibility and verification boundaries

- Receipt schema 2 signs a chain-specific reviewer scope binding. The authenticated verifier requires that binding on every receipt. The internal ledger can still validate schema 1 hashes and signatures without a reviewer scope. Open a new browser tab to start a schema 2 session if an existing session holds a schema 1 continuation. Existing browser tabs and SQLite receipt mirrors are local.
- The signer returns `AUDIT_CHAIN_LIMIT` for a new entry after 500 receipts. The existing chain remains verifiable, and the latest receipt can still be replayed within the signed replay window.
- A signed continuation remains usable after a cold start with the same installation key and reviewer scope. As designed, it supplies evidence of a prefix. A trusted expected head detects truncation relative to that checkpoint. An authoritative head across clients needs transactional storage.
- The reviewed fixture checks still pass for inclusive coverage, named-rule matching and REMS freshness. The 390 px browser smoke covers keyboard navigation and radar layout. The Stage 5 gallery ran with a Honolulu browser timezone and checked the inclusive radar boundary on December 16 and 17.
