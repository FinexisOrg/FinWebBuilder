import { listCalculators } from "@/lib/data";
import { githubHeaders } from "@/lib/github";
import { DEFAULT_LIMIT_SGD, LIMIT_VARIABLE, limitState, monthlySpend, parseLimit, type MonthSpend } from "@/lib/spend";

type Cfg = { repo: string; token: string };

/** The monthly limit lives in a GitHub repository variable, because the site has no database of its own. Falls back to the default. */
export async function readLimit(cfg: Cfg | null): Promise<number> {
  if (!cfg) return DEFAULT_LIMIT_SGD;
  try {
    const res = await fetch(`https://api.github.com/repos/${cfg.repo}/actions/variables/${LIMIT_VARIABLE}`, { headers: githubHeaders(cfg.token), cache: "no-store" });
    if (!res.ok) return DEFAULT_LIMIT_SGD;
    return parseLimit(((await res.json()) as { value: string }).value) ?? DEFAULT_LIMIT_SGD;
  } catch {
    return DEFAULT_LIMIT_SGD;
  }
}

export async function writeLimit(cfg: Cfg, limit: number): Promise<{ ok: boolean; message: string }> {
  const headers = githubHeaders(cfg.token);
  const base = `https://api.github.com/repos/${cfg.repo}/actions/variables`;
  const body = JSON.stringify({ name: LIMIT_VARIABLE, value: String(limit) });
  let res = await fetch(`${base}/${LIMIT_VARIABLE}`, { method: "PATCH", headers, body });
  if (res.status === 404) res = await fetch(base, { method: "POST", headers, body });
  if (res.status === 403 || res.status === 401) return { ok: false, message: "The site's GitHub token can't write variables. Edit it and set Variables to Read and write." };
  if (!res.ok) return { ok: false, message: `GitHub refused to save it (${res.status}).` };
  return { ok: true, message: "Limit saved." };
}

export function spendNow(now = new Date()): { months: MonthSpend[]; thisMonthSgd: number } {
  const months = monthlySpend(listCalculators().map((c) => c.buildLog), now);
  return { months, thisMonthSgd: months.at(-1)?.sgd ?? 0 };
}

/** A plain-words reason to refuse a new build, or null when the month is under its limit. A build already running is never stopped. */
export async function spendBlock(cfg: Cfg | null): Promise<string | null> {
  const limit = await readLimit(cfg);
  const { thisMonthSgd } = spendNow();
  if (limitState(thisMonthSgd, limit) !== "blocked") return null;
  return `The monthly spending limit is reached (S$${thisMonthSgd.toFixed(2)} of S$${limit.toFixed(2)}). New builds are paused until next month, or raise the limit under Expenditure.`;
}
