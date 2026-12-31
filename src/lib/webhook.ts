import { createHmac } from "node:crypto";

export type PlanEvent = "plan.ready" | "plan.changed";
const TIMEOUT_MS = 5000;

function sign(body: string, key: string): string {
  const seconds = Math.floor(Date.now() / 1000);
  return `t=${seconds},v1=${createHmac("sha256", key).update(`${seconds}.${body}`).digest("hex")}`;
}

/** Tells a bot about a ready plan. A failure is logged and never reaches the person who changed the plan. */
export async function sendPlan(event: PlanEvent, week: string): Promise<void> {
  const url = process.env.PLAN_WEBHOOK_URL?.trim();
  const key = process.env.PLAN_WEBHOOK_SECRET?.trim();
  if (!url) return;
  if (!key) {
    console.error(`webhook ${event} for ${week} was not sent, because PLAN_WEBHOOK_SECRET is not set`);
    return;
  }
  try {
    const body = JSON.stringify({ event, plan_id: week, week_start: week });
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "X-Meals-Signature": sign(body, key) },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) console.error(`webhook ${event} for ${week} was refused with status ${response.status}`);
  } catch (error) {
    console.error(`webhook ${event} for ${week} was not delivered:`, error instanceof Error ? error.name : "unknown error");
  }
}
