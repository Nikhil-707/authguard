import { BookOpen, ChevronRight } from "lucide-react";
import { experiments, initialSimulation, simulationScenarios, type Simulation } from "../data/simulation";

const therapyGuides = {
  lumbar: { question: "Does the note document enough physical therapy?",
    guide: "Keep one requested unit. Review with zero completed weeks, then enter six and review again. Look for 0 / 6 and 6 / 6 in the Physical therapy minimum row. An order alone counts as zero completed weeks." },
  knee: { question: "Do four weeks of therapy have supporting records?",
    guide: "Enter four weeks and one unit. Review with the attendance record unchecked, then attach it and repeat. The PT minimum can be met while the attendance requirement is still missing." },
};
const guides = { ...therapyGuides, ...experiments };
const scenarioIds = Object.keys(guides) as Simulation["scenario"][];

export function SimulationEditor({ value, change, valid, busy, lastReview }: {
  value: Simulation; change: (next: Simulation) => void; valid: boolean; busy: boolean; lastReview?: string;
}) {
  const guide = guides[value.scenario];
  const experiment = "option" in value ? experiments[value.scenario] : undefined;
  const maxUnits = experiment ? 500 : 20;
  return <section className="simulation-fields" aria-labelledby="experiment-title">
    <div className="experiment-intro"><BookOpen size={19} aria-hidden="true" /><div>
      <h3 id="experiment-title">Explore a payer decision</h3>
      <p>Review the starting values. Change one input and review again to see which check changes.</p>
    </div></div>
    <details className="experiment-catalog"><summary>Browse all {scenarioIds.length} experiments</summary>
      <div>{scenarioIds.map((id) => <button type="button" key={id} aria-pressed={id === value.scenario}
        onClick={(event) => { if (id !== value.scenario) change(initialSimulation(id));
          event.currentTarget.closest("details")?.removeAttribute("open");
          document.getElementById("simulation-procedure")?.focus(); }}>
        <span><strong>{simulationScenarios[id].label}</strong><small>{guides[id].question}</small></span><ChevronRight size={14} />
      </button>)}</div>
    </details>
    <label htmlFor="simulation-procedure">Procedure</label>
    <select id="simulation-procedure" value={value.scenario} onChange={(event) => {
      const id = scenarioIds.find((candidate) => candidate === event.target.value);
      if (id) change(initialSimulation(id));
    }}>
      {scenarioIds.map((id) => <option key={id} value={id}>{simulationScenarios[id].label}</option>)}
    </select>
    <div className="experiment-guide"><strong>{guide.question}</strong><p>{guide.guide}</p></div>
    {"option" in value && experiment && experiment.options.length > 1 && <label>{experiment.control}
      <select aria-label={experiment.control} value={value.option} onChange={(e) => change({ ...value, option: Number(e.target.value) })}>
        {experiment.options.map((option, i) => <option key={option.label} value={i}>{option.label}</option>)}
      </select></label>}
    {value.scenario !== "coverage" && value.scenario !== "routing" && <div className="input-grid">
      {"weeks" in value && <label>Completed PT weeks<input type="number" min={0} max={52} required value={Number.isNaN(value.weeks) ? "" : value.weeks}
        onChange={(e) => change({ ...value, weeks: e.target.valueAsNumber })} /></label>}
      <label>Requested units<input type="number" min={1} max={maxUnits} required value={Number.isNaN(value.units) ? "" : value.units}
        onChange={(e) => change({ ...value, units: e.target.valueAsNumber })} /></label>
    </div>}
    {value.scenario === "knee" && <label className="checkbox"><input type="checkbox" disabled={!(value.weeks > 0)}
      checked={value.weeks > 0 && value.attendance} onChange={(e) => change({ ...value, attendance: e.target.checked })} /> PT attendance record attached</label>}
    {!valid && <p role="alert">Use whole numbers: 1–{maxUnits} requested units{"weeks" in value && " and 0–52 completed weeks"}.</p>}
    {lastReview && <p className="experiment-last">Last completed review · <strong>{lastReview}</strong></p>}
    <button className="button primary run-simulation" type="submit" disabled={!valid || busy}>{busy ? "Reviewing…" : "Review referral"}</button>
    <p>Synthetic policy exercise · draft kept in this tab until reload.</p>
  </section>;
}
