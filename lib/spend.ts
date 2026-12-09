import { callCostSgd } from "@/lib/pricing";
import type { BuildLogEntry } from "@/lib/spec";

/** Monthly limit used until someone sets one (S$). */
export const DEFAULT_LIMIT_SGD = 50;
export const LIMIT_VARIABLE = "MONTHLY_LIMIT_SGD";
export const MAX_LIMIT_SGD = 100000;

export interface MonthSpend {
  /** "2026-12" in Singapore time. */
  month: string;
  sgd: number;
  calls: number;
}

/** Calendar month of an ISO time in Singapore (UTC+8), as "YYYY-MM". */
export function monthKey(iso: string): string | null {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return new Date(t + 8 * 3600_000).toISOString().slice(0, 7);
}

/**
 * Estimated Claude API key spend per month for the last `months` months (oldest first, empty months included).
 * Only API-billed, dated build-log entries count: subscription runs are paid by the plan, and undated entries can't be placed in a month.
 * It is an estimate from token counts at published prices, so Claude billing is the source of truth.
 */
export function monthlySpend(logs: BuildLogEntry[][], now = new Date(), months = 12): MonthSpend[] {
  const current = monthKey(now.toISOString())!;
  const [y, m] = current.split("-").map(Number);
  const out: MonthSpend[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push({ month: d.toISOString().slice(0, 7), sgd: 0, calls: 0 });
  }
  const byMonth = new Map(out.map((r) => [r.month, r]));
  for (const log of logs)
    for (const e of log) {
      if (e.billing !== "api" || !e.at) continue;
      const row = byMonth.get(monthKey(e.at) ?? "");
      if (!row) continue;
      row.sgd += callCostSgd(e);
      row.calls += 1;
    }
  return out;
}

/** What the builder does about a month's spend: "ok", a warning from 80%, or "blocked" at the limit. */
export function limitState(spentSgd: number, limitSgd: number): "ok" | "warn" | "blocked" {
  if (spentSgd >= limitSgd) return "blocked";
  return spentSgd >= limitSgd * 0.8 ? "warn" : "ok";
}

export function parseLimit(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0 || n > MAX_LIMIT_SGD) return null;
  return Math.round(n * 100) / 100;
}
