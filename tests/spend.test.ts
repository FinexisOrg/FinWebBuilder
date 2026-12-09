import { describe, expect, it } from "vitest";
import { limitState, monthKey, monthlySpend, parseLimit } from "@/lib/spend";
import type { BuildLogEntry } from "@/lib/spec";

const entry = (over: Partial<BuildLogEntry>): BuildLogEntry => ({
  round: "First build",
  label: "Planning",
  model: "claude-sonnet-5-5",
  input: 1_000_000,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  searches: 0,
  fetches: 0,
  billing: "api",
  at: "2026-12-05T04:00:00Z",
  ...over,
});

describe("monthlySpend", () => {
  const now = new Date("2026-12-09T10:00:00Z");
  it("returns 12 months, oldest first, ending this month", () => {
    const rows = monthlySpend([], now);
    expect(rows).toHaveLength(12);
    expect(rows[0].month).toBe("2026-01");
    expect(rows[11].month).toBe("2026-12");
  });
  it("counts only dated API-billed entries and ignores subscription runs", () => {
    const rows = monthlySpend([[entry({}), entry({ billing: "subscription" }), entry({ at: undefined }), entry({ at: "2025-01-01T00:00:00Z" })]], now);
    expect(rows[11].calls).toBe(1);
    expect(rows[11].sgd).toBeGreaterThan(0);
    expect(rows.reduce((a, r) => a + r.calls, 0)).toBe(1);
  });
  it("uses Singapore time for month edges", () => {
    expect(monthKey("2026-11-30T17:00:00Z")).toBe("2026-12");
  });
});

describe("limit", () => {
  it("warns from 80% and blocks at the limit", () => {
    expect(limitState(10, 50)).toBe("ok");
    expect(limitState(40, 50)).toBe("warn");
    expect(limitState(50, 50)).toBe("blocked");
  });
  it("accepts only a sensible positive amount", () => {
    expect(parseLimit("75.5")).toBe(75.5);
    expect(parseLimit(0)).toBeNull();
    expect(parseLimit("abc")).toBeNull();
    expect(parseLimit(1e9)).toBeNull();
  });
});
