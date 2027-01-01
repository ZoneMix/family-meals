import type { Cooked } from "@/lib/cooking";
import { slotLabel, type SlotKey } from "@/lib/types";
import { formatNumber, formatWeek } from "./format";
import { send, type Outcome } from "./queue";
import { say } from "./store";

export const LATER = "It is kept on this phone and goes out once you are back online.";

export function changePlan(week: string, change: Record<string, unknown>, label: string): Promise<Outcome<unknown>> {
  return send({ method: "PATCH", path: "/api/plan", body: { week_start: week, ...change }, label });
}

/** `isElsewhere` is for a week the screen behind does not show, which the message then names. */
export async function placeMeal(week: string, slot: SlotKey, recipe: { id: string; title: string } | null, isElsewhere = false): Promise<void> {
  const label = `${slotLabel(slot)}${isElsewhere ? `, ${formatWeek(week).replace("Week", "week")}` : ""}`;
  const outcome = await changePlan(week, { slots: { [slot]: recipe?.id ?? null } }, slotLabel(slot));
  if (outcome.state === "waiting") say(`${label} is changed. ${LATER}`);
  else say(recipe ? `${recipe.title} is planned for ${label}.` : `${label} is empty now.`);
}

function cookedText({ used = [] }: Partial<Cooked>): string {
  if (used.length === 0) return "Marked cooked. None of its ingredients were in the pantry.";
  const [first, second] = used.map(({ name, left, unit }) => `${name} (${formatNumber(left)} ${unit} left)`);
  const more = used.length - 2;
  return `Marked cooked. Took from the pantry: ${[first, second].filter(Boolean).join(", ")}${more > 0 ? ` and ${more} more` : ""}.`;
}

/** Without a slot the whole recipe comes off the shelf, and with one only that meal's servings. */
export async function cook(recipe: { id: string; title: string }, at: { week: string; slot: SlotKey } | null): Promise<void> {
  const outcome = await send<Cooked>({
    method: "POST",
    path: `/api/recipes/${recipe.id}/cooked`,
    body: at ? { slot: at.slot, week_start: at.week } : {},
    label: `${recipe.title} as cooked`,
  });
  say(outcome.state === "waiting" ? `Marked cooked. ${LATER}` : cookedText(outcome.data));
}
