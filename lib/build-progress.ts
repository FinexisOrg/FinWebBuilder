import type { RunSummary } from "./github";

/** localStorage key holding the ids of finished runs the visitor has opened or dismissed. Shared by the sidebar and the chip on calculator pages. */
export const DISMISSED_KEY = "finexis-dismissed-runs";
const KEEP = 50;

export const isFinished = (r: RunSummary) => r.state === "done" || r.state === "failed";

export function parseDismissed(raw: string | null): number[] {
  try {
    const v = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? v.filter((n): n is number => typeof n === "number") : [];
  } catch {
    return [];
  }
}

export function addDismissed(ids: number[], id: number): number[] {
  return ids.includes(id) ? ids : [...ids, id].slice(-KEEP);
}

export function elapsed(from: string, now: number) {
  const s = Math.max(0, Math.floor((now - Date.parse(from)) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")}s`;
}

/** Splits the runs into the one being worked on, the ones waiting behind it, and the finished ones not yet dismissed. */
export function groupRuns(runs: RunSummary[], dismissed: number[]) {
  const working = runs.filter((r) => r.state === "running" || r.state === "queued").sort((a, b) => Number(b.state === "running") - Number(a.state === "running") || Date.parse(a.startedAt) - Date.parse(b.startedAt));
  return {
    current: working[0] ?? null,
    waiting: working.slice(1),
    finished: runs.filter((r) => isFinished(r) && !dismissed.includes(r.id)),
  };
}
