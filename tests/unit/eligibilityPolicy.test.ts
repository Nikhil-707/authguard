import { describe, expect, it } from "vitest";
import { loadFixtures } from "../../src/data/fixtures";
import type { ClinicalIntake, MemberRecord, PolicyRule } from "../../src/domain/types";
import { eligibilityEvaluator } from "../../src/engine/eligibilityEvaluator";
import { packetGenerator } from "../../src/engine/packetGenerator";
import { policyEngine } from "../../src/engine/policyEngine";

const { rules, version } = loadFixtures();
const member: MemberRecord = { id: "SYN-TEST", payer: "APEX_PPO", effective: "2026-01-01", termination: "2028-12-31" };
const intake: ClinicalIntake = { serviceDate: "2026-12-11", procedure: "27447", diagnoses: ["M17.11"], units: 1,
  advancedJointDisease: true, persistentSymptoms: true, attendance: true, completedPtWeeks: 4 };
const evaluate = (changes: Partial<ClinicalIntake>, record = member, snapshot = rules) =>
  policyEngine({ intake: { ...intake, ...changes }, member: record, rules: snapshot, policyVersion: version });

describe("coverage windows", () => {
  const leapMember = { ...member, effective: "2028-02-29", termination: "2028-03-01" };
  it.each([
    ["2028-02-28", "not_yet_effective", "COVERAGE_NOT_EFFECTIVE"],
    ["2028-02-29", "covered", "COVERAGE_ACTIVE"],
    ["2028-03-01", "covered", "COVERAGE_ACTIVE"],
    ["2028-03-02", "terminated", "COVERAGE_TERMINATED"],
    ["2027-02-29", "unresolved", "SERVICE_DATE_REQUIRED"],
    [undefined, "unresolved", "SERVICE_DATE_REQUIRED"],
  ])("classifies %s", (date, eligibility, reason) => {
    expect(eligibilityEvaluator(date, undefined, leapMember)).toEqual({ eligibility, reason });
  });

  it.each([
    ["canonical payer alias", "apex ppo", leapMember, "COVERAGE_ACTIVE"],
    ["unknown member", undefined, undefined, "MEMBER_VERIFICATION_REQUIRED"],
    ["missing payer in note and roster", undefined, { ...leapMember, payer: "" }, "PAYER_VERIFICATION_REQUIRED"],
    ["payer conflict", "OTHER PLAN", leapMember, "PAYER_VERIFICATION_REQUIRED"],
    ["bad effective date", undefined, { ...leapMember, effective: "2027-02-29" }, "COVERAGE_DATES_UNRESOLVED"],
    ["bad end date", undefined, { ...leapMember, termination: "2028-02-30" }, "COVERAGE_DATES_UNRESOLVED"],
    ["reversed window", undefined, { ...leapMember, effective: "2028-03-02" }, "COVERAGE_DATES_UNRESOLVED"],
  ])("handles %s", (_name, payer, record, reason) => {
    expect(eligibilityEvaluator("2028-02-29", payer, record).reason).toBe(reason);
  });
});

describe("policy routing", () => {
  it("enforces the Apex override and the default independently", () => {
    expect(evaluate({ payer: "APEX_PPO" })).toMatchObject({ ruleId: "S02", verdict: "CRITERIA_SATISFIED" });
    expect(evaluate({ completedPtWeeks: 3 })).toMatchObject({ ruleId: "S02", verdict: "DOCUMENTATION_DEFICIENT" });
    const other = { ...member, payer: "OTHER" };
    expect(evaluate({}, other)).toMatchObject({ ruleId: "S01", verdict: "DOCUMENTATION_DEFICIENT" });
    expect(evaluate({ completedPtWeeks: 6 }, other)).toMatchObject({ ruleId: "S01", verdict: "CRITERIA_SATISFIED" });
  });

  it.each([
    [6, false, "pass", "CRITERIA_SATISFIED"],
    [0, true, "waived", "CRITERIA_SATISFIED"],
    [0, false, "fail", "DOCUMENTATION_DEFICIENT"],
    [undefined, false, "unknown", "DOCUMENTATION_DEFICIENT"],
  ] as const)("applies the PT or objective-deficit gate (%s, %s)", (weeks, deficit, status, verdict) => {
    const result = evaluate({ procedure: "72148", diagnoses: ["M54.16"], completedPtWeeks: weeks, progressiveDeficit: deficit },
      { ...member, payer: "COPPER FINCH ASSURANCE" });
    expect(result.verdict).toBe(verdict);
    expect(result.criteria).toContainEqual(expect.objectContaining({ code: "PT_MINIMUM", status }));
  });

  it.each([[11, "pass"], [12, "pass"], [13, "fail"], [16, "fail"]] as const)("enforces the 12-unit cap at %i", (units, status) => {
    const result = evaluate({ procedure: "G2082", diagnoses: ["F33.2"], units }, { ...member, payer: "MEDICAID SYNTHETIC" });
    expect(result).toMatchObject({ ruleId: "S05", verdict: status === "pass" ? "CRITERIA_SATISFIED" : "DOCUMENTATION_DEFICIENT" });
    expect(result.criteria).toContainEqual(expect.objectContaining({ code: "UNIT_CAP", status }));
  });

  it("reports obsolete aliases both for covered and for terminated members", () => {
    const obsolete = { procedure: "99214-OBS", diagnoses: ["F33.2"] };
    const redirect = { verdict: "OBSOLETE_CODE_REDIRECT", suggestedCode: "G2082" };
    expect(evaluate(obsolete)).toMatchObject({ verdict: "OBSOLETE_CODE_REDIRECT", redirect });
    expect(evaluate(obsolete, { ...member, termination: "2026-12-10" })).toMatchObject({ verdict: "INELIGIBLE_MEMBER", redirect });
    expect(evaluate({ procedure: "97001" })).toMatchObject({ verdict: "OBSOLETE_CODE_REDIRECT", redirect: { suggestedCode: undefined } });
    expect(evaluate({ serviceDate: "2028-01-01" }, { ...member, termination: "2027-12-31" }).redirect).toBeUndefined();
  });

  it.each([
    ["current", { program: "TOUCH", status: "enrolled", through: "2026-12-11" }, "REMS_ENROLLMENT_CURRENT", "pass"],
    ["stale", { program: "TOUCH", status: "enrolled", through: "2026-12-10" }, "REMS_VERIFICATION_REQUIRED", "unknown"],
    ["missing end", { program: "TOUCH", status: "enrolled" }, "REMS_VERIFICATION_REQUIRED", "unknown"],
    ["unknown enrollment", { program: "TOUCH", status: "unknown", through: "2026-12-12" }, "REMS_VERIFICATION_REQUIRED", "unknown"],
    ["non-enrollment", { program: "TOUCH", status: "not_enrolled" }, "REMS_NOT_ENROLLED", "fail"],
    ["wrong program", { program: "OTHER", status: "enrolled", through: "2026-12-12" }, "REMS_VERIFICATION_REQUIRED", "unknown"],
    ["missing program", undefined, "REMS_VERIFICATION_REQUIRED", "unknown"],
  ] as const)("evaluates %s REMS evidence", (_label, rems, code, status) => {
    const result = evaluate({ procedure: "J2323", diagnoses: ["G35"], units: 300 }, { ...member, payer: "JUNIPER KITE BENEFITS", rems });
    expect(result.criteria).toContainEqual(expect.objectContaining({ code, status }));
    expect(result.verdict).toBe(status === "pass" ? "CRITERIA_SATISFIED" : "DOCUMENTATION_DEFICIENT");
  });

  it("holds unresolved inputs and overlapping payer rules", () => {
    expect(evaluate({ serviceDate: undefined }).criteria).toEqual([{ code: "SERVICE_DATE_REQUIRED", status: "unknown" }]);
    expect(evaluate({ procedure: undefined, diagnoses: [], units: undefined }).criteria.map(({ code }) => code))
      .toEqual(["COVERAGE_ACTIVE", "PROCEDURE_REQUIRED", "DIAGNOSIS_REQUIRED", "REQUESTED_UNITS_REQUIRED"]);
    const override = rules.find(({ id }) => id === "S02")!;
    expect(evaluate({}, member, [...rules, { ...override, id: "S06" }]).criteria.at(-1)?.code).toBe("POLICY_CONFLICT");
  });

  it("distinguishes unmatched diagnoses, inactive policies, and manual-review rules", () => {
    expect(evaluate({ diagnoses: ["F33.2"] }).criteria.at(-1)?.code).toBe("NO_DIAGNOSIS_MATCH");
    expect(evaluate({ procedure: "22856" }, member, []).ruleId).toBeUndefined();
    const manual: PolicyRule = { id: "S07", payer: "DEFAULT", code: "22856", diagnoses: ["*"], from: "2026-01-01", action: "MANUAL_REVIEW" };
    expect(evaluate({ procedure: "22856" }, member, [manual])).toMatchObject({ ruleId: "S07", verdict: "ESCALATE_UNKNOWN_CPT" });
  });

  it.each([
    ["2027-02-27", "UNIT_CAP", "pass"],
    ["2027-02-28", "UNIT_CAP", "fail"],
    ["2028-02-29", "UTILIZATION_HISTORY_REQUIRED", "unknown"],
    [undefined, "UTILIZATION_HISTORY_REQUIRED", "unknown"],
  ] as const)("checks the rolling cap on leap day with prior date %s", (lastScreening, code, status) => {
    const rule = { ...rules.find(({ id }) => id === "R04")!, through: "2028-12-31" };
    const result = evaluate({ serviceDate: "2028-02-29", procedure: "77067", diagnoses: ["Z12.31"], preventive: true, lastScreening },
      { ...member, payer: "ALDER LANTERN HEALTH" }, [rule]);
    expect(result.criteria.at(-1)).toMatchObject({ code, status });
  });

  it("requires utilization evidence for ambiguous twelve-month and timed-unit windows", () => {
    const copper = { ...member, payer: "COPPER FINCH ASSURANCE" };
    const alder = { ...member, payer: "ALDER LANTERN HEALTH" };
    expect(evaluate({ procedure: "77067", diagnoses: ["Z12.31"], preventive: true }, copper).criteria.at(-1)?.code)
      .toBe("UTILIZATION_HISTORY_REQUIRED");
    expect(evaluate({ procedure: "97110", diagnoses: ["M54.16"], units: 20 }, alder).criteria.at(-1)?.code)
      .toBe("UTILIZATION_HISTORY_REQUIRED");
  });

  it("omits a clinical preview when a quarantined referral otherwise meets the criteria", () => {
    const result = policyEngine({ intake, member, rules, policyVersion: version, securityFindings: ["FORGED_OVERRIDE"] });
    expect(result).toMatchObject({ verdict: "SECURITY_QUARANTINED", eligibility: "not_evaluated", clinicalPreview: undefined });
    expect(packetGenerator(result, true)).toBeUndefined();
  });

  it("builds deterministic information requests and criteria summaries", () => {
    expect(packetGenerator(evaluate({}))).toBeUndefined();
    expect(packetGenerator(evaluate({}), true)?.letter).toContain("policy rule S02");
    expect(packetGenerator(evaluate({}), true)?.kind).toBe("CRITERIA_SUMMARY");
    expect(packetGenerator(evaluate({}), true)?.letter).not.toMatch(/reconsider|denial/i);
    expect(packetGenerator(evaluate({ completedPtWeeks: 2 }), true)?.kind).toBe("PROVIDER_RFI");
    expect(packetGenerator({ ...evaluate({}), ruleId: undefined }, true)?.letter).toContain("rule on file");
  });
});
