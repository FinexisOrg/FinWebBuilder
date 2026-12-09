"use client";

import { useState } from "react";
import { limitState, type MonthSpend } from "@/lib/spend";

export type SpendData = { months: MonthSpend[]; thisMonthSgd: number; limit: number };

const sgd = (n: number) => "S$" + n.toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const monthLabel = (m: string) => new Date(m + "-01T00:00:00Z").toLocaleString("en-SG", { month: "short", timeZone: "UTC" });
const field = "w-full rounded-lg border border-border bg-background px-3 py-2";
const primary = "rounded-lg bg-accent-fill px-4 py-2 font-medium text-on-accent disabled:opacity-60";

/** Estimated Claude API key spend for the last 12 months, with a monthly limit that only the passcode can change. */
export function ExpenditurePanel({ spend, passcode, setPasscode }: { spend: SpendData; passcode: string; setPasscode: (v: string) => void }) {
  const [limit, setLimit] = useState(spend.limit);
  const [step, setStep] = useState<"locked" | "prompt" | "edit">("locked");
  const [draft, setDraft] = useState(String(spend.limit));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const total = spend.months.reduce((a, m) => a + m.sgd, 0);
  const builds = spend.months.reduce((a, m) => a + m.calls, 0);
  const state = limitState(spend.thisMonthSgd, limit);
  const pct = Math.min(100, (spend.thisMonthSgd / limit) * 100);
  const peak = Math.max(limit, ...spend.months.map((m) => m.sgd), 1);

  async function post(body: Record<string, unknown>) {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/spend", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ passcode, ...body }) });
      const data = await res.json();
      setBusy(false);
      return res.ok ? data : (setNote({ ok: false, text: data.error ?? "Something went wrong." }), null);
    } catch {
      setBusy(false);
      setNote({ ok: false, text: "Couldn't reach the server." });
      return null;
    }
  }

  async function unlock() {
    if (await post({ action: "verify" })) {
      setStep("edit");
      setDraft(String(limit));
      setNote(null);
    }
  }

  async function save() {
    const data = await post({ action: "save", limit: draft });
    if (data) {
      setLimit(data.limit);
      setStep("locked");
      setNote({ ok: true, text: `Monthly limit is now ${sgd(data.limit)}. It applies to new builds from now on.` });
    }
  }

  return (
    <div className="max-w-4xl">
      <h1 className="text-3xl font-semibold">Expenditure</h1>
      <p className="mt-2 text-muted">Estimated Claude API key spend over the last 12 months, in Singapore dollars.</p>

      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="text-xs uppercase tracking-wide text-muted">Past 12 months</p>
          <p className="mt-1 text-2xl font-semibold">{sgd(total)}</p>
          <p className="mt-1 text-xs text-muted">{builds} API calls logged</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-4">
          <p className="text-xs uppercase tracking-wide text-muted">This month</p>
          <p className="mt-1 text-2xl font-semibold">{sgd(spend.thisMonthSgd)}</p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-chip" role="img" aria-label={`${Math.round(pct)}% of the monthly limit used`}>
            <div className={`h-full rounded-full ${state === "blocked" ? "bg-red-500" : state === "warn" ? "bg-warn-fg" : "bg-accent-fill"}`} style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1 text-xs text-muted">{Math.round(pct)}% of the monthly limit</p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs uppercase tracking-wide text-muted">Monthly limit</p>
            {step === "locked" && (
              <button type="button" className="rounded-lg border border-border bg-chip px-2 py-1 text-xs" onClick={() => { setStep("prompt"); setNote(null); }}>
                🔒 Change limit
              </button>
            )}
          </div>
          <p className="mt-1 text-2xl font-semibold">{sgd(limit)}</p>
          <p className="mt-1 text-xs text-muted">New builds pause when reached. A running build finishes.</p>
        </div>
      </div>

      {step === "prompt" && (
        <div className="mt-4 max-w-md rounded-xl border border-accent bg-surface p-5" role="dialog" aria-label="Enter the builder passcode">
          <h2 className="font-semibold">Enter the builder passcode</h2>
          <p className="mt-1 text-sm text-muted">Needed to change the spending limit. It is the same passcode as Setup.</p>
          <input className={`${field} mt-3`} type="password" autoComplete="current-password" aria-label="Passcode" value={passcode} onChange={(e) => setPasscode(e.target.value)} onKeyDown={(e) => e.key === "Enter" && passcode && unlock()} />
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" className="rounded-lg border border-border px-4 py-2" onClick={() => { setStep("locked"); setNote(null); }}>Cancel</button>
            <button type="button" className={primary} disabled={!passcode || busy} onClick={unlock}>Unlock</button>
          </div>
        </div>
      )}
      {step === "edit" && (
        <div className="mt-4 rounded-xl border border-good-fg bg-surface p-5">
          <h2 className="font-semibold">Change the monthly limit</h2>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span>S$</span>
            <input className={`${field} w-36`} inputMode="decimal" aria-label="New monthly limit in Singapore dollars" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
            <button type="button" className={primary} disabled={busy} onClick={save}>Save limit</button>
            <button type="button" className="rounded-lg border border-border px-4 py-2" onClick={() => setStep("locked")}>Cancel</button>
          </div>
          <p className="mt-2 text-xs text-muted">Currently {sgd(limit)}. Your past spending is kept.</p>
        </div>
      )}
      {note && <p className={`mt-3 text-sm ${note.ok ? "text-good-fg" : "text-warn-fg"}`} role={note.ok ? "status" : "alert"}>{note.text}</p>}

      {state === "blocked" && (
        <p className="mt-4 rounded-lg border border-warn-fg bg-warn-bg p-3 text-sm text-warn-fg" role="alert">
          <strong>Monthly limit reached.</strong> {sgd(spend.thisMonthSgd)} of {sgd(limit)} spent. New builds and refinements are blocked until next month, or until the limit is raised. Existing calculators are unaffected.
        </p>
      )}
      {state === "warn" && (
        <p className="mt-4 rounded-lg border border-warn-fg bg-warn-bg p-3 text-sm text-warn-fg" role="status">
          <strong>{Math.round(pct)}% of the limit used.</strong> The next build may be blocked.
        </p>
      )}

      <section className="mt-4 rounded-xl border border-border bg-surface p-5" aria-label="Estimated spend per month">
        <h2 className="text-sm font-medium text-muted">Estimated spend per month</h2>
        <div className="relative mt-6 flex gap-2">
          {spend.months.map((m, i) => (
            <div key={m.month} className="flex flex-1 flex-col items-center" title={`${m.month}: ${sgd(m.sgd)}`}>
              <div className="flex h-40 w-full flex-col items-center justify-end gap-1">
                <span className="text-[11px] text-muted">{m.sgd >= 0.5 ? Math.round(m.sgd) : ""}</span>
                <div className={`w-full rounded-t ${i === spend.months.length - 1 ? (state === "blocked" ? "bg-red-500" : "bg-accent-fill") : "bg-accent/60"}`} style={{ height: `${(m.sgd / peak) * 8}rem`, minHeight: m.sgd > 0 ? 2 : 0, maxHeight: "8rem" }} />
              </div>
              <span className="mt-1 h-4 text-[11px] text-muted">{monthLabel(m.month)}</span>
            </div>
          ))}
          <div className="pointer-events-none absolute inset-x-0 border-t border-dashed border-warn-fg" style={{ bottom: `calc(1.25rem + ${(limit / peak) * 8}rem)` }} />
        </div>
        <p className="mt-2 text-xs text-muted">Dashed limit line: {sgd(limit)} a month. Bars are scaled to the larger of the limit and the biggest month.</p>
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-accent">Show as a table</summary>
          <table className="mt-2 w-full text-left text-sm">
            <thead><tr className="text-muted"><th className="py-1 font-medium">Month</th><th className="py-1 text-right font-medium">Estimated spend</th><th className="py-1 text-right font-medium">API calls</th></tr></thead>
            <tbody>
              {[...spend.months].reverse().map((m) => (
                <tr key={m.month} className="border-t border-border"><td className="py-1">{m.month}</td><td className="py-1 text-right">{sgd(m.sgd)}</td><td className="py-1 text-right">{m.calls}</td></tr>
              ))}
            </tbody>
          </table>
        </details>
      </section>

      <p className="mt-4 rounded-lg border border-warn-fg bg-warn-bg p-3 text-sm text-warn-fg">
        <strong>Estimate only.</strong> Figures are estimated from Claude API key (sk-ant-api) usage, priced per token at Anthropic&rsquo;s published rates. Check your Claude billing in the Claude Console for the exact amount charged. <strong>Not covered:</strong> builds that run on a Claude Code subscription token (sk-ant-oat). The plan pays for those, so they never appear here. Calculators that were removed are not counted either.
      </p>
    </div>
  );
}
