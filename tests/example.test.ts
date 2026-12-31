import { readFile } from "node:fs/promises";
import { afterEach, expect, test, vi } from "vitest";
import example from "../examples/household.json";
import * as groceries from "@/app/api/groceries/route";
import * as pantry from "@/app/api/pantry/route";
import * as plan from "@/app/api/plan/route";
import * as photo from "@/app/api/recipes/[id]/photo/route";
import * as recipes from "@/app/api/recipes/route";
import { canMake, shelfFrom } from "@/lib/food/can-make";
import type { GroceryList, PantryItem, Recipe, RecipeCard } from "@/lib/types";
import { call, clean, WEEK } from "./help";

afterEach(() => vi.unstubAllEnvs());

test("the example household loads whole, and shows a book with something to cook, to shop for and to plan", async () => {
  await clean();
  vi.stubEnv("PHOTOS_DIR", "examples/photos");
  const credits = await readFile("examples/photos/CREDITS.md", "utf8");
  for (const body of example.recipes) {
    const { status, data } = await call<{ recipe: Recipe }>(recipes.POST, { body });
    expect(status, JSON.stringify(data)).toBe(201);
    expect([data.recipe.macros_unverified, data.recipe.needs_review], body.id).toEqual([false, false]);
    const shown = await photo.GET(new Request("http://meals.test/"), { params: Promise.resolve({ id: body.id }) });
    expect([shown.status, shown.headers.get("content-type")], body.id).toEqual([200, "image/webp"]);
    expect(credits).toContain(`${body.photo_filename}\` | [`);
    const names = data.recipe.ingredients.map(({ name }) => name.toLowerCase());
    for (const skipped of data.recipe.kid_info?.skips ?? []) expect(names, body.id).toContain(skipped);
  }
  for (const body of example.pantry) expect((await call(pantry.POST, { body })).status, body.name).toBe(200);
  const planned = await call(plan.PATCH, { method: "PATCH", body: { ...example.plan, week_start: WEEK, targets: example.targets } });
  expect(planned.status, JSON.stringify(planned.data)).toBe(200);

  const book = (await call<{ recipes: RecipeCard[] }>(recipes.GET)).data.recipes;
  const shelf = shelfFrom((await call<{ items: PantryItem[] }>(pantry.GET)).data.items);
  const labels = book.map(({ ingredient_names }) => canMake(ingredient_names, shelf)?.state);
  expect(new Set(labels)).toEqual(new Set(["can", "few", "cannot"]));

  const { data: list } = await call<GroceryList>(groceries.GET, { query: `?week_start=${WEEK}` });
  const toBuy = list.sections.flatMap(({ items }) => items);
  expect(toBuy.map(({ name }) => name.toLowerCase())).toEqual(expect.arrayContaining(["ground turkey", "corn tortillas", "salmon fillets"]));
  expect(toBuy.find(({ name }) => name === "cabbage")).toMatchObject({ section: "Produce", grams: 108 });
  expect(toBuy.filter(({ on_hand }) => on_hand.length > 0), "food on the shelf that cannot be weighed").toEqual([]);
});
