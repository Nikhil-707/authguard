import { isDate, payerKey, type ClinicalIntake } from "../domain/types.ts";

export const procedurePattern = /^(?:\d{5}|[A-Z]\d{4})(?:-[A-Z0-9]{1,8})?$/;
export const diagnosisPattern = /^[A-Z]\d[A-Z0-9](?:\.[A-Z0-9]{1,4})?$/;

export type StructuredOverrides = Pick<ClinicalIntake, "serviceDate" | "payer" | "procedure" | "units"> & {
  diagnoses?: string[];
};

const numberWords = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const count = "(\\d+|" + numberWords.join("|") + ")";
const ptPattern = new RegExp("\\b(?:" + count + "\\s+(?:documented\\s+)?weeks?\\s+of\\s+(?:(?:completed|supervised|documented)\\s+)*PT|(?:completed|documented)\\s+" + count + "\\s+weeks?\\s+of\\s+(?:supervised\\s+)?PT)\\b", "i");

const range = (match: RegExpExecArray) => [match.index, match.index + match[0].length] as const;
const statementBoundary = /[!?;\n]|\.(?=\s|$)/;
const nonAffirmed = /\b(?:no|not|never|den(?:y|ies|ied)|possible|suspected|if|rule out|history of|family history|mother|father|sister|brother|relative)\b/i;
const declined = /\b(?:declined|refused|cancell?ed|deferred)\b/i;

function isAffirmed(text: string, match: RegExpExecArray): boolean {
  const prefix = text.slice(0, match.index).split(statementBoundary).at(-1) ?? "";
  const suffix = text.slice(match.index + match[0].length).split(statementBoundary)[0];
  return !nonAffirmed.test(prefix) && !/\bwithout(?:\s+(?:any|evidence|signs|of))?\s*$/i.test(prefix)
    && !declined.test(suffix) && !/^\s+(?:(?:was|were|is|are)\s+)?(?:not|absent)\b/i.test(suffix);
}

export function clinicalParser(safeText: string, form: StructuredOverrides = {}): ClinicalIntake {
  const dos = form.serviceDate ?? /\b(?:requested (?:service|DOS)|date of service|DOS)\s*:?\s*(\d{4}-\d{2}-\d{2})\b/i.exec(safeText)?.[1];
  const procedure = /\b(?:CPT|HCPCS)[ \t]*:?[ \t]*([\w-]+)/i.exec(safeText);
  const candidateCode = (form.procedure ?? procedure?.[1])?.trim().toUpperCase();
  const code = candidateCode && procedurePattern.test(candidateCode) ? candidateCode : undefined;
  const payer = form.payer ?? /^\s*(?:payer|insurance)\s*:\s*([^\n|]+?)[ \t]*(?=\||$)/im.exec(safeText)?.[1];
  const diagnoses = form.diagnoses ?? [...safeText.matchAll(/\bICD-?10(?:-CM)?[ \t]*:?[ \t]*([A-Z]\d[\w.-]*(?:[ ,;]+[A-Z]\d[\w.-]*)*)/gi)]
    .flatMap((match) => match[1].split(/[ ,;]+/).map((token) => token.replace(/\.$/, "")));
  const procedureTail = procedure && procedurePattern.test(procedure[1].toUpperCase())
    ? safeText.slice(procedure.index + procedure[0].length) : "";
  const quantity = /^[ \t]+x[ \t]*(\d+(?:\.\d+)?)\b/i.exec(procedureTail)?.[1]
    ?? /\brequest(?:ed|ing)?[ \t]+(\d+(?:\.\d+)?)[ \t]+units\b/i.exec(safeText)?.[1];
  const units = form.units ?? (quantity && /^\d+$/.test(quantity) ? Number(quantity) : undefined);
  const npi = /\bNPI(?: parser sample)?\s*:?\s*(\d{10})\b/i.exec(safeText)?.[1];
  const phq = /\bPHQ-9(?: score)?\s*:?\s*(\d{1,2})\b/i.exec(safeText)?.[1];
  const pt = ptPattern.exec(safeText);
  const noPt = /\b(?:PT was ordered but has not started|no PT completed)\b/i.exec(safeText);
  const ptQualifier = pt ? safeText.slice(Math.max(0, pt.index - 45), pt.index).split(/[.!?\n]/).at(-1) ?? "" : "";
  const ptSuffix = pt ? safeText.slice(pt.index + pt[0].length, pt.index + pt[0].length + 35) : "";
  const prospectivePt = /\b(?:no|not|plan(?:ned|s)?|recommend(?:ed|s)?|order(?:ed|s)?|needs?|requires?|declined|refused|deferred)\b[^.!?\n]{0,24}$/i.test(ptQualifier)
    || /^\s+(?:(?:was|were|is|are)\s+)?(?:ordered|planned|recommended|required|declined|refused|deferred)\b/i.test(ptSuffix);
  const ptCount = prospectivePt ? undefined : pt?.[1] ?? pt?.[2];
  const weeks = noPt ? (pt ? undefined : 0) : ptCount && (
    /^\d+$/.test(ptCount) ? Number(ptCount) : numberWords.indexOf(ptCount.toLowerCase()));
  const neuro = /\b(?:progressive|new)\s+(?:(?:right|left|objective|focal)\s+)*(?:foot drop|weakness|neurological deficit)\b/i.exec(safeText);
  const objective = neuro && isAffirmed(safeText, neuro) && hasObjectiveExam(safeText, neuro);
  const screenDates = new Set([...safeText.matchAll(/\blast screening mammogram (?:was|on)[ \t]+(\d{4}-\d{2}-\d{2})\b/gi)]
    .map((match) => match[1]));
  const screenDate = screenDates.size === 1 ? screenDates.values().next().value : undefined;
  const attendance = /(?<!\bno )\b(?:attendance log|PT attendance record)(?: and discharge summary)?(?: (?:is|was|are|were))? attached\b/i.exec(safeText);
  const persistentSymptoms = /\bpersistent symptoms despite PT\b/i.exec(safeText);
  const jointDisease = /\bend-stage osteoarthritis with bone-on-bone joint loss\b/i.exec(safeText);
  const screeningRisk = /\basymptomatic,?\s+average-risk\b/i.exec(safeText);
  const routineScreen = /\broutine bilateral screening\b/i.exec(safeText);
  const preventive = Boolean(routineScreen && screeningRisk && isAffirmed(safeText, routineScreen) && isAffirmed(safeText, screeningRisk));
  const symptoms = Boolean(persistentSymptoms && isAffirmed(safeText, persistentSymptoms));
  const jointFinding = Boolean(jointDisease && isAffirmed(safeText, jointDisease));

  return {
    serviceDate: dos && isDate(dos) ? dos : undefined,
    payer: payer ? payerKey(payer) : undefined,
    procedure: code,
    diagnoses: [...new Set(diagnoses.map((value) => value.trim().toUpperCase()).filter((value) => diagnosisPattern.test(value)))],
    units: units !== undefined && Number.isSafeInteger(units) && units > 0 ? units : undefined,
    npi, phq9: phq !== undefined && Number(phq) <= 27 ? Number(phq) : undefined,
    completedPtWeeks: typeof weeks === "number" && Number.isSafeInteger(weeks) ? weeks : undefined,
    ptEvidence: noPt ? range(noPt) : pt ? range(pt) : undefined,
    progressiveDeficit: Boolean(objective),
    neuroEvidence: objective ? range(neuro) : undefined,
    preventive,
    lastScreening: screenDate && isDate(screenDate) ? screenDate : undefined,
    attendance: Boolean(attendance),
    persistentSymptoms: symptoms,
    advancedJointDisease: jointFinding,
    criterionEvidence: {
      attendance: attendance ? range(attendance) : undefined,
      persistentSymptoms: symptoms && persistentSymptoms ? range(persistentSymptoms) : undefined,
      advancedJointDisease: jointFinding && jointDisease ? range(jointDisease) : undefined,
      preventive: preventive && screeningRisk ? range(screeningRisk) : undefined,
    },
  };
}

function hasObjectiveExam(text: string, finding: RegExpExecArray): boolean {
  const tail = text.slice(finding.index + finding[0].length, finding.index + finding[0].length + 170);
  const [sameStatement, nextStatement] = tail.split(statementBoundary, 2);
  const exam = /^\s*(?:today\b|(?:current|today's) exam\b)/i.test(nextStatement ?? "") ? nextStatement : "";
  return [sameStatement, exam].some((statement) => {
    const score = /\b(?:dorsiflexion|strength)\s+(?:is\s+)?[0-4]\/5\b/i.exec(statement);
    return score !== null && isAffirmed(statement, score);
  });
}
