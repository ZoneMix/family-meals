import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import * as one from "@/app/api/recipes/[id]/route";
import { sql } from "@/lib/db";
import type { Recipe } from "@/lib/types";
import { importMealie } from "../scripts/mealie/import";
import { addRecipe, call, clean, useBots } from "./help";

const nothing = { recipeYieldQuantity: 0, totalTimeSeconds: null, prepTimeSeconds: null, performTimeSeconds: null, recipeCategory: [], nutrition: null };
const mealie = [
  {
    ...nothing, id: "m-1", slug: "taco-night", name: "Taco Night", image: "v1", orgURL: "https://www.example.com/tacos", recipeServings: 6, totalTimeSeconds: 2100,
    recipeIngredient: [{ display: "2 lbs ground beef" }, { display: "3 garlic cloves (minced)" }, { display: "1 tsp fine sea salt, plus more for serving at the table" }],
    recipeInstructions: [{ title: "Filling", text: "Brown the **beef**." }, { title: "", text: "Serve." }],
  },
  {
    ...nothing, id: "m-2", slug: "plain-rice", name: "Plain Rice", image: "v2", orgURL: null, recipeServings: 0,
    nutrition: { calories: "210 kcal", proteinContent: "4 g", carbohydrateContent: "45", fatContent: "0.5" },
    recipeIngredient: [{ display: "1 cup rice" }], recipeInstructions: [{ title: "", text: "Boil." }],
  },
  { ...nothing, id: "m-3", slug: "no-photo", name: "No Photo", image: null, orgURL: "", recipeServings: 2, recipeIngredient: [], recipeInstructions: [] },
];
const canvas = `const ADDED_RECIPES: Recipe[] = [
  { id: "reel-bowl", t: "Reel Bowl: quick, easy", sh: "", su: "https://example.com/reel", src: "reel", mt: "lunch", srv: 2, min: 15, hp: true,
    m: { k: 400, p: 30, c: 40, f: 10, e: true }, ing: [{ n: "rice", u: "1 cup rice", g: 185, e: true, s: "Pantry" }], st: ["Mix."], },
];
const MEALIE_RECIPES: Recipe[] = [{"id":"taco-night","t":"Taco Night","sh":"example.com","su":"","src":"mealie","mt":"lunch","srv":6,"min":40,"hp":true,"m":{"k":510,"p":41,"c":22,"f":28,"e":true},"ing":[{"n":"beef","u":"2 lbs ground beef","g":100,"e":true,"s":"Produce"},{"n":"garlic","u":"3 garlic cloves (minced)","g":12,"e":true,"s":"Produce"},{"n":"salt","u":"1 tsp fine sea salt, plus more","g":5,"e":true,"s":"Pantry"}],"st":["Brown"],"kid":{"sk":["salt"]}}];
`;

const asked: { method: string; url: string }[] = [];
const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://mealie.test");
  asked.push({ method: request.method ?? "", url: url.pathname });
  const json = (value: unknown) => response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(value));
  if (url.pathname === "/api/explore/groups/home/recipes") {
    const page = Number(url.searchParams.get("page"));
    return json({ total: 3, total_pages: 2, items: page === 1 ? mealie.slice(0, 2) : mealie.slice(2) });
  }
  const detail = mealie.find(({ slug }) => url.pathname.endsWith(`/recipes/${slug}`));
  if (detail) return json(detail);
  if (url.pathname === "/api/media/recipes/m-1/images/original.webp") return response.writeHead(200, { "content-type": "image/webp" }).end("taco photo");
  // Mealie answers a missing photo with its own page and status 200.
  return response.writeHead(200, { "content-type": "text/html" }).end("<html></html>");
});

let photosDir = "";
let baseUrl = "";
beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
beforeEach(async () => {
  useBots();
  await clean();
  photosDir = await mkdtemp(path.join(tmpdir(), "meals-import-"));
  asked.length = 0;
  return () => rm(photosDir, { recursive: true });
});
afterAll(() => {
  server.close();
  vi.restoreAllMocks();
});
const recipe = async (id: string) => (await call<{ recipe: Recipe }>(one.GET, { id })).data.recipe;

test("recipes come from Mealie in full, with the canvas filling in what Mealie lacks", async () => {
  expect(await importMealie({ baseUrl, photosDir, canvas })).toEqual({ total_mealie: 3, upserted: 4, photos_saved: 1, photos_existing: 0, photo_errors: 1 });
  expect(await recipe("taco-night")).toMatchObject({
    title: "Taco Night", source_host: "example.com", source_kind: "mealie", meal_type: "lunch", servings: 6, prep_minutes: 35, high_protein: true,
    macros: { kcal: 510, protein: 41, carbs: 22, fat: 28, estimated: true },
    steps: ["Filling: Brown the beef.", "Serve."],
    kid_info: { skips: ["fine sea salt"] },
    photo_filename: "taco-night.webp",
  });
  // "2 lbs" is written in the line, so it beats the canvas's guess of 100 g. The garlic had no weight.
  const { ingredients } = await recipe("taco-night");
  expect(ingredients.map(({ name, grams }) => [name, Math.round(grams)])).toEqual([["ground beef", 907], ["garlic cloves", 12], ["fine sea salt", 5]]);
  expect(await recipe("plain-rice")).toMatchObject({ servings: 4, high_protein: false, macros: { kcal: 210, protein: 4, carbs: 45, fat: 1, estimated: false }, photo_filename: null });
  expect(await recipe("reel-bowl")).toMatchObject({ title: "Reel Bowl: quick, easy", source_kind: "reel", meal_type: "lunch" });
  expect(await readFile(path.join(photosDir, "taco-night.webp"), "utf8")).toBe("taco photo");
  expect(await readdir(photosDir)).toEqual(["taco-night.webp"]);
});

test("Mealie is only ever read", async () => {
  await importMealie({ baseUrl, photosDir, canvas });
  expect(new Set(asked.map(({ method }) => method))).toEqual(new Set(["GET"]));
});

test("running it again without the canvas keeps the canvas's numbers and changes nothing", async () => {
  await importMealie({ baseUrl, photosDir, canvas });
  const before = await sql("select * from recipes order by id");
  expect(await importMealie({ baseUrl, photosDir, canvas: null })).toMatchObject({ photos_saved: 0, photos_existing: 1, upserted: 3 });
  expect(await sql("select * from recipes order by id")).toEqual(before);
  await importMealie({ baseUrl, photosDir, canvas });
  expect(await sql("select * from recipes order by id")).toEqual(before);
});

test("a hidden recipe stays hidden when the import updates it", async () => {
  await importMealie({ baseUrl, photosDir, canvas });
  await sql("update recipes set hidden = true, title = 'Old name' where id = 'taco-night'");
  await importMealie({ baseUrl, photosDir, canvas });
  expect(await sql("select title, hidden from recipes where id = 'taco-night'")).toEqual([{ title: "Taco Night", hidden: true }]);
});

test("a recipe the family added under the same address is left alone", async () => {
  await addRecipe({ title: "Plain Rice", steps: ["Our own way."] });
  await importMealie({ baseUrl, photosDir, canvas: null });
  expect(await recipe("plain-rice")).toMatchObject({ steps: ["Our own way."], created_by: "alex-bot" });
  expect(await recipe("plain-rice-2")).toMatchObject({ steps: ["Boil."], created_by: "import" });
});
