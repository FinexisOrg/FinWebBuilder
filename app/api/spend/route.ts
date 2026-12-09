import { z } from "zod";
import { githubConfig, passcodeOk } from "@/lib/github";
import { parseLimit } from "@/lib/spend";
import { readLimit, writeLimit } from "@/lib/spend-server";

export const dynamic = "force-dynamic";

/** GET: the current monthly limit (read-only, no passcode). POST: verify the passcode, or save a new limit. */
export async function GET() {
  return Response.json({ limit: await readLimit(githubConfig()) });
}

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("verify"), passcode: z.string() }),
  z.object({ action: z.literal("save"), passcode: z.string(), limit: z.union([z.number(), z.string()]) }),
]);

export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Enter the passcode first." }, { status: 400 });
  const body = parsed.data;
  if (!passcodeOk(body.passcode)) return Response.json({ error: "Wrong passcode." }, { status: 401 });
  if (body.action === "verify") return Response.json({ ok: true });

  const limit = parseLimit(body.limit);
  if (limit === null) return Response.json({ error: "Enter an amount above 0, such as 50." }, { status: 400 });
  const cfg = githubConfig();
  if (!cfg) return Response.json({ error: "The builder isn't connected to GitHub yet." }, { status: 503 });
  const res = await writeLimit(cfg, limit);
  if (!res.ok) return Response.json({ error: res.message }, { status: 502 });
  return Response.json({ ok: true, limit });
}
