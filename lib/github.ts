import { timingSafeEqual } from "node:crypto";

/** Shared by the API routes that start, remove and follow calculator builds through GitHub Actions. */

export function passcodeOk(given: string) {
  const expected = process.env.BUILDER_PASSCODE;
  if (!expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function githubConfig() {
  const repo = process.env.GITHUB_REPOSITORY;
  const token = process.env.GITHUB_TOKEN;
  if (!repo || !token) return null;
  return { repo, token };
}

export function githubHeaders(token: string) {
  return {
    authorization: `Bearer ${token}`,
    accept: "application/vnd.github+json",
    "x-github-api-version": "2022-11-28",
  };
}

export type WorkflowFile = "build-calculator.yml" | "remove-calculator.yml" | "plan-calculator.yml" | "check-claude-link.yml";

/** Starts a workflow on the site's branch. Returns the HTTP status GitHub answered with. */
export async function dispatchWorkflow(cfg: { repo: string; token: string }, workflow: WorkflowFile, inputs: Record<string, string>) {
  const res = await fetch(`https://api.github.com/repos/${cfg.repo}/actions/workflows/${workflow}/dispatches`, {
    method: "POST",
    headers: githubHeaders(cfg.token),
    body: JSON.stringify({ ref: process.env.GITHUB_BRANCH ?? "main", inputs }),
  });
  return res.status;
}

export type RunKind = "build" | "refine" | "remove" | "plan";

export interface RunSummary {
  id: number;
  kind: RunKind;
  /** The topic, or the calculator being changed or removed. */
  title: string;
  state: "queued" | "running" | "done" | "failed" | "cancelled";
  /** What the run is doing now, in plain words. */
  step: string;
  /** 0 to 1, from the workflow's finished steps. */
  progress: number;
  startedAt: string;
  url: string;
  /** The calculator this run built or refined, once known. */
  slug?: string;
  /** When a finished run ended. */
  finishedAt?: string;
}

interface ApiRun {
  id: number;
  /** Workflow file, e.g. .github/workflows/build-calculator.yml. The `name` field is the run-name once a workflow sets one, so match on this. */
  path: string;
  display_title: string;
  status: string;
  conclusion: string | null;
  created_at: string;
  updated_at?: string;
  html_url: string;
}
interface ApiJob {
  steps?: { name: string; status: string; conclusion: string | null }[];
}

/** Workflow steps worth showing, in order, with the wording a visitor sees. */
const STEP_LABELS: [match: RegExp, label: string][] = [
  [/^Run npm ci/, "Setting up"],
  [/^Prepare the subscription run|^Run the research agent/, "Planning the calculator"],
  [/^Research with Claude Code/, "Researching prices on the web"],
  [/^Record the subscription run/, "Checking and saving the numbers"],
  [/^Check the site still builds/, "Checking the site still builds"],
  [/^Publish/, "Publishing"],
  [/^Remove/, "Removing"],
  [/^Scope the topic/, "Scoping the topic"],
];

export function describeRun(run: ApiRun, job: ApiJob | undefined): RunSummary {
  const title = run.display_title.replace(/^(Build|Refine|Remove|Plan): /, "");
  const kind: RunKind = run.display_title.startsWith("Remove") ? "remove" : run.display_title.startsWith("Refine") ? "refine" : run.display_title.startsWith("Plan") ? "plan" : "build";
  const state: RunSummary["state"] =
    run.status !== "completed"
      ? run.status === "in_progress"
        ? "running"
        : "queued"
      : run.conclusion === "success"
        ? "done"
        : run.conclusion === "cancelled"
          ? "cancelled"
          : "failed";

  const steps = (job?.steps ?? []).filter((s) => STEP_LABELS.some(([re]) => re.test(s.name)));
  const active = steps.find((s) => s.status === "in_progress");
  const label = (name?: string) => STEP_LABELS.find(([re]) => name && re.test(name))?.[1];
  let step = "Waiting to start";
  if (state === "done") step = kind === "remove" ? "Removed. The site updates in about a minute." : kind === "plan" ? "Scope ready." : "Published. The site updates in about a minute.";
  else if (state === "failed") step = "The build failed. Nothing was published.";
  else if (state === "cancelled") step = "Stopped.";
  else if (state === "running") step = label(active?.name) ?? "Starting";

  // Research is most of the wait, so give it more of the bar than the quick steps around it.
  const weight = (name: string) => (/^Research with Claude Code/.test(name) ? 6 : 1);
  const total = steps.reduce((sum, s) => sum + weight(s.name), 0);
  const doneWeight = steps.filter((s) => s.status === "completed").reduce((sum, s) => sum + weight(s.name), 0);
  const progress = state === "done" ? 1 : total ? Math.min(0.95, doneWeight / total) : 0;

  const finished = state === "done" || state === "failed" || state === "cancelled";
  return {
    id: run.id,
    kind,
    title,
    state,
    step,
    progress,
    startedAt: run.created_at,
    url: run.html_url,
    // A refinement is titled with the calculator's slug; a new build learns it from its commit (see slugFromCommit).
    ...(kind === "refine" && /^[a-z0-9-]{1,48}$/.test(title) ? { slug: title } : {}),
    ...(finished && run.updated_at ? { finishedAt: run.updated_at } : {}),
  };
}

/** The calculator a build run published, read from its commit message ("Add calculator: <slug>" or "Refine <slug>: ..."). */
export function slugFromCommit(message: string): string | null {
  const first = message.split("\n", 1)[0];
  return /^Add calculator: ([a-z0-9-]{1,48})$/.exec(first)?.[1] ?? /^Refine ([a-z0-9-]{1,48}):/.exec(first)?.[1] ?? null;
}

/** How long a finished build or refinement stays in the sidebar for people who haven't opened it. */
export const FINISHED_VISIBLE_MS = 60 * 60 * 1000;

const WORKFLOW_PATHS = new Set([".github/workflows/build-calculator.yml", ".github/workflows/remove-calculator.yml", ".github/workflows/plan-calculator.yml"]);

/** The commit a finished new build pushed to the default branch, for the calculator's slug. */
async function publishedSlug(cfg: { repo: string; token: string }, run: RunSummary): Promise<string | undefined> {
  const res = await fetch(`https://api.github.com/repos/${cfg.repo}/commits?since=${encodeURIComponent(run.startedAt)}&per_page=20`, { headers: githubHeaders(cfg.token), cache: "no-store" });
  if (!res.ok) return undefined;
  const commits = (await res.json()) as { commit: { message: string; committer?: { date?: string } } }[];
  const end = Date.parse(run.finishedAt ?? "") + 120_000;
  // Builds run one at a time, so the newest matching commit before this run ended is its own.
  const hit = commits.find((c) => (!Number.isFinite(end) || Date.parse(c.commit.committer?.date ?? "") <= end) && slugFromCommit(c.commit.message));
  return hit ? (slugFromCommit(hit.commit.message) ?? undefined) : undefined;
}

/**
 * The runs the sidebar shows: builds and removals still going (running first), then builds and refinements that
 * finished within the last hour, so a visitor who looks away still sees how it ended.
 */
export async function activeRuns(cfg: { repo: string; token: string }, now = Date.now()): Promise<RunSummary[]> {
  const headers = githubHeaders(cfg.token);
  const res = await fetch(`https://api.github.com/repos/${cfg.repo}/actions/runs?event=workflow_dispatch&per_page=12`, { headers, cache: "no-store" });
  if (!res.ok) return [];
  const data = (await res.json()) as { workflow_runs: ApiRun[] };
  const recentlyFinished = (r: ApiRun) => r.status === "completed" && (r.conclusion === "success" || r.conclusion === "failure") && now - Date.parse(r.updated_at ?? r.created_at) < FINISHED_VISIBLE_MS;
  const runs = data.workflow_runs.filter((r) => WORKFLOW_PATHS.has(r.path) && (r.status !== "completed" || recentlyFinished(r)));
  const summaries = await Promise.all(
    runs.map(async (run) => {
      const jobs = await fetch(`https://api.github.com/repos/${cfg.repo}/actions/runs/${run.id}/jobs`, { headers, cache: "no-store" });
      const job = jobs.ok ? ((await jobs.json()) as { jobs: ApiJob[] }).jobs[0] : undefined;
      return describeRun(run, job);
    }),
  );
  // Removals and scopings that finished need no card; the page they came from already says so.
  const shown = summaries.filter((r) => r.state === "running" || r.state === "queued" || r.kind === "build" || r.kind === "refine");
  return Promise.all(shown.map(async (r) => (r.state === "done" && r.kind === "build" && !r.slug ? { ...r, slug: await publishedSlug(cfg, r) } : r)));
}

/**
 * Plans from the scoping step live on their own branch, one small file each, so they never trigger a site deploy
 * or crowd main's history. The site reads them back through the GitHub contents API.
 */
export const PLANS_BRANCH = "builder-plans";
const PLAN_ID = /^[a-f0-9]{12}$/;
export const planId = (value: string) => PLAN_ID.test(value);
export const planFile = (id: string) => `plans/${id}.json`;

/** The saved plan JSON as text, "pending" while the scoping step hasn't written it, or null if GitHub can't be read. */
export async function readPlanFile(cfg: { repo: string; token: string }, id: string): Promise<string | "pending" | null> {
  if (!planId(id)) return null;
  const res = await fetch(`https://api.github.com/repos/${cfg.repo}/contents/${planFile(id)}?ref=${PLANS_BRANCH}`, {
    headers: { ...githubHeaders(cfg.token), accept: "application/vnd.github.raw+json" },
    cache: "no-store",
  });
  if (res.status === 404) return "pending";
  return res.ok ? res.text() : null;
}

/** Saves a plan to the plans branch, creating the branch from the default branch the first time. */
export async function writePlanFile(cfg: { repo: string; token: string }, id: string, json: string): Promise<void> {
  if (!planId(id)) throw new Error(`"${id}" is not a plan id.`);
  const api = `https://api.github.com/repos/${cfg.repo}`;
  const headers = githubHeaders(cfg.token);
  const branch = await fetch(`${api}/git/ref/heads/${PLANS_BRANCH}`, { headers });
  if (branch.status === 404) {
    const repo = (await (await fetch(api, { headers })).json()) as { default_branch: string };
    const base = (await (await fetch(`${api}/git/ref/heads/${repo.default_branch}`, { headers })).json()) as { object: { sha: string } };
    const created = await fetch(`${api}/git/refs`, { method: "POST", headers, body: JSON.stringify({ ref: `refs/heads/${PLANS_BRANCH}`, sha: base.object.sha }) });
    if (!created.ok && created.status !== 422) throw new Error(`Couldn't create the ${PLANS_BRANCH} branch (${created.status}).`);
  }
  const put = await fetch(`${api}/contents/${planFile(id)}`, {
    method: "PUT",
    headers,
    body: JSON.stringify({ message: `Plan ${id}`, content: Buffer.from(json).toString("base64"), branch: PLANS_BRANCH }),
  });
  if (!put.ok) throw new Error(`Couldn't save the plan (${put.status}).`);
}

const RESULT_STEP = /^Result: (.+)$/;

/** The answer a finished Check Claude link run left in its last step's name, e.g. "Linked using API key". */
export function checkResultFromSteps(steps: { name: string }[] | undefined): string | null {
  const hit = steps?.map((s) => RESULT_STEP.exec(s.name)?.[1]).find(Boolean);
  return hit ?? null;
}

export interface CheckRun {
  state: "waiting" | "running" | "done" | "failed";
  /** "Linked using ..." or "Failed: ..." once the run has said so. */
  result: string | null;
  url: string;
}

/** The newest Check Claude link run started at or after `since` (ISO time), or null if GitHub hasn't created it yet. */
export async function latestCheckRun(cfg: { repo: string; token: string }, since: string): Promise<CheckRun | null> {
  const headers = githubHeaders(cfg.token);
  const res = await fetch(`https://api.github.com/repos/${cfg.repo}/actions/workflows/check-claude-link.yml/runs?event=workflow_dispatch&per_page=5`, { headers, cache: "no-store" });
  if (!res.ok) return null;
  const runs = ((await res.json()) as { workflow_runs: { id: number; status: string; conclusion: string | null; created_at: string; html_url: string }[] }).workflow_runs;
  // Allow for a few seconds of clock difference between this server and GitHub.
  const floor = new Date(since).getTime() - 15_000;
  const run = runs.find((r) => new Date(r.created_at).getTime() >= floor);
  if (!run) return null;
  let result: string | null = null;
  if (run.status === "completed") {
    const jobs = await fetch(`https://api.github.com/repos/${cfg.repo}/actions/runs/${run.id}/jobs`, { headers, cache: "no-store" });
    const job = jobs.ok ? ((await jobs.json()) as { jobs: { steps?: { name: string }[] }[] }).jobs[0] : undefined;
    result = checkResultFromSteps(job?.steps);
  }
  const state: CheckRun["state"] = run.status === "completed" ? (run.conclusion === "success" ? "done" : "failed") : run.status === "in_progress" ? "running" : "waiting";
  return { state, result, url: run.html_url };
}
