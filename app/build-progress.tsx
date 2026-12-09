"use client";

import { useCallback, useEffect, useState } from "react";
import { addDismissed, DISMISSED_KEY, elapsed, groupRuns, parseDismissed } from "@/lib/build-progress";
import type { RunSummary } from "@/lib/github";

const KIND: Record<RunSummary["kind"], string> = { build: "Building", refine: "Refining", remove: "Removing", plan: "Scoping" };
const COLLAPSED_KEY = "finexis-build-card-collapsed";

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the card simply comes back on the next visit.
  }
}

/** Polls the builds endpoint: every 5 s while something is building, every 15 s when idle. Also notes which finished calculators are live yet. */
function useBuildRuns() {
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [live, setLive] = useState<string[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const [dismissed, setDismissed] = useState<number[]>(() => parseDismissed(read(DISMISSED_KEY)));

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      let busy = false;
      try {
        const res = await fetch("/api/builds", { cache: "no-store" });
        const data = (await res.json()) as { runs: RunSummary[] };
        if (stop) return;
        setRuns(data.runs);
        busy = data.runs.some((r) => r.state === "running" || r.state === "queued");
        // A finished build is only openable once the site has redeployed with its page.
        const ready: string[] = [];
        for (const r of data.runs) {
          if (r.state === "done" && r.slug && (await fetch(`/c/${r.slug}`, { method: "HEAD", cache: "no-store" }).then((x) => x.ok, () => false))) ready.push(r.slug);
        }
        if (!stop) setLive(ready);
      } catch {
        // Offline or the server is busy: try again on the next tick.
      }
      if (!stop) timer = setTimeout(load, busy ? 5000 : 15000);
    }
    load();
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      stop = true;
      clearTimeout(timer);
      clearInterval(tick);
    };
  }, []);

  const dismiss = useCallback((id: number) => {
    setDismissed((cur) => {
      const next = addDismissed(cur, id);
      write(DISMISSED_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  return { runs, live, now, dismissed, dismiss };
}

function Bar({ title, pct, done }: { title: string; pct: number; done?: boolean }) {
  return (
    <div className="mt-2 h-2 overflow-hidden rounded-full bg-chip" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${title} progress`}>
      <div className={`h-full rounded-full transition-all duration-700 ${done ? "bg-good-fg" : "bg-accent-fill"}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function FinishedCard({ run, live, onDismiss }: { run: RunSummary; live: boolean; onDismiss: () => void }) {
  const ok = run.state === "done";
  return (
    <div className={`rounded-xl border bg-surface p-3 ${ok ? "border-good-fg" : "border-warn-fg"}`}>
      <div className={`flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide ${ok ? "text-good-fg" : "text-warn-fg"}`}>
        <span>{ok ? "✓ Build complete" : "Build failed"}</span>
        <button type="button" aria-label="Dismiss" className="px-1 text-base text-muted hover:text-foreground" onClick={onDismiss}>
          ✕
        </button>
      </div>
      <p className="mt-1.5 text-sm font-medium leading-snug break-words">{run.title}</p>
      {ok && <Bar title={run.title} pct={100} done />}
      <p className="mt-2 text-xs text-muted" role="status">
        {ok ? (live || !run.slug ? "Live on the site" : "Publishing: live in about a minute") : "Nothing was published."}
      </p>
      {ok && run.slug && (
        <a href={live ? `/c/${run.slug}` : undefined} aria-disabled={!live} onClick={onDismiss} className={`mt-2.5 block rounded-lg px-3 py-2 text-center text-sm font-semibold text-on-accent ${live ? "bg-accent-fill" : "pointer-events-none bg-accent-fill/50"}`}>
          Open calculator
        </a>
      )}
      {!ok && (
        <a href={run.url} target="_blank" rel="noreferrer" className="mt-2 block text-xs text-accent underline">
          View run ↗
        </a>
      )}
    </div>
  );
}

/** Pinned at the top of the sidebar: the build in progress, any queued behind it, and builds that just finished. Nothing shows when the builder is idle. */
export function BuildProgressCard() {
  const { runs, live, now, dismissed, dismiss } = useBuildRuns();
  // Nothing renders until the first poll returns, so reading storage here can't mismatch the server's output.
  const [collapsed, setCollapsed] = useState(() => read(COLLAPSED_KEY) === "1");
  const { current, waiting, finished } = groupRuns(runs, dismissed);
  if (!current && !finished.length) return null;

  function toggle() {
    write(COLLAPSED_KEY, collapsed ? "0" : "1");
    setCollapsed(!collapsed);
  }

  return (
    <section aria-label="Build in progress" className="flex flex-col gap-2">
      {finished.slice(0, 3).map((r) => (
        <FinishedCard key={r.id} run={r} live={!!r.slug && live.includes(r.slug)} onDismiss={() => dismiss(r.id)} />
      ))}
      {current &&
        (() => {
          const pct = Math.max(6, Math.round(current.progress * 100));
          if (collapsed)
            return (
              <button type="button" aria-expanded="false" aria-label={`Show build progress: ${current.title}`} onClick={toggle} className="flex items-center gap-2 rounded-full border border-accent bg-surface px-3 py-2 text-left text-[13px]">
                <span aria-hidden="true" className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-accent" />
                <span className="max-w-[7rem] truncate">{current.title}</span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-chip">
                  <span className="block h-full rounded-full bg-accent-fill" style={{ width: `${pct}%` }} />
                </span>
                <span className="text-xs text-muted">{elapsed(current.startedAt, now)}</span>
              </button>
            );
          return (
            <div className="rounded-xl border border-accent bg-surface p-3">
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-accent">
                <span>
                  <span aria-hidden="true" className="mr-1.5 inline-block h-2 w-2 animate-pulse rounded-full bg-accent" />
                  {current.state === "queued" ? "Waiting" : `${KIND[current.kind]} now`}
                  {waiting.length > 0 && ` · 1 of ${waiting.length + 1}`}
                </span>
                <button type="button" aria-expanded="true" aria-label="Collapse build progress" className="px-1 text-base text-muted hover:text-foreground" onClick={toggle}>
                  –
                </button>
              </div>
              <p className="mt-1.5 text-sm font-medium leading-snug break-words">{current.title}</p>
              <Bar title={current.title} pct={pct} />
              <div className="mt-2 flex justify-between gap-2 text-xs text-muted">
                <span role="status">{current.step}</span>
                <span className="shrink-0">{elapsed(current.startedAt, now)}</span>
              </div>
              <a href={current.url} target="_blank" rel="noreferrer" className="mt-1.5 block text-right text-xs text-accent underline">
                View run ↗
              </a>
              {waiting.length > 0 && (
                <ul className="mt-2 grid gap-1.5 border-t border-border pt-2">
                  {waiting.map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-2 text-xs text-muted">
                      <span className="truncate">
                        {r.kind === "refine" ? "Refine: " : ""}
                        {r.title}
                      </span>
                      <span className="shrink-0 rounded-full bg-chip px-2 py-0.5 text-[11px] text-foreground">{r.state === "running" ? "Running" : "Queued"}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })()}
    </section>
  );
}
