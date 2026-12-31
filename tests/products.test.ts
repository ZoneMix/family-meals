import { afterEach, beforeEach, expect, test, vi } from "vitest";
import * as products from "@/app/api/products/[id]/route";
import { readBarcode } from "@/lib/food/barcode";
import { scoreFood, type Scored } from "@/lib/food/score";
import type { ProductReply } from "@/lib/products";
import { call } from "./help";

const ask = vi.fn<typeof fetch>();
const answer = (body: object, status = 200) => ask.mockImplementationOnce(async () => Response.json(body, { status }));
const look = (id: string) => call<ProductReply & { message?: string }>(products.GET, { id });

/** The shape Open Food Facts answers with, cut down to what a real pack of cereal had. */
const cereal = (changes: object = {}) => ({
  status: 1,
  product: {
    product_name: "Oat Rings", brands: "Morning Co, Big Group", quantity: "18 oz (510 g)", product_quantity: "510.29", product_quantity_unit: "g",
    image_front_small_url: "https://images.openfoodfacts.org/images/products/1/front.200.jpg",
    nutriments: { "energy-kcal_100g": 358.97, proteins_100g: 12.82, fiber_100g: 10.26, sugars_100g: 5.13, "saturated-fat_100g": 1.28, sodium_100g: 0.4872 },
    nutriscore: {
      "2021": { score: 8, nutriscore_computed: 1, estimated: 0, data: { is_beverage: 0, is_water: 0 } },
      "2023": { score: 13, nutriscore_computed: 1, estimated: 0, data: { is_beverage: 0, is_water: 0 } },
    },
    additives_tags: ["en:e340", "en:e340iii"], ingredients_n: 25, labels_tags: ["en:kosher"],
    ...changes,
  },
});

beforeEach(() => {
  ask.mockReset();
  vi.stubGlobal("fetch", ask);
});
afterEach(() => vi.unstubAllGlobals());

test.each([
  ["3017620422003", "3017620422003"],
  ["0 16000 27528 7", "0016000275287"],
  ["96385074", "96385074"],
  // The short codes on small packs, one for each place their zeros can go but the last, which is below.
  ["0123-4505", "0012000003455"],
  ["01234531", "0012300000451"],
  ["01234543", "0012340000053"],
  ["3017620422004", null],
  ["12345", null],
  ["https://example.com/3017620422003", null],
])("the barcode %s is filed under %s", (typed, filed) => {
  expect(readBarcode(typed)).toBe(filed);
});

const plain: Scored = { nutriscore: 0, kind: "food", organic: false, additives: [] };
// The nutrition column is Yuka's published table, scaled from 100 to 60.
test.each<[string, Partial<Scored>, number, string]>([
  ["the best food without a label", { nutriscore: -7 }, 90, "excellent"],
  ["the best organic food", { nutriscore: -2, organic: true }, 100, "excellent"],
  ["a middling food", { nutriscore: 8 }, 54, "good"],
  ["the last C and the first D", { nutriscore: 11 }, 39, "poor"],
  ["the worst food", { nutriscore: 31 }, 30, "poor"],
  ["a sugary drink", { nutriscore: 14, kind: "drink" }, 30, "poor"],
  ["a drink with the points of a middling food", { nutriscore: 4, kind: "drink" }, 55, "good"],
  ["water", { nutriscore: null, kind: "water" }, 90, "excellent"],
  ["two moderate additives", { additives: [{ concern: "moderate" }, { concern: "moderate" }] }, 58, "good"],
  ["an additive nobody rated", { additives: [{ concern: "unrated" }] }, 78, "excellent"],
  ["the worst of everything", { nutriscore: 25, additives: [{ concern: "high" }, { concern: "high" }] }, 0, "bad"],
])("%s scores as it should", (_, changes, total, rating) => {
  expect(scoreFood({ ...plain, ...changes })).toMatchObject({ total, rating });
});

test("one additive of high concern holds even the best organic food at 49", () => {
  expect(scoreFood({ nutriscore: -5, kind: "food", organic: true, additives: [{ concern: "high" }] })).toMatchObject({ total: 49, rating: "poor", capped: true });
});

test("a scanned pack comes back scored, with one line per additive", async () => {
  answer(cereal());
  const { status, data } = await look("016000275287");
  expect(status).toBe(200);
  expect(String(ask.mock.calls[0]?.[0])).toMatch(/^https:\/\/world\.openfoodfacts\.org\/api\/v2\/product\/0016000275287\?/);
  expect(data).toMatchObject({
    barcode: "0016000275287",
    product: {
      name: "Oat Rings", brand: "Morning Co", amount: { quantity: 510, unit: "g" }, missing: [],
      score: { total: 44, rating: "poor", nutrition: 24, additives: 20, organic: 0, capped: false },
      additives: [{ code: "e340iii", concern: "moderate" }],
    },
  });
  expect(data.product?.facts).toContainEqual({ label: "Sodium", amount: 487.2, unit: "mg" });
});

test("a product already looked up is not asked for again", async () => {
  answer(cereal({ product_name: "Rye Crisps" }));
  await look("4006381333931");
  expect((await look("4006381333931")).data.product?.name).toBe("Rye Crisps");
  expect(ask).toHaveBeenCalledTimes(1);
});

// These 8 digits pass both as a short UPC and as a code of their own, and both kinds are in use.
test.each([
  ["its own code", ["00947695"], "00947695", 1],
  ["the short UPC", ["0009476000095"], "0009476000095", 2],
])("8 digits that could be 2 barcodes are found under %s", async (_, known, filed, asked) => {
  vi.resetModules();
  const { GET } = await import("@/app/api/products/[id]/route");
  ask.mockImplementation(async (url) => {
    const code = String(url).match(/product\/(\d+)/)?.[1] ?? "";
    return known.includes(code) ? Response.json(cereal()) : Response.json({ status: 0 }, { status: 404 });
  });
  const { data } = await call<ProductReply>(GET, { id: "00947695" });
  expect(data).toMatchObject({ barcode: filed, product: { name: "Oat Rings" } });
  expect(ask).toHaveBeenCalledTimes(asked);
});

test.each([["4000177003008", true], ["4000177003015", 1]])("water %s gets every point for nutrition", async (code, is_water) => {
  answer(cereal({ nutriscore: { "2021": { score: 0, nutriscore_computed: 1, estimated: 0, data: { is_beverage: 1, is_water } } }, additives_tags: [] }));
  expect((await look(code)).data.product?.score).toMatchObject({ nutrition: 60, total: 90 });
});

test("an additive the FDA has banned, or a probable cause of cancer, is of high concern", async () => {
  answer(cereal({ additives_tags: ["en:e123", "en:e952iv", "en:e553b", "en:e553a"] }));
  const { data } = await look("4000177003022");
  expect(data.product?.additives.map(({ code, concern }) => [code, concern])).toEqual([["e123", "high"], ["e952iv", "high"], ["e553b", "high"], ["e553a", expect.not.stringMatching("high")]]);
});

test("additives come worst first, each with why it is there", async () => {
  answer(cereal({ additives_tags: ["en:e330", "en:e407", "en:e250", "fr:arome"] }));
  const { data } = await look("5901234123457");
  expect(data.product?.additives.map(({ name, concern }) => [name, concern])).toEqual([
    ["Sodium nitrite", "high"], ["Carrageenan", "moderate"], ["Citric acid", "unrated"],
  ]);
  expect(data.product?.additives[0]?.reason).toContain("cancer");
});

test.each([
  ["nutrition facts", "7612345678900", { nutriscore: {} }],
  // Points guessed from the kind of food say nothing about this pack.
  ["nutrition facts", "8711234567895", { nutriscore: { "2021": { score: 1, nutriscore_computed: 1, estimated: 1, data: {} } } }],
  ["ingredients", "9780201379624", { ingredients_n: null, additives_tags: [] }],
])("without %s there is no score, and the reply says what is missing", async (missing, code, changes) => {
  answer(cereal(changes));
  expect((await look(code)).data.product).toMatchObject({ score: null, missing: [missing] });
});

test("an unknown barcode is an answer, and is asked for again next time", async () => {
  answer({ status: 0, status_verbose: "product not found" }, 404);
  expect(await look("0041220576463")).toMatchObject({ status: 200, data: { barcode: "0041220576463", product: null } });
  answer(cereal());
  expect((await look("0041220576463")).data.product?.name).toBe("Oat Rings");
});

test("an outage at Open Food Facts is not taken for an unknown product", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  answer({}, 503);
  expect((await look("5000112546415")).status).toBe(502);
  ask.mockRejectedValueOnce(new TypeError("fetch failed"));
  expect((await look("5000112546415")).status).toBe(502);
});

test("a photo from anywhere but Open Food Facts is left out", async () => {
  answer(cereal({ image_front_small_url: "https://tracker.example/pixel.png" }));
  expect((await look("4012345678901")).data.product?.photo_url).toBeNull();
});

test("a wrong number is refused before anyone is asked", async () => {
  expect((await look("3017620422004")).status).toBe(422);
  expect((await look("../../etc/passwd")).status).toBe(422);
  expect(ask).not.toHaveBeenCalled();
});
