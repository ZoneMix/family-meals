const GRAMS: Record<string, number> = { g: 1, kg: 1000, oz: 28.35, lb: 453.6 };
const MILLILITRES: Record<string, number> = {
  ml: 1, l: 1000, tsp: 5, tbsp: 15, cup: 240, "fl oz": 30, pint: 473, quart: 946, gallon: 3785,
};
const ALIASES: Record<string, string> = {
  gram: "g", gr: "g", kilogram: "kg", kilo: "kg", ounce: "oz", pound: "lb",
  milliliter: "ml", millilitre: "ml", liter: "l", litre: "l", teaspoon: "tsp", tablespoon: "tbsp", tbs: "tbsp", c: "cup",
  "fluid ounce": "fl oz", floz: "fl oz", pt: "pint", qt: "quart", gal: "gallon",
  "": "count", ct: "count", each: "count", ea: "count", item: "count", unit: "count", whole: "count",
  pkg: "package", pack: "package", tin: "can", leave: "leaf", bunche: "bunch", loave: "loaf",
};
export const COUNT_UNITS = [
  "count", "can", "jar", "package", "packet", "bag", "bottle", "box", "container", "carton", "tub", "clove", "stalk",
  "rib", "head", "bunch", "slice", "piece", "ear", "stick", "sprig", "leaf", "sheet", "handful", "pinch", "dash",
  "scoop", "loaf", "wedge", "rack", "batch",
] as const;

/** Something that is bought and scanned whole. */
const PACKS = ["can", "jar", "package", "packet", "bag", "bottle", "box", "container", "carton", "tub", "loaf"];

const UNIT_WEIGHT: Record<string, number> = {
  can: 400, clove: 5, stalk: 50, rib: 50, slice: 30, stick: 113, packet: 28, package: 225, pinch: 1, dash: 1, handful: 30, sprig: 1,
};
const PIECE_WEIGHT: [RegExp, number][] = [
  [/\begg\b/, 50], [/\bgreen onion|scallion/, 15], [/\bshallot/, 40], [/\bonion/, 110], [/\bsweet potato/, 200],
  [/\bpotato/, 150], [/\bcarrot/, 60], [/\bpoblano|bell pepper/, 120], [/\bjalape/, 15], [/\blemon|\blime/, 60],
  [/\bbanana/, 120], [/\bapple/, 180], [/\bavocado/, 150], [/\btortilla/, 45], [/\bchicken breast/, 170],
  [/\bchicken thigh/, 115], [/\bzucchini|\bsquash/, 200], [/\bcucumber/, 300], [/\btomato/, 120], [/\bgarlic clove/, 5], [/\bgarlic/, 50],
  [/\bbay lea/, 1], [/\bbroccoli/, 350], [/\brotisserie chicken/, 900], [/\bwhole chicken/, 1600],
];
const DENSITY: [RegExp, number][] = [
  [/\bcabbage|\bcoleslaw(?! dressing)/, 0.3], [/\bspinach|\bkale|\barugula|\blettuce|\bcilantro|\bparsley|\bbasil/, 0.13], [/\bcottage cheese/, 0.94],
  [/\bcheese|\bmozzarella|\bcheddar|\bparmesan/, 0.45], [/\bflour|\bcocoa/, 0.52], [/\boat/, 0.38], [/\brice|\blentil/, 0.78],
  [/\bchicken(?! (broth|stock))|\bturkey|\bham\b/, 0.6], [/\bsugar/, 0.85], [/\bbreadcrumb|\bpanko/, 0.45], [/\bpasta|\bmacaroni|\bnoodle/, 0.45], [/\bbroccoli/, 0.38],
  [/\bonion|\bcarrot|\bcelery|\bpepper|\bcorn|\bpea\b|\bpeas\b|\bberr|berries\b/, 0.62], [/\bseasoning|\bpowder|\bpaprika|\bcumin|\bcinnamon/, 0.5],
];

export function canonicalUnit(raw: string): string {
  const plain = raw === "T" ? "tbsp" : raw.toLowerCase().replace(/\./g, "").replace(/\s+/g, " ").trim();
  if (plain in ALIASES) return ALIASES[plain] as string;
  const single = plain.length > 2 && plain.endsWith("s") ? plain.slice(0, -1) : plain;
  return ALIASES[single] ?? single;
}

export const isMass = (unit: string) => unit in GRAMS;
export const isVolume = (unit: string) => unit in MILLILITRES;
export const isPack = (unit: string) => PACKS.includes(canonicalUnit(unit));
export const isKnownUnit = (unit: string) =>
  isMass(unit) || isVolume(unit) || (COUNT_UNITS as readonly string[]).includes(unit);

export type Weight = { grams: number; estimated: boolean };

/** Null means the weight cannot be known from the unit and the name alone. */
export function weigh(quantity: number, rawUnit: string, name: string): Weight | null {
  const unit = canonicalUnit(rawUnit);
  const lower = name.toLowerCase();
  const mass = GRAMS[unit];
  if (mass !== undefined) return { grams: round(quantity * mass), estimated: false };
  const volume = MILLILITRES[unit];
  if (volume !== undefined) {
    const density = DENSITY.find(([pattern]) => pattern.test(lower))?.[1] ?? 1;
    return { grams: round(quantity * volume * density), estimated: true };
  }
  const perUnit = UNIT_WEIGHT[unit];
  if (perUnit !== undefined) return { grams: round(quantity * perUnit), estimated: true };
  if (unit !== "count" && unit !== "head" && unit !== "piece" && unit !== "ear" && unit !== "leaf") return null;
  const piece = PIECE_WEIGHT.find(([pattern]) => pattern.test(lower))?.[1];
  return piece === undefined ? null : { grams: round(quantity * piece), estimated: true };
}

export const round = (value: number, places = 1) => Math.round(value * 10 ** places) / 10 ** places;
