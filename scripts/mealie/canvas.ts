import type { Ingredient, KidInfo, Macros, MealType, SourceKind } from "../../src/lib/types.ts";
import { parseIngredient } from "../../src/lib/food/parse.ts";

type CanvasLine = { n: string; u: string; g: number; e: boolean; s: string };
export type CanvasRecipe = {
  id: string;
  t: string;
  sh: string;
  su: string;
  src: "mealie" | "reel" | "example";
  mt: MealType;
  srv: number;
  min: number;
  hp: boolean;
  m: { k: number; p: number; c: number; f: number; e: boolean };
  ing: CanvasLine[];
  st: string[];
  kid?: { sk?: string[]; notes?: string[] };
};

/** Turns a TypeScript array of plain values into JSON, leaving the text inside quotes alone. */
function toJson(literal: string): string {
  return literal
    .split(/("(?:[^"\\]|\\.)*")/)
    .map((part, index) => (index % 2 === 1 ? part : part.replace(/\/\/.*$/gm, "").replace(/([A-Za-z_]\w*)(\s*:)/g, '"$1"$2').replace(/,(\s*[\]}])/g, "$1")))
    .join("")
    .replace(/,(\s*[\]}])(?=\s*$)/, "$1");
}

function readList(text: string, name: string): CanvasRecipe[] {
  const start = text.search(new RegExp(`const ${name}: Recipe\\[\\] = \\[`));
  if (start < 0) return [];
  const literal = text.slice(text.indexOf("= [", start) + 2).match(/^\[[\s\S]*?\];\s*(?:\n|$)/)?.[0];
  if (!literal) throw new Error(`${name} in the canvas file has no end`);
  const value: unknown = JSON.parse(toJson(literal.trim().replace(/;$/, "")));
  if (!Array.isArray(value)) throw new Error(`${name} in the canvas file is not a list`);
  return value as CanvasRecipe[];
}

export function readCanvas(text: string): { mealie: Map<string, CanvasRecipe>; added: CanvasRecipe[] } {
  const mealie = readList(text, "MEALIE_RECIPES");
  if (mealie.length === 0) throw new Error("The canvas file holds no MEALIE_RECIPES");
  return { mealie: new Map(mealie.map((recipe) => [recipe.id, recipe])), added: readList(text, "ADDED_RECIPES") };
}

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The canvas cut long lines short, so a line matches when one starts with the other. */
function lineFor(line: string, canvas: CanvasLine[]): CanvasLine | undefined {
  const whole = plain(line);
  return canvas.find(({ u }) => plain(u) === whole) ?? canvas.find(({ u }) => plain(u).length > 5 && whole.startsWith(plain(u)));
}

/** A weight written in the line itself, such as "15 oz can", beats a weight the canvas guessed. */
export function mergeIngredients(lines: string[], canvas: CanvasLine[]): Ingredient[] {
  return lines.map((line) => {
    const own = parseIngredient(line);
    const known = lineFor(line, canvas);
    if (!known || known.g <= 0 || (known.e && !own.estimated)) return own;
    return { ...own, grams: known.g, estimated: known.e };
  });
}

/** Kid notes name the canvas's own ingredient names. The app has to find them in its list. */
export function kidInfoFrom(recipe: CanvasRecipe, ingredients: Ingredient[]): KidInfo | null {
  const skips = (recipe.kid?.sk ?? []).map((name) => {
    const line = recipe.ing.find(({ n }) => n.toLowerCase() === name.toLowerCase());
    return ingredients.find(({ unit_text }) => line && lineFor(unit_text, [line]))?.name ?? name;
  });
  const notes = recipe.kid?.notes ?? [];
  if (skips.length === 0 && notes.length === 0) return null;
  return { ...(skips.length > 0 && { skips: [...new Set(skips)] }), ...(notes.length > 0 && { notes }) };
}

export const macrosFrom = ({ m }: CanvasRecipe): Macros => ({ kcal: m.k, protein: m.p, carbs: m.c, fat: m.f, estimated: m.e });
export const kindFrom = ({ src }: CanvasRecipe): SourceKind => (src === "example" ? "manual" : src);
