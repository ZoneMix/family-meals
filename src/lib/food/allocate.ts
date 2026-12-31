import { matchKey, matchScore } from "./names.ts";
import { canonicalUnit, round, weigh } from "./units.ts";

export type Need = { name: string; grams: number; quantity?: number; unit?: string };
export type Stock = { id: string; name: string; quantity: number; unit: string; grams: number | null; is_staple: boolean };
export type Draw = { stock: Stock; quantity: number; grams: number };
export type Allocation<N extends Need> = {
  need: N;
  covered: number;
  draws: Draw[];
  /** A staple on the shelf is taken to be enough, whatever its amount. */
  staple: boolean;
  /** On the shelf, but in a unit that cannot be compared with the recipe. */
  unmeasured: Stock[];
};

function gramsPerUnit(stock: Stock, need: Need): number | null {
  if (stock.quantity <= 0) return null;
  if (stock.grams !== null && stock.grams > 0) return stock.grams / stock.quantity;
  const comparable = need.quantity && need.unit !== undefined && canonicalUnit(need.unit) === canonicalUnit(stock.unit);
  return comparable && need.quantity ? need.grams / need.quantity : null;
}

/**
 * Shares the pantry out among the needs. Exact names are served first, so "red onion" on the
 * shelf goes to the recipe that asks for red onion before one that takes any onion.
 */
export function allocate<N extends Need>(needs: N[], pantry: Stock[]): Allocation<N>[] {
  const left = new Map(pantry.map((stock) => [stock.id, stock.quantity]));
  const shelf = pantry.filter((stock) => stock.quantity > 0).map((stock) => ({ stock, key: matchKey(stock.name) }));
  const results = needs.map((need) => ({
    key: matchKey(need.name),
    result: { need, covered: 0, draws: [], staple: false, unmeasured: [] } as Allocation<N>,
  }));
  for (const score of [3, 2, 1]) {
    for (const { key, result } of results) {
      for (const { stock } of shelf.filter((entry) => matchScore(entry.key, key) === score)) {
        if (stock.is_staple) result.staple = true;
        const perUnit = gramsPerUnit(stock, result.need);
        if (perUnit === null) {
          result.unmeasured.push(stock);
          continue;
        }
        const available = left.get(stock.id) ?? 0;
        const grams = Math.min(result.need.grams - result.covered, available * perUnit);
        if (grams <= 0) continue;
        const quantity = grams / perUnit;
        left.set(stock.id, available - quantity);
        result.covered += grams;
        result.draws.push({ stock, quantity, grams });
      }
    }
  }
  return results.map(({ result }) => result);
}

export type Amount = { quantity: number; unit: string; grams: number | null };

/** The weight of a new amount: a known weight per piece carries over while the unit stays the same. */
export function weightFor(name: string, quantity: number, unit: string, before: Amount | null): number | null {
  const sameUnit = before !== null && canonicalUnit(before.unit) === canonicalUnit(unit);
  if (sameUnit && before.grams !== null && before.quantity > 0) return round((before.grams / before.quantity) * quantity);
  return weigh(quantity, unit, name)?.grams ?? null;
}

export function takeFrom(stock: Amount, quantity: number): Amount {
  const left = Math.max(0, stock.quantity - quantity);
  const gramsLeft = stock.grams === null ? null : stock.quantity > 0 ? (stock.grams * left) / stock.quantity : 0;
  // The list buys whole grams, so a used-up food can come out a fraction of a gram over.
  const isGone = left < 0.005 || (gramsLeft !== null && gramsLeft < 1);
  const kept = isGone ? 0 : round(left, 3);
  const grams = gramsLeft === null ? null : isGone ? 0 : round(gramsLeft);
  return { quantity: kept, unit: stock.unit, grams };
}

export const canAdd = (stock: Amount | null, added: Amount) =>
  !stock || stock.quantity <= 0 || canonicalUnit(stock.unit) === canonicalUnit(added.unit) || (Boolean(stock.grams) && added.grams !== null);

/** Adds in the unit already on the shelf when the 2 can be compared, else the new amount is what is known. */
export function addTo(stock: Amount | null, added: Amount): Amount {
  if (!stock || stock.quantity <= 0) return added;
  const total = stock.grams !== null && added.grams !== null ? round(stock.grams + added.grams) : null;
  if (canonicalUnit(stock.unit) === canonicalUnit(added.unit)) {
    return { quantity: round(stock.quantity + added.quantity, 3), unit: stock.unit, grams: total };
  }
  if (total === null || !stock.grams) return added;
  return { quantity: round((stock.quantity * total) / stock.grams, 3), unit: stock.unit, grams: total };
}
