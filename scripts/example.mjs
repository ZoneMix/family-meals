// Fills an empty app with examples/household.json. With "recipes" at the end, it adds only the recipes.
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
if (book.recipes.length > 0 || (!onlyRecipes && (shelf.items.length > 0 || isPlanned))) {
  stop("the app already holds recipes, food or a plan, so nothing was added.");
}

for (const recipe of recipes) {
  const photo = await readFile(new URL(`../examples/photos/${recipe.photo_filename}`, import.meta.url));
  await saveImage(photosFolder(), recipe.photo_filename, photo);
  await send("recipes", "POST", recipe);
}
if (!onlyRecipes) {
  for (const item of pantry) await send("pantry", "POST", item);
  const known = week.targets.map(({ person_key }) => person_key);
  const theirs = Object.fromEntries(Object.entries(targets).filter(([key]) => known.includes(key)));
  await send("plan", "PATCH", { ...plan, week_start: week.plan.week_start, ...(Object.keys(theirs).length > 0 && { targets: theirs }) });
}
const shown = await fetch(`${app}/api/recipes/${recipes[0].id}/photo`);
if (!shown.ok) stop("the recipes were added, but the app cannot find their photos. Set the same PHOTOS_DIR here as for the app.");
console.log(onlyRecipes ? `Added ${recipes.length} recipes.` : `Added ${recipes.length} recipes, ${pantry.length} foods and a plan for the week.`);
