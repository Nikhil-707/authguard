import { generateKeyPairSync, randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { POST as triagePost } from "../../src/app/api/triage/route";
import { POST as verifyPost } from "../../src/app/api/audit/verify/route";
import { loadFixtures } from "../../src/data/fixtures";
import { stage3Presets } from "../../src/data/presets";
import { AuditConflict, createAuditLedger } from "../../src/engine/auditLedger";
import { clinicalParser } from "../../src/engine/clinicalParser";
import { eligibilityEvaluator } from "../../src/engine/eligibilityEvaluator";
import { assessIntake } from "../../src/engine/triage";
import { phiFirewall } from "../../src/security/phiFirewall";

const fixtures = loadFixtures();

describe("synthetic triage", () => {
  it.each(stage3Presets)("$label", (preset) => {
    const result = assessIntake(preset, fixtures);
    expect(result.determination.verdict).toBe(preset.expected);
    if (preset.id === "case-1") expect(result.determination.ruleId).toBe("S02");
    if (preset.id === "case-2") expect(result.packet?.checklist.join(" ")).toContain("completed physical therapy");
    if (preset.id === "case-3") expect(result.determination.redirect).toEqual({
      verdict: "OBSOLETE_CODE_REDIRECT", suggestedCode: "G2082",
    });
    if (preset.id === "case-4") {
      expect(result.packet).toBeUndefined();
      expect(result.determination.clinicalPreview?.verdict).toBe("DOCUMENTATION_DEFICIENT");
      expect(JSON.stringify(result)).not.toContain("000-12-3456");
    }
    if (preset.id === "case-6") expect(result.determination.criteria).toContainEqual(
      expect.objectContaining({ code: "PT_MINIMUM", status: "waived" }));
    if (preset.id === "case-7") expect(result.determination.criteria).toContainEqual(
      expect.objectContaining({ code: "UNIT_CAP", status: "fail" }));
  });

  it("retains all original referrals and their rule outcomes", () => {
    expect(fixtures.referrals).toHaveLength(8);
    const verdicts = fixtures.referrals.map(({ note }) =>
      assessIntake({ note, memberId: /^Member (AG-\d+)/.exec(note)?.[1] }, fixtures).determination.verdict);
    expect(verdicts).toEqual([
      "CRITERIA_SATISFIED", "DOCUMENTATION_DEFICIENT", "CRITERIA_SATISFIED", "DOCUMENTATION_DEFICIENT",
      "INELIGIBLE_MEMBER", "OBSOLETE_CODE_REDIRECT", "FAST_TRACK_APPROVED", "SECURITY_QUARANTINED",
    ]);
  });

  it("applies inclusive coverage and current TOUCH verification", () => {
    const singleDay = fixtures.members.find(({ id }) => id === "AG-013");
    expect(eligibilityEvaluator("2026-12-10", undefined, singleDay).eligibility).toBe("not_yet_effective");
    expect(eligibilityEvaluator("2026-12-11", undefined, singleDay).eligibility).toBe("covered");
    expect(eligibilityEvaluator("2026-12-12", undefined, singleDay).eligibility).toBe("terminated");
    const note = "DOS: 2026-12-11 | HCPCS J2323 x300 | ICD-10 G35";
    expect(["AG-010", "AG-011", "AG-012"].map((memberId) =>
      assessIntake({ note, memberId }, fixtures).determination.verdict)).toEqual([
      "CRITERIA_SATISFIED", "DOCUMENTATION_DEFICIENT", "DOCUMENTATION_DEFICIENT",
    ]);
  });

  it("tokenizes exact spans and preserves clinical codes, score, NPI, and DOS", () => {
    const note = "🩺\nDOB: 1980-03-14 | MRN: X-12145 | SSN: 000-00-1234 | Phone: 202-555-0199\n"
      + "DOS: 2026-12-11 | CPT 99214-OBS x1 | ICD-10 M17.11, F33.2 | NPI: 1790751048 | PHQ-9: 21";
    const result = phiFirewall(note);
    expect(result.restore()).toBe(note);
    expect(result.manifest.redactions).toHaveLength(4);
    for (const { originalRange, sanitizedRange, replacement } of result.manifest.redactions) {
      expect(note.slice(...originalRange)).not.toBe(replacement);
      expect(result.text.slice(...sanitizedRange)).toBe(replacement);
    }
    expect(clinicalParser(result.text)).toMatchObject({
      serviceDate: "2026-12-11", procedure: "99214-OBS", diagnoses: ["M17.11", "F33.2"], npi: "1790751048", phq9: 21,
    });
  });

  it("keeps a planned PT course and a denied deficit from clearing a gate", () => {
    expect(clinicalParser("Six weeks of PT were ordered. Patient denies any progressive foot drop. Strength is 4/5."))
      .toMatchObject({ completedPtWeeks: undefined, progressiveDeficit: false });
  });
});

it("authenticates the API and verifies the chain from two separate submissions", async () => {
  const { privateKey } = generateKeyPairSync("ed25519");
  const credential = "test-only-credential".repeat(3);
  vi.stubEnv("AUTHGUARD_REVIEWER_TOKEN", credential);
  vi.stubEnv("AUTHGUARD_AUDIT_PRIVATE_KEY", privateKey.export({ type: "pkcs8", format: "pem" }).toString());
  const chainId = randomUUID();
  const request = (value: unknown, authorized = true) => new Request("http://localhost/api/test", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: authorized ? "Bearer " + credential : "" },
    body: JSON.stringify(value),
  });
  try {
    expect((await triagePost(request({}, false))).status).toBe(401);
    const firstResponse = await triagePost(request({
      chainId, requestRef: randomUUID(), note: stage3Presets[0].note, memberId: stage3Presets[0].memberId,
    }));
    expect(firstResponse.status).toBe(200);
    const first = await firstResponse.json();
    const secondResponse = await triagePost(request({
      chainId, requestRef: randomUUID(), note: stage3Presets[3].note, memberId: stage3Presets[3].memberId,
      prevHash: first.auditEntry.hash, clientIdempotencyCache: first.clientIdempotencyCache,
    }));
    expect(secondResponse.status).toBe(200);
    const second = await secondResponse.json();
    expect(second.determination.verdict).toBe("SECURITY_QUARANTINED");
    expect(JSON.stringify(second)).not.toMatch(/000-12-3456|Synthetic Example|AUTH-000/);
    const verified = await verifyPost(request({
      chainId, entries: [first.auditEntry, second.auditEntry], expectedHead: second.auditEntry.hash,
    }));
    expect(await verified.json()).toMatchObject({ valid: true, head: second.auditEntry.hash });
  } finally {
    vi.unstubAllEnvs();
  }
});

it("continues and replays a signed chain in fresh ledger instances", () => {
  const { privateKey } = generateKeyPairSync("ed25519");
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const chainId = randomUUID();
  const scope = "a".repeat(64);
  const determination = assessIntake(stage3Presets[0], fixtures).determination;
  const firstArgs = { chainId, scope, requestRef: randomUUID(), fingerprint: "b".repeat(64), determination };
  const first = createAuditLedger(pem).append(firstArgs);
  const next = createAuditLedger(pem).append({
    ...firstArgs, requestRef: randomUUID(), prevHash: first.auditEntry.hash, token: first.clientIdempotencyCache,
  });
  const restarted = createAuditLedger(pem);
  const chain = [first.auditEntry, next.auditEntry];
  expect(restarted.verifyLedgerIntegrity(chain, chainId, next.auditEntry.hash).valid).toBe(true);
  expect(restarted.verifyLedgerIntegrity([first.auditEntry], chainId, next.auditEntry.hash).valid).toBe(false);
  expect(restarted.verifyLedgerIntegrity([first.auditEntry, { ...next.auditEntry, verdict: "INELIGIBLE_MEMBER" }], chainId).valid).toBe(false);
  expect(restarted.append({ ...firstArgs, token: next.clientIdempotencyCache }).auditEntry).toEqual(first.auditEntry);
  expect(() => restarted.append({ ...firstArgs, fingerprint: "c".repeat(64), token: next.clientIdempotencyCache })).toThrow(AuditConflict);
  expect(() => restarted.append({ ...firstArgs, scope: "f".repeat(64), token: next.clientIdempotencyCache })).toThrow(AuditConflict);
});
