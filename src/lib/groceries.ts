import { audit } from "./audit";
import type { Query } from "./db";
import { Fields } from "./fields";
import { addTo, allocate, type Need } from "./food/allocate";
import { isFree, isNoise, matchKey } from "./food/names";
import { guessSection, SECTIONS } from "./food/sections";
import { canonicalUnit, weigh } from "./food/units";
import { household } from "./household";
import type { Writing } from "./http";
import { findPantry, listPantry, savePantry, setAmount } from "./pantry";
import { loadPlan, lockPlan } from "./plan";
import type { GroceryItem, GroceryList, Ingredient, PantryItem, Plan, Recipe, SentToCart } from "./types";
import { readWeek } from "./week";

type PlanNeed = Need & { key: string; section: string; estimated: boolean; recipes: string[] };

/** An ingredient list cut to the servings being cooked, without water and lines that name no food. */
export function scaledNeeds(recipe: Recipe, servings: number): (Need & Ingredient)[] {
  const scale = servings / recipe.servings;
  return recipe.ingredients
    .filter((line) => !isNoise(line.name) && !isFree(matchKey(line.name)))
    .map((line) => ({
      ...line,
      grams: line.grams * scale,
      ...(line.quantity !== undefined && { quantity: line.quantity * scale }),
    }));
}

function addNeed(before: PlanNeed | undefined, line: Need & Ingredient, key: string, recipe: Recipe): PlanNeed {
  const unit = canonicalUnit(line.unit ?? "");
  if (!before) {
    return { key, name: line.name, grams: line.grams, quantity: line.quantity, unit, section: line.section, estimated: line.estimated, recipes: [recipe.title] };
  }
  const comparable = before.unit === unit && before.quantity !== undefined && line.quantity !== undefined;
  return {
    ...before,
    grams: before.grams + line.grams,
    quantity: comparable ? (before.quantity ?? 0) + (line.quantity ?? 0) : undefined,
    estimated: before.estimated || line.estimated,
    recipes: [...new Set([...before.recipes, recipe.title])],
  };
}

/** Meals already cooked have used up their food, so they need nothing more. */
export function planNeeds(plan: Plan, recipes: Map<string, Recipe>): PlanNeed[] {
  const needs = new Map<string, PlanNeed>();
  const { servings } = household();
  for (const meal of plan.meals.filter(({ cooked }) => cooked === null)) {
    const recipe = recipes.get(meal.recipe_id ?? "");
    if (!recipe) continue;
    for (const line of scaledNeeds(recipe, servings)) {
      const key = matchKey(line.name);
      needs.set(key, addNeed(needs.get(key), line, key, recipe));
    }
  }
  return [...needs.values()];
}

export function groceriesFor(plan: Plan, recipes: Map<string, Recipe>, pantry: PantryItem[]): GroceryList {
  const items = allocate(planNeeds(plan, recipes), pantry).flatMap(({ need, covered, staple, unmeasured }): GroceryItem[] => {
    const short = need.grams - covered;
    if (staple || short < Math.min(0.5, need.grams)) return [];
    return [{
      key: need.key, name: need.name, section: need.section,
      grams: Math.max(1, Math.round(short)), needed_grams: Math.max(1, Math.round(need.grams)), pantry_grams: Math.round(covered),
      estimated: need.estimated, recipes: need.recipes, on_hand: unmeasured.map((stock) => `${stock.quantity} ${stock.unit}`),
    }];
  });
  const known = SECTIONS as readonly string[];
  const names = [...known, ...new Set(items.map(({ section }) => section).filter((section) => !known.includes(section)))];
  const sections = names
    .map((section) => ({
      section,
      items: items.filter((item) => item.section === section).sort((a, b) => a.name.localeCompare(b.name)),
    }))
    .filter((group) => group.items.length > 0);
  return {
    week_start: plan.week_start, servings_per_meal: household().servings, sections, item_count: items.length, sent_to_cart: plan.sent_to_cart,
  };
}

export async function getGroceries(q: Query, weekStart: unknown): Promise<GroceryList> {
  const { plan, recipes } = await loadPlan(q, readWeek(weekStart));
  return groceriesFor(plan, recipes, (await listPantry(q)).items);
}

/** Puts something bought on the shelf, on top of what is already there. */
export async function addBought(call: Writing): Promise<{ item: PantryItem; before: PantryItem | null }> {
  const fields = new Fields(call.body);
  const name = fields.text("name");
  const byWeight = !fields.has("quantity");
  const quantity = byWeight ? fields.number("grams", { min: 0.1 }) : fields.number("quantity", { min: 0.001 });
  const unit = byWeight ? "g" : fields.text("unit", { max: 40, fallback: "count" }) || "count";
  const grams = fields.has("grams") ? fields.number("grams", { min: 0.1 }) : (weigh(quantity, unit, name)?.grams ?? null);
  const store = fields.optionalText("store", 60);
  const category = fields.text("section", { max: 60, fallback: guessSection(name) }) || "Pantry";
  fields.done();
  const before = await findPantry(call.q, name);
  const amount = addTo(before, { quantity, unit, grams });
  const item = before
    ? await setAmount(call.q, call.actor, before.id, amount)
    : await savePantry(call.q, call.actor, { name, ...amount, category, is_staple: false });
  await audit(call, {
    action: "groceries.bought", type: "pantry_item", id: item.id,
    details: {
      name: item.name, bought: { quantity, unit, grams }, ...(store && { store }),
      before: before && { quantity: before.quantity, unit: before.unit, grams: before.grams },
      after: { quantity: item.quantity, unit: item.unit, grams: item.grams },
    },
  });
  return { item, before };
}

export async function markSentToCart(call: Writing): Promise<{ week_start: string; sent_to_cart: SentToCart }> {
  const fields = new Fields(call.body);
  const store = fields.text("store", { max: 60 });
  const notes = fields.optionalText("notes", 1000);
  const when = fields.optionalText("timestamp", 40);
  const timestamp = when === null ? new Date() : new Date(when);
  if (Number.isNaN(timestamp.getTime())) fields.problem("timestamp", "has to be a time such as 2027-01-04T15:00:00Z");
  fields.done();
  const week = readWeek(call.body.week_start);
  const sent: SentToCart = { store, timestamp: timestamp.toISOString(), actor: call.actor, ...(notes && { notes }) };
  await lockPlan(call, week);
  await call.q("update weekly_plans set sent_to_cart = $2::jsonb, updated_by = $3, updated_at = now() where week_start = $1", [
    week, JSON.stringify(sent), call.actor,
  ]);
  await audit(call, { action: "groceries.sent_to_cart", type: "weekly_plan", id: week, details: sent });
  return { week_start: week, sent_to_cart: sent };
}
