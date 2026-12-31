import type { Query } from "./db";
import type { Writing } from "./http";
import type { AuditEntry } from "./types";

type Entry = { action: string; type: string; id?: string | null; details?: Record<string, unknown> };

export async function audit(call: Pick<Writing<unknown>, "q" | "actor" | "requestId">, entry: Entry): Promise<void> {
  const details = { ...entry.details, ...(call.requestId && { request_id: call.requestId }) };
  await call.q(
    "insert into audit_log (actor, action, entity_type, entity_id, details) values ($1, $2, $3, $4, $5::jsonb)",
    [call.actor, entry.action, entry.type, entry.id ?? null, JSON.stringify(details)],
  );
}

export async function recentAudit(q: Query, limit: number): Promise<{ entries: AuditEntry[] }> {
  const entries = await q<AuditEntry>(
    "select id::int as id, actor, action, entity_type, entity_id, details, created_at from audit_log order by audit_log.id desc limit $1",
    [limit],
  );
  return { entries };
}
