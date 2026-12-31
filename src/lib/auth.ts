import { createHash, timingSafeEqual } from "node:crypto";
import { AppError } from "./errors";
import { household } from "./household";

const MIN_TOKEN_LENGTH = 32;
const PREFIX = "MEALS_TOKEN_";

const digest = (value: string) => createHash("sha256").update(value).digest();

function extraTokens(): Record<string, unknown> {
  const raw = process.env.MEALS_BOT_TOKENS?.trim() ?? "";
  if (raw === "") return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value === "object" && value !== null && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // Reported below without the value, which holds secrets.
  }
  console.error("MEALS_BOT_TOKENS is not a JSON object of actor to token, so it is ignored");
  return {};
}

/** MEALS_TOKEN_SHOPPING_BOT holds the token of the bot "shopping-bot". */
function botTokens(): [actor: string, token: string][] {
  const named = Object.entries(process.env)
    .filter(([variable, token]) => variable.startsWith(PREFIX) && token?.trim())
    .map(([variable, token]) => [variable.slice(PREFIX.length).toLowerCase().replaceAll("_", "-"), token] as const);
  return Object.entries({ ...extraTokens(), ...Object.fromEntries(named) })
    .map(([actor, token]): [string, string] => [actor, typeof token === "string" ? token.trim() : ""])
    .filter(([actor, token]) => actor !== "" && token.length >= MIN_TOKEN_LENGTH);
}

/** Says which bot is calling. Every token is compared, so the time taken does not tell them apart. */
export function requireBot(headers: Headers): string {
  const given = digest(headers.get("authorization")?.match(/^Bearer +(\S+)$/i)?.[1] ?? "");
  const actor = botTokens().reduce<string | null>(
    (found, [name, token]) => (timingSafeEqual(given, digest(token)) ? (found ?? name) : found),
    null,
  );
  if (actor === null) throw new AppError(401, "unauthorized", "Send a valid token as Authorization: Bearer <token>.");
  return actor;
}

/** Who holds the phone. The app sits behind the home network's own sign-in, so this is a label and not a lock. */
export function personFrom(headers: Headers): string {
  const given = headers.get("x-meals-user")?.trim().toLowerCase();
  return household().people.find(({ key }) => key.toLowerCase() === given)?.key ?? "pwa";
}

/** Browsers name the site a request comes from, so another site cannot make a phone at home change the plan. */
export function requireSameSite(headers: Headers): void {
  const site = headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") {
    throw new AppError(403, "cross_site", "Changes have to come from the app itself.");
  }
}
