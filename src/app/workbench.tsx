"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  ArrowRight, CalendarDays, Check, ChevronDown, ClipboardCheck,
  ClipboardCopy, FileText, Fingerprint, KeyRound, LockKeyhole,
  Plus, Search, ShieldCheck, ShieldAlert, SquareStack,
} from "lucide-react";
import { fixtureDate, stage3Presets, syntheticAuthorizations } from "../data/presets";
import { simulationIntake, simulationScenarios, simulationSchema, type Simulation } from "../data/simulation";
import { healthResponseSchema, policiesResponseSchema, type PoliciesResponse } from "../contracts/status";
import type { Check as Criterion, PolicyRule, Verdict } from "../domain/types";
import type { AuditLogEntry } from "../engine/auditLedger";
import { clinicalParser } from "../engine/clinicalParser";
import { injectionGuard } from "../security/injectionGuard";
import { phiFirewall, type RedactionManifest } from "../security/phiFirewall";
import { createTriageSession, type TriageResponse } from "./triageSession";
import referralPhoto from "./referral-coordinators.webp";
import policyPhoto from "./payer-review.webp";
import expiryPhoto from "./renewal-planner.webp";
import { expiryEditsSchema, workspaceSchema } from "../contracts/workspace";
import { SimulationEditor } from "./SimulationEditor";

const tabs = [
  { label: "Referrals", icon: FileText },
  { label: "Payer rules", icon: SquareStack },
  { label: "Expiring authorizations", icon: CalendarDays },
  { label: "Audit history", icon: Fingerprint },
];
const verdictLabels: Record<Verdict, [string, string]> = {
  CRITERIA_SATISFIED: ["Criteria satisfied", "green"],
  FAST_TRACK_APPROVED: ["Fast-track approved", "green"],
  DOCUMENTATION_DEFICIENT: ["Documentation needed", "amber"],
  INELIGIBLE_MEMBER: ["Member ineligible", "red"],
  OBSOLETE_CODE_REDIRECT: ["Obsolete code redirect", "amber"],
  SECURITY_QUARANTINED: ["Security quarantined", "red"],
  ESCALATE_UNKNOWN_CPT: ["Escalate unknown CPT", "amber"],
};
const statusLabels: Record<Criterion["status"], [string, string]> = {
  pass: ["Met", "green"], fail: ["Missing", "red"], unknown: ["Unverified", "amber"],
  waived: ["Waived", "green"], skipped: ["Skipped", "neutral"],
};
const criterionLabels: Record<string, string> = {
  PT_MINIMUM: "Physical therapy minimum", UNIT_CAP: "Requested units within cap",
  COVERAGE_ACTIVE: "Coverage on service date", COVERAGE_TERMINATED: "Coverage terminated",
  COVERAGE_NOT_EFFECTIVE: "Coverage effective date", PREVENTIVE_INDICATION: "Preventive indication",
  PT_ATTENDANCE_REQUIRED: "PT attendance record", JOINT_DISEASE_EVIDENCE_REQUIRED: "Joint disease documented",
  PERSISTENT_SYMPTOMS_REQUIRED: "Persistent symptoms", PROCEDURE_OBSOLETE: "Obsolete procedure",
  OBJECTIVE_NEUROLOGICAL_FINDING_REQUIRED: "Objective neurological finding",
};
const sampleLabels = [
  ["Knee replacement", "Payer-specific rule"], ["Lumbar MRI", "Incomplete physical therapy"],
  ["Terminated plan", "Coverage and procedure code"], ["Brain MRI", "Suspicious approval note"],
  ["Screening mammogram", "Preventive screening"], ["Lumbar MRI with foot drop", "Policy exception"],
  ["Spravato", "Requested units"], ["Cervical disc arthroplasty", "Unlisted procedure"],
] as const;
const simulationLimit = 20;

const nextAction: Record<Verdict, string> = {
  CRITERIA_SATISFIED: "Review the matched evidence before continuing with the payer.",
  FAST_TRACK_APPROVED: "Confirm the screening details before continuing with the payer.",
  DOCUMENTATION_DEFICIENT: "Ask the referring office for the information listed below.",
  INELIGIBLE_MEMBER: "Confirm coverage for the date of service before proceeding.",
  OBSOLETE_CODE_REDIRECT: "Ask the referring office to confirm the procedure code.",
  SECURITY_QUARANTINED: "Confirm the referral with the originating office before resubmitting.",
  ESCALATE_UNKNOWN_CPT: "Route this referral for manual policy review.",
};

function Badge({ label, tone = "neutral" }: { label: string; tone?: string }) {
  return <span className={"badge " + tone}><span className="status-dot" />{label}</span>;
}

function VerdictBadge({ verdict }: { verdict: Verdict }) {
  const [label, tone] = verdictLabels[verdict];
  return <Badge label={label} tone={tone} />;
}

function titleCase(code: string) {
  const label = code.toLowerCase().replaceAll("_", " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function errorLabel(error: unknown) {
  const code = error instanceof Error ? error.message : "";
  const labels: Record<string, string> = {
    UNAUTHORIZED: "Reviewer credential rejected. Unlock with the configured installation token.",
    REVIEWER_CONFIGURATION_REQUIRED: "Configure the local reviewer token and audit signing key before running triage.",
    INVALID_TRIAGE_INPUT: "Check the required note, member reference, and service date.",
    POLICY_VERSION_CONFLICT: "The policy snapshot changed. Review the current policy and resubmit.",
    PREDECESSOR_CONFLICT: "The audit predecessor does not match the signed session head.",
    AUDIT_CHAIN_LIMIT: "This session has reached 500 signed decisions. Start a new session to continue.",
    AUDIT_SCHEMA_CONFLICT: "This session uses an older receipt format. Start a new session to continue.",
    AUDIT_STORAGE_UNAVAILABLE: "The audit store is unavailable. Retry this request after storage is restored.",
    RATE_LIMITED: "Request limit reached. Wait and try again.",
  };
  return labels[code] ?? "Unable to complete the request. Check the connection and try again.";
}

export function Workbench() {
  const [tab, setTab] = useState(0);
  const [preset, setPreset] = useState<string>(stage3Presets[0].id);
  const [draftNote, setNote] = useState<string>(stage3Presets[0].note);
  const [draftMemberId, setMemberId] = useState<string>(stage3Presets[0].memberId);
  const [workspace, setWorkspace] = useState(false);
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<ReturnType<typeof workspaceSchema.parse>>([]);
  const [simulations, setSimulations] = useState<Simulation[]>([]);
  const [activeSimulation, setActiveSimulation] = useState<number>();
  const [lastRuns, setLastRuns] = useState<Record<number, { scenario: string; label: string; previous?: string }>>({});
  const [date, setDate] = useState(fixtureDate);
  const [policyDate, setPolicyDate] = useState(fixtureDate);
  const [rawView, showRaw] = useState(false);
  const [result, setResult] = useState<TriageResponse>();
  const [busy, setBusy] = useState(false);
  const [health, setHealth] = useState("checking");
  const [demo, setDemo] = useState(false);
  const [policyResponse, setPolicyResponse] = useState<{
    asOf: string;
    snapshot?: PoliciesResponse;
  }>();
  const [access, setAccess] = useState(false);
  const [appeal, setAppeal] = useState(false);
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");
  const [chain, setChain] = useState<AuditLogEntry[]>([]);
  const [verification, setVerification] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [radarDate, setRadarDate] = useState(fixtureDate);
  const simulation = activeSimulation === undefined ? undefined : simulations[activeSimulation];
  const lastRun = activeSimulation === undefined ? undefined : lastRuns[activeSimulation];
  const viewPhoto = [referralPhoto, policyPhoto, expiryPhoto][tab];
  const validSimulation = simulation && simulationSchema.safeParse(simulation).success;
  const simulatedIntake = simulation && simulationIntake(simulation);
  const note = simulatedIntake?.note ?? draftNote;
  const memberId = simulatedIntake?.memberId ?? draftMemberId;
  const serviceDate = simulatedIntake?.form.serviceDate ?? date;
  const snapshotDate = tab === 1 ? policyDate : serviceDate;
  const currentPolicy = policyResponse?.asOf === snapshotDate ? policyResponse : undefined;
  const snapshot = currentPolicy?.snapshot;
  const policyFailed = Boolean(currentPolicy && !snapshot);
  const session = useRef<ReturnType<typeof createTriageSession> | null>(null);
  const pendingRequest = useRef<{ requestRef: string; expectedPolicyVersion?: string } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const tabButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const preview = useMemo(() => {
    const redacted = phiFirewall(note);
    const guarded = injectionGuard(redacted.text);
    return { ...guarded, redactions: redacted.manifest.redactions, tokens: clinicalParser(guarded.safeText) };
  }, [note]);

  useEffect(() => {
    const abort = new AbortController();
    fetch("/api/health", { signal: abort.signal })
      .then((response) => response.json())
      .then((body: unknown) => {
        if (abort.signal.aborted) return;
        const status = healthResponseSchema.parse(body);
        setDemo(status.mode === "demo");
        setHealth(status.status);
      })
      .catch(() => { if (!abort.signal.aborted) setHealth("degraded"); });
    return () => abort.abort();
  }, []);

  useEffect(() => {
    if (!snapshotDate) return;
    const abort = new AbortController();
    fetch("/api/policies?asOf=" + encodeURIComponent(snapshotDate), { signal: abort.signal })
      .then((response) => {
        if (!response.ok) throw Error("POLICY_LOAD_FAILED");
        return response.json();
      })
      .then((body: unknown) => {
        if (abort.signal.aborted) return;
        const snapshot = policiesResponseSchema.parse(body);
        if (snapshot.asOf !== snapshotDate) throw Error("POLICY_DATE_MISMATCH");
        setPolicyResponse({ asOf: snapshotDate, snapshot });
      })
      .catch(() => { if (!abort.signal.aborted) setPolicyResponse({ asOf: snapshotDate }); });
    return () => abort.abort();
  }, [snapshotDate]);

  useEffect(() => {
    if (window.location.origin !== "http://127.0.0.1:3100") return;
    const abort = new AbortController();
    fetch("/api/workspace", { signal: abort.signal }).then(async (response) => {
      if (response.status === 404) return;
      if (!response.ok) throw new Error();
      const saved = workspaceSchema.parse(await response.json());
      const drafts: Simulation[] = [];
      for (const item of saved) drafts[item.slot] = item.simulation;
      setSimulations(drafts);
      setHistory(saved);
      setWorkspace(true);
    }).catch(() => { if (!abort.signal.aborted) setFailure("Could not load the local workspace."); });
    return () => abort.abort();
  }, []);

  async function saveSimulation(slot: number, draft: Simulation) {
    const response = await fetch("/api/workspace", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slot, simulation: draft }),
    });
    if (!response.ok) throw new Error("WORKSPACE_SAVE_FAILED");
  }

  async function saveDraft() {
    if (activeSimulation === undefined || !simulation || !validSimulation) return;
    setSaving(true);
    setFailure("");
    setNotice("");
    try {
      await saveSimulation(activeSimulation, simulation);
      setNotice("Simulation saved on this computer.");
    } catch {
      setFailure("Could not save the simulation. Try again.");
    } finally { setSaving(false); }
  }

  function clearDecision() {
    setResult(undefined);
    setFailure("");
    setNotice("");
    pendingRequest.current = null;
  }

  function loadPreset(id: string) {
    const selected = stage3Presets.find((item) => item.id === id);
    if (!selected) return;
    if (!preset && note.trim() && !window.confirm("Replace the edited referral with this synthetic preset?")) return;
    clearDecision();
    setActiveSimulation(undefined);
    setPreset(id);
    setNote(selected.note);
    setMemberId(selected.memberId);
    setDate(fixtureDate);
    showRaw(false);
  }

  function openSimulation(index: number) {
    clearDecision();
    setActiveSimulation(index);
    setDate(fixtureDate);
    showRaw(false);
    setAppeal(false);
  }

  function addSimulation() {
    if (simulations.length >= simulationLimit) return;
    setSimulations([...simulations, { scenario: "lumbar", weeks: 0, units: 1, attendance: false }]);
    openSimulation(simulations.length);
  }

  function updateSimulation(next: Simulation) {
    clearDecision();
    setSimulations((items) => items.map((item, index) => index === activeSimulation ? next : item));
  }

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>) {
    const directions = { ArrowLeft: -1, ArrowRight: 1 };
    const increment = directions[event.key as keyof typeof directions];
    const target = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1
      : increment ? (tab + increment + tabs.length) % tabs.length : undefined;
    if (target === undefined) return;
    event.preventDefault();
    setTab(target);
    tabButtons.current[target]?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || saving || (simulation && !validSimulation)) return;
    if (!session.current && demo) session.current = createTriageSession();
    if (!session.current) { dialog.current?.showModal(); return; }
    setBusy(true);
    setFailure("");
    setNotice("");
    setResult(undefined);
    pendingRequest.current ??= { requestRef: crypto.randomUUID(), expectedPolicyVersion: snapshot?.version };
    try {
      if (workspace && activeSimulation !== undefined && simulation) await saveSimulation(activeSimulation, simulation);
      const response = await session.current.submit({
        note, memberId: memberId.trim() || undefined, form: { serviceDate },
        ...pendingRequest.current, appeal, presetId: preset, simulation,
        workspaceSlot: workspace ? activeSimulation : undefined,
      });
      setResult(response);
      if (workspace && activeSimulation !== undefined && simulation) {
        const entry = { requestRef: response.auditEntry.requestRef, simulation, verdict: response.determination.verdict, policyVersion: response.auditEntry.policyVersion };
        setHistory((items) => [...items.filter((item) => item.slot !== activeSimulation), { slot: activeSimulation, simulation,
          reviews: [entry, ...(items.find((item) => item.slot === activeSimulation)?.reviews ?? []).filter((review) => review.requestRef !== entry.requestRef)] }]);
      }
      if (activeSimulation !== undefined && simulation) {
        setLastRuns((runs) => {
          const prior = runs[activeSimulation];
          return { ...runs, [activeSimulation]: { scenario: simulation.scenario,
            label: verdictLabels[response.determination.verdict][0], previous: prior?.scenario === simulation.scenario ? prior.label : undefined } };
        });
      }
      setChain(session.current.getEntries());
      setVerification("");
      pendingRequest.current = null;
    } catch (error) {
      setFailure(errorLabel(error));
    } finally {
      setBusy(false);
    }
  }

  function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get("reviewer");
    if (typeof value !== "string" || value.trim().length < 32) return;
    session.current = createTriageSession(value.trim());
    setAccess(true);
    event.currentTarget.reset();
    dialog.current?.close();
    clearDecision();
    setNotice("Credential loaded for this tab. Run triage to continue.");
  }

  async function verifyChain(simulateTamper = false) {
    const activeSession = session.current;
    if (!activeSession || verifying) return;
    const head = activeSession.getHead();
    const isCurrent = () => session.current === activeSession && activeSession.getHead() === head;
    setVerifying(true);
    try {
      const verified = await activeSession.verify(simulateTamper);
      if (!isCurrent()) return;
      if (simulateTamper) {
        setVerification(!verified.valid && verified.reason === "INVALID_AUDIT_ENTRY"
          ? "Tampering detected at receipt " + ((verified.failedIndex ?? 0) + 1) + ". The original ledger is intact."
          : "The verifier did not detect the simulated change.");
      } else {
        setVerification(verified.valid ? "Chain verified. All signatures and links match." : "Chain integrity check failed.");
      }
    } catch {
      if (isCurrent()) setVerification("Audit verification is unavailable. The session receipts are retained.");
    } finally {
      setVerifying(false);
    }
  }

  function downloadAudit() {
    if (!session.current || !chain.length) return;
    const exportData = session.current.exportAudit();
    const url = URL.createObjectURL(new Blob([JSON.stringify(exportData, null, 2) + "\n"], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "authguard-audit-" + exportData.chainId + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice(label + " copied.");
    } catch {
      setNotice("Clipboard unavailable. Select and copy the text manually.");
    }
  }

  return (
    <main className="workbench">
      <header className="topbar">
        <div className="brand">
          {/* eslint-disable-next-line @next/next/no-img-element -- Local SVG with fixed dimensions and no inline styles. */}
          <img className="brand-icon" src="/icon.svg" width={39} height={39} alt="" />
          <div><strong>AuthGuard</strong><small>Prior authorization workbench</small></div>
        </div>
        <div className="top-status">
          <Badge label={health === "ready" ? "System ready" : health === "setup_required" ? "Setup required" : health === "checking" ? "Checking system" : "System unavailable"}
            tone={health === "ready" ? "green" : health === "degraded" ? "red" : "amber"} />
          <span className="policy-count"><strong>{!snapshotDate || policyFailed ? "—" : snapshot?.activeCount ?? "—"}</strong> active payer policies</span>
          {demo ? <Badge label="Public synthetic demo" /> : <button className="button subtle unlock" type="button"
            disabled={health === "checking" || busy || chain.length > 0} onClick={() => dialog.current?.showModal()}>
            <KeyRound size={14} /> {chain.length ? "Credential loaded" : access ? "Update credential" : "Reviewer access"}
          </button>}
        </div>
      </header>

      <div className="workspace">
        <nav className="tabbar" role="tablist" aria-label="Workbench views">
          {tabs.map(({ label, icon: Icon }, index) => (
            <button key={label} id={"view-" + index} ref={(element) => { tabButtons.current[index] = element; }}
              type="button" role="tab" aria-selected={tab === index} aria-controls={"panel-" + index}
              tabIndex={tab === index ? 0 : -1} onClick={() => setTab(index)} onKeyDown={handleTabKey}>
              <Icon size={16} />{label}{index === 3 && chain.length > 0 && <span className="tab-count">{chain.length}</span>}
            </button>
          ))}
        </nav>
        <header className={"view-heading" + (viewPhoto ? " referral-heading" : "")}>
          <div><h1>{tabs[tab].label}</h1>
          <p>{["Check coverage and documentation before sending a referral to the payer.",
            "Find a rule by payer, procedure, or diagnosis and check when it applies.",
            "See which sample authorizations are coming up for renewal.",
            "Review and verify signed receipts from this session."][tab]}</p></div>
          {/* eslint-disable-next-line @next/next/no-img-element -- Pre-sized local WebP must render without inline styles. */}
          {viewPhoto && <img className="referral-photo" src={viewPhoto.src} width={viewPhoto.width} height={viewPhoto.height} alt="" />}
        </header>
        {notice && <div className="notice" role="status"><Check size={16} />{notice}</div>}
        {failure && <div className="notice danger" role="alert"><ShieldAlert size={16} />{failure}</div>}

        <div id="panel-0" role="tabpanel" aria-labelledby="view-0" hidden={tab !== 0}>
          <div className="cockpit">
            <aside className="panel case-list" aria-labelledby="referral-worklist">
              <div className="panel-heading"><div><h2 id="referral-worklist">Referral worklist</h2><p>{stage3Presets.length} example referrals</p></div></div>
              {demo && <div className="simulation-actions">
                <button type="button" className="button subtle" disabled={busy || simulations.length >= simulationLimit} onClick={addSimulation}>
                  <Plus size={16} /> New simulation
                </button>
                {simulations.length >= simulationLimit && <p>This tab has reached the {simulationLimit}-simulation limit.</p>}
              </div>}
              {simulations.length > 0 && <div className="simulation-queue">
                <h3>My simulations</h3>
                <div className="preset-grid">
                  {simulations.map((item, index) => <button key={index} type="button" className="preset"
                    aria-pressed={activeSimulation === index} disabled={busy} onClick={() => openSimulation(index)}>
                    <span><strong>{simulationScenarios[item.scenario].label}</strong><small>Simulation {index + 1}</small></span>
                    {activeSimulation === index && <Check size={15} aria-hidden="true" />}
                  </button>)}
                </div>
              </div>}
              <div className="preset-grid">
                {stage3Presets.map((item, index) => <button key={item.id} type="button" className="preset"
                  aria-label={item.label.startsWith(sampleLabels[index][0]) ? item.label : sampleLabels[index][0] + " · " + item.label}
                  aria-pressed={!simulation && preset === item.id} disabled={busy} onClick={() => loadPreset(item.id)}>
                  <span><strong>{sampleLabels[index][0]}</strong><small>{sampleLabels[index][1]}</small></span>
                  {!simulation && preset === item.id && <Check size={15} aria-hidden="true" />}
                </button>)}
              </div>
            </aside>
            <form className="panel intake" onSubmit={submit}>
              <fieldset disabled={busy}>
                <div className="panel-heading intake-heading">
                  <div><p className="section-label">{activeSimulation === undefined ? "Referral details" : "Simulation " + (activeSimulation + 1)}</p>
                    <h2>{simulation ? simulationScenarios[simulation.scenario].label : stage3Presets.find((item) => item.id === preset)?.label ?? "Edited referral"}</h2></div>
                  {!simulation && <button className="button primary" type="submit" disabled={!note.trim() || !date}>
                    {busy ? "Reviewing…" : "Review referral"} <ArrowRight size={15} />
                  </button>}
                </div>
                {result && <a className="result-link" href="#review-result">View review result <ArrowRight size={14} /></a>}
                <div className="panel-body">
                  {simulation && <SimulationEditor value={simulation} change={updateSimulation} valid={Boolean(validSimulation)}
                    busy={busy || saving} lastReview={lastRun?.scenario === simulation.scenario ? lastRun.label : undefined} />}
                  {workspace && simulation && <>
                    <button type="button" className="button subtle" disabled={!validSimulation || busy || saving} onClick={saveDraft}>
                      {saving ? "Saving…" : "Save simulation"}
                    </button>
                    <details className="saved-review-history" open>
                      <summary><span>Saved review history</span><span className="history-count">{history.find((item) => item.slot === activeSimulation)?.reviews.length ?? 0} reviews</span></summary>
                      <div className="saved-review-list">
                        {(history.find((item) => item.slot === activeSimulation)?.reviews ?? []).map((review, index) => {
                          const [verdict, detail] = verdictLabels[review.verdict];
                          return <div className="saved-review-item" key={review.requestRef}>
                            <div className="saved-review-index">{String(index + 1).padStart(2, "0")}</div>
                            <div className="saved-review-body">
                              <div className="saved-review-heading"><strong>{simulationScenarios[review.simulation.scenario].label}</strong><span className={`saved-review-status ${review.verdict.toLowerCase()}`}>{verdict}</span></div>
                              <p>{detail}</p>
                              <span className="saved-review-meta">Policy snapshot · {review.policyVersion}</span>
                            </div>
                          </div>;
                        })}
                        {!history.find((item) => item.slot === activeSimulation)?.reviews.length && <p className="saved-review-empty">Your completed reviews will appear here, with the decision and policy snapshot used.</p>}
                      </div>
                    </details>
                  </>}
                  <div className="input-grid">
                    <label>Member reference<input value={memberId} readOnly={demo} maxLength={40} pattern="[\w\-]{1,40}"
                      onChange={(event) => { clearDecision(); setMemberId(event.target.value); }} placeholder="Enter a roster reference" /></label>
                    <label>Date of service<input value={serviceDate} readOnly={demo} type="date" required
                      onChange={(event) => { clearDecision(); setDate(event.target.value); }} /></label>
                  </div>

                  <div className="editor-heading">
                    {rawView ? <label htmlFor="referral-note">Referral note</label> : <h3>Referral note</h3>}
                    <div className="segments" role="group" aria-label="Referral note display">
                      <button type="button" aria-pressed={rawView} onClick={() => showRaw(true)}>Raw</button>
                      <button type="button" aria-pressed={!rawView} onClick={() => showRaw(false)}><ShieldCheck size={13} /> PHI-sanitized</button>
                    </div>
                  </div>
                  {rawView
                    ? <textarea id="referral-note" value={note} readOnly={demo} maxLength={24000} rows={8} spellCheck={false}
                      onChange={(event) => { clearDecision(); setPreset(""); setNote(event.target.value); }} />
                    : <div id="sanitized-referral" className="note-preview" tabIndex={0} aria-label="PHI-sanitized referral" role="region">
                      <SanitizedNote text={simulation && !validSimulation ? "Complete the simulation fields to preview the referral." : preview.safeText} redactions={preview.redactions} />
                    </div>}
                  <div className="token-row">
                    {preview.tokens.procedure && <span>CPT/HCPCS <b>{preview.tokens.procedure}</b></span>}
                    {preview.tokens.diagnoses.map((code) => <span key={code}>ICD-10 <b>{code}</b></span>)}
                    {preview.tokens.npi && <span>NPI <b>{preview.tokens.npi}</b></span>}
                    <span className="token-redaction"><LockKeyhole size={12} /> {preview.redactions.length} redacted</span>
                  </div>
                  {preview.findings.length > 0 && <div className="threat" role="status"><ShieldAlert size={18} /><div>
                    <strong>Prompt injection detected</strong><p>Instruction-like content is isolated from clinical evaluation.</p>
                    <span>{preview.findings.map(titleCase).join(" · ")}</span>
                  </div></div>}
                </div>
                <div className="panel-footer">
                  <label className="checkbox"><input type="checkbox" checked={appeal}
                    onChange={(event) => { clearDecision(); setAppeal(event.target.checked); }} /> Include summary when criteria are met</label>
                </div>
              </fieldset>
            </form>

            <section id="review-result" tabIndex={-1} className="panel outcome" aria-busy={busy}>
              <div className="panel-heading">
                <h2>Review result</h2>
              </div>
              {result && simulation && lastRun?.previous && <p className="run-comparison">Previous review: {lastRun.previous} <span aria-hidden="true">→</span> Current: {lastRun.label}</p>}
              {result ? <Review result={result} evidence={preview.safeText} copy={copy} /> :
                <div className="panel-body" role="status">
                  <div className="empty-result"><div className="empty-icon"><ClipboardCheck size={27} /></div>
                    <h3>{busy ? "Evaluating referral" : "Ready to review"}</h3>
                    <p>Review this referral to see the coverage check, the applicable rule, and any missing documentation.</p>
                  </div>
                </div>}
            </section>
          </div>
        </div>
        <div id="panel-1" role="tabpanel" aria-labelledby="view-1" hidden={tab !== 1}>
          <PolicyMatrix rows={snapshot?.policies ?? []} date={policyDate} setDate={setPolicyDate} failed={policyFailed} loading={!snapshot} />
        </div>
        <div id="panel-2" role="tabpanel" aria-labelledby="view-2" hidden={tab !== 2}><Radar date={radarDate} setDate={setRadarDate} workspace={workspace} /></div>
        <div id="panel-3" role="tabpanel" aria-labelledby="view-3" hidden={tab !== 3}>
          <Ledger chain={chain} message={verification} verifying={verifying}
            verify={() => verifyChain()} simulate={() => verifyChain(true)} download={downloadAudit} />
        </div>
        <footer className="workspace-footer"><LockKeyhole size={14} /> Raw notes are excluded from packet exports and audit receipts.</footer>
      </div>

      <dialog ref={dialog} className="access-dialog" aria-labelledby="reviewer-access-heading">
        <form onSubmit={unlock}>
          <div className="panel-icon"><KeyRound size={19} /></div>
          <h2 id="reviewer-access-heading">Reviewer access</h2>
          <p>Enter the installation’s reviewer token. It stays in memory for this browser tab.</p>
          <label>Reviewer token<input autoComplete="off" name="reviewer" type="password" required minLength={32} autoFocus /></label>
          <div className="dialog-actions"><button type="button" className="button subtle" onClick={() => dialog.current?.close()}>Cancel</button>
            <button className="button primary" type="submit">Use credential</button></div>
        </form>
      </dialog>
    </main>
  );
}

function SanitizedNote({ text, redactions }: { text: string; redactions: RedactionManifest["redactions"] }) {
  const parts = [];
  let cursor = 0;
  for (const { sanitizedRange: [start, end], replacement } of redactions) {
    if (text.slice(start, end) !== replacement) continue;
    parts.push(text.slice(cursor, start), <mark key={start}>{replacement}</mark>);
    cursor = end;
  }
  parts.push(text.slice(cursor));
  return parts;
}

function Review({ result, evidence, copy }: {
  result: TriageResponse; evidence: string; copy: (text: string, label: string) => void;
}) {
  const { determination, packet, review, auditEntry, storage } = result;
  const selected = determination.clinicalPreview?.criteria ?? determination.criteria;
  const missing = selected.filter(({ status }) => status === "fail" || status === "unknown").length;
  return <div className="panel-body review" aria-live="polite">
    <div className={"decision " + verdictLabels[determination.verdict][1]}>
      <h3>{verdictLabels[determination.verdict][0]}</h3>
      <p>{nextAction[determination.verdict]}</p>
      {packet && <a href="#provider-packet">{packet.kind === "CRITERIA_SUMMARY" ? "View criteria summary" : "View information request"} <ArrowRight size={14} /></a>}
    </div>
    <div className="review-summary">
      <section><h3><CalendarDays size={16} /> Member eligibility</h3>
        <strong>{titleCase(determination.eligibility)}</strong>
        {review?.coverage && <span className="timeline"><time>{review.coverage.effective}</time><ArrowRight size={13} /><time>{review.coverage.termination}</time></span>}
        {review?.serviceDate && <small>Service date {review.serviceDate}</small>}
      </section>
      <section><h3><SquareStack size={16} /> Policy selection</h3>
        <strong>{review?.policy ? (review.policy.override ? "Payer-specific rule" : "Default rule") : "No rule selected"}</strong>
        {determination.ruleId && <small>{determination.ruleId}{review?.policy && " · " + review.policy.payer}</small>}
        {determination.redirect?.suggestedCode && <small>Synthetic redirect hint: {determination.redirect.suggestedCode}</small>}
      </section>
    </div>
    {determination.verdict === "SECURITY_QUARANTINED" && <div className="threat"><ShieldAlert size={17} /><div>
      <strong>Referral quarantined</strong><p>{determination.criteria.map(({ code }) => titleCase(code)).join(" · ")}</p>
      {determination.clinicalPreview && <span>Sanitized clinical preview only. Final determination is quarantined.</span>}
    </div></div>}
    <div className="section-heading"><h3>Medical necessity criteria</h3><span>{missing ? missing + " need attention" : "Checks recorded"}</span></div>
    <div className="table-wrap">
      <table className="criteria-table"><thead><tr><th scope="col">Criterion</th><th scope="col">Result</th><th scope="col">Evidence</th></tr></thead>
        <tbody>{selected.map((criterion) => {
          const [label, tone] = statusLabels[criterion.status];
          const matched = criterion.evidence ? evidence.slice(...criterion.evidence).trim() : "";
          const hint = criterion.code === "PT_MINIMUM" && review?.policy?.minPt !== undefined
            ? (review.completedPtWeeks ?? "Unverified") + " / " + review.policy.minPt + " weeks"
            : criterion.code === "UNIT_CAP" && review?.policy?.cap !== undefined ? review.units + " requested / " + review.policy.cap + " max"
              : criterion.code === "COVERAGE_ACTIVE" || criterion.code === "COVERAGE_TERMINATED" ? review?.serviceDate : undefined;
          return <tr key={criterion.code}><th scope="row">{criterionLabels[criterion.code] ?? titleCase(criterion.code)}</th>
            <td><Badge label={label} tone={tone} /></td><td>{[matched, hint].filter(Boolean).join(" · ") || "—"}</td></tr>;
        })}</tbody></table>
    </div>
    <section id="provider-packet" tabIndex={-1} className="result-block">
      <div className="section-heading"><h3><FileText size={16} />{packet?.kind === "CRITERIA_SUMMARY" ? "Criteria summary" : "Request for information"}</h3>
        {packet && <button type="button" className="button subtle small" onClick={() => copy(packet.letter, "Packet")}><ClipboardCopy size={14} /> Copy packet</button>}
      </div>
      {packet ? <pre>{packet.letter}</pre> : <p>{determination.verdict === "SECURITY_QUARANTINED" ? "Packet generation is blocked for quarantine." : "No information request is needed for this verdict."}</p>}
    </section>
    <details className="result-block receipt">
      <summary><Fingerprint size={16} /> Audit receipt</summary>
      <div className="section-heading"><h3>SHA-256 digest</h3>
        <button type="button" className="button subtle small" onClick={() => copy(JSON.stringify(auditEntry, null, 2), "Signed receipt")}><ClipboardCopy size={14} /> Copy</button></div>
      <code>{auditEntry.hash}</code>
      <p>Receipt #{auditEntry.sequence + 1} · Signed with Ed25519 · {storage === "synced" ? "Local copy synced" : storage === "sync_unavailable" ? "Local sync unavailable, session retained" : "Session retained"}</p>
    </details>
  </div>;
}

function PolicyMatrix({ rows, date, setDate, failed, loading }: {
  rows: (PolicyRule & { active: boolean })[]; date: string; setDate: (date: string) => void; failed: boolean; loading: boolean;
}) {
  const [search, setSearch] = useState("");
  const visible = rows.filter((rule) => [rule.id, rule.payer, rule.code, ...rule.diagnoses].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  return <section className="panel secondary-panel">
    <div className="panel-heading"><div className="panel-icon"><SquareStack size={20} /></div><div><h2>Policy rules</h2>
      <p>{rows.length} versioned fixture rules</p></div></div>
    <div className="panel-body">
      <div className="matrix-controls">
        <label>Search policies<span className="search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Payer, procedure, or diagnosis" /></span></label>
        <label>As of date<input value={date} type="date" onChange={(event) => { if (event.target.value) setDate(event.target.value); }} /></label>
      </div>
      {failed ? <p role="alert">Policy snapshot is unavailable.</p> : loading ? <p role="status">Loading policy rules…</p> : <>
        <div className="table-wrap"><table><thead><tr><th>Rule</th><th>Payer</th><th>Procedure / ICD-10</th><th>PT / Units</th><th>Validity</th><th>Action</th></tr></thead>
          <tbody>{visible.map((rule) => <tr key={rule.id}><th scope="row"><code>{rule.id}</code></th><td>{rule.payer}</td>
            <td>{rule.code === "*" ? "Any procedure" : <code>{rule.code}</code>}
              <small>{rule.diagnoses.map((diagnosis) => diagnosis === "*" ? "Any diagnosis"
                : diagnosis.endsWith("*") ? diagnosis.replace(/\.?\*$/, "") + " family" : diagnosis).join(", ")}</small></td>
            <td>{rule.minPt ? rule.minPt + " weeks PT" : rule.cap === undefined ? <span className="policy-muted">No PT or unit requirement</span> : null}
              {rule.cap !== undefined && (rule.minPt ? <small>{rule.cap} / {rule.period}</small> : <span>{rule.cap} / {rule.period}</span>)}</td>
            <td><Badge label={rule.active ? "Active" : "Inactive"} tone={rule.active ? "green" : "neutral"} /><small>{rule.through ? rule.from + " to " + rule.through : "From " + rule.from}</small></td>
            <td>{titleCase(rule.action)}</td></tr>)}</tbody></table></div>
        {visible.length === 0 && <p role="status">No policies match this search.</p>}
      </>}
    </div>
  </section>;
}

function Radar({ date, setDate, workspace }: { date: string; setDate: (date: string) => void; workspace: boolean }) {
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [status, setStatus] = useState<"loading" | "ready" | "failed" | "saving">("loading");

  useEffect(() => {
    if (!workspace) return;
    const controller = new AbortController();
    fetch("/api/workspace/authorizations", { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error();
      const saved = expiryEditsSchema.parse(await response.json());
      setEdits(Object.fromEntries(saved.map(({ reference, expiresOn }) => [reference, expiresOn])));
      setStatus("ready");
    }).catch(() => {
      if (!controller.signal.aborted) setStatus("failed");
    });
    return () => controller.abort();
  }, [workspace]);

  async function saveExpiry(event: FormEvent<HTMLFormElement>, reference: string) {
    event.preventDefault();
    const expiresOn = String(new FormData(event.currentTarget).get("expiresOn"));
    setStatus("saving");
    setNotice("");
    try {
      const response = await fetch("/api/workspace/authorizations", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ reference, expiresOn }),
      });
      if (!response.ok) throw new Error();
      setEdits((previous) => ({ ...previous, [reference]: expiresOn }));
      setNotice(reference + " expiration saved.");
    } catch {
      setNotice("Could not save the expiration date. Try again.");
    } finally {
      setStatus("ready");
    }
  }

  return <section className="panel secondary-panel">
    <div className="panel-heading"><div className="panel-icon"><CalendarDays size={20} /></div>
      <div><h2>Authorization expiry</h2><p>Synthetic authorization records</p></div></div>
    <div className="panel-body"><div className="matrix-controls radar-controls">
      <label>As of date<input value={date} type="date" onChange={(event) => setDate(event.target.value)} /></label></div>
      <div className="table-wrap">
      <table><thead><tr><th>Authorization</th><th>Payer</th><th>Procedure</th><th>Inclusive expiry</th><th>Status</th>{workspace && <th>Edit expiry</th>}</tr></thead>
        <tbody>{syntheticAuthorizations.map((auth) => {
          const expiresOn = edits[auth.reference] ?? auth.expiresOn;
          const days = Math.round((Date.parse(expiresOn) - Date.parse(date)) / 86_400_000);
          return <tr key={auth.reference}><th scope="row"><code>{auth.reference}</code></th><td>{auth.payer}</td>
            <td><code>{auth.procedure}</code></td><td>{expiresOn}</td><td>
              <Badge label={Number.isNaN(days) ? "Date required" : days < 0 ? "Expired" : days === 0 ? "Expires today" : days + " days left"}
                tone={Number.isNaN(days) ? "neutral" : days < 0 ? "red" : days <= 14 ? "amber" : "green"} /></td>{workspace && <td>
            <form onSubmit={(event) => void saveExpiry(event, auth.reference)}>
              <input key={expiresOn} aria-label={"Expiry date for " + auth.reference} type="date" name="expiresOn"
                defaultValue={expiresOn} required disabled={status !== "ready"} />
              <button type="submit" className="button subtle" disabled={status !== "ready"}
                aria-label={"Save " + auth.reference}>Save</button>
            </form>
          </td>}</tr>;
        })}</tbody></table>
      </div>
      {workspace && <p role="status">{status === "loading" ? "Loading saved dates…" : status === "failed"
        ? "Could not load saved dates. Reload the page to retry." : notice}</p>}
    </div>
  </section>;
}

function Ledger({ chain, message, verifying, verify, simulate, download }: {
  chain: AuditLogEntry[]; message: string; verifying: boolean;
  verify: () => void; simulate: () => void; download: () => void;
}) {
  return <section className="panel secondary-panel">
    <div className="panel-heading"><div className="panel-icon"><Fingerprint size={20} /></div>
      <div><h2>Session audit receipts</h2><p>{chain.length} signed {chain.length === 1 ? "decision" : "decisions"}</p></div>
      <div className="ledger-actions">
        <button className="button subtle small" type="button" disabled={!chain.length} onClick={download}>Export JSON</button>
        <button className="button subtle small" type="button" disabled={!chain.length || verifying} onClick={simulate}>Simulate Tamper Attack</button>
        <button className="button primary small" type="button" disabled={!chain.length || verifying} onClick={verify}>
          <ShieldCheck size={16} /> {verifying ? "Verifying…" : "Verify chain"}</button>
      </div>
    </div>
    <div className="panel-body">
      {message && <p role="status" className="notice">{message}</p>}
      {chain.length ? chain.map((entry) => <details key={entry.hash} className="ledger-row">
        <summary><ChevronDown size={16} /><strong>#{entry.sequence + 1}</strong><VerdictBadge verdict={entry.verdict} /><code>{entry.hash.slice(0, 24)}…</code></summary>
        <dl><dt>SHA-256</dt><dd><code>{entry.hash}</code></dd><dt>Predecessor</dt><dd><code>{entry.prevHash ?? "Genesis"}</code></dd>
          <dt>Signing key</dt><dd><code>{entry.keyId}</code></dd><dt>Signature</dt><dd><code>{entry.signature}</code></dd></dl>
      </details>) : <div className="empty-result"><div className="empty-icon"><Fingerprint size={26} /></div>
        <h3>No signed decisions yet</h3><p>Review a referral to create the first audit receipt.</p></div>}
    </div>
  </section>;
}
