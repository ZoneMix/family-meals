import { beforeEach, expect, test } from "vitest";
import * as sentToCart from "@/app/api/bot/groceries/sent-to-cart/route";
import * as botGroceries from "@/app/api/bot/groceries/route";
import * as bought from "@/app/api/groceries/bought/route";
import * as cooked from "@/app/api/recipes/[id]/cooked/route";
import * as plan from "@/app/api/plan/route";
import type { GroceryList, PlanReply } from "@/lib/types";
import { addPantry, addRecipe, call, clean, lastAudit, planMeals, shelf, useBots, WEEK } from "./help";

beforeEach(async () => {
  useBots();
  await clean();
});

async function list(): Promise<GroceryList> {
  return (await call<GroceryList>(botGroceries.GET, { bot: "recipe-bot", query: `?week_start=${WEEK}` })).data;
}
const lines = async () => (await list()).sections.flatMap(({ items }) => items.map(({ name, grams }) => [name, grams]));

test("the list is what the planned meals need, less what is on the shelf", async () => {
  // Each planned meal is 2 of the recipe's 4 servings, so 2 meals need all 800 g.
  const tacos = await addRecipe();
  await planMeals({ monDinner: tacos.id, tueLunch: tacos.id });
  expect(await lines()).toEqual([["ground beef", 800]]);
  await addPantry({ name: "Ground beef", quantity: 300, unit: "g" });
  expect(await list()).toMatchObject({
    item_count: 1,
    meals_planned: 2,
    sections: [{ section: "Meat", items: [{ grams: 500, needed_grams: 800, pantry_grams: 300, recipes: ["Tacos"] }] }],
  });
});

test("one shelf item is not counted for 2 recipes", async () => {
  const tacos = await addRecipe({ ingredients: [{ name: "red onion", grams: 400 }] });
  const soup = await addRecipe({ title: "Soup", ingredients: [{ name: "onion", grams: 400 }] });
  await planMeals({ monDinner: tacos.id, tueDinner: soup.id });
  await addPantry({ name: "Red onion", quantity: 250, unit: "g" });
  expect(await lines()).toEqual([["onion", 150]]);
});

test("a staple on the shelf, water and a cooked meal need nothing", async () => {
  const tacos = await addRecipe({ ingredients: [{ name: "olive oil", grams: 500 }, { name: "water", grams: 900 }, { name: "rice", grams: 200 }] });
  await planMeals({ monDinner: tacos.id });
  await addPantry({ name: "Olive oil", quantity: 1, unit: "bottle", is_staple: true });
  expect(await lines()).toEqual([["rice", 100]]);
  await call(cooked.POST, { id: tacos.id, body: { slot: "monDinner", week_start: WEEK } });
  expect(await lines()).toEqual([]);
});

test("a shelf amount that cannot be weighed stays on the list with a note", async () => {
  const curry = await addRecipe({ ingredients: [{ name: "curry paste", grams: 100 }] });
  await planMeals({ monDinner: curry.id });
  await addPantry({ name: "Curry paste", quantity: 2, unit: "tub" });
  expect((await list()).sections[0]?.items[0]).toMatchObject({ grams: 50, on_hand: ["2 tub"] });
});

test("checking off a grocery puts it on the shelf and takes it off the list", async () => {
  const tacos = await addRecipe();
  await planMeals({ monDinner: tacos.id });
  await addPantry({ name: "Ground beef", quantity: 100, unit: "g" });
  const { status } = await call(bought.POST, { person: "sam", body: { name: "ground beef", grams: 300, section: "Meat", store: "Costco" } });
  expect(status).toBe(200);
  expect(await shelf("Ground beef")).toMatchObject({ quantity: 400, unit: "g", grams: 400, updated_by: "sam" });
  expect(await lines()).toEqual([]);
  expect(await lastAudit()).toMatchObject({ actor: "sam", action: "groceries.bought", details: { store: "Costco", bought: { grams: 300 } } });
});

test("something bought for the first time gets its own shelf item", async () => {
  await call(bought.POST, { body: { name: "Rice", quantity: 2, unit: "lb", section: "Pantry" } });
  expect(await shelf("Rice")).toMatchObject({ quantity: 2, unit: "lb", category: "Pantry", updated_by: "pwa" });
});

test("cooking a planned meal takes its 2 servings off the shelf and marks the slot", async () => {
  const tacos = await addRecipe();
  await planMeals({ monDinner: tacos.id });
  await addPantry({ name: "Ground beef", quantity: 1000, unit: "g" });
  const { data } = await call(cooked.POST, { person: "alex", id: tacos.id, body: { slot: "monDinner", week_start: WEEK } });
  expect(data).toMatchObject({ servings: 2, used: [{ name: "Ground beef", used_quantity: 400, left: 600 }] });
  expect(await shelf("Ground beef")).toMatchObject({ quantity: 600, grams: 600 });
  expect(await lastAudit()).toMatchObject({ actor: "alex", action: "recipe.cooked", entity_id: tacos.id });
  const { data: week } = await call<PlanReply>(plan.GET, { query: `?week_start=${WEEK}` });
  expect(week.plan.cooked_slots.monDinner).toMatchObject({ actor: "alex", recipe_id: tacos.id });

  const twice = await call(cooked.POST, { id: tacos.id, body: { slot: "monDinner", week_start: WEEK } });
  expect(twice.status).toBe(409);
  expect(await shelf("Ground beef")).toMatchObject({ quantity: 600 });
});

test("cooking without a slot uses the whole recipe, and the shelf never goes below 0", async () => {
  const tacos = await addRecipe({ ingredients: [{ name: "ground beef", grams: 800 }, { name: "salsa", grams: 100 }] });
  await addPantry({ name: "Ground beef", quantity: 1, unit: "lb" });
  const { data } = await call(cooked.POST, { id: tacos.id, body: {} });
  expect(await shelf("Ground beef")).toMatchObject({ quantity: 0, grams: 0 });
  expect(data).toMatchObject({ servings: 4, not_in_pantry: ["salsa"] });
});

test("a slot that holds another recipe is not marked cooked, and the shelf is left alone", async () => {
  const tacos = await addRecipe();
  const soup = await addRecipe({ title: "Soup" });
  await planMeals({ monDinner: soup.id });
  await addPantry({ name: "Ground beef", quantity: 1000, unit: "g" });
  expect((await call(cooked.POST, { id: tacos.id, body: { slot: "monDinner", week_start: WEEK } })).status).toBe(409);
  expect(await shelf("Ground beef")).toMatchObject({ quantity: 1000 });
});

test("a bot says which store the list went to, and the app shows it", async () => {
  const { status } = await call(sentToCart.POST, { bot: "shopping-bot", body: { store: "Costco", week_start: WEEK, timestamp: "2027-02-28T15:00:00Z", notes: "Pickup at 5" } });
  expect(status).toBe(200);
  expect((await list()).sent_to_cart).toEqual({ store: "Costco", timestamp: "2027-02-28T15:00:00.000Z", actor: "shopping-bot", notes: "Pickup at 5" });
  const bad = await call(sentToCart.POST, { bot: "shopping-bot", body: { week_start: WEEK, timestamp: "soon" } });
  expect(bad.status).toBe(422);
});
