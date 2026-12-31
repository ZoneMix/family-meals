import { sql } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const headers = { "cache-control": "no-store" };
  try {
    const [row] = await sql<{ recipes: number }>("SELECT count(*)::int AS recipes FROM recipes");
    return Response.json({ ok: true, db: "ok", recipes: row?.recipes ?? 0 }, { headers });
  } catch (error) {
    console.error("health check failed:", error instanceof Error ? error.message : "unknown error");
    return Response.json({ ok: false, db: "unreachable" }, { status: 503, headers });
  }
}
