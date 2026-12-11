import { isDate, payerKey, type ClinicalIntake } from "../domain/types";

export const procedurePattern = /^(?:\d{5}|[A-Z]\d{4})(?:-[A-Z0-9]{1,8})?$/;
export const diagnosisPattern = /^[A-Z]\d[A-Z0-9](?:\.[A-Z0-9]{1,4})?$/;

export type StructuredOverrides = Pick<ClinicalIntake, "serviceDate" | "payer" | "procedure" | "units"> & {
  diagnoses?: string[];
};

const numberWords = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const count = "(\\d+|" + numberWords.join("|") + ")";
const ptPattern = new RegExp("\\b(?:" + count + "\\s+(?:documented\\s+)?weeks?\\s+of\\s+(?:(?:completed|supervised|documented)\\s+)*PT|(?:completed|documented)\\s+" + count + "\\s+weeks?\\s+of\\s+(?:supervised\\s+)?PT)\\b", "i");

const range = (match: RegExpExecArray) => [match.index, match.index + match[0].length] as const;

export function clinicalParser(safeText: string, form: StructuredOverrides = {}): ClinicalIntake {
  const dos = form.serviceDate ?? /\b(?:requested (?:service|DOS)|date of service|DOS)\s*:?\s*(\d{4}-\d{2}-\d{2})\b/i.exec(safeText)?.[1];
  const code = form.procedure ?? /\b(?:CPT|HCPCS)\s*:?\s*((?:\d{5}|[A-Z]\d{4})(?:-[A-Z0-9]{1,8})?)\b/i.exec(safeText)?.[1];
  const payer = form.payer ?? /^\s*(?:payer|insurance)\s*:\s*([^\n|]+?)[ \t]*(?=\||$)/im.exec(safeText)?.[1];
  const diagnoses = form.diagnoses ?? [...safeText.matchAll(/\bICD-?10(?:-CM)?\s*:?\s*([A-Z]\d[A-Z0-9](?:\.[A-Z0-9]{1,4})?(?:[ ,;]+[A-Z]\d[A-Z0-9](?:\.[A-Z0-9]{1,4})?)*)/gi)]
    .flatMap((match) => match[1].split(/[ ,;]+/));
  const requested = /\b(?:CPT|HCPCS)\s*:?\s*\S+\s*x\s*(\d+)\b|\b(?:request(?:ed|ing)?\s+)(\d+)\s+units\b/i.exec(safeText);
  const units = form.units ?? (requested ? Number(requested[1] ?? requested[2]) : undefined);
  const npi = /\bNPI(?: parser sample)?\s*:?\s*(\d{10})\b/i.exec(safeText)?.[1];
  const phq = /\bPHQ-9(?: score)?\s*:?\s*(\d{1,2})\b/i.exec(safeText)?.[1];
  const pt = ptPattern.exec(safeText);
  const noPt = /\b(?:PT was ordered but has not started|no PT completed)\b/i.exec(safeText);
  const ptQualifier = pt ? safeText.slice(Math.max(0, pt.index - 45), pt.index).split(/[.!?\n]/).at(-1) ?? "" : "";
  const ptSuffix = pt ? safeText.slice(pt.index + pt[0].length, pt.index + pt[0].length + 35) : "";
  const prospectivePt = /\b(?:no|not|plan(?:ned|s)?|recommend(?:ed|s)?|order(?:ed|s)?|needs?|requires?)\b[^.!?\n]{0,24}$/i.test(ptQualifier)
    || /^\s+(?:(?:was|were|is|are)\s+)?(?:ordered|planned|recommended|required)\b/i.test(ptSuffix);
  const ptCount = prospectivePt ? undefined : pt?.[1] ?? pt?.[2];
  const weeks = noPt ? (pt ? undefined : 0) : ptCount && (
    /^\d+$/.test(ptCount) ? Number(ptCount) : numberWords.indexOf(ptCount.toLowerCase()));
  const neuro = /\b(?:progressive|new)\s+(?:(?:right|left|objective|focal)\s+)*(?:foot drop|weakness|neurological deficit)\b/i.exec(safeText);
  const objective = neuro
    ? /\b(?:dorsiflexion|strength)\s+(?:is\s+)?[0-4]\/5\b/i.exec(safeText.slice(neuro.index, neuro.index + 170).split("\n")[0])
    : null;
  const neuroContext = neuro ? safeText.slice(safeText.lastIndexOf("\n", neuro.index) + 1, neuro.index).split(/[.!?]/).at(-1) : "";
  const excluded = /\b(?:denies|no|not|without|possible|if|rule out|history of|family history)(?:\s+(?:any|a|evidence|signs|of|reported|documented|current|objective|for|was|has)){0,6}\s*$/i.test(neuroContext ?? "");
  const screenDate = /\blast screening mammogram (?:was|on)\s+(\d{4}-\d{2}-\d{2})/i.exec(safeText)?.[1];
  const attendance = /(?<!\bno )\b(?:attendance log|PT attendance record)(?: and discharge summary)?(?: (?:is|was|are|were))? attached\b/i.exec(safeText);
  const persistentSymptoms = /\bpersistent symptoms despite PT\b/i.exec(safeText);
  const jointDisease = /\bend-stage osteoarthritis with bone-on-bone joint loss\b/i.exec(safeText);
  const screeningRisk = /\basymptomatic,?\s+average-risk\b/i.exec(safeText);
  const preventive = /\broutine bilateral screening\b/i.test(safeText) && Boolean(screeningRisk);

  return {
    serviceDate: dos && isDate(dos) ? dos : undefined,
    payer: payer ? payerKey(payer) : undefined,
    procedure: code && procedurePattern.test(code.trim().toUpperCase()) ? code.trim().toUpperCase() : undefined,
    diagnoses: diagnoses.map((value) => value.trim().toUpperCase()).filter((value) => diagnosisPattern.test(value)),
    units: units !== undefined && Number.isSafeInteger(units) && units > 0 ? units : undefined,
    npi, phq9: phq !== undefined && Number(phq) <= 27 ? Number(phq) : undefined,
    completedPtWeeks: typeof weeks === "number" && Number.isSafeInteger(weeks) ? weeks : undefined,
    ptEvidence: noPt ? range(noPt) : pt ? range(pt) : undefined,
    progressiveDeficit: Boolean(neuro && objective && !excluded),
    neuroEvidence: neuro && objective && !excluded ? range(neuro) : undefined,
    preventive,
    lastScreening: screenDate && isDate(screenDate) ? screenDate : undefined,
    attendance: Boolean(attendance),
    persistentSymptoms: Boolean(persistentSymptoms),
    advancedJointDisease: /\bend-stage osteoarthritis\b/i.test(safeText) && /\bbone-on-bone\b/i.test(safeText),
    criterionEvidence: {
      attendance: attendance ? range(attendance) : undefined,
      persistentSymptoms: persistentSymptoms ? range(persistentSymptoms) : undefined,
      advancedJointDisease: jointDisease ? range(jointDisease) : undefined,
      preventive: preventive && screeningRisk ? range(screeningRisk) : undefined,
    },
  };
}
