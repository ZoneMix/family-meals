import * as botAudit from "@/app/api/bot/audit/route";
import * as botPantry from "@/app/api/bot/pantry/route";
import * as botRecipes from "@/app/api/bot/recipes/route";
import * as plan from "@/app/api/plan/route";
import { sql } from "@/lib/db";
import type { AuditEntry, PantryItem, Recipe } from "@/lib/types";

/** A Monday far from today, so no test depends on when it runs. */
export const WEEK = "2027-03-01";

type Handler = (request: Request, context?: { params: Promise<{ id: string }> }) => Promise<Response>;
type Sent = { body?: unknown; bot?: string; person?: string; id?: string; query?: string; headers?: Record<string, string>; method?: string };

const VARIABLES: Record<string, string> = {
  "alex-bot": "MEALS_TOKEN_ALEX_BOT",
  "sam-bot": "MEALS_TOKEN_SAM_BOT",
  "recipe-bot": "MEALS_TOKEN_RECIPE_BOT",
  "shopping-bot": "MEALS_TOKEN_SHOPPING_BOT",
};
export const bearer = (actor: string) => actor.padEnd(40, "x");
export function useBots(): void {
  for (const [actor, variable] of Object.entries(VARIABLES)) process.env[variable] = bearer(actor);
}

export async function call<T = Record<string, unknown>>(handler: Handler, sent: Sent = {}): Promise<{ status: number; data: T }> {
  const { body, bot, person, id = "", query = "", headers = {} } = sent;
  const request = new Request(`http://meals.test/${query}`, {
    method: sent.method ?? (body === undefined ? "GET" : "POST"),
    headers: {
      ...(bot !== undefined && { authorization: `Bearer ${bearer(bot)}` }),
      ...(person !== undefined && { "x-meals-user": person }),
      ...headers,
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const response = await handler(request, { params: Promise.resolve({ id }) });
  return { status: response.status, data: (await response.json()) as T };
}

export async function clean(): Promise<void> {
  await sql("truncate recipes, link_imports, pantry_items, pantry_photo_imports, pantry_photos, weekly_plans, audit_log");
}

export async function addRecipe(changes: Record<string, unknown> = {}): Promise<Recipe> {
  const { status, data } = await call<{ recipe: Recipe }>(botRecipes.POST, {
    bot: "alex-bot",
    body: { title: "Tacos", servings: 4, ingredients: [{ name: "ground beef", grams: 800, section: "Meat" }], steps: ["Brown the beef."], ...changes },
  });
  if (status !== 201) throw new Error(`recipe refused: ${JSON.stringify(data)}`);
  return data.recipe;
}

export async function addPantry(item: Record<string, unknown>): Promise<PantryItem> {
  const { status, data } = await call<{ item: PantryItem }>(botPantry.POST, { bot: "alex-bot", body: item });
  if (status !== 200) throw new Error(`pantry refused: ${JSON.stringify(data)}`);
  return data.item;
}

export async function planMeals(slots: Record<string, string>): Promise<void> {
  const { status, data } = await call(plan.PATCH, { body: { week_start: WEEK, slots }, method: "PATCH" });
  if (status !== 200) throw new Error(`plan refused: ${JSON.stringify(data)}`);
}

export async function shelf(name: string): Promise<PantryItem | undefined> {
  const { data } = await call<{ items: PantryItem[] }>(botPantry.GET, { bot: "alex-bot" });
  return data.items.find((item) => item.name === name);
}

export async function lastAudit(): Promise<AuditEntry | undefined> {
  const { data } = await call<{ entries: AuditEntry[] }>(botAudit.GET, { bot: "alex-bot", query: "?limit=1" });
  return data.entries[0];
}
