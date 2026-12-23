import type { TriageDetermination } from "../domain/types.ts";

const requests: Record<string, string> = {
  PT_MINIMUM: "Provide documentation of completed physical therapy and attendance dates, or evidence supporting a policy exception.",
  PT_ATTENDANCE_REQUIRED: "Attach the physical therapy attendance record.",
  UNIT_CAP: "Confirm the requested units and provide a revised order within the applicable limit or documented exception.",
  UTILIZATION_HISTORY_REQUIRED: "Provide prior utilization and the applicable benefit period.",
  REMS_VERIFICATION_REQUIRED: "Provide current verification of the required REMS enrollment.",
  MEMBER_VERIFICATION_REQUIRED: "Provide verified member and plan information through the secure intake channel.",
  PAYER_VERIFICATION_REQUIRED: "Verify payer information against the current plan.",
  PROCEDURE_OBSOLETE: "Request a corrected procedure from the referring provider.",
};

export function packetGenerator(determination: TriageDetermination, appeal = false) {
  if (determination.verdict === "SECURITY_QUARANTINED") return undefined;
  const criteriaMet = ["CRITERIA_SATISFIED", "FAST_TRACK_APPROVED"].includes(determination.verdict);
  if (appeal && criteriaMet) {
    const supported = determination.criteria.filter(({ status }) => status === "pass" || status === "waived");
    const checklist = supported.map(({ code, status }) => code.replaceAll("_", " ").toLowerCase() + " (" + status + ")");
    return {
      kind: "CRITERIA_SUMMARY" as const,
      checklist,
      letter: "Criteria summary\nThe submitted evidence satisfies the configured checks under policy rule "
        + (determination.ruleId ?? "on file") + ".\n" + checklist.map((item) => "- " + item).join("\n")
        + "\nConfirm the evidence and applicable payer requirements before submission.",
    };
  }
  const missing = determination.criteria.filter(({ status }) => status === "fail" || status === "unknown");
  if (!missing.length) return undefined;
  const checklist = missing.map(({ code }) => requests[code] ?? "Verify " + code.replaceAll("_", " ").toLowerCase() + ".");
  return {
    kind: "PROVIDER_RFI" as const,
    checklist,
    letter: "Dear Referring Provider,\nPlease provide the following information through the secure intake channel:\n"
      + checklist.map((item) => "- " + item).join("\n"),
  };
}
