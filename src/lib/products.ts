import { readAdditives, type Additive } from "./additives";
import { AppError } from "./errors";
import { isObject } from "./fields";
import { filedUnder } from "./food/barcode";
import { scoreFood, type Score } from "./food/score";

export type Fact = { label: string; amount: number; unit: "kcal" | "g" | "mg" };
export type Product = {
  name: string;
  brand: string;
  /** What the pack says it holds, such as "18 oz (510 g)". */
  size: string;
  amount: { quantity: number; unit: "g" | "ml" } | null;
  photo_url: string | null;
  score: Score | null;
  /** What Open Food Facts lacks, when that is why there is no score. */
  missing: ("nutrition facts" | "ingredients")[];
  additives: Additive[];
  facts: Fact[];
  source_url: string;
};
/** The product is null when Open Food Facts does not know the barcode. */
export type ProductReply = { barcode: string; product: Product | null };

const HOME = "https://world.openfoodfacts.org";
const FIELDS = [
  "product_name", "product_name_en", "brands", "quantity", "product_quantity", "product_quantity_unit", "image_front_small_url",
  "nutriments", "nutriscore", "additives_tags", "ingredients_n", "labels_tags",
].join();
const TIMEOUT_MS = 8000;
const KEPT = 500;
const KEPT_MS = 24 * 60 * 60 * 1000;
const kept = new Map<string, { at: number; reply: ProductReply }>();

type Raw = Record<string, unknown>;
const textOf = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const objectOf = (value: unknown): Raw => (isObject(value) ? value : {});
const listOf = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry) => typeof entry === "string") : []);
/** Open Food Facts writes a yes as 1 for some products and as true for others. */
const isYes = (value: unknown) => value === 1 || value === true;
/** Some amounts come as text, such as "510". */
function numberOf(value: unknown): number | null {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) && number >= 0 ? number : null;
}

function readFacts(nutriments: Raw): Fact[] {
  const fact = (label: string, field: string, unit: Fact["unit"], times = 1): Fact[] => {
    const amount = numberOf(nutriments[`${field}_100g`]);
    return amount === null ? [] : [{ label, amount: Math.round(amount * times * 10) / 10, unit }];
  };
  return [
    ...fact("Calories", "energy-kcal", "kcal"), ...fact("Protein", "proteins", "g"), ...fact("Fiber", "fiber", "g"),
    ...fact("Sugar", "sugars", "g"), ...fact("Saturated fat", "saturated-fat", "g"), ...fact("Sodium", "sodium", "mg", 1000),
  ];
}

/**
 * Yuka's table is written for the points of 2021, and the ones of 2023 mean something else.
 * Only points worked out from the pack's own nutrition facts count, not ones guessed from the kind of food.
 */
function readNutriscore(raw: Raw): { nutriscore: number | null; kind: "food" | "drink" | "water" } {
  const result = objectOf(objectOf(raw.nutriscore)["2021"]);
  const { is_water, is_beverage } = objectOf(result.data);
  const known = result.nutriscore_computed === 1 && result.estimated !== 1 && typeof result.score === "number";
  return { nutriscore: known ? (result.score as number) : null, kind: isYes(is_water) ? "water" : isYes(is_beverage) ? "drink" : "food" };
}

function photoOf(value: unknown): string | null {
  const url = textOf(value);
  return url.startsWith("https://images.openfoodfacts.org/") ? url : null;
}

function readProduct(barcode: string, raw: Raw): Product {
  const additives = readAdditives(listOf(raw.additives_tags));
  const hasIngredients = (numberOf(raw.ingredients_n) ?? 0) > 0;
  const nutrition = readNutriscore(raw);
  const quantity = numberOf(raw.product_quantity);
  const unit = textOf(raw.product_quantity_unit);
  const brand = textOf(raw.brands).split(",")[0]?.trim() ?? "";
  return {
    name: textOf(raw.product_name) || textOf(raw.product_name_en) || brand || "Unnamed product",
    brand,
    size: textOf(raw.quantity),
    amount: quantity && (unit === "g" || unit === "ml") ? { quantity: Math.round(quantity), unit } : null,
    photo_url: photoOf(raw.image_front_small_url),
    score: scoreFood({ ...nutrition, organic: listOf(raw.labels_tags).includes("en:organic"), additives: hasIngredients ? additives : null }),
    missing: [
      ...(nutrition.nutriscore === null && nutrition.kind !== "water" ? ["nutrition facts" as const] : []),
      ...(hasIngredients ? [] : ["ingredients" as const]),
    ],
    additives,
    facts: readFacts(objectOf(raw.nutriments)),
    source_url: `${HOME}/product/${barcode}`,
  };
}

async function ask(barcode: string): Promise<Raw | null> {
  const base = process.env.OPEN_FOOD_FACTS_URL?.trim() || HOME;
  try {
    const response = await fetch(`${base}/api/v2/product/${barcode}?fields=${FIELDS}`, {
      headers: { accept: "application/json", "user-agent": "FamilyMeals/0.1" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`status ${response.status}`);
    const body = objectOf(await response.json());
    return body.status === 0 || !isObject(body.product) ? null : body.product;
  } catch (error) {
    console.error("Open Food Facts did not answer:", error instanceof Error ? error.message : "unknown error");
    throw new AppError(502, "lookup_failed", "Open Food Facts did not answer. Try again in a minute.");
  }
}

function keep(barcode: string, reply: ProductReply): void {
  kept.delete(barcode);
  kept.set(barcode, { at: Date.now(), reply });
  const oldest = kept.keys().next();
  if (kept.size > KEPT && !oldest.done) kept.delete(oldest.value);
}

/** Open Food Facts allows 15 lookups a minute, so a product it knows is asked for once a day. */
export async function findProduct(text: string): Promise<ProductReply> {
  const codes = filedUnder(text);
  const [barcode] = codes;
  if (barcode === undefined) throw new AppError(422, "invalid", "That is not a product barcode. Check the digits.");
  const known = kept.get(barcode);
  if (known && Date.now() - known.at < KEPT_MS) return known.reply;
  for (const code of codes) {
    const raw = await ask(code);
    if (raw === null) continue;
    const reply = { barcode: code, product: readProduct(code, raw) };
    keep(barcode, reply);
    return reply;
  }
  return { barcode, product: null };
}
