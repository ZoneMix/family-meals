export type Concern = "high" | "moderate" | "low" | "none" | "unrated";
export type Rating = "excellent" | "good" | "poor" | "bad";
export type Scored = {
  /** Nutri-Score points, where lower is better. Null when the nutrition facts are not known. */
  nutriscore: number | null;
  kind: "food" | "drink" | "water";
  organic: boolean;
  /** Null when the ingredients are not known. */
  additives: readonly { concern: Concern }[] | null;
};
export type Score = {
  total: number;
  rating: Rating;
  nutrition: number;
  additives: number;
  organic: number;
  /** Held down because of an additive of high concern. */
  capped: boolean;
};

/** Out of 100 for each Nutri-Score point from `from` up, as Yuka publishes it. Past the end is 0. */
const NUTRITION = {
  food: { from: -2, values: [100, 90, 80, 75, 70, 65, 60, 55, 50, 45, 40, 35, 30, 15, 13, 11, 9, 7, 5, 3, 1] },
  drink: { from: -4, values: [80, 77, 74, 71, 68, 65, 57, 49, 41, 33, 15, 11, 7, 3] },
};
/** Yuka does not publish what each additive costs, so these are this app's own. */
const COST: Record<Concern, number> = { high: 30, moderate: 10, low: 5, none: 0, unrated: 0 };
export const MOST = { nutrition: 60, additives: 30, organic: 10 } as const;
const CAP = 49;

function nutritionOf(points: number, kind: Scored["kind"]): number {
  if (kind === "water") return 100;
  const { from, values } = NUTRITION[kind];
  return values[Math.max(0, Math.round(points) - from)] ?? 0;
}

const ratingOf = (total: number): Rating => (total >= 75 ? "excellent" : total >= 50 ? "good" : total >= 25 ? "poor" : "bad");

/** Yuka's published method: 60 for nutrition, 30 for additives and 10 for organic. */
export function scoreFood({ nutriscore, kind, organic, additives }: Scored): Score | null {
  if (additives === null || (nutriscore === null && kind !== "water")) return null;
  const nutrition = Math.round((nutritionOf(nutriscore ?? 0, kind) * MOST.nutrition) / 100);
  const cost = additives.reduce((sum, { concern }) => sum + COST[concern], 0);
  const parts = { nutrition, additives: Math.max(0, MOST.additives - cost), organic: organic ? MOST.organic : 0 };
  const sum = parts.nutrition + parts.additives + parts.organic;
  const capped = sum > CAP && additives.some(({ concern }) => concern === "high");
  const total = capped ? CAP : sum;
  return { total, rating: ratingOf(total), ...parts, capped };
}
