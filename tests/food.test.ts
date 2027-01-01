import { expect, test } from "vitest";
import { matchKey, matchScore } from "@/lib/food/names";
import { parseIngredient } from "@/lib/food/parse";
import { guessSection } from "@/lib/food/sections";
import { weigh } from "@/lib/food/units";

test.each([
  ["1 lb ground beef", "ground beef", 454, "Meat & Seafood"],
  ["1 ½ cups all-purpose flour, sifted", "all-purpose flour", 188, "Pantry"],
  ["1 (15 oz) can black beans, drained and rinsed", "black beans", 425, "Pantry"],
  ["3 garlic cloves, minced", "garlic cloves", 15, "Produce"],
  ["250 g pasta", "pasta", 250, "Pantry"],
])("%s is read as %s", (line, name, grams, section) => {
  const read = parseIngredient(line);
  expect(read).toMatchObject({ name, section, unit_text: line });
  expect(Math.abs(read.grams - grams)).toBeLessThan(grams * 0.1);
});

test("a long name is not cut through a character", () => {
  expect(parseIngredient(`${"a".repeat(119)}🍕 dough`).name.isWellFormed()).toBe(true);
});

test.each([
  ["chicken broth", "chicken", false],
  ["bell pepper", "pepper", false],
  ["coconut milk", "milk", false],
  ["chicken stock", "chicken broth", true],
  ["Boneless skinless chicken breasts", "chicken breast", true],
  ["red onion", "onion", true],
])("having %s for a recipe that wants %s: %s", (have, want, works) => {
  expect(matchScore(matchKey(have), matchKey(want)) > 0).toBe(works);
});

test("coleslaw is cabbage, and coleslaw dressing is not", () => {
  expect([guessSection("coleslaw mix"), guessSection("coleslaw dressing")]).toEqual(["Produce", "Pantry"]);
  expect(weigh(1, "cup", "coleslaw dressing")?.grams).toBeGreaterThan(200);
});
