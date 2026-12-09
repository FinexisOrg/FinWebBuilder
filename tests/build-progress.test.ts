import { describe, expect, it } from "vitest";
import { addDismissed, elapsed, groupRuns, parseDismissed } from "@/lib/build-progress";
import { describeRun, slugFromCommit, type RunSummary } from "@/lib/github";
import { readCalculator, listCalculators } from "@/lib/data";
import { renderCalculatorHtml } from "@/lib/render";

const run = (over: Partial<RunSummary>): RunSummary => ({ id: 1, kind: "build", title: "T", state: "running", step: "s", progress: 0.5, startedAt: "2026-12-09T10:00:00Z", url: "u", ...over });

describe("groupRuns", () => {
  it("shows the running build first and lists the rest as waiting", () => {
    const g = groupRuns([run({ id: 1, state: "queued", startedAt: "2026-12-09T10:01:00Z" }), run({ id: 2, state: "running" }), run({ id: 3, state: "queued", startedAt: "2026-12-09T10:02:00Z" })], []);
    expect(g.current?.id).toBe(2);
    expect(g.waiting.map((r) => r.id)).toEqual([1, 3]);
  });
  it("hides finished runs once dismissed", () => {
    const runs = [run({ id: 5, state: "done" }), run({ id: 6, state: "failed" })];
    expect(groupRuns(runs, []).finished.map((r) => r.id)).toEqual([5, 6]);
    expect(groupRuns(runs, [5]).finished.map((r) => r.id)).toEqual([6]);
  });
});

describe("dismissed list", () => {
  it("survives bad storage and keeps only the latest 50", () => {
    expect(parseDismissed(null)).toEqual([]);
    expect(parseDismissed("not json")).toEqual([]);
    expect(parseDismissed('{"a":1}')).toEqual([]);
    expect(parseDismissed('[1,"x",2]')).toEqual([1, 2]);
    let ids: number[] = [];
    for (let i = 0; i < 60; i++) ids = addDismissed(ids, i);
    expect(ids).toHaveLength(50);
    expect(ids[49]).toBe(59);
    expect(addDismissed([1], 1)).toEqual([1]);
  });
});

describe("elapsed", () => {
  it("formats seconds and minutes", () => {
    const t = Date.parse("2026-12-09T10:00:00Z");
    expect(elapsed("2026-12-09T10:00:00Z", t + 14_000)).toBe("14s");
    expect(elapsed("2026-12-09T10:00:00Z", t + 134_000)).toBe("2 min 14s");
  });
});

describe("finished runs", () => {
  it("reads the calculator slug from the publishing commit", () => {
    expect(slugFromCommit("Add calculator: hdb-renovation\n\nsummary")).toBe("hdb-renovation");
    expect(slugFromCommit("Refine dog-vs-cat: add a puppy")).toBe("dog-vs-cat");
    expect(slugFromCommit("Fix the sidebar (#3)")).toBeNull();
  });
  it("knows a refinement's slug and when a finished run ended", () => {
    const r = describeRun({ id: 9, path: "p", display_title: "Refine: dog-vs-cat", status: "completed", conclusion: "success", created_at: "2026-12-09T10:00:00Z", updated_at: "2026-12-09T10:05:00Z", html_url: "u" }, undefined);
    expect(r).toMatchObject({ state: "done", slug: "dog-vs-cat", finishedAt: "2026-12-09T10:05:00Z" });
  });
});

describe("calculator page chip", () => {
  it("includes the build chip with the page's own slug", () => {
    const spec = readCalculator(listCalculators()[0].id)!;
    const html = renderCalculatorHtml(spec);
    expect(html).toContain('id="build-chip-root"');
    expect(html).toContain(`"slug":"${spec.id}"`);
    expect(html).not.toContain("__CHIP_CONFIG__");
  });
});
