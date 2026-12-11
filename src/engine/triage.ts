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
  const member = candidates.length === 1 ? candidates[0] : undefined;
  const determination = policyEngine({
    intake, member,
    rules: fixtures.rules, policyVersion: fixtures.version, securityFindings: findings,
  });
  const selectedRule = fixtures.rules.find(({ id }) => id === determination.ruleId);
  return {
    determination,
    redactionManifest: sanitized.manifest,
    packet: packetGenerator(determination, input.appeal),
    review: findings.length ? undefined : {
      serviceDate: intake.serviceDate,
      coverage: member && { effective: member.effective, termination: member.termination },
      policy: selectedRule && {
        payer: selectedRule.payer, override: selectedRule.payer !== "DEFAULT",
        minPt: selectedRule.minPt, cap: selectedRule.cap, period: selectedRule.period,
      },
      completedPtWeeks: intake.completedPtWeeks,
      units: intake.units,
    },
  };
}
