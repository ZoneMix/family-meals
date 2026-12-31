const DESCRIPTORS = new Set(
  (
    "fresh freshly dried dry chopped minced diced sliced shredded grated crushed peeled deveined cubed halved quartered melted softened " +
    "cooked uncooked raw toasted mashed large medium small extra thin thinly thick finely roughly coarse coarsely fine packed loosely heaping boneless skinless bone in " +
    "skin on lean organic unsalted salted reduced low lower full non fat free sodium light plain pure unsweetened unrefined ripe overripe warm " +
    "cold hot room temperature lukewarm drained rinsed thawed frozen canned can jar bag bottle box package packet container pack carton tub " +
    "piece stalk rib head bunch handful ear sprig stick wedge slice of a an the and with for to taste garnish serving topping optional " +
    "divided about active bubbly virgin whole trimmed cut into inch chunk strip store bought homemade all purpose granulated kosher sea " +
    "flaky celtic favorite choice desired more plus needed if boiling tap filtered table iodized himalayan frying pinch dash splash sprinkle drizzle"
  ).split(" "),
);
const FORMS = new Set("breast thigh tender tenderloin drumstick wing fillet filet yolk white cheese kernel floret leaf cube link patty shell meat".split(" "));
const PREPOSITION_LEADS = new Set("chicken beef vegetable white yellow red green light dark olive brown pork turkey".split(" "));

/** Two-word foods that are not a kind of their last word, and synonyms that share one name. */
const COMPOUNDS: [RegExp, string][] = [
  [/\bcream of (\w+)( soup)?/g, "creamof$1"],
  [/\bcrushed red pepper( flake)?|\b(red |chili |hot )?pepper flake|\bchili flake/g, "redpepperflake"],
  [/\b(peanut|almond|cashew|nut) butter/g, "$1butter"],
  [/\b(cream|cottage|ricotta|goat) cheese/g, "$1cheese"],
  [/\b(sour|ice) cream/g, "$1cream"],
  [/\bheavy( whipping)?( |\/whipping )cream|\bwhipping cream/g, "heavycream"],
  [/\b(coconut|almond|oat|condensed|evaporated) milk/g, "$1milk"],
  [/\b(almond|coconut|bread|cake|wheat) flour/g, "$1flour"],
  [/\b(brown|powdered|confectioner|coconut) sugar/g, "$1sugar"],
  [/\bsweet potato/g, "sweetpotato"],
  [/\bgreen onion|\bscallion/g, "greenonion"],
  [/\bgreen bean\b/g, "greenbean"],
  [/\bgreen (chile|chili|chilie|chily)\b/g, "greenchile"],
  [/\bground red pepper\b/g, "cayenne"],
  [/\b(red |green |yellow |orange )?(bell|sweet) (pod)?pepper\b|\b(red|green|yellow|orange) (pod)?pepper\b/g, "bellpepper"],
  [/\b(poblano|cayenne|chipotle|jalapeno|serrano|habanero) (pod)?pepper\b/g, "$1"],
  [/\bhot (pod)?pepper\b/g, "hotpepper"],
  [/\b(ground |cracked )*black pepper(corn)?\b|\b(ground |cracked )+pepper(corn)?\b/g, "blackpepper"],
  [/\bgarlic (clove|glove)/g, "garlic"],
  [/\b(clove|glove) garlic/g, "garlic"],
  [/\bgarlic salt/g, "garlicsalt"],
  [/\bsun ?dried tomato/g, "sundriedtomato"],
  [/\begg noodle/g, "eggnoodle"],
  [/\bstock\b/g, "broth"],
  [/\bmayo\b/g, "mayonnaise"],
  [/\bbaking (soda|powder)/g, "baking$1"],
  [/\bcooking (oil )?spray|\bbaking spray|\bnon stick spray/g, "cookingspray"],
];
const BASICS = new Set(["salt", "blackpepper", "water", "ice", "cookingspray"]);
/** Words that say which salt, pepper or water it is. Any other word, as in celery salt, names a food of its own. */
const KINDS_OF_BASIC = new Set("diamond crystal morton maldon pink grey gray white flake rock finishing cooking cool chilled iced cube mineral spring reserved pasta".split(" "));
/** What can stand before "pepper" when it means the seasoning. */
const BEFORE_SEASONING = new Set("salt and or a of the with plus white fresh freshly coarse coarsely fine finely extra more pinch dash sprinkle".split(" "));

/** "Pepper" alone is the seasoning, "peppers" and "diced pepper" are bell peppers, and "banana pepper" is its own food. */
function whichPepper(_: string, lead = "", word = ""): string {
  const before = lead.trim();
  const bare = before === "" || /^\d/.test(before);
  if (word !== "podpepper" && (bare || BEFORE_SEASONING.has(before))) return `${lead}blackpepper`;
  if (word !== "peppercorn" && (bare || DESCRIPTORS.has(before))) return `${lead}bellpepper`;
  return `${lead}${word.replace("pod", "")}`;
}

const singular = (word: string): string => {
  if (word.length <= 3 || /(ss|us|is)$/.test(word)) return word;
  if (word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (/(ch|sh|x|ss|o)es$/.test(word)) return word.slice(0, -2);
  if (/leaves$|loaves$|halves$/.test(word)) return `${word.slice(0, -3)}f`;
  return word.endsWith("s") ? word.slice(0, -1) : word;
};

const words = (text: string): string[] =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/'s?\b/g, "")
    .replace(/[^a-z0-9/]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map(singular);

/** Identity of a pantry row: case, punctuation and plurals do not make a second row. */
export const normalizedName = (name: string): string => words(name).join(" ").replace(/\//g, " ").trim();

function firstChoice(text: string): string {
  const [first = "", ...rest] = text.split(/ or |\//);
  const last = rest.at(-1)?.trim().split(" ") ?? [];
  if (last.length < 2) return first.trim() || text;
  return PREPOSITION_LEADS.has(first.trim()) ? `${first.trim()} ${last.at(-1)}` : first;
}

/** The words that say what the food is, with the kind of food last. "2 large boneless chicken breasts" gives "chicken breast". */
export function matchKey(name: string): string {
  // Plurals are dropped next, and only the plural tells the vegetable from the seasoning.
  let text = words(name.replace(/\([^)]*\)?/g, " ").replace(/\bpeppers\b/gi, "podpepper")).join(" ");
  for (const [pattern, replacement] of COMPOUNDS) text = text.replace(pattern, replacement);
  text = firstChoice(text.replace(/(\w+ )?\b(podpepper|peppercorn|pepper)\b/g, whichPepper));
  const kept = text.split(" ").filter((word) => word !== "" && !DESCRIPTORS.has(word) && !/^\d/.test(word));
  return [...new Set(kept)].join(" ") || normalizedName(name);
}

/** 0 when they are different foods, 3 when they are the same, and less when one is a kind of the other. */
export function matchScore(a: string, b: string): number {
  if (a === "" || b === "") return 0;
  if (a === b) return 3;
  const [small, big] = [a.split(" "), b.split(" ")].sort((x, y) => x.length - y.length) as [string[], string[]];
  if (!small.every((word) => big.includes(word))) return 0;
  if (small.at(-1) === big.at(-1)) return 2;
  return small.at(-1) === big.findLast((word) => !FORMS.has(word)) ? 1 : 0;
}

export function isBasic(key: string): boolean {
  const parts = key.split(" ");
  return parts.some((word) => BASICS.has(word)) && parts.every((word) => BASICS.has(word) || KINDS_OF_BASIC.has(word));
}
export const isOil = (key: string) => key.split(" ").at(-1) === "oil";
export const isFree = (key: string) => key === "water" || key === "ice";
export const isDescriptor = (word: string) => DESCRIPTORS.has(singular(word.toLowerCase()));

/** Lines a recipe site left in the ingredient list that name no food. */
export const isNoise = (name: string) =>
  /could not detect|^if using\b/i.test(name) || /:\s*$/.test(name) || !/[a-z]{2}/i.test(name);

const SALTY = [
  "soy sauce", "teriyaki", "worcestershire", "buffalo", "hot sauce", "sriracha", "bouillon", "seasoning", "ranch", "bbq",
  "barbecue", "fish sauce", "oyster sauce", "taco", "salt", "tamari", "salsa",
];
export const isSalty = (name: string) =>
  !/unsalted/i.test(name) && SALTY.some((term) => name.toLowerCase().includes(term));
