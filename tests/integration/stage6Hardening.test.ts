import { generateKeyPairSync, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { apiResult, withPublicRateLimit, withReviewer } from "../../src/app/api/boundary";
import { POST as triage } from "../../src/app/api/triage/route";
import { IDEMPOTENCY_HEADER, triageResponseSchema } from "../../src/contracts/triage";
import { stage3Presets } from "../../src/data/presets";

const credential = "synthetic-stage-six-reviewer-credential";
const pem = generateKeyPairSync("ed25519").privateKey.export({ format: "pem", type: "pkcs8" }).toString();

beforeEach(() => {
  vi.stubEnv("AUTHGUARD_REVIEWER_TOKEN", credential);
  vi.stubEnv("AUTHGUARD_AUDIT_PRIVATE_KEY", pem);
  vi.stubEnv("AUTHGUARD_AUDIT_DB", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function request(body: BodyInit, key = "webhook-17", extraHeaders: Record<string, string> = {}) {
  return new Request("http://localhost/api/triage", {
    method: "POST", body,
    headers: { "content-type": "application/json", authorization: "Bearer " + credential, [IDEMPOTENCY_HEADER]: key, ...extraHeaders },
  });
}

function intake() {
  const { note, memberId } = stage3Presets[0];
  return { note, memberId, chainId: randomUUID(), requestRef: randomUUID(), prevHash: null };
}

it("recomputes identical keyed responses without a saved response or connection", async () => {
  const input = intake();
  const original = triageResponseSchema.parse(await (await triage(request(JSON.stringify(input)))).json());
  vi.resetModules();
  const { POST: coldStart } = await import("../../src/app/api/triage/route");
  const reordered = Object.fromEntries(Object.entries(input).reverse());
  const retry = triageResponseSchema.parse(await (await coldStart(request(JSON.stringify(reordered)))).json());
  expect(retry).toEqual(original);
  expect(original.auditEntry.schemaVersion).toBe(3);

  const continuable = { ...input, clientIdempotencyCache: original.clientIdempotencyCache };
  const replay = await coldStart(request(JSON.stringify(continuable)));
  expect(await replay.json()).toMatchObject({ replayed: true, auditEntry: original.auditEntry });
  const changed = await coldStart(request(JSON.stringify({ ...continuable, note: input.note + " Additional context." })));
  expect(changed.status).toBe(409);
  expect(await changed.json()).toEqual({ error: "IDEMPOTENCY_CONFLICT" });
  expect((await coldStart(request(JSON.stringify(input), "invalid key"))).status).toBe(400);
});

it("deduplicates concurrent retries and rejects changed input in a durable operation", async () => {
  const directory = mkdtempSync(join(tmpdir(), "authguard-stage6-"));
  const filename = join(directory, "audit.sqlite");
  vi.stubEnv("AUTHGUARD_AUDIT_DB", filename);
  const input = intake();
  try {
    const retries = await Promise.all([triage(request(JSON.stringify(input))), triage(request(JSON.stringify(input)))]);
    const results = await Promise.all(retries.map(async (response) => triageResponseSchema.parse(await response.json())));
    expect(results[0]).toEqual(results[1]);
    expect(results[0].storage).toBe("synced");
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(filename, { readOnly: true });
    try {
      expect(db.prepare("SELECT COUNT(*) AS rows FROM audit_receipts").get()?.rows).toBe(1);
      expect(db.prepare("SELECT COUNT(*) AS rows FROM audit_operations").get()?.rows).toBe(1);
    } finally {
      db.close();
    }
    const changed = await triage(request(JSON.stringify({ ...input, note: input.note + " Additional context." })));
    expect(changed.status).toBe(409);
    expect(await changed.json()).toEqual({ error: "IDEMPOTENCY_CONFLICT" });
  } finally {
    rmSync(filename, { force: true });
    rmdirSync(directory);
  }
});

it("checks declared and streamed body size, exact media type, and valid UTF-8", async () => {
  const handler = withReviewer(() => apiResult({ ok: true }), 32);
  expect((await handler(request("{}", undefined, { "content-length": "33" }))).status).toBe(413);
  expect((await handler(request(JSON.stringify("x".repeat(60))))).status).toBe(413);
  expect((await handler(request("{}", undefined, { "content-type": "application/jsonp" }))).status).toBe(415);
  expect((await handler(request(new Uint8Array([0x22, 0xff, 0x22])))).status).toBe(400);
  expect((await handler(request("{}", undefined, { "content-type": "application/json; charset=utf-8" }))).status).toBe(200);
});

it("signals quota exhaustion and restores capacity at the next window", async () => {
  vi.useFakeTimers({ now: new Date("2026-12-11T10:00:00Z") });
  const health = withPublicRateLimit(() => apiResult({ ok: true }));
  const probe = new Request("http://localhost/api/health");
  const first = health(probe);
  expect(first.headers.get("RateLimit-Limit")).toBe("120");
  expect(first.headers.get("RateLimit-Remaining")).toBe("119");
  for (let index = 1; index < 120; index++) expect(health(probe).status).toBe(200);
  const limited = health(probe);
  expect(limited.status).toBe(429);
  expect(limited.headers.get("Retry-After")).toBe("60");
  expect(limited.headers.get("RateLimit-Remaining")).toBe("0");
  vi.advanceTimersByTime(60_000);
  expect(health(probe).status).toBe(200);
});
