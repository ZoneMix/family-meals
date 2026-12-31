import listed from "./additives.json";
import type { Concern } from "./food/score";

export type Additive = { code: string; name: string; concern: Concern; reason: string | null };
type Entry = { name: string; overexposure: string | null };

const KNOWN: Record<string, Entry> = listed;
const POSSIBLE = "The WHO's cancer agency rates it a possible cause of cancer.";
const PROBABLE = "The WHO's cancer agency rates it a probable cause of cancer under some conditions.";
/** Listed as a cancer risk by IARC, or no longer allowed in food by the FDA or the EU. */
const HIGH: Record<string, string> = {
  e123: "The FDA ended its approval in 1976.",
  e127: "The FDA withdrew its approval in 2025.",
  e171: "The EU stopped allowing it in food in 2022.",
  e249: PROBABLE,
  e250: PROBABLE,
  e251: PROBABLE,
  e252: PROBABLE,
  e320: POSSIBLE,
  e443: "The FDA withdrew its approval in 2024.",
  e924: POSSIBLE,
  e924a: POSSIBLE,
  e951: POSSIBLE,
  e952: "The FDA does not allow it in food.",
  e553b: "The WHO's cancer agency rates it a probable cause of cancer.",
};
/** How likely people are to get more than the safe daily amount, as the EU's food safety agency found. */
const OVEREXPOSURE: Record<string, { concern: Concern; reason: string | null }> = {
  high: { concern: "moderate", reason: "The EU's food safety agency sees a high risk of getting more than the safe daily amount." },
  moderate: { concern: "low", reason: "The EU's food safety agency sees a moderate risk of getting more than the safe daily amount." },
  no: { concern: "none", reason: null },
};
const ORDER: Concern[] = ["high", "moderate", "low", "unrated", "none"];

/** "e340iii" is one form of "e340", and what is known of the family holds for it. */
const familyOf = (code: string) => code.replace(/(?<=\d)[a-z]+$/, "");

function describe(code: string): Additive {
  const family = familyOf(code);
  const name = (KNOWN[code] ?? KNOWN[family])?.name ?? code.toUpperCase();
  const high = HIGH[code] ?? HIGH[family];
  if (high) return { code, name, concern: "high", reason: high };
  const finding = OVEREXPOSURE[KNOWN[code]?.overexposure ?? KNOWN[family]?.overexposure ?? ""];
  return { code, name, ...(finding ?? { concern: "unrated", reason: null }) };
}

/** Reads tags such as "en:e340iii", worst first. A family listed next to one of its own forms is the same additive. */
export function readAdditives(tags: readonly string[]): Additive[] {
  const codes = [...new Set(tags.map((tag) => tag.replace(/^en:/, "")).filter((code) => /^e\d+[a-z]*$/.test(code)))];
  return codes
    .filter((code) => !codes.some((other) => other !== code && familyOf(other) === code))
    .map(describe)
    .sort((a, b) => ORDER.indexOf(a.concern) - ORDER.indexOf(b.concern));
}
