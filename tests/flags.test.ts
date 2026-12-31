import { expect, test } from "vitest";
import { macrosUnverified, titleNeedsReview } from "@/lib/flags";
import type { MealType } from "@/lib/types";

const unverified = (meal: MealType, kcal: number, protein: number, carbs: number, fat: number) =>
  macrosUnverified({ kcal, protein, carbs, fat, estimated: false }, meal);

test.each<[string, boolean, MealType, number, number, number, number]>([
  ["a 40 kcal sushi bowl for lunch", true, "lunch", 40, 1, 8, 0.5],
  ["a 118 kcal garlic parmesan chicken for dinner", true, "dinner", 118, 14, 5, 4.5],
  ["a normal 592 kcal dinner", false, "dinner", 592, 45, 50, 23],
  ["no calories at all", true, "dinner", 0, 0, 0, 0],
  ["no calories but some protein", true, "snack", 0, 20, 5, 5],
  ["a 118 kcal snack that adds up", false, "snack", 118, 14, 5, 4.5],
  ["a 149 kcal lunch that adds up", true, "lunch", 149, 10, 16, 5],
  ["a 150 kcal lunch that adds up", false, "lunch", 150, 10, 16, 5],
  ["macros exactly 30 percent over", false, "dinner", 400, 40, 90, 0],
  ["macros just past 30 percent over", true, "dinner", 400, 40, 91, 0],
  ["macros exactly 30 percent under", false, "dinner", 400, 40, 30, 0],
  ["macros just past 30 percent under", true, "dinner", 400, 40, 29, 0],
  ["protein alone at 105 percent of the calories", false, "dinner", 400, 105, 0, 0],
  ["protein alone past 105 percent of the calories", true, "dinner", 400, 106, 0, 0],
])("%s: unverified is %s", (_, expected, meal, kcal, protein, carbs, fat) => {
  expect(unverified(meal, kcal, protein, carbs, fat)).toBe(expected);
});

test.each([
  "15 Fresh and Flavorful Sushi Bowl Recipes to Make Tonight",
  "7 Day Soup Recipe",
  "Easy Weeknight Recipes to Make",
  "Caprese Chicken Casserole (1)",
  "Chicken Noodle Soup (12) ",
  "no-recipe-name-found-3",
  "No Recipe Name Found",
])("the title %j needs review", (title) => expect(titleNeedsReview(title)).toBe(true));

test.each([
  "Garlic Parmesan Chicken",
  "30-Minute Cilantro Lime Chicken and Corn",
  "5 Ingredient Chili",
  "Grandma's Meatloaf Recipe",
  "Chili (Slow Cooker)",
  "Pancakes (2) for Kids",
])("the title %j does not need review", (title) => expect(titleNeedsReview(title)).toBe(false));
