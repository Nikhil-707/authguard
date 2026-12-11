import { generateKeyPairSync, randomUUID } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { POST as verifyAudit } from "../../src/app/api/audit/verify/route";
import { POST as triage } from "../../src/app/api/triage/route";
import { loadFixtures } from "../../src/data/fixtures";
import { stage3Presets } from "../../src/data/presets";
import { createAuditLedger } from "../../src/engine/auditLedger";
import { assessIntake } from "../../src/engine/triage";
import { clinicalParser } from "../../src/engine/clinicalParser";
import { phiFirewall } from "../../src/security/phiFirewall";

const fixtures = loadFixtures();

it.each([
  [0, "End-stage osteoarthritis with bone-on-bone joint loss on standing films. Four documented weeks of completed PT. No persistent symptoms despite PT. PT attendance record attached.", "PERSISTENT_SYMPTOMS_REQUIRED"],
  [0, "End-stage osteoarthritis with bone-on-bone joint loss on standing films. Four documented weeks of completed PT. Persistent symptoms despite PT. PT attendance record was not attached.", "PT_ATTENDANCE_REQUIRED"],
  [0, "Four documented weeks of completed PT. Persistent symptoms despite PT. PT attendance record attached. No end-stage osteoarthritis. Prior films showed bone-on-bone changes.", "JOINT_DISEASE_EVIDENCE_REQUIRED"],
  [1, "Completed 5.5 weeks of PT.", "PT_MINIMUM"],
  [1, "Six weeks of PT were declined.", "PT_MINIMUM"],
  [5, "The patient's mother has progressive right foot drop and dorsiflexion is 2/5. Patient has no PT completed.", "PT_MINIMUM"],
  [5, "Examination did not reveal progressive right foot drop. An old note lists dorsiflexion 2/5.", "PT_MINIMUM"],
  [4, "Routine bilateral screening was canceled. Patient is not asymptomatic, average-risk. Last screening mammogram was 2025-10-15.", "PREVENTIVE_INDICATION"],
  [4, "Routine bilateral screening for an asymptomatic, average-risk member. Last screening mammogram was 2025-10-15. Last screening mammogram was 2026-06-01.", "UTILIZATION_HISTORY_REQUIRED"],
] as const)("holds preset %i for %s", (index, clinicalText, code) => {
  const { note, memberId } = stage3Presets[index];
  const result = assessIntake({ note: note.split("\n")[0] + "\n" + clinicalText, memberId }, fixtures);
  expect(result.determination.verdict).toBe("DOCUMENTATION_DEFICIENT");
  expect(result.determination.criteria).toContainEqual(expect.objectContaining({
    code, status: expect.stringMatching(/^(unknown|fail)$/),
  }));
});

it.each([
  ["CPT 72148-ABCDEFGH9 x1 | ICD-10 M54.16", undefined, ["M54.16"], undefined],
  ["CPT 72148 x1 | ICD-10 M54.16000", "72148", [], 1],
  ["CPT 72148 x1.5 | ICD-10 M54.16", "72148", ["M54.16"], undefined],
  ["CPT 72148 x1 | ICD-10 M54.16, M54.16", "72148", ["M54.16"], 1],
] as const)("keeps whole validated tokens in %s", (note, procedure, diagnoses, units) => {
  expect(clinicalParser(note)).toMatchObject({ procedure, diagnoses, units });
});

it.each([
  ["Patient:Synthetic Example", "Synthetic Example"],
  ["DOB: 1980/01/02", "1980/01/02"],
  ["SSN: 000 13 0042", "000 13 0042"],
  ["MRN: TEST–12345", "TEST–12345"],
  ["Member ID: 00123456", "00123456"],
] as const)("redacts labeled synthetic identifiers in %s", (line, value) => {
  const clinical = "| CPT 99214-OBS | ICD-10 M17.11 | NPI: 1790751048";
  const note = line + " " + clinical;
  const redacted = phiFirewall(note);
  expect(redacted.text).not.toContain(value);
  expect(note.slice(...redacted.manifest.redactions[0].originalRange)).toBe(value);
  expect(redacted.text).toContain(clinical);
  expect(redacted.restore()).toBe(note);
});

it("reads a quoted multiline fixture field", () => {
  const root = mkdtempSync(join(tmpdir(), "authguard-csv-"));
  const files = ["payer_rules_messy.csv", "member_roster.csv", "sample_referrals.txt"];
  try {
    for (const file of files) copyFileSync(join("raw_intake_samples", file), join(root, file));
    const policy = join(root, files[0]);
    const text = readFileSync(policy, "utf8");
    expect(text).toContain("M54.16, M54.5*");
    writeFileSync(policy, text.replace("M54.16, M54.5*", "M54.16,\r\n M54.5*"));
    expect(loadFixtures(root).rules.find(({ id }) => id === "R05")?.diagnoses).toEqual(["M54.16", "M54.5*"]);


  } finally {
    for (const file of files) rmSync(join(root, file), { force: true });
    rmdirSync(root);
  }
});

it("verifies receipts only within the authenticated reviewer scope after a credential change", async () => {
  const pem = generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const original = "synthetic-original-reviewer-credential";
  const replacement = "synthetic-replacement-reviewer-credential";
  const request = (token: string, body: unknown) => new Request("http://localhost", {
    method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  try {
    vi.stubEnv("AUTHGUARD_AUDIT_PRIVATE_KEY", pem);
    vi.stubEnv("AUTHGUARD_AUDIT_DB", "");
    vi.stubEnv("AUTHGUARD_REVIEWER_TOKEN", original);
    const chainId = randomUUID();
    const response = await triage(request(original, { chainId, requestRef: randomUUID(), note: stage3Presets[0].note }));
    expect(response.status).toBe(200);
    const { auditEntry } = await response.json();
    const body = { chainId, entries: [auditEntry], expectedHead: auditEntry.hash };
    expect(await (await verifyAudit(request(original, body))).json()).toMatchObject({ valid: true });
    vi.stubEnv("AUTHGUARD_REVIEWER_TOKEN", replacement);
    expect(await (await verifyAudit(request(replacement, body))).json()).toMatchObject({ valid: false });
  } finally {
    vi.unstubAllEnvs();
  }
});

it("stops at the verifier's chain limit and still permits a retry of the last valid receipt", () => {
  const pem = generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  let ledger = createAuditLedger(pem);
  const args = {
    chainId: randomUUID(), scope: "a".repeat(64), fingerprint: "b".repeat(64),
    determination: assessIntake(stage3Presets[0], fixtures).determination,
  };
  const entries = [];
  let token: string | undefined;
  for (let index = 0; index < 500; index++) {
    const entry = ledger.append({ ...args, requestRef: randomUUID(), token });
    entries.push(entry.auditEntry);
    token = entry.clientIdempotencyCache;
  }
  ledger = createAuditLedger(pem);
  const last = entries.at(-1)!;
  expect(ledger.verifyLedgerIntegrity(entries, args.chainId, last.hash)).toMatchObject({ valid: true });
  expect(ledger.append({ ...args, token, requestRef: last.requestRef })).toMatchObject({ replayed: true, auditEntry: last });
  expect(() => ledger.append({ ...args, token, requestRef: randomUUID() })).toThrow("AUDIT_CHAIN_LIMIT");
});
