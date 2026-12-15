"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { seoFetch } from "@/lib/seoClient";
import { Card, ErrorNote, Mini, Pill, RunButton } from "@/components/seo/common";
import {
  CATEGORIES, STATUS_LABEL, reviewDue,
  type AccessEntry, type Control, type ControlStatus, type SecurityData,
} from "@/lib/security";

type Payload = { security: SecurityData; access: AccessEntry[] };
const inputCls = "rounded-lg border border-border bg-bg px-2.5 py-1.5 text-sm outline-none focus:border-accent";
const TONE: Record<ControlStatus, string> = { implemented: "good", provider: "good", in_progress: "warning", planned: "neutral", retired: "neutral" };
const BLANK: Control = { id: "", title: "", category: "Access control", status: "implemented", criteria: "", description: "", dateAdded: new Date().toISOString().slice(0, 10), owner: "Scott", evidence: "", lastReviewed: null };
const when = (iso: string) => new Date(iso).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" });

export default function SecurityPage() {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<Control | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [cat, setCat] = useState<string>("all");
  const [tab, setTab] = useState<"controls" | "reviews" | "access" | "changes">("controls");

  useEffect(() => { seoFetch<Payload>("/api/security").then(setData).catch((e) => setError(e instanceof Error ? e.message : "Couldn't load")); }, []);
  const post = useCallback(async (which: string, body: unknown) => {
    setBusy(which); setError(null);
    try { setData(await seoFetch<Payload>("/api/security", { method: "POST", body: JSON.stringify(body) })); return true; }
    catch (e) { setError(e instanceof Error ? e.message : "Failed"); return false; }
    finally { setBusy(null); }
  }, []);

  const sec = data?.security;
  const controls = useMemo(() => (sec?.controls ?? []).filter((c) => cat === "all" || c.category === cat), [sec, cat]);
  const count = (s: ControlStatus) => (sec?.controls ?? []).filter((c) => c.status === s).length;
  const overdue = (sec?.reviews ?? []).filter((r) => ["never", "overdue"].includes(reviewDue(r).state)).length;
  const denied30 = (data?.access ?? []).filter((a) => a.result === "denied" && Date.now() - new Date(a.at).getTime() < 30 * 86_400_000).length;
  const missingDates = (sec?.controls ?? []).filter((c) => !c.dateAdded && c.status !== "planned" && c.status !== "retired").length;

  async function saveControl() {
    if (editing && (await post("ctl", { action: "control", control: editing }))) setEditing(null);
  }

  return (
    <div className="flex flex-col gap-6">
      {error && <ErrorNote>{error}</ErrorNote>}
      <Card title="Security register" subtitle="A record of the protections around your users' data — what exists, when it was added, who owns it and when it was last reviewed — plus recurring reviews and who has been looking at the data. Built to hand to an auditor (SOC 2 criteria references are included). Every change is logged automatically.">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Mini label="In place" value={String(count("implemented") + count("provider"))} tone="good" />
          <Mini label="In progress / planned" value={String(count("in_progress") + count("planned"))} />
          <Mini label="Reviews due" value={String(overdue)} tone={overdue ? "warn" : "good"} />
          <Mini label="Denied attempts (30d)" value={String(denied30)} tone={denied30 ? "warn" : "good"} />
          <Mini label="Controls missing a date" value={String(missingDates)} tone={missingDates ? "warn" : "good"} />
        </div>
        {sec?.seeded && <p className="mt-3 text-xs text-muted">This is the starting list, built from what the app does today. Dates are blank where I don&apos;t know when you added a control — edit each one with the real date, and change any status that isn&apos;t true yet. Your first edit saves the register.</p>}
      </Card>

      <div className="flex flex-wrap gap-2 text-sm">
        {([["controls", "Controls"], ["reviews", "Recurring reviews"], ["access", "Access log"], ["changes", "Change log"]] as const).map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded-lg border px-3 py-1.5 ${tab === k ? "border-accent text-text" : "border-border text-muted hover:text-text"}`}>{label}</button>
        ))}
      </div>

      {tab === "controls" && (
        <Card
          title="Controls"
          action={<RunButton onClick={() => setEditing({ ...BLANK })}>Add control</RunButton>}
        >
          <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
            <select value={cat} onChange={(e) => setCat(e.target.value)} className={inputCls}>
              <option value="all">All categories</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          {editing && (
            <div className="mb-4 grid gap-2 rounded-xl border border-border p-3 sm:grid-cols-2">
              <input className={inputCls} placeholder="Title" value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
              <select className={inputCls} value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value as Control["category"] })}>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
              <select className={inputCls} value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value as ControlStatus })}>{(Object.keys(STATUS_LABEL) as ControlStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
              <input className={inputCls} placeholder="SOC 2 criteria (e.g. CC6.1)" value={editing.criteria} onChange={(e) => setEditing({ ...editing, criteria: e.target.value })} />
              <label className="text-xs text-muted">Date added<input type="date" className={`${inputCls} mt-1 w-full`} value={editing.dateAdded ?? ""} onChange={(e) => setEditing({ ...editing, dateAdded: e.target.value || null })} /></label>
              <label className="text-xs text-muted">Last reviewed<input type="date" className={`${inputCls} mt-1 w-full`} value={editing.lastReviewed ?? ""} onChange={(e) => setEditing({ ...editing, lastReviewed: e.target.value || null })} /></label>
              <input className={inputCls} placeholder="Owner" value={editing.owner} onChange={(e) => setEditing({ ...editing, owner: e.target.value })} />
              <input className={inputCls} placeholder="Evidence (where to prove it: file, setting, URL)" value={editing.evidence} onChange={(e) => setEditing({ ...editing, evidence: e.target.value })} />
              <textarea className={`${inputCls} sm:col-span-2`} rows={2} placeholder="What it does" value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
              <div className="flex gap-2 sm:col-span-2">
                <RunButton onClick={saveControl} busy={busy === "ctl"} disabled={!editing.title.trim()}>Save</RunButton>
                <button className="rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-surface-2" onClick={() => setEditing(null)}>Cancel</button>
              </div>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted"><tr><th className="py-2 pr-3">Control</th><th className="pr-3">Status</th><th className="pr-3">Added</th><th className="pr-3">Reviewed</th><th className="pr-3">Criteria</th><th /></tr></thead>
              <tbody>
                {controls.map((c) => (
                  <tr key={c.id} className="border-t border-border align-top">
                    <td className="py-2 pr-3">
                      <div className="font-medium">{c.title}</div>
                      <div className="text-xs text-muted">{c.category} · owner {c.owner}</div>
                      {c.description && <div className="mt-0.5 text-xs text-muted">{c.description}</div>}
                      {c.evidence && <div className="mt-0.5 text-xs text-muted">Evidence: {c.evidence}</div>}
                    </td>
                    <td className="pr-3"><Pill tone={TONE[c.status as ControlStatus]}>{STATUS_LABEL[c.status as ControlStatus]}</Pill></td>
                    <td className="pr-3 whitespace-nowrap">{c.dateAdded ?? <span className="text-warning">not set</span>}</td>
                    <td className="pr-3 whitespace-nowrap">{c.lastReviewed ?? <span className="text-muted">—</span>}</td>
                    <td className="pr-3 whitespace-nowrap text-muted">{c.criteria}</td>
                    <td><button className="text-xs text-accent hover:underline" onClick={() => setEditing({ ...c })}>Edit</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === "reviews" && (
        <Card title="Recurring reviews" subtitle="Things worth doing on a schedule. Mark one done (with a note about what you found) and the next due date is set automatically. Overdue ones appear in the daily email.">
          <div className="flex flex-col gap-3">
            {(sec?.reviews ?? []).map((r) => {
              const d = reviewDue(r);
              return (
                <div key={r.id} className="rounded-xl border border-border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{r.title}</span>
                    <Pill tone={d.state === "ok" ? "good" : d.state === "soon" ? "warning" : "error"}>
                      {d.state === "never" ? "never done" : d.state === "overdue" ? `overdue ${Math.abs(d.daysLeft ?? 0)}d` : d.state === "soon" ? `due in ${d.daysLeft}d` : `next ${d.dueOn}`}
                    </Pill>
                    <span className="text-xs text-muted">every {r.everyDays} days · last {r.lastDone ?? "never"}</span>
                  </div>
                  <p className="mt-1 text-xs text-muted">{r.description}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <input className={`${inputCls} min-w-0 flex-1`} placeholder="What did you check / find? (optional)" value={notes[r.id] ?? ""} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
                    <RunButton onClick={async () => { if (await post(`r${r.id}`, { action: "review", id: r.id, note: notes[r.id] ?? "" })) setNotes({ ...notes, [r.id]: "" }); }} busy={busy === `r${r.id}`}>Mark done today</RunButton>
                  </div>
                  {r.history.length > 0 && <p className="mt-2 text-xs text-muted">History: {r.history.slice(0, 4).map((h) => `${h.at}${h.note ? ` — ${h.note}` : ""}`).join(" · ")}</p>}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {tab === "access" && (
        <Card title="Admin access log" subtitle="Each time someone opens subscriber data (and every denied attempt), with time, page and IP. Repeat reads are grouped (one entry per 15 minutes). Review it monthly; unfamiliar IPs or denied attempts are worth a look.">
          {(data?.access ?? []).length === 0 ? <p className="text-sm text-muted">Nothing logged yet — entries appear as you use the dashboard.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-muted"><tr><th className="py-2 pr-3">When</th><th className="pr-3">Result</th><th className="pr-3">Who</th><th className="pr-3">Route</th><th className="pr-3">IP</th><th>Browser</th></tr></thead>
                <tbody>
                  {(data?.access ?? []).slice(0, 100).map((a, i) => (
                    <tr key={i} className="border-t border-border">
                      <td className="py-1.5 pr-3 whitespace-nowrap">{when(a.at)}</td>
                      <td className="pr-3"><Pill tone={a.result === "ok" ? "good" : "error"}>{a.result === "ok" ? "allowed" : "denied"}</Pill></td>
                      <td className="pr-3">{a.email ?? <span className="text-muted">no/invalid token</span>}</td>
                      <td className="pr-3 font-mono text-xs">{a.route}</td>
                      <td className="pr-3 font-mono text-xs">{a.ip ?? "—"}</td>
                      <td className="max-w-[18rem] truncate text-xs text-muted" title={a.ua ?? ""}>{a.ua ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === "changes" && (
        <Card title="Change log" subtitle="Automatic record of every edit to this register, with who and when — useful as evidence that controls are maintained.">
          {(sec?.changes ?? []).length === 0 ? <p className="text-sm text-muted">No edits yet.</p> : (
            <ul className="space-y-1.5 text-sm">
              {(sec?.changes ?? []).slice(0, 100).map((c, i) => <li key={i}><span className="text-muted">{when(c.at)} · {c.by} ·</span> {c.what}</li>)}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
