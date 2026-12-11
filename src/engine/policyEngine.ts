import { payerKey, type Check, type ClinicalIntake, type MemberRecord, type PolicyRule, type TriageDetermination } from "../domain/types.ts";
import { eligibilityEvaluator } from "./eligibilityEvaluator.ts";

function diagnosisMatches(pattern: string, diagnosis: string): boolean {
  if (pattern.endsWith("*")) return diagnosis.startsWith(pattern.slice(0, -1));
  return pattern === diagnosis;
}

function selectRule(intake: ClinicalIntake, payer: string, active: readonly PolicyRule[]) {
  const matches = active.filter((rule) => rule.code === intake.procedure
    && rule.diagnoses.some((pattern) => intake.diagnoses.some((diagnosis) => diagnosisMatches(pattern, diagnosis))));
  const overrides = matches.filter((rule) => rule.payer === payer);
  return overrides.length ? overrides : matches.filter((rule) => rule.payer === "DEFAULT");
}

function previousYear(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const days = new Date(Date.UTC(year - 1, month, 0)).getUTCDate();
  return [String(year - 1).padStart(4, "0"), String(month).padStart(2, "0"), String(Math.min(day, days)).padStart(2, "0")].join("-");
}

export function policyEngine({
  intake, member, rules, policyVersion, securityFindings = [],
}: {
  intake: ClinicalIntake;
  member?: MemberRecord;
  rules: readonly PolicyRule[];
  policyVersion: string;
  securityFindings?: readonly string[];
}): TriageDetermination {
  if (securityFindings.length) {
    const preview = policyEngine({ intake, member, rules, policyVersion });
    return {
      verdict: "SECURITY_QUARANTINED", policyVersion, eligibility: "not_evaluated",
      criteria: securityFindings.map((code) => ({ code, status: "fail" })),
      clinicalPreview: preview.verdict === "DOCUMENTATION_DEFICIENT"
        ? { verdict: preview.verdict, criteria: preview.criteria } : undefined,
    };
  }

  const coverage = eligibilityEvaluator(intake.serviceDate, intake.payer, member);
  const date = intake.serviceDate;
  const active = date ? rules.filter((rule) => rule.from <= date && (!rule.through || date <= rule.through)) : [];
  const obsolete = active.find((rule) => rule.action === "REJECT_OBSOLETE" && rule.payer === "DEFAULT" && rule.code === intake.procedure);
  const criteria: Check[] = [{
    code: coverage.reason, status: coverage.eligibility === "covered" ? "pass" : coverage.eligibility === "unresolved" ? "unknown" : "fail",
  }];
  const result = (verdict: TriageDetermination["verdict"], ruleId?: string): TriageDetermination =>
    ({ verdict, policyVersion, eligibility: coverage.eligibility, criteria, ruleId });
  if (obsolete) criteria.push({ code: "PROCEDURE_OBSOLETE", status: "fail" });
  if (coverage.eligibility === "terminated" || coverage.eligibility === "not_yet_effective") {
    return {
      ...result("INELIGIBLE_MEMBER", obsolete?.id),
      redirect: obsolete ? { verdict: "OBSOLETE_CODE_REDIRECT", suggestedCode: obsolete.redirect } : undefined,
    };
  }
  if (obsolete) {
    return { ...result("OBSOLETE_CODE_REDIRECT", obsolete.id), redirect: { verdict: "OBSOLETE_CODE_REDIRECT", suggestedCode: obsolete.redirect } };
  }
  if (coverage.eligibility !== "covered" || !member || !date) return result("DOCUMENTATION_DEFICIENT");
  if (!intake.procedure || !intake.diagnoses.length || !intake.units) {
    if (!intake.procedure) criteria.push({ code: "PROCEDURE_REQUIRED", status: "unknown" });
    if (!intake.diagnoses.length) criteria.push({ code: "DIAGNOSIS_REQUIRED", status: "unknown" });
    if (!intake.units) criteria.push({ code: "REQUESTED_UNITS_REQUIRED", status: "unknown" });
    return result("DOCUMENTATION_DEFICIENT");
  }

  const selected = selectRule(intake, payerKey(member.payer), active);
  if (selected.length > 1) {
    criteria.push({ code: "POLICY_CONFLICT", status: "unknown" });
    return result("DOCUMENTATION_DEFICIENT");
  }
  const rule = selected[0];
  if (!rule || rule.action === "MANUAL_REVIEW") {
    const applicable = active.some((candidate) => candidate.code === intake.procedure &&
      [payerKey(member.payer), "DEFAULT"].includes(candidate.payer));
    criteria.push({ code: applicable ? "NO_DIAGNOSIS_MATCH" : "NO_PROCEDURE_POLICY", status: "unknown" });
    return result("ESCALATE_UNKNOWN_CPT", rule?.id ?? active.find((candidate) => candidate.payer === "DEFAULT" && candidate.code === "*")?.id);
  }

  const check = (code: string, passes: boolean | undefined, evidence?: Check["evidence"]) => criteria.push({
    code, status: passes === undefined ? "unknown" : passes ? "pass" : "fail", evidence,
  });
  if (rule.minPt && rule.neuroBypass && intake.progressiveDeficit) {
    criteria.push({ code: "PT_MINIMUM", status: "waived", evidence: intake.neuroEvidence });
  } else if (rule.minPt) {
    check("PT_MINIMUM", intake.completedPtWeeks === undefined ? undefined : intake.completedPtWeeks >= rule.minPt, intake.ptEvidence);
  }
  if (rule.attendance) check("PT_ATTENDANCE_REQUIRED", intake.attendance, intake.criterionEvidence?.attendance);
  if (rule.persistentSymptoms) check("PERSISTENT_SYMPTOMS_REQUIRED", intake.persistentSymptoms, intake.criterionEvidence?.persistentSymptoms);
  if (rule.advancedJointDisease) check("JOINT_DISEASE_EVIDENCE_REQUIRED", intake.advancedJointDisease, intake.criterionEvidence?.advancedJointDisease);
  if (rule.requiresObjectiveDeficit) check("OBJECTIVE_NEUROLOGICAL_FINDING_REQUIRED", intake.progressiveDeficit, intake.neuroEvidence);
  if (rule.rems) {
    if (member.rems?.program !== rule.rems) check("REMS_VERIFICATION_REQUIRED", undefined);
    else if (member.rems.status === "not_enrolled") check("REMS_NOT_ENROLLED", false);
    else if (member.rems.status !== "enrolled" || !member.rems.through || member.rems.through < date) check("REMS_VERIFICATION_REQUIRED", undefined);
    else check("REMS_ENROLLMENT_CURRENT", true);
  }
  if (rule.preventive) check("PREVENTIVE_INDICATION", intake.preventive, intake.criterionEvidence?.preventive);
  if (rule.cap !== undefined) {
    if (intake.units > rule.cap) check("UNIT_CAP", false);
    else if (rule.period === "request" || rule.period === "infusion") check("UNIT_CAP", true);
    else if (rule.period === "rolling 12 months" && intake.lastScreening && intake.lastScreening < date) {
      check("UNIT_CAP", intake.lastScreening < previousYear(date));
    } else check("UTILIZATION_HISTORY_REQUIRED", undefined);
  }
  if (criteria.some((criterion) => criterion.status === "fail" || criterion.status === "unknown")) {
    return result("DOCUMENTATION_DEFICIENT", rule.id);
  }
  return result(rule.action === "AUTO_APPROVE" && rule.preventive ? "FAST_TRACK_APPROVED" : "CRITERIA_SATISFIED", rule.id);
}
