import { audit } from "./audit";
import { AppError } from "./errors";
import { Fields } from "./fields";
import type { Writing } from "./http";
import { getPlan, lockPlan, type PlanRow } from "./plan";
import { recipesByIds } from "./recipes";
import { changeTargets, readTargets } from "./targets";
import { COOK_DAYS, SLOTS, type CookedSlot, type PlanReply, type SlotKey, type Slots } from "./types";
import { sendPlan } from "./webhook";
import { readWeek } from "./week";

async function savePlan(call: Writing, next: PlanRow): Promise<void> {
  await call.q(
    `update weekly_plans set slots = $2::jsonb, cooked_slots = $3::jsonb, batch1_day = $4, batch2_day = $5, status = $6,
       ready_at = $7, updated_by = $8, updated_at = now() where week_start = $1`,
    [next.week_start, JSON.stringify(next.slots), JSON.stringify(next.cooked_slots), next.batch1_day, next.batch2_day,
      next.status, next.ready_at, call.actor],
  );
}

async function readSlots(call: Writing, fields: Fields): Promise<Partial<Slots>> {
  if (!fields.has("slots")) return {};
  const changes = Object.entries(fields.object("slots")).flatMap(([key, value]) => {
    const slot = SLOTS.find((entry) => entry.key === key);
    if (!slot) fields.problem(`slots.${key}`, `is not a slot. Use ${SLOTS.map((entry) => entry.key).join(", ")}`);
    else if (value !== null && typeof value !== "string") fields.problem(`slots.${key}`, "has to be a recipe id or null");
    else return [[slot.key, value || null] as const];
    return [];
  });
  const known = await recipesByIds(call.q, changes.flatMap(([, id]) => id ?? []));
  for (const [key, id] of changes) {
    if (id !== null && !known.has(id)) fields.problem(`slots.${key}`, `names a recipe that is not in the book: ${id}`);
  }
  return Object.fromEntries(changes);
}

function applyChanges(before: PlanRow, slots: Partial<Slots>, fields: Fields): PlanRow {
  const status = fields.oneOf("status", ["draft", "ready"], before.status);
  const swapped = SLOTS.filter(({ key }) => slots[key] !== undefined && slots[key] !== before.slots[key]).map(({ key }) => key);
  return {
    ...before,
    slots: { ...before.slots, ...slots },
    // A different meal in the slot has not been cooked yet.
    cooked_slots: Object.fromEntries(Object.entries(before.cooked_slots).filter(([key]) => !swapped.includes(key as SlotKey))),
    batch1_day: fields.oneOf("batch1_day", COOK_DAYS, before.batch1_day as (typeof COOK_DAYS)[number]),
    batch2_day: fields.oneOf("batch2_day", COOK_DAYS, before.batch2_day as (typeof COOK_DAYS)[number]),
    status,
    ready_at: status === "draft" ? null : (before.ready_at ?? new Date().toISOString()),
  };
}

const planPart = ({ slots, batch1_day, batch2_day, status }: PlanRow) => ({ slots, batch1_day, batch2_day, status });

function announce(call: Writing, before: PlanRow, next: PlanRow): void {
  if (next.status !== "ready") return;
  const event = before.status === "ready" ? "plan.changed" : "plan.ready";
  call.afterCommit(() => sendPlan(event, next.week_start));
}

const PLAN_FIELDS = ["slots", "batch1_day", "batch2_day", "status"] as const;

export async function changePlan(call: Writing): Promise<PlanReply> {
  const fields = new Fields(call.body);
  const week = readWeek(call.body.week_start ?? call.url.searchParams.get("week_start"));
  const targets = fields.has("targets") ? readTargets(fields) : [];
  const changesPlan = PLAN_FIELDS.some((field) => fields.has(field));
  if (!changesPlan && !fields.has("targets")) fields.problem("body", `needs at least one of ${PLAN_FIELDS.join(", ")} or targets`);
  if (changesPlan) {
    const before = await lockPlan(call, week);
    const next = applyChanges(before, await readSlots(call, fields), fields);
    fields.done();
    await savePlan(call, next);
    const changed = JSON.stringify(planPart(next)) !== JSON.stringify(planPart(before));
    const action = next.status === "ready" && before.status === "draft" ? "plan.ready" : "plan.update";
    await audit(call, {
      action, type: "weekly_plan", id: week,
      details: { before: planPart(before), after: planPart(next) },
    });
    if (changed) announce(call, before, next);
  }
  fields.done();
  await changeTargets(call, targets);
  return getPlan(call.q, week);
}

/** Marks a slot cooked. The caller takes its food off the shelf in the same transaction. */
export async function markCooked(call: Writing, week: string, slot: SlotKey, recipeId: string): Promise<void> {
  const before = await lockPlan(call, week);
  if (before.slots[slot] !== recipeId) throw new AppError(409, "slot_changed", "That slot now holds a different recipe.");
  if (before.cooked_slots[slot]) throw new AppError(409, "already_cooked", "That meal is already marked cooked.");
  const cooked: CookedSlot = { at: new Date().toISOString(), actor: call.actor, recipe_id: recipeId };
  const next = { ...before, cooked_slots: { ...before.cooked_slots, [slot]: cooked } };
  await savePlan(call, next);
  announce(call, before, next);
}

export function readSlotKey(fields: Fields, field: string): SlotKey | null {
  const value = fields.raw(field);
  if (value === undefined || value === null || value === "") return null;
  const slot = SLOTS.find(({ key }) => key === value);
  if (!slot) fields.problem(field, `has to be one of ${SLOTS.map(({ key }) => key).join(", ")}`);
  return slot?.key ?? null;
}
