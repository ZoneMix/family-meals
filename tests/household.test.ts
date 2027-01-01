import { afterEach, beforeEach, expect, test, vi } from "vitest";
import * as botPlan from "@/app/api/bot/plan/route";
import * as groceries from "@/app/api/groceries/route";
import * as pantry from "@/app/api/pantry/route";
import * as plan from "@/app/api/plan/route";
import { sql } from "@/lib/db";
import { household } from "@/lib/household";
import { settingProblems } from "@/lib/settings";
import type { GroceryList, PantryItem, PlanReply } from "@/lib/types";
import { addRecipe, bearer, call, clean, planMeals, useBots, WEEK } from "./help";

beforeEach(async () => {
  useBots();
  await clean();
  await sql("truncate household_targets");
});
afterEach(() => vi.unstubAllEnvs());

const signedBy = async (person: string) => (await call<{ item: PantryItem }>(pantry.POST, { person, body: { name: "Rice" } })).data.item.updated_by;
const targets = async () => (await call<PlanReply>(plan.GET, { query: `?week_start=${WEEK}` })).data.targets;

test("the people named in the settings sign their changes, and a child or a stranger does not", async () => {
  vi.stubEnv("MEALS_PEOPLE", " Mary Ann ,José,, 李 ");
  vi.stubEnv("MEALS_KIDS", "Robin");
  const { people } = household();
  expect(people.map(({ name }) => name)).toEqual(["Mary Ann", "José", "李"]);
  // A browser refuses to send a header with a letter outside Latin-1, so a key never holds one.
  for (const { key } of people) expect(key).toMatch(/^[\x21-\x7e]+$/);
  expect(await Promise.all(people.map(({ key }) => signedBy(key)))).toEqual(people.map(({ key }) => key));
  expect([await signedBy("robin"), await signedBy("alex")]).toEqual(["pwa", "pwa"]);
});

test("someone new to the household has no targets until they are set, and keeps the rest when 1 changes", async () => {
  vi.stubEnv("MEALS_PEOPLE", "Noor");
  vi.stubEnv("MEALS_KIDS", "");
  expect(await targets()).toMatchObject([{ person_key: "noor", display_name: "Noor", needs_info: true, updated_at: null }]);
  const set = (values: object) => call(plan.PATCH, { method: "PATCH", person: "noor", body: { week_start: WEEK, targets: { noor: values } } });
  expect((await set({ kcal: 2100, rule: "No nuts" })).status).toBe(200);
  await set({ kcal: 1900 });
  expect(await targets()).toMatchObject([{ kcal: "1900", rule: "No nuts", needs_info: false, updated_by: "noor" }]);
  const refused = await call<{ problems: { field: string }[] }>(botPlan.PATCH, { bot: "sam-bot", method: "PATCH", body: { targets: { alex: { kcal: 1 } } } });
  expect(refused.status).toBe(422);
  expect(refused.data.problems[0]?.field).toBe("targets.alex");
});

test("the grocery list buys the servings the household eats", async () => {
  const tacos = await addRecipe({ servings: 4 });
  await planMeals({ monDinner: tacos.id });
  const beef = async () => {
    const { data } = await call<GroceryList>(groceries.GET, { query: `?week_start=${WEEK}` });
    return [data.servings_per_meal, data.sections[0]?.items[0]?.grams];
  };
  expect(await beef()).toEqual([2, 400]);
  vi.stubEnv("MEALS_SERVINGS", "5");
  expect(await beef()).toEqual([5, 1000]);
  vi.stubEnv("MEALS_SERVINGS", "lots");
  expect(await beef()).toEqual([2, 400]);
});

test("a name counts once, so nobody shares targets with someone else", async () => {
  vi.stubEnv("MEALS_PEOPLE", "Alex, alex, Sam");
  vi.stubEnv("MEALS_KIDS", "Sam, Robin");
  expect((await targets()).map(({ display_name }) => display_name)).toEqual(["Alex", "Sam", "Robin"]);
});

test.each(["Central", "UTC+5"])("the plan still opens when the time zone is set to %s", async (zone) => {
  vi.stubEnv("MEALS_TIMEZONE", zone);
  expect((await call(plan.GET)).status).toBe(200);
  expect((await call(groceries.GET)).status).toBe(200);
});

test("the log names a bot that is left out because its token is a number or its name is taken", () => {
  vi.stubEnv("MEALS_BOT_TOKENS", JSON.stringify({ "number-bot": 12345, "alex-bot": bearer("another") }));
  expect(settingProblems()).toEqual([
    expect.stringMatching(/^MEALS_BOT_TOKENS entry 1 .*not text/),
    expect.stringMatching(/^MEALS_BOT_TOKENS entry 2 .*MEALS_TOKEN_ALEX_BOT/),
  ]);
});

test("the log names a bot left without a token, but not a variable left empty", () => {
  vi.stubEnv("MEALS_TOKEN_SHOP_BOT", "");
  vi.stubEnv("MEALS_BOT_TOKENS", JSON.stringify({ "list-bot": " " }));
  expect(settingProblems()).toEqual([expect.stringContaining("MEALS_BOT_TOKENS entry 1")]);
});

test("the log names every setting the app cannot use, and never a token", () => {
  expect(settingProblems()).toEqual([]);
  vi.stubEnv("MEALS_PEOPLE", "Alex, alex");
  vi.stubEnv("MEALS_KIDS", "Alex");
  vi.stubEnv("MEALS_TIMEZONE", "Central");
  vi.stubEnv("MEALS_SERVINGS", "60");
  vi.stubEnv("MEALS_STORES", `Aldi, ${"x".repeat(61)}`);
  vi.stubEnv("MEALS_TOKEN_ALEX", bearer("secret-1"));
  vi.stubEnv("MEALS_TOKEN_SHORT_BOT", "secret-2");
  vi.stubEnv("MEALS_TOKEN_TWIN_BOT", bearer("alex-bot"));
  vi.stubEnv("MEALS_BOT_TOKENS", "{secret-3");
  const problems = settingProblems();
  const named = problems.map((problem) => problem.split(" ")[0]).sort();
  expect(named).toEqual([
    "MEALS_BOT_TOKENS", "MEALS_KIDS", "MEALS_PEOPLE", "MEALS_SERVINGS", "MEALS_STORES", "MEALS_TIMEZONE", "MEALS_TOKEN_ALEX", "MEALS_TOKEN_SHORT_BOT", "MEALS_TOKEN_TWIN_BOT",
  ]);
  expect(problems.join()).not.toMatch(/secret|xxxx/);
  expect(household()).toMatchObject({ stores: ["Aldi"], servings: 2 });
});
