import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import * as complete from "@/app/api/bot/recipes/imports/[id]/complete/route";
import * as botImport from "@/app/api/bot/recipes/import/route";
import * as botImports from "@/app/api/bot/recipes/imports/route";
import * as botRecipes from "@/app/api/bot/recipes/route";
import * as dismiss from "@/app/api/link-imports/[id]/dismiss/route";
import * as links from "@/app/api/link-imports/route";
import * as plan from "@/app/api/plan/route";
import * as approve from "@/app/api/recipes/[id]/approve/route";
import * as cooked from "@/app/api/recipes/[id]/cooked/route";
import * as discard from "@/app/api/recipes/[id]/discard/route";
import * as photo from "@/app/api/recipes/[id]/photo/route";
import * as one from "@/app/api/recipes/[id]/route";
import * as recipes from "@/app/api/recipes/route";
import { sql } from "@/lib/db";
import type { Imported } from "@/lib/links";
import type { LinkImport, LinkImports, Recipe, RecipeCard } from "@/lib/types";
import { host, page, resetWeb, withJsonLd } from "./fake-web";
import { addRecipe, call, clean, lastAudit, useBots, WEEK } from "./help";

vi.mock("@/lib/web/wire", async () => (await import("./fake-web")).fakeWire());

let folder = "";
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "meals-links-"));
  process.env.PHOTOS_DIR = folder;
});
afterAll(() => rm(folder, { recursive: true }));
beforeEach(async () => {
  useBots();
  await clean();
  resetWeb();
  host("www.food.example");
  host("reel.example");
});

const PAGE = "https://www.food.example/tacos?ref=pin";
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40)]);
const tacos = {
  "@type": "Recipe", name: "Street Tacos", recipeIngredient: ["1 lb ground beef", "8 tortillas"], recipeInstructions: [{ "@type": "HowToStep", text: "Cook." }],
  recipeYield: "6 servings", totalTime: "PT35M", image: "/evil/..%2F..%2Fpasswd.jpg",
};
const written = { title: "Reel Pasta", ingredients: ["1 lb pasta"], steps: ["Boil."] };

const importUrl = (url: unknown) => call<Imported>(botImport.POST, { bot: "shopping-bot", body: { url } });
async function importTacos(): Promise<Recipe> {
  page(PAGE, { body: withJsonLd(tacos) });
  const { status, data } = await importUrl(PAGE);
  expect([status, data.status]).toEqual([201, "imported"]);
  return data.recipe as Recipe;
}
async function pendingReel(): Promise<LinkImport> {
  page("https://reel.example/1", { body: "<title>Creamy pasta &#x1F35D;</title>" });
  const { status, data } = await importUrl("https://reel.example/1");
  expect([status, data.status, data.recipe]).toEqual([201, "pending", null]);
  return data.import as LinkImport;
}
const waiting = async () => (await call<LinkImports>(links.GET)).data;
const bookIds = async () => (await call<{ recipes: RecipeCard[] }>(recipes.GET)).data.recipes.map(({ id }) => id);

test("a link to a recipe saves it for review with its source and its photo under a made-up name", async () => {
  page("https://www.food.example/evil/..%2F..%2Fpasswd.jpg", { body: JPEG, headers: { "content-type": "text/plain" } });
  const recipe = await importTacos();
  expect(recipe).toMatchObject({
    id: "street-tacos", title: "Street Tacos", source_kind: "imported", source_url: PAGE, source_host: "food.example", servings: 6, prep_minutes: 35,
    awaiting_review: true, created_by: "shopping-bot", steps: ["Cook."], ingredients: [{ name: "ground beef", quantity: 1, unit: "lb" }, { name: "tortillas" }],
  });
  expect(recipe.photo_filename).toMatch(/^imported-[0-9a-f-]{36}\.jpg$/);
  expect(await readdir(folder)).toEqual([recipe.photo_filename]);
  const served = await photo.GET(new Request("http://meals.test/"), { params: Promise.resolve({ id: recipe.id }) });
  expect([served.status, served.headers.get("content-type")]).toEqual([200, "image/jpeg"]);
  expect(await lastAudit()).toMatchObject({ actor: "shopping-bot", action: "recipe.create", entity_id: "street-tacos", details: { source_kind: "imported" } });
});

test.each(["http://192.168.1.4/photo.jpg", "https://www.food.example/page.html"])("a photo at %s is left out and the recipe is kept", async (image) => {
  page("https://www.food.example/page.html", { body: "<html>", headers: { "content-type": "image/jpeg" } });
  page(PAGE, { body: withJsonLd({ ...tacos, image }) });
  const before = await readdir(folder);
  expect((await importUrl(PAGE)).data.recipe).toMatchObject({ photo_filename: null });
  expect(await readdir(folder)).toEqual(before);
});

test("an imported recipe is in no list, plan or pantry until a person approves it", async () => {
  const { id } = await importTacos();
  expect(await bookIds()).toEqual([]);
  expect((await call<{ count: number }>(botRecipes.GET, { bot: "alex-bot" })).data.count).toBe(0);
  const slots = { week_start: WEEK, slots: { monDinner: id } };
  expect((await call(plan.PATCH, { method: "PATCH", body: slots })).status).toBe(422);
  expect((await call(cooked.POST, { id, body: {} })).data).toMatchObject({ error: "not_reviewed" });
  expect((await waiting()).recipes.map((recipe) => recipe.id)).toEqual([id]);

  expect((await call(approve.POST, { person: "sam", id, body: {} })).status).toBe(200);
  expect(await lastAudit()).toMatchObject({ actor: "sam", action: "recipe.approve", entity_id: id, details: { imported_by: "shopping-bot" } });
  expect(await bookIds()).toEqual([id]);
  expect((await waiting()).recipes).toEqual([]);
  expect((await call(plan.PATCH, { method: "PATCH", body: slots })).status).toBe(200);
  expect((await call(approve.POST, { id, body: {} })).status).toBe(409);
});

test("what a person corrects is checked and saved, and the rest stays as it was read", async () => {
  const { id } = await importTacos();
  expect((await call(approve.POST, { id, body: { servings: 999 } })).status).toBe(422);
  const { data } = await call<{ recipe: Recipe }>(approve.POST, { id, body: { title: "Tacos", ingredients: ["2 lb beef"], macros: { kcal: 500, protein: 40, carbs: 30, fat: 20 } } });
  expect(data.recipe).toMatchObject({ id, title: "Tacos", servings: 6, steps: ["Cook."], high_protein: true, source_url: PAGE, awaiting_review: false, ingredients: [{ name: "beef", quantity: 2 }] });
});

test("a corrected link or macros can be emptied", async () => {
  const { id } = await importTacos();
  const macros = { kcal: 0, protein: 0, carbs: 0, fat: 0, estimated: true };
  const { data } = await call<{ recipe: Recipe }>(approve.POST, { id, body: { source_url: "", macros } });
  expect(data.recipe).toMatchObject({ source_url: "", source_host: "", macros, high_protein: false });
});

test("an address a phone may hold a photo under is not given to another recipe", async () => {
  const first = await importTacos();
  await call(discard.POST, { id: first.id, body: {} });
  expect((await importTacos()).id).toBe("street-tacos-2");
});

test("a link that grows past the limit once encoded is refused, so none is stored that cannot be finished", async () => {
  const { status, data } = await importUrl(`https://reel.example/${"é".repeat(700)}`);
  expect([status, JSON.stringify(data)]).toEqual([422, expect.stringContaining("2000 characters")]);
  expect((await waiting()).links).toEqual([]);
});

test("a discarded import is gone with its photo, and a recipe in the book cannot be discarded", async () => {
  page("https://www.food.example/evil/..%2F..%2Fpasswd.jpg", { body: JPEG });
  const recipe = await importTacos();
  expect((await call(discard.POST, { person: "alex", id: recipe.id, body: {} })).status).toBe(200);
  expect((await call(one.GET, { id: recipe.id })).status).toBe(404);
  await vi.waitFor(async () => expect(await readdir(folder)).not.toContain(recipe.photo_filename));
  expect(await lastAudit()).toMatchObject({ actor: "alex", action: "recipe.discard", entity_id: recipe.id });
  const soup = await addRecipe({ title: "Soup" });
  expect((await call(discard.POST, { id: soup.id, body: {} })).status).toBe(409);
  expect(await bookIds()).toEqual(["soup"]);
});

test("discarding an import keeps a photo another recipe also uses", async () => {
  page("https://www.food.example/evil/..%2F..%2Fpasswd.jpg", { body: JPEG });
  const first = await importTacos();
  await addRecipe({ title: "Soup", photo_filename: first.photo_filename });
  expect((await call(discard.POST, { id: first.id, body: {} })).status).toBe(200);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(await readdir(folder)).toContain(first.photo_filename);
});

test("an import with an amount no kitchen has can still be put in the book", async () => {
  page(PAGE, { body: withJsonLd({ "@type": "Recipe", name: "Bread", recipeIngredient: ["99999999 kg flour", "1 egg"], recipeInstructions: "Bake." }), headers: { "content-type": "text/html" } });
  const { data } = await importUrl(PAGE);
  expect((await call(approve.POST, { id: data.recipe?.id ?? "", body: {} })).status).toBe(200);
});

test("a page without a recipe waits for a bot, which finishes it for review", async () => {
  const pending = await pendingReel();
  expect(pending).toMatchObject({ url: "https://reel.example/1", source_host: "reel.example", page_title: "Creamy pasta 🍝", reason: "no_recipe", submitted_by: "shopping-bot" });
  const listed = await call<{ imports: LinkImport[]; pending_count: number }>(botImports.GET, { bot: "sam-bot", query: "?status=pending" });
  expect(listed.data).toMatchObject({ pending_count: 1, imports: [{ id: pending.id }] });
  expect((await waiting()).links.map(({ id }) => id)).toEqual([pending.id]);

  const refused = await call<{ problems: { field: string }[] }>(complete.POST, { bot: "sam-bot", id: pending.id, body: { title: "" } });
  expect([refused.status, refused.data.problems.map(({ field }) => field)]).toEqual([422, ["title", "ingredients", "steps"]]);

  const { status, data } = await call<{ import: LinkImport; recipe: Recipe }>(complete.POST, { bot: "sam-bot", id: pending.id, body: { ...written, source_kind: "manual" } });
  expect(status).toBe(201);
  expect(data.recipe).toMatchObject({ id: "reel-pasta", source_kind: "imported", source_url: "https://reel.example/1", awaiting_review: true, created_by: "sam-bot" });
  expect(data.import).toMatchObject({ status: "done", recipe_id: "reel-pasta", finished_by: "sam-bot" });
  expect(await lastAudit()).toMatchObject({ action: "link_import.complete", entity_id: pending.id });
  expect(await waiting()).toMatchObject({ links: [], recipes: [{ id: "reel-pasta" }] });
  expect((await call(complete.POST, { bot: "sam-bot", id: pending.id, body: written })).status).toBe(409);
});

test("a person can drop a link nobody will finish", async () => {
  const pending = await pendingReel();
  const { data } = await call<{ import: LinkImport }>(dismiss.POST, { person: "alex", id: pending.id, body: {} });
  expect(data.import).toMatchObject({ status: "dismissed", finished_by: "alex" });
  expect((await call(complete.POST, { bot: "sam-bot", id: pending.id, body: written })).status).toBe(409);
  expect((await call(dismiss.POST, { id: "nope", body: {} })).status).toBe(404);
});

test.each([
  ["the site refuses", { status: 403 }, "unreachable"],
  ["the page is too large", { body: Buffer.alloc(2_000_001) }, "too_big"],
])("when %s, the link waits for a bot and says why", async (_, reply, reason) => {
  page("https://reel.example/2", reply);
  expect((await importUrl("https://reel.example/2")).data.import).toMatchObject({ reason, page_title: null });
});

test.each<[unknown, string]>([
  ["http://192.168.1.1/", "blocked_url"], ["http://localhost/", "blocked_url"], ["https://nowhere.example/", "no_such_site"],
  ["file:///etc/passwd", "invalid"], ["javascript:alert(1)", "invalid"], ["https://user:pass@food.example/", "invalid"], ["tacos", "invalid"], ["", "invalid"], [undefined, "invalid"],
])("the link %j is refused as %s and nothing is kept", async (url, error) => {
  host("localhost", "127.0.0.1");
  const { status, data } = await importUrl(url);
  expect([status, (data as unknown as { error: string }).error]).toEqual([422, error]);
  expect(await sql("select 1 from link_imports")).toEqual([]);
  expect(await sql("select 1 from audit_log")).toEqual([]);
});

test("a link sent twice after a lost reply is imported once", async () => {
  page(PAGE, { body: withJsonLd(tacos) });
  const sent = { person: "sam", body: { url: PAGE }, headers: { "x-request-id": "3f2b8c1e-1111-4222-8333-444455557777" } };
  expect((await call<Imported>(links.POST, sent)).data.recipe).toMatchObject({ created_by: "sam" });
  expect((await call(links.POST, sent)).data).toEqual({ ok: true, replayed: true });
  expect((await waiting()).recipes).toHaveLength(1);
});

test("the migration lets old rows through and leaves them in the book", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  try {
    for (const file of ["001_init.sql", "002_hidden.sql"]) await db.exec(await readFile(`migrations/${file}`, "utf8"));
    await db.exec("insert into recipes (id, title, source_kind, macros, ingredients, steps) values ('old', 'Old', 'reel', '{}', '[]', '[]')");
    await db.exec(await readFile("migrations/003_links_and_photos.sql", "utf8"));
    expect((await db.query("select source_kind, awaiting_review from recipes")).rows).toEqual([{ source_kind: "reel", awaiting_review: false }]);
    await expect(db.query("update recipes set source_kind = 'other'")).rejects.toThrow(/source_kind/);
  } finally {
    await db.close();
  }
});
