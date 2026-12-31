import type { Household, Member } from "./types";

const STORES = ["Costco", "Walmart", "Target"];
const MAX_STORE = 60;
const SERVINGS = 2;
const MAX_SERVINGS = 50;

const listIn = (variable: string) => [...new Set((process.env[variable] ?? "").split(",").map((part) => part.trim()).filter(Boolean))];

/** Goes into a header and into the log, so it is plain ASCII whatever alphabet the name is in. */
export const keyOf = (name: string) => encodeURIComponent(name.toLowerCase().replace(/\s+/g, "-"));

/** Who the app is for, and the settings it cannot use as they are. */
export function readHousehold(): { household: Household; problems: string[] } {
  const problems: string[] = [];
  const taken = new Set<string>();
  const membersIn = (variable: string): Member[] => listIn(variable).flatMap((name) => {
    const key = keyOf(name);
    if (taken.has(key)) {
      problems.push(`${variable} repeats the name ${name}, which is left out the second time. Targets are kept by name, so give each person their own.`);
      return [];
    }
    taken.add(key);
    return [{ key, name }];
  });
  const people = membersIn("MEALS_PEOPLE");
  const kids = membersIn("MEALS_KIDS");
  const stores = listIn("MEALS_STORES").filter((store) => store.length <= MAX_STORE);
  if (stores.length < listIn("MEALS_STORES").length) problems.push(`MEALS_STORES has a name of more than ${MAX_STORE} characters, which is left out.`);
  const set = process.env.MEALS_SERVINGS?.trim();
  const usable = Number(set) > 0 && Number(set) <= MAX_SERVINGS;
  if (set && !usable) problems.push(`MEALS_SERVINGS has to be a number above 0 and up to ${MAX_SERVINGS}. Until then it is ${SERVINGS}.`);
  return {
    household: { people, kids, stores: stores.length > 0 ? stores : STORES, servings: usable ? Number(set) : SERVINGS },
    problems,
  };
}

/** Read on every request, so a changed setting only needs a restart. */
export const household = (): Household => readHousehold().household;
