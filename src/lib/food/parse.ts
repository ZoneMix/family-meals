import { cutText } from "./cut.ts";
import { isDescriptor } from "./names.ts";
import { guessSection } from "./sections.ts";
import { canonicalUnit, isKnownUnit, isMass, isVolume, round, weigh, type Weight } from "./units.ts";

export type ParsedIngredient = {
  name: string;
  unit_text: string;
  grams: number;
  estimated: boolean;
  section: string;
  quantity?: number;
  unit?: string;
};

const FRACTIONS: Record<string, string> = {
  "½": "1/2", "⅓": "1/3", "⅔": "2/3", "¼": "1/4", "¾": "3/4", "⅕": "1/5", "⅛": "1/8", "⅜": "3/8", "⅝": "5/8", "⅞": "7/8",
};
const WORDS = ["one", "two", "three", "four"];
const NUMBER =String.raw`(?:\d+\s+\d+\/\d+|\d+\/\d+|\d*\.\d+|\d+)`;
const AMOUNT = new RegExp(String.raw`^(${NUMBER})(?:\s*(?:-|to)\s*(${NUMBER}))?\s*`);
const SIZE = new RegExp(String.raw`(${NUMBER})\s*-?\s*(grams?|g|kg|ounces?|oz|pounds?|lbs?)\b\.?`, "i");

/** The most a saved recipe can hold of anything. */
const MOST = 1_000_000;
const UNKNOWN_PIECE = 50;
const NO_AMOUNT = 30;
const TO_TASTE = 5;

const plainNumbers = (text: string) =>
  text
    .replace(/[½⅓⅔¼¾⅕⅛⅜⅝⅞]/g, (mark) => ` ${FRACTIONS[mark]} `)
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (mark) => String("⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(mark)))
    .replace(/[₀-₉]/g, (mark) => String(mark.charCodeAt(0) - 0x2080))
    .replace(/⁄/g, "/")
    .replace(/[–—]/g, "-")
    .replace(/^\W*(one|two|three|four)\b[\s-]*/i, (_, word: string) => `${WORDS.indexOf(word.toLowerCase()) + 1} `)
    .replace(/(\d)\s*\+\s*(?=\d+\/\d)/g, "$1 ")
    .replace(/^(\W*\d+) - (?=\d+ ?(oz|g|ounces?|grams?)\b)/i, "$1 ");

function toNumber(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .map((part) => {
      const [top = "0", bottom] = part.split("/");
      return Number(top) / Number(bottom ?? 1);
    })
    .reduce((sum, part) => sum + part, 0);
}

function takeAmount(text: string): { quantity: number | null; rest: string } {
  const found = text.match(AMOUNT);
  if (!found) return { quantity: null, rest: text };
  const low = toNumber(found[1] as string);
  const quantity = found[2] ? (low + toNumber(found[2])) / 2 : low;
  return Number.isFinite(quantity) && quantity > 0
    ? { quantity, rest: text.slice(found[0].length) }
    : { quantity: null, rest: text };
}

function takeUnit(text: string): { unit: string | null; rest: string } {
  const found = text.replace(/^heaping /i, "").match(/^(fl\.? ?oz|fluid ounces?|[a-z]+)\b\.?\s*/i);
  if (!found) return { unit: null, rest: text };
  const unit = canonicalUnit(found[1] as string);
  return isKnownUnit(unit) && unit !== "count" ? { unit, rest: text.replace(/^heaping /i, "").slice(found[0].length) } : { unit: null, rest: text };
}

function nameFrom(rest: string): string {
  const text = rest
    .replace(/\([^)]*\)?/g, " ")
    .replace(/[)*]/g, " ")
    .replace(/^\s*(\+|plus)\s*[\d/. ]+\s*[a-z]+\s/i, " ")
    .replace(/(\S) \+ .*$/, "$1")
    .replace(/\s+/g, " ")
    .trim();
  const parts = text.split(",").map((part) => part.trim()).filter(Boolean);
  const real = parts.findIndex((part) => part.split(/[\s-]+/).some((word) => /[a-z]{2}/i.test(word) && !isDescriptor(word)));
  let name = (parts[Math.max(real, 0)] ?? "")
    .replace(/\s+(to taste|for (garnish|serving|sprinkling|greasing|dusting|dipping|topping)|optional)\b.*$/i, "")
    .replace(/^[^a-z]+/i, "")
    .split(" ");
  while (name.length > 1 && /^(of|a|an|and|or|the|plus|about)$/i.test(name[0] as string)) name = name.slice(1);
  while (name.length > 1 && /^(finely|roughly|thinly|freshly|chopped|minced|diced|sliced|shredded|grated|peeled|cubed|large|medium|small|lg|boneless|skinless|packed|heaping|loosely|cans?|jars?|bags?|packages?|packets?|containers?|bottles?|of|and)$/i.test(name[0] as string)) {
    name = name.slice(1);
  }
  return name.join(" ").trim();
}

/** Recipe sites write "For the sauce: 1/3 cup soy sauce" and "Cottage cheese: 1 cup". */
function splitLabel(text: string): { label: string; body: string } {
  const found = text.match(/^([^:0-9]{2,48}):\s*(\S.*)$/);
  return found ? { label: found[1] as string, body: found[2] as string } : { label: "", body: text };
}

function weightFrom(quantity: number, unit: string, name: string, line: string): Weight | null {
  const own = weigh(quantity, unit, name);
  if (own && !own.estimated) return own;
  const size = line.match(SIZE);
  if (!size) return own;
  const each = weigh(toNumber(size[1] as string), size[2] as string, name);
  if (!each) return own;
  return { grams: round(isVolume(unit) ? each.grams : each.grams * quantity), estimated: false };
}

export function parseIngredient(line: string): ParsedIngredient {
  const unit_text = line.replace(/\s+/g, " ").trim();
  const { label, body } = splitLabel(plainNumbers(unit_text).replace(/^[^\p{L}\d.(]+/u, "").replace(/\s+/g, " ").trim());
  const amount = takeAmount(body);
  const nested = amount.quantity === null ? amount.rest : amount.rest.replace(new RegExp(`^\\(?${SIZE.source}\\)?\\s*`, "i"), "");
  const sized = nested !== amount.rest;
  const measured = amount.quantity === null ? { unit: null, rest: body } : takeUnit(nested);
  const name = nameFrom(measured.rest) || label || nameFrom(body) || unit_text;
  const base = { name: cutText(name, 120), unit_text, section: guessSection(name) };
  if (amount.quantity === null) {
    const grams = /to taste|garnish|pinch|drizzle|spray|^(sea |kosher )?salt/i.test(body) ? TO_TASTE : NO_AMOUNT;
    return { ...base, grams, estimated: true };
  }
  const quantity = Math.min(MOST, round(amount.quantity, 3));
  const unit = measured.unit ?? "count";
  const known = weightFrom(quantity, unit, name, sized || !isMass(unit) ? amount.rest : "");
  return {
    ...base,
    quantity,
    unit,
    grams: Math.min(MOST, known?.grams ?? round(quantity * UNKNOWN_PIECE)),
    estimated: known?.estimated ?? true,
  };
}
