import type { Query } from "./db";
import type { Writing } from "./http";
import { recipesByIds } from "./recipes";
import { listTargets } from "./targets";
import { SLOTS, type Plan, type PlanReply, type Recipe, type Slots } from "./types";
import { readWeek } from "./week";

export type PlanRow = Omit<Plan, "meals">;
const COLUMNS = `to_char(week_start, 'YYYY-MM-DD') as week_start, slots, cooked_slots, batch1_day, batch2_day, status, ready_at,
  sent_to_cart, updated_by, updated_at`;

const emptySlots = () => Object.fromEntries(SLOTS.map(({ key }) => [key, null])) as Slots;
const blankWeek = (week: string): PlanRow => ({
  week_start: week, slots: emptySlots(), cooked_slots: {}, batch1_day: "Sunday", batch2_day: "Wednesday", status: "draft",
  ready_at: null, sent_to_cart: null, updated_by: null, updated_at: null,
});

function withMeals(row: PlanRow, recipes: Map<string, Recipe>): Plan {
  const slots = { ...emptySlots(), ...row.slots };
  const meals = SLOTS.map(({ key, day, meal }) => {
    const recipe = recipes.get(slots[key] ?? "");
    return {
      slot: key, day, meal,
      recipe_id: slots[key], title: recipe?.title ?? null, high_protein: recipe?.high_protein ?? false,
      macros: recipe?.macros ?? null, cooked: row.cooked_slots[key] ?? null,
    };
  });
  return { ...row, slots, meals };
}

const plannedIds = (slots: Slots) => [...new Set(Object.values(slots).filter((id): id is string => Boolean(id)))];

export async function loadPlan(q: Query, week: string): Promise<{ plan: Plan; recipes: Map<string, Recipe> }> {
  const [row] = await q<PlanRow>(`select ${COLUMNS} from weekly_plans where week_start = $1`, [week]);
  const recipes = await recipesByIds(q, row ? plannedIds(row.slots) : []);
  return { plan: withMeals(row ?? blankWeek(week), recipes), recipes };
}

export async function getPlan(q: Query, weekStart: unknown): Promise<PlanReply> {
  const week = readWeek(weekStart);
  const { plan, recipes } = await loadPlan(q, week);
  return {
    week_start: week,
    plan,
    targets: await listTargets(q),
    recipe_titles: Object.fromEntries([...recipes].map(([id, recipe]) => [id, recipe.title])),
  };
}

export async function lockPlan(call: Writing, week: string): Promise<PlanRow> {
  await call.q("insert into weekly_plans (week_start, slots, updated_by) values ($1, $2::jsonb, $3) on conflict do nothing", [
    week, JSON.stringify(emptySlots()), call.actor,
  ]);
  const [row] = await call.q<PlanRow>(`select ${COLUMNS} from weekly_plans where week_start = $1 for update`, [week]);
  return row as PlanRow;
}
