import type { Macros } from "@/lib/types";

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const GRAMS_PER_OUNCE = 28.3495;

export const formatNumber = (value: number) => number.format(value);
export const formatGrams = (grams: number) => (grams >= 1000 ? `${number.format(grams / 1000)} kg` : `${Math.round(grams)} g`);

/** Shops here label meat and produce by the pound. */
export function formatPounds(grams: number): string {
  const ounces = grams / GRAMS_PER_OUNCE;
  if (ounces >= 16) return `${(ounces / 16).toFixed(1).replace(/\.0$/, "")} lb`;
  return `${ounces < 1 ? "under 1" : Math.round(ounces)} oz`;
}

const COUNT = ["count", "each", "piece", ""];
/** "2 gallons" and "3 boxes", while "2 lb" and "3 tbsp" stay as they are. */
function pluralUnit(unit: string): string {
  if (!/^[a-z]{3,}$/i.test(unit) || /s$|^(tsp|tbsp)$/i.test(unit)) return unit;
  if (/f$/i.test(unit)) return `${unit.slice(0, -1)}ves`;
  return /(x|ch|sh)$/i.test(unit) ? `${unit}es` : `${unit}s`;
}
export const formatAmount = (quantity: number, unit: string) =>
  COUNT.includes(unit.toLowerCase()) ? formatNumber(quantity) : `${formatNumber(quantity)} ${quantity > 1 ? pluralUnit(unit) : unit}`;

export const hasMacros = ({ kcal, protein }: Macros) => kcal > 0 || protein > 0;

const day = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
export const formatWeek = (week: string) => `Week of ${day.format(new Date(`${week}T00:00:00Z`))}`;
/** The week a screen is on, known before its data is when the address names a Monday. */
export function weekOn(asked: string | null, loaded: { week_start: string } | null): string | null {
  if (loaded) return loaded.week_start;
  const date = new Date(`${asked}T00:00:00Z`);
  return date.getUTCDay() === 1 && date.toISOString().startsWith(`${asked}T`) ? asked : null;
}
export function moveWeek(week: string, weeks: number): string {
  return new Date(Date.parse(`${week}T00:00:00Z`) + weeks * 7 * 86_400_000).toISOString().slice(0, 10);
}
const localDay = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit" });
/** How many days into the week today is, by this phone's clock. Outside 0 to 6 it is another week. */
export const daysInto = (week: string, now = new Date()) => (Date.parse(`${localDay.format(now)}T00:00:00Z`) - Date.parse(`${week}T00:00:00Z`)) / 86_400_000;
const time = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
export const formatTime = (iso: string) => time.format(new Date(iso));

export const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** An empty or unreadable box is null, which is not the same as 0. */
export const numberIn = (text: string) => (text.trim() === "" || !Number.isFinite(Number(text)) ? null : Number(text));
