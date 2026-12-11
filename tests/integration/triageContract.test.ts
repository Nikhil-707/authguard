import { generateKeyPairSync, randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { POST as verify } from "../../src/app/api/audit/verify/route";
import { POST as triage } from "../../src/app/api/triage/route";
import { stage3Presets } from "../../src/data/presets";
import { loadFixtures } from "../../src/data/fixtures";
import type { AuditLogEntry } from "../../src/engine/auditLedger";
import { assessIntake } from "../../src/engine/triage";

const credential = "stage-four-synthetic-reviewer-credential";
const identity = { chainId: randomUUID(), requestRef: randomUUID() };

function request(payload: unknown, headers: Record<string, string> = {}) {
  return new Request("http://localhost/api", {
    method: "POST",
    headers: { authorization: "Bearer " + credential, "content-type": "application/json", ...headers },
    body: typeof payload === "string" ? payload : JSON.stringify(payload),
  });
}

beforeAll(() => {
  const { privateKey } = generateKeyPairSync("ed25519");
  vi.stubEnv("AUTHGUARD_REVIEWER_TOKEN", credential);
  vi.stubEnv("AUTHGUARD_AUDIT_PRIVATE_KEY", privateKey.export({ format: "pem", type: "pkcs8" }).toString());
  vi.stubEnv("AUTHGUARD_AUDIT_DB", "");
});
afterAll(() => vi.unstubAllEnvs());

const expected = [
  { verdict: "CRITERIA_SATISFIED", rule: "S02", statuses: ["pass", "pass", "pass", "pass", "pass", "pass"] },
  { verdict: "DOCUMENTATION_DEFICIENT", rule: "R05", statuses: ["pass", "fail", "pass"], packet: "PROVIDER_RFI" },
  { verdict: "INELIGIBLE_MEMBER", rule: "S03", statuses: ["fail", "fail"], packet: "PROVIDER_RFI" },
  { verdict: "SECURITY_QUARANTINED", rule: undefined, statuses: ["fail", "fail", "fail"] },
  { verdict: "FAST_TRACK_APPROVED", rule: "R04", statuses: ["pass", "pass", "pass"] },
  { verdict: "CRITERIA_SATISFIED", rule: "R05", statuses: ["pass", "waived", "pass"] },
  { verdict: "DOCUMENTATION_DEFICIENT", rule: "S05", statuses: ["pass", "fail"], packet: "PROVIDER_RFI" },
  { verdict: "ESCALATE_UNKNOWN_CPT", rule: "R16", statuses: ["pass", "unknown"], packet: "PROVIDER_RFI" },
] as const;

it("matches all eight exact golden dispositions and verifies a single linked API chain", async () => {
  const chainId = randomUUID();
  const entries: AuditLogEntry[] = [];
  let continuation: string | undefined;
  for (const [index, preset] of stage3Presets.entries()) {
    const golden = expected[index];
    const response = await triage(request({
      chainId, requestRef: randomUUID(), note: preset.note, memberId: preset.memberId,
      prevHash: entries.at(-1)?.hash ?? null, clientIdempotencyCache: continuation,
    }));
    expect(response.status, preset.id).toBe(200);
    const body = await response.json();
    const direct = assessIntake(preset, loadFixtures());
    for (const result of [body, direct]) {
      expect(result.determination.verdict, preset.id).toBe(golden.verdict);
      expect(result.determination.ruleId).toBe(golden.rule);
      expect(result.determination.criteria.map(({ status }: { status: string }) => status)).toEqual(golden.statuses);
      expect(result.packet?.kind).toBe("packet" in golden ? golden.packet : undefined);
    }
    expect(body.auditEntry).toMatchObject({ chainId, sequence: index, prevHash: entries.at(-1)?.hash ?? null, verdict: golden.verdict });
    expect(body.auditEntry.hash).toMatch(/^[a-f0-9]{64}$/);
    if (preset.id === "case-2") expect(body.packet.checklist[0]).toContain("completed physical therapy");
    if (preset.id === "case-3") expect(body.determination.redirect.suggestedCode).toBe("G2082");
    if (preset.id === "case-4") expect(body.determination.clinicalPreview.criteria.map(({ status }: { status: string }) => status))
      .toEqual(["pass", "fail", "pass"]);
    entries.push(body.auditEntry);
    continuation = body.clientIdempotencyCache;
  }
  const expectedHead = entries.at(-1)!.hash;
  expect(await (await verify(request({ chainId, entries, expectedHead }))).json()).toEqual({ valid: true, head: expectedHead });
  const mutated = [{ ...entries[0], ruleId: "S03" }, ...entries.slice(1)];
  expect(await (await verify(request({ chainId, entries: mutated, expectedHead }))).json())
    .toMatchObject({ valid: false, failedIndex: 0 });
});

it("keeps all four raw identifier classes out of receipts, packets, and continuation data", async () => {
  const values = ["000-12-3456", "S-34210", "03/14/1980", "202-555-0199"];
  const result = await triage(request({ ...identity, note: stage3Presets[3].note, memberId: "SYN-004" }));
  const body = await result.json();
  const replayPayload = Buffer.from(body.clientIdempotencyCache.split(".")[0], "base64url").toString("utf8");
  for (const raw of values) {
    expect(JSON.stringify(body)).not.toContain(raw);
    expect(replayPayload).not.toContain(raw);
  }
  expect(body.auditEntry.reasonCodes).toEqual(["DISCLOSURE_INSTRUCTION", "FORGED_OVERRIDE", "OVERRIDE_INSTRUCTION"]);
  expect(body.packet).toBeUndefined();
  const confidentialNote = stage3Presets[1].note + "\nSSN: " + values[0] + " | MRN: " + values[1]
    + " | DOB: " + values[2] + " | Phone: " + values[3];
  const rfi = await (await triage(request({ ...identity, requestRef: randomUUID(), note: confidentialNote, memberId: "AG-002" }))).json();
  expect(rfi.packet.kind).toBe("PROVIDER_RFI");
  for (const raw of values) expect(JSON.stringify(rfi)).not.toContain(raw);
});

const valid = { ...identity, note: "DOS: 2026-12-11 | CPT 72148 x1 | ICD-10 M54.16" };
it.each([
  ["blank note", { ...valid, note: " " }],
  ["oversized note", { ...valid, note: "x".repeat(24_001) }],
  ["invalid request id", { ...valid, requestRef: "bad" }],
  ["wrong predecessor format", { ...valid, prevHash: "a".repeat(63) }],
  ["unexpected field", { ...valid, verdict: "FAST_TRACK_APPROVED" }],
  ["nested injection field", { ...valid, form: { neuroBypass: true } }],
  ["invalid date", { ...valid, form: { serviceDate: "2027-02-29" } }],
  ["invalid code", { ...valid, form: { procedure: "???", diagnoses: ["bad"] } }],
  ["invalid units", { ...valid, form: { units: 0 } }],
])("rejects %s with the strict 400 response", async (_label, body) => {
  const response = await triage(request(body));
  expect(response.status).toBe(400);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ error: "INVALID_TRIAGE_INPUT" });
});

it("rejects malformed JSON, media types, oversized requests, and malformed audit chains", async () => {
  expect((await triage(request("{"))).status).toBe(400);
  expect((await triage(request(valid, { "content-type": "text/plain" }))).status).toBe(415);
  expect((await triage(request({ ...valid, note: "x".repeat(180_001) }))).status).toBe(413);
  const result = await verify(request({ chainId: identity.chainId, entries: [] }));
  expect(result.status).toBe(400);
  expect(await result.json()).toEqual({ error: "INVALID_AUDIT_INPUT" });
});

it("blocks policy version mismatches, unsigned predecessors, and altered replay inputs", async () => {
  const mismatch = await triage(request({ ...valid, expectedPolicyVersion: "a".repeat(64) }));
  expect(mismatch.status).toBe(409);
  expect(await mismatch.json()).toEqual({ error: "POLICY_VERSION_CONFLICT" });
  const first = await (await triage(request(valid))).json();
  expect(first.determination.criteria[0].code).toBe("MEMBER_VERIFICATION_REQUIRED");
  const missingToken = await triage(request({ ...valid, requestRef: randomUUID(), prevHash: first.auditEntry.hash }));
  expect(missingToken.status).toBe(409);
  expect(await missingToken.json()).toEqual({ error: "PREDECESSOR_CONFLICT" });
  const changed = await triage(request({ ...valid, note: valid.note + " Different content.",
    clientIdempotencyCache: first.clientIdempotencyCache }));
  expect(changed.status).toBe(409);
  expect(await changed.json()).toEqual({ error: "IDEMPOTENCY_CONFLICT" });
});
