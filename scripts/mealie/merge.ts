import type { Ingredient, KidInfo, Macros, MealType, SourceKind } from "../../src/lib/types.ts";
import { MEAL_TYPES } from "../../src/lib/types.ts";
import { kidInfoFrom, kindFrom, macrosFrom, mergeIngredients, type CanvasRecipe } from "./canvas.ts";
import type { MealieRecipe } from "./source.ts";

export type Row = {
  id: string;
  mealie_id: string | null;
  title: string;
  source_host: string;
  source_url: string;
  source_kind: SourceKind;
  meal_type: MealType;
  servings: number;
  prep_minutes: number;
  high_protein: boolean;
  macros: Macros;
  ingredients: Ingredient[];
  steps: string[];
  kid_info: KidInfo | null;
};
export type Existing = Pick<
  Row, "id" | "mealie_id" | "source_kind" | "meal_type" | "high_protein" | "macros" | "ingredients" | "kid_info"
>;

const HIGH_PROTEIN_GRAMS = 20;
const present = (values: (string | null | undefined)[]) => values.map((value) => value?.trim() ?? "").filter((value) => value !== "");
const plainText = (text: string) => text.replace(/\*\*/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").trim();

function webAddress(value: string | null): { source_url: string; source_host: string } {
  const parsed = value && URL.canParse(value) ? new URL(value) : null;
  if (!value || !parsed || !/^https?:$/.test(parsed.protocol)) return { source_url: "", source_host: "" };
  return { source_url: value, source_host: parsed.hostname.replace(/^www\./, "") };
}

function macrosOf(nutrition: MealieRecipe["nutrition"]): Macros {
  const read = (field: string) => Number.parseFloat(nutrition?.[field] ?? "");
  const values = [read("calories"), read("proteinContent"), read("carbohydrateContent"), read("fatContent")];
  const [kcal = 0, protein = 0, carbs = 0, fat = 0] = values.map((value) => (Number.isFinite(value) ? Math.round(value) : 0));
  return { kcal, protein, carbs, fat, estimated: values.some((value) => !Number.isFinite(value)) };
}

function minutesOf(recipe: MealieRecipe): number | null {
  const seconds = recipe.totalTimeSeconds || (recipe.prepTimeSeconds ?? 0) + (recipe.performTimeSeconds ?? 0);
  return seconds > 0 ? Math.max(1, Math.round(seconds / 60)) : null;
}

const stepsOf = (recipe: MealieRecipe) =>
  (recipe.recipeInstructions ?? []).flatMap(({ title, text }) => {
    const step = plainText(text ?? "");
    const heading = plainText(title ?? "").replace(/:$/, "");
    return step === "" ? [] : [heading === "" ? step : `${heading}: ${step}`];
  });

function mealTypeOf(recipe: MealieRecipe): MealType {
  const categories = (recipe.recipeCategory ?? []).map(({ name }) => name.toLowerCase());
  return MEAL_TYPES.find((meal) => categories.some((name) => name.includes(meal))) ?? "dinner";
}

/** Without a canvas file, what an earlier import with one worked out is kept. */
function enrichment(recipe: MealieRecipe, lines: string[], canvas: CanvasRecipe | undefined, before: Existing | undefined) {
  if (canvas) {
    const ingredients = mergeIngredients(lines, canvas.ing);
    return { meal_type: canvas.mt, high_protein: canvas.hp, macros: macrosFrom(canvas), ingredients, kid_info: kidInfoFrom(canvas, ingredients) };
  }
  const fresh = mergeIngredients(lines, []);
  if (before) {
    const known = new Map(before.ingredients.map((line) => [line.unit_text, line]));
    const ingredients = fresh.map((line) => ({ ...line, ...known.get(line.unit_text) }));
    const { meal_type, high_protein, macros, kid_info } = before;
    return { meal_type, high_protein, macros, ingredients, kid_info };
  }
  const macros = macrosOf(recipe.nutrition);
  return { meal_type: mealTypeOf(recipe), high_protein: macros.protein >= HIGH_PROTEIN_GRAMS, macros, ingredients: fresh, kid_info: null };
}

export function rowFromMealie(recipe: MealieRecipe, id: string, canvas?: CanvasRecipe, before?: Existing): Row {
  const lines = present((recipe.recipeIngredient ?? []).map(({ display, note }) => display || note));
  return {
    id,
    mealie_id: recipe.id,
    title: recipe.name.trim(),
    ...webAddress(recipe.orgURL),
    source_kind: "mealie",
    servings: recipe.recipeServings || recipe.recipeYieldQuantity || canvas?.srv || 4,
    prep_minutes: minutesOf(recipe) ?? canvas?.min ?? 30,
    steps: stepsOf(recipe),
    ...enrichment(recipe, lines, canvas, before),
  };
}

/** Recipes that live only in the canvas, such as ones written down from a reel. */
export function rowFromCanvas(recipe: CanvasRecipe, id: string): Row {
  const ingredients = mergeIngredients(present(recipe.ing.map(({ u, n }) => u || n)), recipe.ing);
  const { source_url, source_host } = webAddress(recipe.su);
  return {
    id,
    mealie_id: null,
    title: recipe.t,
    source_url,
    source_host: recipe.sh || source_host,
    source_kind: kindFrom(recipe),
    meal_type: recipe.mt,
    servings: recipe.srv > 0 ? recipe.srv : 4,
    prep_minutes: recipe.min,
    high_protein: recipe.hp,
    macros: macrosFrom(recipe),
    ingredients,
    steps: recipe.st,
    kid_info: kidInfoFrom(recipe, ingredients),
  };
}

const addressable = (slug: string) => slug.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "recipe";

/** Keeps the id a recipe already has, and never takes over the id of someone else's recipe. */
export function idPicker(existing: Existing[]): (slug: string, mealieId: string | null) => string {
  const byMealie = new Map(existing.flatMap((row) => (row.mealie_id ? [[row.mealie_id, row.id] as const] : [])));
  const taken = new Map(existing.map((row) => [row.id, row]));
  const given = new Set(byMealie.values());
  return (slug, mealieId) => {
    const kept = mealieId ? byMealie.get(mealieId) : undefined;
    if (kept) return kept;
    const base = addressable(slug);
    for (let copy = 1; ; copy++) {
      const id = copy === 1 ? base : `${base}-${copy}`;
      const owner = taken.get(id);
      const free = !owner || (mealieId === null && owner.mealie_id === null && owner.source_kind !== "mealie");
      if (!free || given.has(id)) continue;
      given.add(id);
      return id;
    }
  };
}
