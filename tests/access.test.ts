import { afterEach, beforeEach, expect, test, vi } from "vitest";
import * as botAudit from "@/app/api/bot/audit/route";
import * as botGroceries from "@/app/api/bot/groceries/route";
import * as sentToCart from "@/app/api/bot/groceries/sent-to-cart/route";
import * as botItem from "@/app/api/bot/pantry/[id]/route";
import * as botImports from "@/app/api/bot/pantry/photo-imports/route";
import * as botPhoto from "@/app/api/bot/pantry/photos/[id]/route";
import * as botPhotos from "@/app/api/bot/pantry/photos/route";
import * as botPantry from "@/app/api/bot/pantry/route";
import * as botPlan from "@/app/api/bot/plan/route";
import * as botComplete from "@/app/api/bot/recipes/imports/[id]/complete/route";
import * as botImportLink from "@/app/api/bot/recipes/import/route";
import * as botLinks from "@/app/api/bot/recipes/imports/route";
import * as botRecipes from "@/app/api/bot/recipes/route";
import * as pantry from "@/app/api/pantry/route";
import { sql } from "@/lib/db";
import type { PantryItem } from "@/lib/types";
import { bearer, call, clean, lastAudit, useBots } from "./help";

beforeEach(async () => {
  useBots();
  await clean();
});
afterEach(() => vi.unstubAllEnvs());

test.each(["alex-bot", "sam-bot", "recipe-bot", "shopping-bot"])(
  "the token for %s signs its changes with that name",
  async (bot) => {
    const { status, data } = await call<{ item: PantryItem }>(botPantry.POST, { bot, body: { name: "Rice", quantity: 2, unit: "lb" } });
    expect(status).toBe(200);
    expect(data.item.updated_by).toBe(bot);
    expect(await lastAudit()).toMatchObject({ actor: bot, action: "pantry.upsert", entity_id: data.item.id });
  },
);

test.each([
  ["Alex", "alex"],
  ["sam", "sam"],
  ["guest", "pwa"],
  ["alex-bot", "pwa"],
  [undefined, "pwa"],
])("a phone set to %s signs its changes as %s", async (person, actor) => {
  const { data } = await call<{ item: PantryItem }>(pantry.POST, { person, body: { name: "Rice" } });
  expect(data.item.updated_by).toBe(actor);
  expect(await lastAudit()).toMatchObject({ actor, action: "pantry.upsert" });
});

test("extra bots come from MEALS_BOT_TOKENS and cannot take over a named one", async () => {
  vi.stubEnv("MEALS_BOT_TOKENS", JSON.stringify({ "shop-bot": bearer("shop-bot"), "sam-bot": bearer("impostor") }));
  await call(botPantry.POST, { bot: "shop-bot", body: { name: "Rice" } });
  expect((await lastAudit())?.actor).toBe("shop-bot");
  expect((await call(botPantry.GET, { bot: "impostor" })).status).toBe(401);
});

test.each([
  ["MEALS_TOKEN_ALEX", "a person"],
  ["MEALS_TOKEN_ROBIN", "a child"],
  ["MEALS_TOKEN_GUEST", "a phone nobody picked a name on"],
  ["MEALS_TOKEN_IMPORT", "the Mealie import"],
])("the token in %s never works, because its changes would look like those of %s", async (variable) => {
  vi.stubEnv(variable, bearer("someone"));
  expect((await call(botPantry.GET, { bot: "someone" })).status).toBe(401);
  vi.stubEnv(variable, "");
  vi.stubEnv("MEALS_BOT_TOKENS", JSON.stringify({ [variable.slice("MEALS_TOKEN_".length)]: bearer("someone") }));
  expect((await call(botPantry.GET, { bot: "someone" })).status).toBe(401);
});

test.each(["Zoë", "zo%C3%AB", "Mary Ann", " alex ", "mary_ann", "Mealie import"])("a bot in MEALS_BOT_TOKENS cannot be called %j, which a person or the app is", async (name) => {
  vi.stubEnv("MEALS_PEOPLE", "Alex, Zoë, Mary Ann");
  vi.stubEnv("MEALS_BOT_TOKENS", JSON.stringify({ [name]: bearer("someone") }));
  expect((await call(botPantry.GET, { bot: "someone" })).status).toBe(401);
});

test("a bot name that cannot be written as an address does not lock out the others", async () => {
  vi.stubEnv("MEALS_BOT_TOKENS", '{"\\ud800": "' + bearer("broken") + '", "100%": "' + bearer("percent") + '"}');
  expect((await call(botPantry.GET, { bot: "sam-bot" })).status).toBe(200);
  expect((await call(botPantry.GET, { bot: "percent" })).status).toBe(200);
});

test("a token that is too short does not turn off a good one for the same bot", async () => {
  vi.stubEnv("MEALS_TOKEN_SHOP_BOT", "short");
  vi.stubEnv("MEALS_BOT_TOKENS", JSON.stringify({ "shop-bot": bearer("shop-bot") }));
  expect((await call(botPantry.GET, { bot: "shop-bot" })).status).toBe(200);
});

test("a token shorter than 32 characters never works", async () => {
  vi.stubEnv("MEALS_TOKEN_SAM_BOT", "short");
  expect((await call(botPantry.GET, { headers: { authorization: "Bearer short" } })).status).toBe(401);
});

test.each([
  ["no header", undefined],
  ["an unknown token", `Bearer ${bearer("someone")}`],
  ["a token wrong in its last character", `Bearer ${bearer("sam-bot").slice(0, -1)}y`],
  ["a password instead of a token", `Basic ${bearer("sam-bot")}`],
  ["an empty token", "Bearer "],
])("every bot address refuses %s", async (_, authorization) => {
  const headers: Record<string, string> = authorization === undefined ? {} : { authorization };
  const replies = await Promise.all([
    call(botRecipes.GET, { headers }),
    call(botRecipes.POST, { headers, body: { title: "Soup" } }),
    call(botPlan.GET, { headers }),
    call(botPlan.PATCH, { headers, body: { status: "ready" } }),
    call(botGroceries.GET, { headers }),
    call(sentToCart.POST, { headers, body: { store: "Costco" } }),
    call(botPantry.GET, { headers }),
    call(botPantry.POST, { headers, body: { name: "Rice" } }),
    call(botItem.PATCH, { headers, body: { quantity: 1 } }),
    call(botItem.DELETE, { headers, body: {} }),
    call(botImports.GET, { headers }),
    call(botImports.POST, { headers, body: { items: [] } }),
    call(botPhotos.GET, { headers }),
    call(botPhoto.GET, { headers }),
    call(botLinks.GET, { headers }),
    call(botImportLink.POST, { headers, body: { url: "http://127.0.0.1/" } }),
    call(botComplete.POST, { headers, body: { title: "Soup" } }),
    call(botAudit.GET, { headers }),
  ]);
  expect(replies.map(({ status }) => status)).toEqual(replies.map(() => 401));
  expect(await sql("select 1 from audit_log")).toEqual([]);
});

test("another website cannot change anything through a phone at home", async () => {
  const { status } = await call(pantry.POST, { body: { name: "Rice" }, headers: { "sec-fetch-site": "cross-site" } });
  expect(status).toBe(403);
  expect((await call<{ items: unknown[] }>(pantry.GET)).data.items).toEqual([]);
});

test("a change sent twice after a lost reply is made once", async () => {
  const headers = { "x-request-id": "3f2b8c1e-1111-4222-8333-444455556666" };
  const body = { name: "Rice", quantity: 2, unit: "lb" };
  await call(pantry.POST, { headers, body });
  await call(pantry.POST, { body: { ...body, quantity: 5 } });
  const again = await call(pantry.POST, { headers, body });
  expect(again).toMatchObject({ status: 200, data: { replayed: true } });
  const { data } = await call<{ items: PantryItem[] }>(pantry.GET);
  expect(data.items.map(({ quantity }) => quantity)).toEqual([5]);
});
