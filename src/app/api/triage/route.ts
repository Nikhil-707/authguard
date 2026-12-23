import { slotSchema } from "../../../contracts/workspace";
import { openWorkspace } from "../../../data/workspaceStore";
import { workspaceFile } from "../localWorkspace";
import { demoTriageInputSchema, IDEMPOTENCY_HEADER, idempotencyKeySchema, triageInputSchema, triageResponseSchema } from "../../../contracts/triage";
import { loadFixtures } from "../../../data/fixtures";
import { stage3Presets } from "../../../data/presets";
import { simulationIntake } from "../../../data/simulation";
import { syncAuditReceipt } from "../../../data/auditStore";
import { assessIntake } from "../../../engine/triage";
import { apiResult, TRIAGE_BODY_LIMIT, withReviewer } from "../boundary";

export const runtime = "nodejs";

export const POST = withReviewer(async ({ body, headers, ledger, scope, demo, auditDatabase }) => {
  const keyHeader = headers.get(IDEMPOTENCY_HEADER);
  const idempotencyKey = keyHeader === null ? undefined : idempotencyKeySchema.safeParse(keyHeader);
  if (idempotencyKey && !idempotencyKey.success) return apiResult({ error: "INVALID_IDEMPOTENCY_KEY" }, 400);
  let intake: unknown = body;
  let simulationDraft: Parameters<typeof simulationIntake>[0] | undefined;
  if (demo) {
    const request = demoTriageInputSchema.safeParse(body);
    if (!request.success) return apiResult({ error: "DEMO_PRESET_REQUIRED" }, 400);
    if (idempotencyKey && idempotencyKey.data !== request.data.requestRef) {
      return apiResult({ error: "INVALID_IDEMPOTENCY_KEY" }, 400);
    }
    if ("simulation" in request.data) {
      const { simulation, ...submission } = request.data;
      simulationDraft = simulation;
      intake = { ...submission, ...simulationIntake(simulation) };
    } else {
      const { presetId, ...submission } = request.data;
      const preset = stage3Presets.find(({ id }) => id === presetId)!;
      intake = { ...submission, note: preset.note, memberId: preset.memberId };
    }
  }
  const parsed = triageInputSchema.safeParse(intake);
  if (!parsed.success) return apiResult({ error: "INVALID_TRIAGE_INPUT" }, 400);
  const { note, memberId, form, appeal, chainId, requestRef, prevHash, clientIdempotencyCache, expectedPolicyVersion } = parsed.data;
  const fixtures = loadFixtures();
  if (expectedPolicyVersion && expectedPolicyVersion !== fixtures.version) {
    return apiResult({ error: "POLICY_VERSION_CONFLICT" }, 409);
  }
  const result = assessIntake({ note, memberId, form, appeal }, fixtures);
  const stableKey = idempotencyKey?.data ?? (demo ? requestRef : undefined);
  const operationKey = stableKey
    ? ledger.fingerprint({ purpose: "triage-operation-key", scope, chainId, key: stableKey })
    : undefined;
  const audit = ledger.append({
    chainId, requestRef, prevHash, token: clientIdempotencyCache, scope, operationKey,
    fingerprint: ledger.fingerprint({
      note, memberId, form, appeal, chainId, scope, policyVersion: fixtures.version,
      ...(operationKey && { operationKey, requestRef, decisionVersion: 1 }),
    }),
    determination: result.determination,
  });
  const storage = await syncAuditReceipt(audit.auditEntry, scope, operationKey, auditDatabase);
  if (storage === "conflict") return apiResult({ error: "IDEMPOTENCY_CONFLICT" }, 409);
  if (operationKey && storage === "sync_unavailable") return apiResult({ error: "AUDIT_STORAGE_UNAVAILABLE" }, 503);
  const slotHeader = headers.get("x-authguard-workspace-slot");
  if (slotHeader !== null) {
    const slot = slotSchema.safeParse(slotHeader);
    const filename = workspaceFile(headers);
    if (!filename || headers.get("origin") !== "http://127.0.0.1:3100" || !slot.success || !simulationDraft) {
      return apiResult({ error: "INVALID_WORKSPACE_REVIEW" }, 400);
    }
    const store = openWorkspace(filename);
    try {
      store.archivePolicy(fixtures.version, fixtures.rules);
      if (!store.record(slot.data, { requestRef, simulation: simulationDraft,
        verdict: result.determination.verdict, policyVersion: fixtures.version })) {
        return apiResult({ error: "IDEMPOTENCY_CONFLICT" }, 409);
      }
    } finally { store.close(); }
  }
  return apiResult(triageResponseSchema.parse({ ...result, ...audit, storage }));
}, TRIAGE_BODY_LIMIT);
