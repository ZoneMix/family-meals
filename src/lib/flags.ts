import type { Macros, MealType, RecipeFlags } from "./types";

type Unflagged = { title: string; meal_type: MealType; macros: Macros };

const KCAL_TOLERANCE = 0.3;
const PROTEIN_TOLERANCE = 1.05;
const SMALLEST_MEAL_KCAL = 150;

const JUNK_TITLES = [
  /^\d+\s+\S.*\brecipes?\b/i,
  /\brecipes to make\b/i,
  /\(\d+\)$/,
  /^no[- ]recipe[- ]name[- ]found/i,
];

export function macrosUnverified({ kcal, protein, carbs, fat }: Macros, meal: MealType): boolean {
  if (kcal <= 0) return true;
  const computed = 4 * protein + 4 * carbs + 9 * fat;
  const isMeal = meal === "lunch" || meal === "dinner";
  return (
    Math.abs(computed - kcal) > KCAL_TOLERANCE * kcal ||
    4 * protein > PROTEIN_TOLERANCE * kcal ||
    (isMeal && kcal < SMALLEST_MEAL_KCAL)
  );
}

export const titleNeedsReview = (title: string): boolean => JUNK_TITLES.some((junk) => junk.test(title.trim()));

export const withFlags = <T extends Unflagged>(recipe: T): T & RecipeFlags => ({
  ...recipe,
  macros_unverified: macrosUnverified(recipe.macros, recipe.meal_type),
  needs_review: titleNeedsReview(recipe.title),
});
