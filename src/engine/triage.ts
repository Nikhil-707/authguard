import { loadFixtures } from "../data/fixtures";
import { injectionGuard } from "../security/injectionGuard";
import { phiFirewall } from "../security/phiFirewall";
import { clinicalParser, type StructuredOverrides } from "./clinicalParser";
import { packetGenerator } from "./packetGenerator";
import { policyEngine } from "./policyEngine";

export function assessIntake(input: { note: string; memberId?: string; form?: StructuredOverrides; appeal?: boolean },
  fixtures: ReturnType<typeof loadFixtures> = loadFixtures()) {
  const sanitized = phiFirewall(input.note);
  const { safeText, findings } = injectionGuard(sanitized.text);
  const intake = clinicalParser(safeText, input.form);
  const candidates = fixtures.members.filter(({ id }) => id === input.memberId);
  const determination = policyEngine({
    intake, member: candidates.length === 1 ? candidates[0] : undefined,
    rules: fixtures.rules, policyVersion: fixtures.version, securityFindings: findings,
  });
  return {
    determination,
    redactionManifest: sanitized.manifest,
    packet: packetGenerator(determination, input.appeal),
  };
}
