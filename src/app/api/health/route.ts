import { z } from "zod";
import { accessSync, constants } from "node:fs";
import { dirname } from "node:path";
import { version } from "../../../../package.json";
import { healthResponseSchema } from "../../../contracts/status";
import { loadFixtures } from "../../../data/fixtures";
import { stage3Presets } from "../../../data/presets";
import { createAuditLedger } from "../../../engine/auditLedger";
import { assessIntake } from "../../../engine/triage";
import { apiResult, withPublicRateLimit } from "../boundary";
import { reviewerConfiguration } from "../configuration";

export const runtime = "nodejs";

const querySchema = z.strictObject({});
const probe = stage3Presets[0];
const chainId = "d4b78137-dc35-45f4-a50e-4a1100537c10";
const firstRef = "d4b78137-dc35-45f4-a50e-4a1100537c11";
const secondRef = "d4b78137-dc35-45f4-a50e-4a1100537c12";

export const GET = withPublicRateLimit((request) => {
  if (!querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams)).success) {
    return apiResult({ error: "INVALID_HEALTH_QUERY" }, 400);
  }
  let status: "ready" | "degraded" | "setup_required" = "degraded";
  let mode: "demo" | "reviewer" | "unconfigured" = "unconfigured";
  let deterministicEngine: "pass" | "fail" | "unavailable" = "unavailable";
  let auditChainIntegrity: "pass" | "fail" | "unavailable" = "unavailable";
  let auditStorage: "session_only" | "persistent" | "unavailable" = "unavailable";
  let policyRuleCount = 0;
  try {
    deterministicEngine = "fail";
    const fixtures = loadFixtures();
    policyRuleCount = fixtures.rules.length;
    const { determination } = assessIntake(probe, fixtures);
    if (determination.verdict === probe.expected) {
      deterministicEngine = "pass";
      const configuration = reviewerConfiguration();
      mode = configuration.mode;
      if (configuration.mode === "unconfigured") {
        status = "setup_required";
      } else {
        auditChainIntegrity = "fail";
        const ledger = createAuditLedger(configuration.key);
        const scope = ledger.fingerprint("health-self-test");
        const args = { chainId, scope, determination, fingerprint: scope };
        const first = ledger.append({ ...args, requestRef: firstRef, prevHash: null });
        const second = ledger.append({
          ...args, requestRef: secondRef, prevHash: first.auditEntry.hash, token: first.clientIdempotencyCache,
        });
        if (ledger.verifyLedgerIntegrity([first.auditEntry, second.auditEntry], chainId, second.auditEntry.hash, scope).valid) {
          auditChainIntegrity = "pass";
          if (configuration.auditDatabase) {
            accessSync(dirname(configuration.auditDatabase), constants.W_OK);
            auditStorage = "persistent";
          } else {
            auditStorage = "session_only";
          }
          status = "ready";
        }
      }
    }
  } catch {
    // Return the failing stage without exposing key material or fixture contents.
  }
  return apiResult(healthResponseSchema.parse({
    status, mode,
    build: { version, id: process.env.AUTHGUARD_BUILD_ID ?? "local", node: process.versions.node },
    deterministicEngine, policyRuleCount, auditChainIntegrity, auditStorage, zeroExternalApiDependencies: true,
  }), status === "degraded" ? 503 : 200);
});
