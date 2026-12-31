import { Fields, isObject } from "./fields";
import { parseIngredient } from "./food/parse";
import { guessSection } from "./food/sections";
import { MEAL_TYPES, SOURCE_KINDS, type Ingredient, type KidInfo, type Macros, type Recipe, type RecipeFlags } from "./types";

export type RecipeInput = Omit<Recipe, keyof RecipeFlags | "awaiting_review" | "id" | "created_by" | "created_at" | "updated_at"> & { id: string | null };

const HIGH_PROTEIN_GRAMS = 20;

function readIngredient(fields: Fields): Ingredient {
  const name = fields.text("name");
  const unit_text = fields.text("unit_text", { max: 300, fallback: "" });
  const quantity = fields.has("quantity") ? fields.number("quantity") : undefined;
  const unit = fields.has("unit") ? fields.text("unit", { max: 40, fallback: "" }) : undefined;
  const line = unit_text || [quantity, unit, name].filter((part) => part !== undefined && part !== "").join(" ");
  const read = parseIngredient(line);
  const amount = quantity ?? read.quantity;
  const measure = unit ?? read.unit;
  return {
    name,
    unit_text: line,
    grams: fields.number("grams", { fallback: read.grams }),
    estimated: fields.flag("estimated", !fields.has("grams") && read.estimated),
    section: fields.text("section", { max: 60, fallback: guessSection(name) }),
    ...(amount !== undefined && { quantity: amount }),
    ...(measure !== undefined && { unit: measure }),
  };
}

function readMacros(fields: Fields): Macros {
  return {
    kcal: fields.number("kcal", { max: 20_000 }),
    protein: fields.number("protein", { max: 2_000 }),
    carbs: fields.number("carbs", { max: 2_000 }),
    fat: fields.number("fat", { max: 2_000 }),
    estimated: fields.flag("estimated", true),
  };
}

function readLines(fields: Fields, field: string, max: number): string[] {
  return fields.list(field, max).flatMap((line, index) => {
    if (typeof line === "string" && line.trim() !== "" && line.length <= 4000) return [line.trim()];
    fields.problem(`${field}[${index}]`, "has to be text of 4000 characters or fewer");
    return [];
  });
}

function readKidInfo(fields: Fields): KidInfo {
  return {
    ...(fields.has("skips") && { skips: readLines(fields, "skips", 50) }),
    ...(fields.has("notes") && { notes: readLines(fields, "notes", 50) }),
  };
}

function readSource(fields: Fields): { source_url: string; source_host: string } {
  const source_url = fields.text("source_url", { max: 2000, fallback: "" });
  const parsed = URL.canParse(source_url) ? new URL(source_url) : null;
  const isWeb = parsed?.protocol === "https:" || parsed?.protocol === "http:";
  if (source_url !== "" && !isWeb) fields.problem("source_url", "has to start with http:// or https://");
  const host = isWeb && parsed ? parsed.hostname.replace(/^www\./, "") : "";
  return { source_url, source_host: fields.text("source_host", { fallback: host }) || host };
}

/** Ingredients can be sent as written lines, such as "1 lb ground beef", or as objects. */
export function readRecipe(body: Record<string, unknown>): RecipeInput {
  const fields = new Fields(body);
  const id = fields.optionalText("id", 160);
  if (id !== null && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) fields.problem("id", "can only hold lowercase letters, digits and single hyphens");
  const photo_filename = fields.optionalText("photo_filename", 200);
  if (photo_filename !== null && !/^[a-z0-9-]+\.(webp|jpg|jpeg|png)$/.test(photo_filename)) {
    fields.problem("photo_filename", "has to be a plain file name such as tacos.webp");
  }
  const noMacros: Macros = { kcal: 0, protein: 0, carbs: 0, fat: 0, estimated: true };
  const macros = fields.has("macros") ? fields.within("macros", fields.raw("macros"), readMacros) : noMacros;
  const recipe: RecipeInput = {
    id,
    title: fields.text("title"),
    ...readSource(fields),
    source_kind: fields.oneOf("source_kind", SOURCE_KINDS, "manual"),
    meal_type: fields.oneOf("meal_type", MEAL_TYPES, "dinner"),
    servings: fields.number("servings", { min: 0.5, max: 200, fallback: 4 }),
    prep_minutes: Math.round(fields.number("prep_minutes", { max: 20_000, fallback: 30 })),
    high_protein: fields.flag("high_protein", macros.protein >= HIGH_PROTEIN_GRAMS),
    macros,
    ingredients: fields.list("ingredients", 200).map((line, index) => {
      if (typeof line === "string" && line.trim() !== "" && line.length <= 300) return parseIngredient(line);
      return fields.within(`ingredients[${index}]`, isObject(line) ? line : null, readIngredient);
    }),
    steps: readLines(fields, "steps", 200),
    kid_info: fields.raw("kid_info") ? fields.within("kid_info", fields.raw("kid_info"), readKidInfo) : null,
    photo_filename,
  };
  fields.done();
  return recipe;
}
