import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import * as health from "@/app/healthz/route";
import * as botRecipes from "@/app/api/bot/recipes/route";
import * as photo from "@/app/api/recipes/[id]/photo/route";
import * as one from "@/app/api/recipes/[id]/route";
import * as recipes from "@/app/api/recipes/route";
import { sql } from "@/lib/db";
import { photoPath } from "@/lib/photos";
import type { Recipe, RecipeCard } from "@/lib/types";
import { addRecipe, call, clean, lastAudit, useBots } from "./help";

let folder = "";
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "meals-photos-"));
  await mkdir(path.join(folder, "photos"));
  await writeFile(path.join(folder, "photos", "tacos.webp"), "a photo of tacos");
  await writeFile(path.join(folder, "private.webp"), "not for anyone");
  process.env.PHOTOS_DIR = path.join(folder, "photos");
});
afterAll(() => rm(folder, { recursive: true }));
beforeEach(async () => {
  useBots();
  await clean();
});

const found = async (query: string) => {
  const { data } = await call<{ recipes: Recipe[] }>(botRecipes.GET, { bot: "alex-bot", query });
  return data.recipes.map(({ id }) => id);
};

test("bots search by words, meal, protein and calories together", async () => {
  await addRecipe({ title: "Beef Tacos", macros: { kcal: 500, protein: 35, carbs: 30, fat: 20 } });
  await addRecipe({ title: "Taco Soup", macros: { kcal: 900, protein: 40, carbs: 30, fat: 20 }, meal_type: "lunch", ingredients: ["1 lb chicken breast"] });
  await addRecipe({ title: "Oatmeal", macros: { kcal: 300, protein: 8, carbs: 50, fat: 5 }, meal_type: "breakfast", ingredients: ["1 cup oats"] });
  expect(await found("?q=TACO")).toEqual(["beef-tacos", "taco-soup"]);
  expect(await found("?q=chicken")).toEqual(["taco-soup"]);
  expect(await found("?q=taco&min_protein=30&max_kcal=600")).toEqual(["beef-tacos"]);
  expect(await found("?meal_type=breakfast")).toEqual(["oatmeal"]);
  expect((await call(botRecipes.GET, { bot: "alex-bot", query: "?min_protein=lots" })).status).toBe(422);
});

test("written ingredient lines are read into amounts, and titles that repeat get their own address", async () => {
  const lines = { title: "Tía's Tacos!", ingredients: ["2 lbs ground beef", "1 cup rice"] };
  const first = await addRecipe(lines);
  expect(first).toMatchObject({ id: "tias-tacos", created_by: "alex-bot", ingredients: [{ name: "ground beef" }, { name: "rice" }] });
  expect(first.ingredients[0]?.grams).toBeCloseTo(907, 0);
  expect((await addRecipe(lines)).id).toBe("tias-tacos-2");
  expect((await call(botRecipes.POST, { bot: "alex-bot", body: { ...lines, id: "tias-tacos", steps: ["Cook."] } })).status).toBe(409);
});

test("a recipe added in the app shows up in the book with its author in the log", async () => {
  const { status } = await call(recipes.POST, { person: "sam", body: { title: "Soup", ingredients: ["1 onion"], steps: ["Simmer."] } });
  expect(status).toBe(201);
  const { data } = await call<{ recipes: RecipeCard[] }>(recipes.GET);
  expect(data.recipes).toMatchObject([{ id: "soup", has_photo: false, ingredient_names: ["onion"] }]);
  expect(await lastAudit()).toMatchObject({ actor: "sam", action: "recipe.create", entity_id: "soup" });
  expect((await call(one.GET, { id: "soup" })).data).toMatchObject({ recipe: { steps: ["Simmer."], created_by: "sam" } });
  expect((await call(one.GET, { id: "stew" })).status).toBe(404);
});

test("a recipe that cannot be used is refused with each reason", async () => {
  const body = { title: "", source_url: "javascript:alert(1)", servings: 0, ingredients: [{ grams: 5 }], steps: [], photo_filename: "../x.webp" };
  const { status, data } = await call<{ problems: { field: string }[] }>(botRecipes.POST, { bot: "alex-bot", body });
  expect(status).toBe(422);
  expect(data.problems.map(({ field }) => field).sort()).toEqual(["ingredients[0].name", "photo_filename", "servings", "source_url", "steps", "title"]);
});

const photoOf = (id: string, headers: Record<string, string> = {}) =>
  photo.GET(new Request("http://meals.test/", { headers }), { params: Promise.resolve({ id }) });

test("a photo is served as an image and not sent again when the phone has it", async () => {
  await addRecipe({ photo_filename: "tacos.webp" });
  const response = await photoOf("tacos");
  expect([response.status, response.headers.get("content-type"), await response.text()]).toEqual([200, "image/webp", "a photo of tacos"]);
  expect((await photoOf("tacos", { "if-none-match": response.headers.get("etag") ?? "" })).status).toBe(304);
});

test.each(["../private", "..%2Fprivate", "tacos/../../private", "tacos.webp", "TACOS", "", "tacos\0"])(
  "a photo address of %j is refused",
  async (id) => expect((await photoOf(id)).status).toBe(400),
);

test("a photo file name in the database cannot lead out of the photo folder", async () => {
  await addRecipe();
  await sql("update recipes set photo_filename = '../private.webp'");
  expect((await photoOf("tacos")).status).toBe(404);
  expect(photoPath("/data/photos", "/etc/passwd")).toBeNull();
  await sql("update recipes set photo_filename = 'gone.webp'");
  expect((await photoOf("tacos")).status).toBe(404);
});

test("the health check counts recipes", async () => {
  await addRecipe();
  const response = await health.GET();
  expect([response.status, await response.json()]).toEqual([200, { ok: true, db: "ok", recipes: 1 }]);
});
