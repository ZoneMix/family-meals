// Fills an empty app with examples/household.json. With "recipes" at the end, it adds only the recipes.
// While some of the recipes are missing it can be run again, and adds only what is not there yet.
import { readFile } from "node:fs/promises";
import { photosFolder, saveImage } from "../src/lib/images.ts";

const onlyRecipes = process.argv[2] === "recipes";
const app = `http://127.0.0.1:${process.env.PORT || 3220}`;
const { recipes, pantry, plan, targets } = JSON.parse(await readFile(new URL("../examples/household.json", import.meta.url), "utf8"));

const stop = (message) => {
  console.error(`example: ${message}`);
  process.exit(1);
};

async function send(path, method, body) {
  const response = await fetch(`${app}/api/${path}`, {
    method, headers: { "content-type": "application/json" }, ...(body && { body: JSON.stringify(body) }),
  }).catch(() => stop(`nothing answers at ${app}. Start the app first.`));
  if (!response.ok) stop(`${method} ${path} answered ${response.status}: ${await response.text()}`);
  return response.json();
}

const [book, shelf, week] = await Promise.all(["recipes", "pantry", "plan"].map((path) => send(path, "GET")));
const isPlanned = Object.values(week.plan.slots).some(Boolean);
const added = new Set(book.recipes.map(({ id }) => id));
const missing = recipes.filter(({ id }) => !added.has(id));
const isOthers = (held, ours) => held.some((name) => !ours.includes(name));
const foods = shelf.items.map(({ name }) => name);
const isInUse = missing.length === 0 || isOthers([...added], recipes.map(({ id }) => id))
  || (!onlyRecipes && (isPlanned || isOthers(foods, pantry.map(({ name }) => name))));
if (isInUse) stop("the app already holds recipes, food or a plan, so nothing was added.");

if (!onlyRecipes) {
  for (const item of pantry.filter(({ name }) => !foods.includes(name))) await send("pantry", "POST", item);
}
for (const recipe of recipes) {
  const photo = await readFile(new URL(`../examples/photos/${recipe.photo_filename}`, import.meta.url));
  await saveImage(photosFolder(), recipe.photo_filename, photo);
  if (missing.includes(recipe)) await send("recipes", "POST", recipe);
  const shown = await fetch(`${app}/api/recipes/${recipe.id}/photo`);
  if (!shown.ok) stop("the app cannot find the photos. Set the same PHOTOS_DIR here as for the app, and run this again.");
}
if (!onlyRecipes) {
  const known = week.targets.map(({ person_key }) => person_key);
  const theirs = Object.fromEntries(Object.entries(targets).filter(([key]) => known.includes(key)));
  await send("plan", "PATCH", { ...plan, week_start: week.plan.week_start, ...(Object.keys(theirs).length > 0 && { targets: theirs }) });
}
console.log(onlyRecipes ? `Added ${missing.length} recipes.` : `Added ${missing.length} recipes, ${pantry.length} foods and a plan for the week.`);
