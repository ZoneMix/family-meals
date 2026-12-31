import { createHash, timingSafeEqual } from "node:crypto";
import { AppError } from "./errors";
import { household } from "./household";

const MIN_TOKEN_LENGTH = 32;
const PREFIX = "MEALS_TOKEN_";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** The app signs changes with these itself. */
const OWN_NAMES = ["guest", "pwa", "import"];
type Bot = { actor: string; token: string; from: string };

/** MEALS_TOKEN_SHOPPING_BOT holds the token of the bot "shopping-bot". */
const namedBots = (): Bot[] => Object.keys(process.env).filter((variable) => variable.startsWith(PREFIX)).sort().map((from) => ({
  from, actor: from.slice(PREFIX.length).toLowerCase().replaceAll("_", "-"), token: process.env[from]?.trim() ?? "",
}));

function extraBots(): Bot[] | null {
  try {
    const value: unknown = JSON.parse(process.env.MEALS_BOT_TOKENS?.trim() || "{}");
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
    return Object.entries(value).map(([actor, token], index) => ({
      from: `MEALS_BOT_TOKENS entry ${index + 1}`, actor, token: typeof token === "string" ? token.trim() : "",
    }));
  } catch {
    return null;
  }
}

/** The bots that can call, and what is wrong with the rest. A problem never quotes the setting, which holds secrets. */
export function readBots(): { bots: Bot[]; problems: string[] } {
  const { people, kids } = household();
  const names = new Set([...OWN_NAMES, ...[...people, ...kids].map(({ key }) => key.toLowerCase())]);
  const extra = extraBots();
  const problems = extra ? [] : ["MEALS_BOT_TOKENS is not a JSON object of name to token, so it is ignored."];
  const bots: Bot[] = [];
  for (const bot of [...namedBots(), ...(extra ?? [])]) {
    if (bot.actor === "" || bot.token === "" || bots.some(({ actor }) => actor === bot.actor)) continue;
    const twin = bots.find(({ token }) => token === bot.token);
    if (names.has(bot.actor.toLowerCase())) problems.push(`${bot.from} is ignored, because its changes would look like those of a person or of the app. Give the bot another name.`);
    else if (bot.token.length < MIN_TOKEN_LENGTH) problems.push(`${bot.from} is ignored, because its token has fewer than ${MIN_TOKEN_LENGTH} characters.`);
    else if (twin) problems.push(`${bot.from} has the same token as ${twin.from}, so its changes are signed "${twin.actor}".`);
    else bots.push(bot);
  }
  return { bots, problems };
}

/** Says which bot is calling. Every token is compared, so the time taken does not tell them apart. */
export function requireBot(headers: Headers): string {
  const given = digest(headers.get("authorization")?.match(/^Bearer +(\S+)$/i)?.[1] ?? "");
  const caller = readBots().bots.reduce<Bot | null>((found, bot) => (timingSafeEqual(given, digest(bot.token)) ? bot : found), null);
  if (caller === null) throw new AppError(401, "unauthorized", "Send a valid token as Authorization: Bearer <token>.");
  return caller.actor;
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
