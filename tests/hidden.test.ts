import { beforeEach, expect, test } from "vitest";
import * as botRecipes from "@/app/api/bot/recipes/route";
import * as groceries from "@/app/api/groceries/route";
import * as plan from "@/app/api/plan/route";
import * as one from "@/app/api/recipes/[id]/route";
import * as recipes from "@/app/api/recipes/route";
import { sql } from "@/lib/db";
import type { GroceryList, PlanReply, Recipe, RecipeCard } from "@/lib/types";
import { addRecipe, call, clean, planMeals, useBots, WEEK } from "./help";

beforeEach(async () => {
  useBots();
  await clean();
});

test("a hidden recipe is gone from the book, the bot list, its own address, the plan and the groceries", async () => {
  await addRecipe({ title: "Bread" });
  await addRecipe({ title: "Bread Copy", ingredients: ["1 lb spelt"] });
  await planMeals({ monDinner: "bread-copy" });
  await sql("update recipes set hidden = true where id = 'bread-copy'");

  expect((await call<{ recipes: RecipeCard[] }>(recipes.GET)).data.recipes.map(({ id }) => id)).toEqual(["bread"]);
  const listed = await call<{ recipes: Recipe[]; count: number }>(botRecipes.GET, { bot: "alex-bot", query: "?q=bread" });
  expect([listed.data.count, listed.data.recipes.map(({ id }) => id)]).toEqual([1, ["bread"]]);
  expect((await call(one.GET, { id: "bread-copy" })).status).toBe(404);
  expect((await call<PlanReply>(plan.GET, { query: `?week_start=${WEEK}` })).data.recipe_titles).toEqual({});
  expect((await call<GroceryList>(groceries.GET, { query: `?week_start=${WEEK}` })).data.item_count).toBe(0);
  const placed = await call(plan.PATCH, { method: "PATCH", body: { week_start: WEEK, slots: { tueDinner: "bread-copy" } } });
  expect(placed.status).toBe(422);
});

test("cards, single recipes and the bot list carry both flags", async () => {
  const flags = { macros_unverified: true, needs_review: true };
  const created = await addRecipe({ title: "Soup (1)", meal_type: "lunch", macros: { kcal: 40, protein: 1, carbs: 8, fat: 0.5 } });
  expect(created).toMatchObject(flags);
  await addRecipe({ title: "Stew", macros: { kcal: 592, protein: 45, carbs: 50, fat: 23 } });
  const both = [flags, { macros_unverified: false, needs_review: false }];
  expect((await call<{ recipes: RecipeCard[] }>(recipes.GET)).data.recipes).toMatchObject(both);
  expect((await call<{ recipes: Recipe[] }>(botRecipes.GET, { bot: "alex-bot" })).data.recipes).toMatchObject(both);
  expect((await call(one.GET, { id: created.id })).data).toMatchObject({ recipe: flags });
});
