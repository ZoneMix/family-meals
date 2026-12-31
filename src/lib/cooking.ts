import { audit } from "./audit";
import { AppError } from "./errors";
import { Fields } from "./fields";
import { allocate, takeFrom } from "./food/allocate";
import { isBasic, matchKey } from "./food/names";
import { round } from "./food/units";
import { scaledNeeds } from "./groceries";
import { household } from "./household";
import type { Writing } from "./http";
import { lockPantry, setAmount } from "./pantry";
import { markCooked, readSlotKey } from "./plan-changes";
import { getRecipe } from "./recipes";
import type { PantryItem } from "./types";
import { readWeek } from "./week";

type Used = { id: string; name: string; used_quantity: number; left: number; unit: string };
export type Cooked = {
  recipe_id: string;
  servings: number;
  used: Used[];
  /** On the shelf, but in a unit that cannot be compared, so left as it is. */
  not_measured: string[];
  not_in_pantry: string[];
};

/**
 * Takes a cooked recipe off the shelf. From a planned slot that is the slot's servings, the same
 * amount the grocery list bought for it. Without a slot it is the whole recipe.
 */
export async function cookRecipe(call: Writing): Promise<Cooked> {
  const recipe = await getRecipe(call.q, call.id);
  if (recipe.awaiting_review) throw new AppError(409, "not_reviewed", "Review this imported recipe before you cook it.");
  const fields = new Fields(call.body);
  const slot = readSlotKey(fields, "slot");
  const servings = fields.number("servings", { min: 0.5, max: 200, fallback: slot ? household().servings : recipe.servings });
  fields.done();
  const week = slot ? readWeek(call.body.week_start) : null;
  if (slot && week) await markCooked(call, week, slot, recipe.id);

  const pantry = await lockPantry(call.q);
  const results = allocate(scaledNeeds(recipe, servings), pantry);
  const taken = new Map<string, number>();
  for (const { stock, quantity } of results.flatMap(({ draws }) => draws)) {
    taken.set(stock.id, (taken.get(stock.id) ?? 0) + quantity);
  }
  const used: Used[] = [];
  for (const [id, quantity] of taken) {
    const stock = pantry.find((item) => item.id === id) as PantryItem;
    const after = await setAmount(call.q, call.actor, id, takeFrom(stock, quantity));
    used.push({ id, name: stock.name, used_quantity: round(stock.quantity - after.quantity, 3), left: after.quantity, unit: after.unit });
  }
  const names = (lines: typeof results) => [...new Set(lines.map(({ need }) => need.name))];
  const untouched = results.filter(({ draws }) => draws.length === 0);
  const cooked: Cooked = {
    recipe_id: recipe.id,
    servings,
    used,
    not_measured: names(untouched.filter(({ unmeasured }) => unmeasured.length > 0)),
    not_in_pantry: names(untouched.filter(({ unmeasured, need }) => unmeasured.length === 0 && !isBasic(matchKey(need.name)))),
  };
  await audit(call, { action: "recipe.cooked", type: "recipe", id: recipe.id, details: { servings, slot, week_start: week, used } });
  return cooked;
}
