import { generateKeyPairSync, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it, vi } from "vitest";
import { GET as health } from "../../src/app/api/health/route";
import { GET as policies } from "../../src/app/api/policies/route";
import { POST as triage } from "../../src/app/api/triage/route";
import { stage3Presets } from "../../src/data/presets";

it("enforces dated policy queries and serves only policy metadata", async () => {
  const request = (query: string) => new Request("http://localhost/api/policies" + query);
  expect(policies(request("?asOf=2026-02-30")).status).toBe(400);
  expect(policies(request("?asOf=2026-06-30&asOf=2026-07-01")).status).toBe(400);
  expect(policies(request("?member=AG-001")).status).toBe(400);
  const june = await policies(request("?asOf=2026-06-30")).json();
  const july = await policies(request("?asOf=2026-07-01")).json();
  expect(june.policies.find(({ id }: { id: string }) => id === "R01").active).toBe(true);
  expect(july.policies.find(({ id }: { id: string }) => id === "R01").active).toBe(false);
  expect(july.policies.find(({ id }: { id: string }) => id === "R02").active).toBe(true);
  expect(JSON.stringify(july)).not.toContain("AG-001");
});

it("reports readiness and mirrors signed receipts idempotently without persisting PHI or tokens", async () => {
  const directory = mkdtempSync(join(tmpdir(), "authguard-audit-"));
  const filename = join(directory, "audit.sqlite");
  const credential = "synthetic-test-reviewer".repeat(2);
  const { privateKey } = generateKeyPairSync("ed25519");
  const healthRequest = new Request("http://localhost/api/health");
  const note = stage3Presets[3].note;
  const input = { chainId: randomUUID(), requestRef: randomUUID(), note, memberId: "SYN-004" };
  const request = (value: unknown) => new Request("http://localhost/api/triage", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + credential },
    body: JSON.stringify(value),
  });
  try {
    vi.stubEnv("AUTHGUARD_REVIEWER_TOKEN", undefined);
    vi.stubEnv("AUTHGUARD_AUDIT_PRIVATE_KEY", privateKey.export({ type: "pkcs8", format: "pem" }).toString());
    const unconfigured = await health(healthRequest);
    expect(unconfigured.status).toBe(503);
    expect(await unconfigured.json()).toMatchObject({ status: "setup_required", mode: "unconfigured" });
    vi.stubEnv("AUTHGUARD_REVIEWER_TOKEN", credential);
    vi.stubEnv("AUTHGUARD_AUDIT_PRIVATE_KEY", privateKey.export({ type: "pkcs8", format: "pem" }).toString());
    vi.stubEnv("AUTHGUARD_AUDIT_DB", filename);
    expect(await (await health(healthRequest)).json()).toMatchObject({
      status: "ready", mode: "reviewer", deterministicEngine: "pass", policyRuleCount: 21,
      auditChainIntegrity: "pass", zeroExternalApiDependencies: true,
    });
    const first = await triage(request(input));
    expect(first.status).toBe(200);
    const receipt = await first.json();
    expect(receipt.storage).toBe("synced");
    const retry = await triage(request({ ...input, prevHash: receipt.auditEntry.hash, clientIdempotencyCache: receipt.clientIdempotencyCache }));
    expect(await retry.json()).toMatchObject({ replayed: true, auditEntry: receipt.auditEntry, storage: "synced" });
    const db = new DatabaseSync(filename, { readOnly: true });
    try {
      const rows = db.prepare("SELECT receipt FROM audit_receipts").all();
      expect(rows).toHaveLength(1);
      expect(JSON.parse(String(rows[0].receipt))).toEqual(receipt.auditEntry);
      expect(JSON.stringify(rows)).not.toMatch(/000-12-3456|AUTH-000|clientIdempotencyCache|SYN-004/);
    } finally {
      db.close();
    }
    vi.stubEnv("AUTHGUARD_AUDIT_DB", directory);
    const second = await triage(request({
      ...input, requestRef: randomUUID(), prevHash: receipt.auditEntry.hash, clientIdempotencyCache: receipt.clientIdempotencyCache,
    }));
    expect(await second.json()).toMatchObject({ storage: "sync_unavailable", auditEntry: { prevHash: receipt.auditEntry.hash } });
  } finally {
    vi.unstubAllEnvs();
    rmSync(filename, { force: true });
    rmdirSync(directory);
  }
});

it("requires a separate signing secret for durable demo receipts and replays a canonical preset", async () => {
  const directory = mkdtempSync(join(tmpdir(), "authguard-demo-"));
  const filename = join(directory, "audit.sqlite");
  const healthRequest = new Request("http://localhost/api/health");
  const identity = { chainId: randomUUID(), requestRef: randomUUID(), presetId: "case-1" };
  const request = (payload: unknown) => new Request("http://localhost/api/triage", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
  });
  try {
    vi.stubEnv("AUTHGUARD_REVIEWER_TOKEN", undefined);
    vi.stubEnv("AUTHGUARD_AUDIT_PRIVATE_KEY", undefined);
    vi.stubEnv("AUTHGUARD_AUDIT_DB", undefined);
    vi.stubEnv("AUTHGUARD_DEMO_AUDIT_DB", filename);
    vi.stubEnv("AUTHGUARD_DEMO_SIGNING_SECRET", undefined);
    expect((await health(healthRequest)).status).toBe(503);
    vi.stubEnv("AUTHGUARD_DEMO_SIGNING_SECRET", "synthetic-demo-signing-secret-for-tests");
    expect(await (await health(healthRequest)).json()).toMatchObject({ status: "ready", mode: "demo", auditStorage: "initialization_pending" });
    expect(existsSync(filename)).toBe(false);
    writeFileSync(filename, "invalid synthetic database");
    const unusable = await health(healthRequest);
    expect(unusable.status).toBe(503);
    expect(await unusable.json()).toMatchObject({ status: "degraded", auditStorage: "unavailable" });
    rmSync(filename);
    expect((await triage(request({ ...identity, note: "extra synthetic text" }))).status).toBe(400);
    const original = await (await triage(request(identity))).json();
    expect(original).toMatchObject({ storage: "synced", determination: { verdict: "CRITERIA_SATISFIED" } });
    expect(await (await health(healthRequest)).json()).toMatchObject({ status: "ready", auditStorage: "persistent" });
    expect(await (await triage(request(identity))).json()).toEqual(original);
    expect((await triage(request({ ...identity, presetId: "case-2" }))).status).toBe(409);
  } finally {
    vi.unstubAllEnvs();
    rmSync(filename, { force: true });
    rmdirSync(directory);
  }
});
