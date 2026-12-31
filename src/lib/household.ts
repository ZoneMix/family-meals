import type { Household, Member } from "./types";

const STORES = ["Costco", "Walmart", "Target"];
const SERVINGS = 2;

const listIn = (variable: string) => [...new Set((process.env[variable] ?? "").split(",").map((part) => part.trim()).filter(Boolean))];

/** Goes into a header and into the log, so it is plain ASCII whatever alphabet the name is in. */
const keyOf = (name: string) => encodeURIComponent(name.toLowerCase().replace(/\s+/g, "-"));
const membersIn = (variable: string): Member[] => listIn(variable).map((name) => ({ key: keyOf(name), name }));

/** Who the app is for. Read on every request, so a changed setting only needs a restart. */
export function household(): Household {
  const stores = listIn("MEALS_STORES");
  const servings = Number(process.env.MEALS_SERVINGS);
  return {
    people: membersIn("MEALS_PEOPLE"),
    kids: membersIn("MEALS_KIDS"),
    stores: stores.length > 0 ? stores : STORES,
    servings: servings > 0 && servings <= 50 ? servings : SERVINGS,
  };
}
