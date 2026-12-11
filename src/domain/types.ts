export const verdicts = [
  "FAST_TRACK_APPROVED", "CRITERIA_SATISFIED", "DOCUMENTATION_DEFICIENT",
  "INELIGIBLE_MEMBER", "OBSOLETE_CODE_REDIRECT", "SECURITY_QUARANTINED", "ESCALATE_UNKNOWN_CPT",
] as const;
export type Verdict = (typeof verdicts)[number];

export type Check = {
  code: string;
  status: "pass" | "fail" | "waived" | "unknown" | "skipped";
  evidence?: readonly [number, number];
};

export interface ClinicalIntake {
  serviceDate?: string;
  payer?: string;
  procedure?: string;
  diagnoses: string[];
  units?: number;
  npi?: string;
  phq9?: number;
  completedPtWeeks?: number;
  ptEvidence?: readonly [number, number];
  progressiveDeficit?: boolean;
  neuroEvidence?: readonly [number, number];
  preventive?: boolean;
  lastScreening?: string;
  attendance?: boolean;
  persistentSymptoms?: boolean;
  advancedJointDisease?: boolean;
  criterionEvidence?: Partial<Record<"attendance" | "persistentSymptoms" | "advancedJointDisease" | "preventive", readonly [number, number]>>;
}

export interface PolicyRule {
  id: string;
  payer: string;
  code: string;
  diagnoses: string[];
  from: string;
  through?: string;
  minPt?: number;
  neuroBypass?: boolean;
  preventive?: boolean;
  cap?: number;
  period?: string;
  rems?: string;
  attendance?: boolean;
  persistentSymptoms?: boolean;
  advancedJointDisease?: boolean;
  requiresObjectiveDeficit?: boolean;
  action: "REVIEW" | "AUTO_APPROVE" | "REJECT_OBSOLETE" | "MANUAL_REVIEW";
  redirect?: string;
}

export interface MemberRecord {
  id: string;
  payer: string;
  effective: string;
  termination: string;
  rems?: { program: string; status: string; through?: string };
}

export interface TriageDetermination {
  verdict: Verdict;
  policyVersion: string;
  eligibility: "covered" | "terminated" | "not_yet_effective" | "unresolved" | "not_evaluated";
  criteria: Check[];
  ruleId?: string;
  redirect?: { verdict: "OBSOLETE_CODE_REDIRECT"; suggestedCode?: string };
  clinicalPreview?: { verdict: "DOCUMENTATION_DEFICIENT"; criteria: Check[] };
}

export function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function payerKey(value: string): string {
  return value.trim().replace(/[\s_]+/g, " ").trim().toUpperCase();
}
