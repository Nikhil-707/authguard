import { z } from "zod";
import { fixtureDate } from "./presets.ts";

const therapyScenarios = {
  lumbar: { label: "Lumbar MRI", memberId: "AG-002", code: "72148", diagnosis: "M54.16",
    indication: "Left leg radicular pain despite activity modification. Strength and sensation intact." },
  knee: { label: "Knee replacement", memberId: "SYN-001", code: "27447", diagnosis: "M17.11",
    indication: "End-stage osteoarthritis with bone-on-bone joint loss on standing films. Pain limits stairs and walking." },
} as const;

const therapySchema = z.strictObject({
  scenario: z.enum(["lumbar", "knee"]),
  weeks: z.number().int().min(0).max(52),
  units: z.number().int().min(1).max(20),
  attendance: z.boolean(),
});

type Option = { label: string; note: string; member?: string; date?: string; code?: string };
type Experiment = {
  label: string; code: string; diagnosis: string; memberId: string; question: string;
  guide: string; control: string; units: number; options: readonly Option[];
};

export const experiments = {
  screening: { label: "Screening mammogram", code: "77067", diagnosis: "Z12.31", memberId: "AG-007",
    question: "When does a repeat screen qualify?", guide: "Keep one unit. Compare the day before the 12-month boundary with the boundary itself. Check Requested units within cap: this fixture requires the previous screen to be more than a year earlier.",
    control: "Previous screening date", units: 1, options: [
      { label: "Dec 10, 2025 · more than one year", note: "Last screening mammogram was 2025-12-10." },
      { label: "Dec 11, 2025 · exactly one year", note: "Last screening mammogram was 2025-12-11." },
      { label: "No date on record", note: "Previous screening date unknown." }] },
  infusion: { label: "Infusion enrollment", code: "J2323", diagnosis: "G35", memberId: "AG-010",
    question: "Are both enrollment and units supported?", guide: "Start with current enrollment and 300 units. Raise units to 301 to see the cap fail. Restore 300 and switch to expired enrollment to see a separate verification requirement.",
    control: "Synthetic roster record", units: 300, options: [
      { label: "Current enrollment", note: "Infusion requested." }, { label: "Verification expired", note: "Infusion requested.", member: "AG-011" },
      { label: "Not enrolled", note: "Infusion requested.", member: "AG-012" }] },
  coverage: { label: "Coverage end date", code: "72148", diagnosis: "M54.16", memberId: "AG-005",
    question: "Is the member covered on the service date?", guide: "The member has eight documented PT weeks and coverage through November 30. Move the service one day later. Member eligibility changes before the clinical criteria are evaluated.",
    control: "Requested service date", units: 1, options: [
      { label: "Nov 30 · last covered day", date: "2026-11-30", note: "8 weeks of completed PT." },
      { label: "Dec 1 · day after termination", date: "2026-12-01", note: "8 weeks of completed PT." }] },
  exception: { label: "Neurological exception", code: "72148", diagnosis: "M54.16", memberId: "AG-003",
    question: "What evidence can waive the PT minimum?", guide: "With one unit and no completed PT, compare a normal exam with documented progressive weakness. Inspect the PT row for Missing or Waived and read the evidence beside it.",
    control: "Documented examination", units: 1, options: [
      { label: "Normal strength", note: "No PT completed. Strength and sensation intact." },
      { label: "Progressive foot drop with measured decline", note: "No PT completed. Clinical examination documents progressive right foot drop. Today ankle dorsiflexion is 2/5, down from 4/5 at last week's visit." }] },
  routing: { label: "Procedure code routing", code: "97001", diagnosis: "M54.16", memberId: "AG-002",
    question: "Should the office correct the code or request manual review?", guide: "Compare the retired code with the unlisted procedure. Read the next action: correcting an obsolete code and escalating an unmapped procedure are different workflows.",
    control: "Submitted procedure", units: 1, options: [
      { label: "97001 · retired code", note: "Prior authorization requested." },
      { label: "22856 · no mapped procedure policy", code: "22856", note: "Prior authorization requested." }] },
  units: { label: "Spravato unit limit", code: "G2082", diagnosis: "F33.2", memberId: "SYN-007",
    question: "What happens one unit above the plan limit?", guide: "Review 12 units, then request 13. Look for the requested and maximum units in the criteria table and open the information request when the cap is exceeded.",
    control: "Encounter", units: 12, options: [{ label: "Single supervised session", note: "Request for a single supervised session." }] },
} satisfies Record<string, Experiment>;

export const simulationScenarios = { ...therapyScenarios, ...experiments };
const experimentSchema = z.strictObject({
  scenario: z.enum(Object.keys(experiments) as [keyof typeof experiments, ...(keyof typeof experiments)[]]),
  option: z.number().int().nonnegative(), units: z.number().int().min(1).max(500),
}).refine((s) => s.option < experiments[s.scenario].options.length);
export const simulationSchema = z.union([therapySchema, experimentSchema]);
export type Simulation = z.infer<typeof simulationSchema>;

export function initialSimulation(scenario: Simulation["scenario"]): Simulation {
  if (scenario === "knee" || scenario === "lumbar") return { scenario, units: 1, weeks: 0, attendance: false };
  return { scenario, units: experiments[scenario].units, option: 0 };
}

export function simulationIntake(simulation: Simulation) {
  if ("option" in simulation) {
    const experiment: Experiment = experiments[simulation.scenario];
    const choice = experiment.options[simulation.option];
    const date = choice.date ?? fixtureDate;
    const indication = simulation.scenario === "screening" ? "Routine bilateral screening for an asymptomatic, average-risk member. " : "";
    return { memberId: choice.member ?? experiment.memberId, form: { serviceDate: date },
      note: "Requested service " + date + " | CPT " + (choice.code ?? experiment.code) + " x" + simulation.units + " | ICD-10-CM " + experiment.diagnosis + "\n" + indication + choice.note };
  }
  const { scenario, weeks, units, attendance } = simulation;
  const { memberId, code, diagnosis, indication } = therapyScenarios[scenario];
  const therapy = weeks
    ? weeks + (weeks === 1 ? " week" : " weeks") + " of completed PT. Persistent symptoms despite PT."
    : "PT was ordered but has not started.";
  const note = [
    "Requested service " + fixtureDate + " | CPT " + code + " x" + units + " | ICD-10-CM " + diagnosis,
    [indication, therapy, attendance && weeks > 0 ? "PT attendance record attached." : "No PT attendance record attached."].join(" "),
  ].join("\n");
  return { note, memberId, form: { serviceDate: fixtureDate } };
}
