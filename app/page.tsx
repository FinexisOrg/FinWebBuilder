import { listCalculators } from "@/lib/data";
import { describeSpec } from "@/lib/spec";
import { formatSgd, summariseBuildLog } from "@/lib/pricing";
import { spendNow } from "@/lib/spend-server";
import { githubConfig } from "@/lib/github";
import { readLimit } from "@/lib/spend-server";
import { HomeShell } from "./home-shell";

export default async function Home() {
  const calculators = listCalculators();
  const { months, thisMonthSgd } = spendNow();
  const limit = await readLimit(githubConfig());
  return (
    <HomeShell
      spend={{ months, thisMonthSgd, limit }}
      calculators={calculators.map((c) => ({ id: c.id, title: c.title }))}
      header={
        <>
          <h1 className="text-3xl font-semibold">Finexis calculators</h1>
          <p className="mt-2 max-w-2xl text-muted">
            Compare what real choices cost over time. Every price is in Singapore dollars, cites its source and rises with its own price trend.
          </p>
        </>
      }
      cards={
        <>
          <h1 className="text-3xl font-semibold">All calculators</h1>
          <section className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Calculators">
            {calculators.map((c) => {
              const { totalSgd } = summariseBuildLog(c.buildLog);
              return (
                <a key={c.id} href={`/c/${c.id}`} className="block rounded-xl border border-border bg-surface p-5 hover:border-accent">
                  <h2 className="text-lg font-semibold">{c.title}</h2>
                  <p className="mt-2 line-clamp-3 text-sm text-muted">{c.scope}</p>
                  <p className="mt-3 text-xs text-accent">
                    {describeSpec(c)} · version {c.version} · {c.buildLog.length ? `AI cost ${formatSgd(totalSgd)}` : "built by hand"}
                  </p>
                </a>
              );
            })}
          </section>
        </>
      }
    />
  );
}
