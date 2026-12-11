import { isDate, payerKey, type MemberRecord, type TriageDetermination } from "../domain/types.ts";

export function eligibilityEvaluator(date: string | undefined, payer: string | undefined, member: MemberRecord | undefined):
  { eligibility: TriageDetermination["eligibility"]; reason: string } {
  if (!date || !isDate(date)) return { eligibility: "unresolved", reason: "SERVICE_DATE_REQUIRED" };
  if (!member) return { eligibility: "unresolved", reason: "MEMBER_VERIFICATION_REQUIRED" };
  if (!member.payer || (payer && payerKey(payer) !== payerKey(member.payer))) {
    return { eligibility: "unresolved", reason: "PAYER_VERIFICATION_REQUIRED" };
  }
  if (!isDate(member.effective) || !isDate(member.termination) || member.effective > member.termination) {
    return { eligibility: "unresolved", reason: "COVERAGE_DATES_UNRESOLVED" };
  }
  if (date < member.effective) return { eligibility: "not_yet_effective", reason: "COVERAGE_NOT_EFFECTIVE" };
  if (date > member.termination) return { eligibility: "terminated", reason: "COVERAGE_TERMINATED" };
  return { eligibility: "covered", reason: "COVERAGE_ACTIVE" };
}
