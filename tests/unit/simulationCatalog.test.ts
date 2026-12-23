import { expect, it } from "vitest";
import { loadFixtures } from "../../src/data/fixtures";
import { simulationIntake, simulationSchema, type Simulation } from "../../src/data/simulation";
import { assessIntake } from "../../src/engine/triage";
import type { Verdict } from "../../src/domain/types";

const fixtures = loadFixtures();
const examples: [Simulation, Verdict, string][] = [
  [{ scenario: "lumbar", weeks: 0, attendance: false, units: 1 }, "DOCUMENTATION_DEFICIENT", "PT_MINIMUM"],
  [{ scenario: "lumbar", weeks: 6, attendance: false, units: 1 }, "CRITERIA_SATISFIED", "PT_MINIMUM"],
  [{ scenario: "knee", weeks: 4, attendance: false, units: 1 }, "DOCUMENTATION_DEFICIENT", "PT_ATTENDANCE_REQUIRED"],
  [{ scenario: "knee", weeks: 4, attendance: true, units: 1 }, "CRITERIA_SATISFIED", "PT_ATTENDANCE_REQUIRED"],
  [{ scenario: "screening", option: 0, units: 1 }, "FAST_TRACK_APPROVED", "UNIT_CAP"],
  [{ scenario: "screening", option: 1, units: 1 }, "DOCUMENTATION_DEFICIENT", "UNIT_CAP"],
  [{ scenario: "screening", option: 2, units: 1 }, "DOCUMENTATION_DEFICIENT", "UTILIZATION_HISTORY_REQUIRED"],
  [{ scenario: "infusion", option: 0, units: 300 }, "CRITERIA_SATISFIED", "REMS_ENROLLMENT_CURRENT"],
  [{ scenario: "infusion", option: 0, units: 301 }, "DOCUMENTATION_DEFICIENT", "UNIT_CAP"],
  [{ scenario: "infusion", option: 1, units: 300 }, "DOCUMENTATION_DEFICIENT", "REMS_VERIFICATION_REQUIRED"],
  [{ scenario: "infusion", option: 2, units: 300 }, "DOCUMENTATION_DEFICIENT", "REMS_NOT_ENROLLED"],
  [{ scenario: "coverage", option: 0, units: 1 }, "CRITERIA_SATISFIED", "COVERAGE_ACTIVE"],
  [{ scenario: "coverage", option: 1, units: 1 }, "INELIGIBLE_MEMBER", "COVERAGE_TERMINATED"],
  [{ scenario: "exception", option: 0, units: 1 }, "DOCUMENTATION_DEFICIENT", "PT_MINIMUM"],
  [{ scenario: "exception", option: 1, units: 1 }, "CRITERIA_SATISFIED", "PT_MINIMUM"],
  [{ scenario: "routing", option: 0, units: 1 }, "OBSOLETE_CODE_REDIRECT", "PROCEDURE_OBSOLETE"],
  [{ scenario: "routing", option: 1, units: 1 }, "ESCALATE_UNKNOWN_CPT", "NO_PROCEDURE_POLICY"],
  [{ scenario: "units", option: 0, units: 12 }, "CRITERIA_SATISFIED", "UNIT_CAP"],
  [{ scenario: "units", option: 0, units: 13 }, "DOCUMENTATION_DEFICIENT", "UNIT_CAP"],
];
it.each(examples)("evaluates guided input %j as %s", (input, verdict, code) => {
  const { determination } = assessIntake(simulationIntake(simulationSchema.parse(input)), fixtures);
  expect(determination.verdict).toBe(verdict);
  expect(determination.criteria.map((item) => item.code)).toContain(code);
});
it("rejects choices outside the active experiment", () => {
  expect(simulationSchema.safeParse({ scenario: "units", option: 1, units: 12 }).success).toBe(false);
});
