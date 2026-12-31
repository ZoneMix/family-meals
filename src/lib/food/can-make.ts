import { isBasic, isNoise, isOil, matchKey, matchScore } from "./names.ts";

export const MAKE_STATES = ["can", "few", "cannot"] as const;
export type MakeState = (typeof MAKE_STATES)[number];
export type CanMake = { state: MakeState; missing: string[] };
type Stock = { name: string; quantity: number; is_staple: boolean };
export type Shelf = { key: string; inStock: boolean; staple: boolean }[];

const FEW = 2;

export const shelfFrom = (pantry: readonly Stock[]): Shelf =>
  pantry.map(({ name, quantity, is_staple }) => ({ key: matchKey(name), inStock: quantity > 0, staple: is_staple }));

/** A staple oil is taken to be there even at 0. Any other food, and any other oil, has to be in stock. */
const isThere = (key: string, shelf: Shelf) =>
  shelf.some((item) => (item.inStock || (item.staple && isOil(key))) && matchScore(item.key, key) > 0);

/** What a recipe lacks, leaving out salt, pepper and water. Null when its lines name no food to judge by. */
export function canMake(ingredientNames: readonly string[], shelf: Shelf): CanMake | null {
  const wanted = new Map(ingredientNames.filter((name) => !isNoise(name)).map((name) => [matchKey(name), name]));
  if (wanted.size === 0) return null;
  const missing = [...wanted].filter(([key]) => !isBasic(key) && !isThere(key, shelf)).map(([, name]) => name);
  return { state: missing.length === 0 ? "can" : missing.length <= FEW ? "few" : "cannot", missing };
}
