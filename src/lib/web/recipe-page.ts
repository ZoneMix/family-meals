import { isObject } from "../fields";
import { cutText } from "../food/cut";
import { MEAL_TYPES, type Macros } from "../types";
import { plainText } from "./plain-text";

type Node = Record<string, unknown>;
/** What a page says about its recipe, in the shape a new recipe is sent in. */
export type PageRecipe = {
  title: string;
  ingredients: string[];
  steps: string[];
  servings?: number;
  prep_minutes?: number;
  meal_type?: string;
  macros?: Macros;
};
export type RecipePage = { title: string | null; recipe: PageRecipe | null; image: string | null };

const MAX_DEPTH = 8;
const MAX_LINES = 200;
const MAX_MINUTES = 20_000;

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);
const textOf = (value: unknown, max: number): string =>
  typeof value === "string" || typeof value === "number" ? cutText(plainText(String(value)), max).trim() : "";
const typesOf = (node: Node) => listOf(node["@type"]).map((type) => (typeof type === "string" ? type.replace(/^.*[/:]/, "").toLowerCase() : ""));

/** Walks forward only, so a page made of broken tags cannot make this slow. */
function* scripts(html: string): Generator<string> {
  const opening = /<script\b/gi;
  const closing = /<\/script/gi;
  for (let found = opening.exec(html); found; found = opening.exec(html)) {
    const start = html.indexOf(">", found.index);
    closing.lastIndex = start;
    const end = start === -1 ? null : closing.exec(html);
    if (!end) return;
    if (/application\/ld\+json/i.test(html.slice(found.index, start))) yield html.slice(start + 1, end.index);
    opening.lastIndex = end.index;
  }
}

function parsed(text: string): unknown {
  // Sites leave raw line breaks inside strings, which JSON does not allow.
  const tidy = text.replace(/^\s*(<!--|\/\/<!\[CDATA\[|<!\[CDATA\[)|(-->|\/\/\]\]>|\]\]>)\s*$/g, "").replace(/[\u0000-\u001f]+/g, " ");
  try {
    return JSON.parse(tidy);
  } catch {
    return null;
  }
}

/** Recipes nearest the top come first, so the page's own recipe wins over one it only mentions. */
function recipesIn(data: unknown): Node[] {
  const found: Node[] = [];
  let level: unknown[] = [data];
  for (let depth = 0; depth < MAX_DEPTH && level.length > 0; depth++) {
    const next: unknown[] = [];
    for (const value of level) {
      if (Array.isArray(value)) for (const entry of value) next.push(entry);
      else if (isObject(value)) {
        if (typesOf(value).includes("recipe")) found.push(value);
        else for (const entry of Object.values(value)) next.push(entry);
      }
    }
    level = next;
  }
  return found;
}

function stepsFrom(value: unknown, depth = 0): string[] {
  if (depth > MAX_DEPTH) return [];
  if (typeof value === "string") {
    return value.split(/\r?\n|<br\s*\/?>|<\/(?:p|li|div)>/i).map((line) => textOf(line, 4000)).filter(Boolean);
  }
  if (Array.isArray(value)) return value.flatMap((entry) => stepsFrom(entry, depth + 1));
  if (!isObject(value)) return [];
  const inner = stepsFrom(value.itemListElement, depth + 1);
  const name = textOf(value.name, 200);
  if (typesOf(value).includes("howtosection")) {
    const [first, ...rest] = inner.length > 0 ? inner : stepsFrom(value.text, depth + 1);
    return first === undefined ? [] : [name === "" ? first : cutText(`${name.replace(/:$/, "")}: ${first}`, 4000), ...rest];
  }
  const own = textOf(value.text, 4000);
  if (own !== "") return [own];
  return inner.length > 0 ? inner : name === "" ? [] : [name];
}

const DURATION = /^P(?:([\d.]+)Y)?(?:([\d.]+)M)?(?:([\d.]+)W)?(?:([\d.]+)D)?(?:T(?:([\d.]+)H)?(?:([\d.]+)M)?(?:([\d.]+)S)?)?$/i;
const MINUTES = [525_600, 43_200, 10_080, 1440, 60, 1, 1 / 60];

/** Minutes in an ISO 8601 duration such as PT1H30M, or null when it holds none. */
export function minutesIn(value: unknown): number | null {
  const found = typeof value === "string" && value.length < 60 ? value.trim().replace(/,/g, ".").match(DURATION) : null;
  if (!found) return null;
  const minutes = MINUTES.reduce((sum, each, index) => sum + each * Number(found[index + 1] ?? 0), 0);
  return Number.isFinite(minutes) && minutes > 0 ? Math.min(MAX_MINUTES, Math.max(1, Math.round(minutes))) : null;
}

/** The same as the Mealie import: the total time, or preparing and cooking added up. */
const timeOf = (node: Node): number | null =>
  minutesIn(node.totalTime) ?? ((minutesIn(node.prepTime) ?? 0) + (minutesIn(node.cookTime) ?? 0) || null);

const numberFrom = (value: unknown): number | null => {
  const found = textOf(value, 200).replace(/(\d),(?=\d{3})/g, "$1").match(/\d+(\.\d+)?/);
  return found ? Number(found[0]) : null;
};

function servingsOf(node: Node): number | null {
  return listOf(node.recipeYield).map(numberFrom).find((count) => count !== null && count >= 0.5 && count <= 200) ?? null;
}

function macrosOf(node: Node): Macros | null {
  if (!isObject(node.nutrition)) return null;
  const { calories, proteinContent, carbohydrateContent, fatContent } = node.nutrition;
  const values = [calories, proteinContent, carbohydrateContent, fatContent].map(numberFrom);
  const [kcal = 0, protein = 0, carbs = 0, fat = 0] = values.map((value) => Math.round(value ?? 0));
  if (kcal === 0 || kcal > 20_000 || Math.max(protein, carbs, fat) > 2000) return null;
  return { kcal, protein, carbs, fat, estimated: values.includes(null) };
}

/** An image is written as an address, an ImageObject, or a list of either. */
export function imageOf(value: unknown, base: string): string | null {
  for (const entry of listOf(value).flat()) {
    const address = isObject(entry) ? [entry.url, entry.contentUrl].flat().find((url) => typeof url === "string") : entry;
    if (typeof address !== "string" || !URL.canParse(address.trim(), base)) continue;
    const url = new URL(address.trim(), base);
    if (url.protocol === "https:" || url.protocol === "http:") return url.href;
  }
  return null;
}

function recipeFrom(node: Node): PageRecipe | null {
  const title = textOf(node.name ?? node.headline, 200);
  const lines = listOf(node.recipeIngredient ?? node.ingredients);
  const ingredients = lines.map((line) => textOf(line, 300)).filter(Boolean).slice(0, MAX_LINES);
  const steps = stepsFrom(node.recipeInstructions).slice(0, MAX_LINES);
  if (title === "" || ingredients.length === 0 || steps.length === 0) return null;
  const servings = servingsOf(node);
  const prep_minutes = timeOf(node);
  const macros = macrosOf(node);
  const categories = listOf(node.recipeCategory).map((category) => textOf(category, 200).toLowerCase());
  const meal_type = MEAL_TYPES.find((meal) => categories.some((category) => category.includes(meal)));
  return {
    title, ingredients, steps,
    ...(servings !== null && { servings }), ...(prep_minutes !== null && { prep_minutes }),
    ...(macros !== null && { macros }), ...(meal_type && { meal_type }),
  };
}

function pageTitle(html: string): string | null {
  const start = html.search(/<title\b/i);
  const found = start === -1 ? null : html.slice(start, start + 2000).match(/^<title[^>]*>([^<]*)/i);
  return textOf(found?.[1], 200) || null;
}

/** Reads the schema.org Recipe a page carries for search engines. One without a name, food or steps is not usable. */
export function readRecipePage(html: string, base: string): RecipePage {
  for (const node of [...scripts(html)].flatMap((text) => recipesIn(parsed(text)))) {
    const recipe = recipeFrom(node);
    if (recipe) return { title: recipe.title, recipe, image: imageOf(node.image, base) };
  }
  return { title: pageTitle(html), recipe: null, image: null };
}
