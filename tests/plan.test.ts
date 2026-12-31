import { createHmac } from "node:crypto";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import * as botPlan from "@/app/api/bot/plan/route";
import * as sentToCart from "@/app/api/bot/groceries/sent-to-cart/route";
import * as plan from "@/app/api/plan/route";
import * as cooked from "@/app/api/recipes/[id]/cooked/route";
import type { PlanReply } from "@/lib/types";
import { currentWeek } from "@/lib/week";
import { addRecipe, call, clean, lastAudit, planMeals, useBots, WEEK } from "./help";

const WEBHOOK_URL = "https://bot.test/meals";
const SIGNING_KEY = "k".repeat(40);
const post = vi.fn<typeof fetch>();
const sentAt = (index: number) => {
  const [url, init] = post.mock.calls[index] ?? [];
  return { url, method: init?.method, headers: new Headers(init?.headers), raw: String(init?.body) };
};
const events = () => post.mock.calls.map((_, index) => (JSON.parse(sentAt(index).raw) as { event: string }).event);
const change = (body: object, person = "alex") => call<PlanReply>(plan.PATCH, { method: "PATCH", person, body: { week_start: WEEK, ...body } });

beforeEach(async () => {
  useBots();
  await clean();
  post.mockReset().mockImplementation(async () => new Response(null, { status: 200 }));
  vi.stubGlobal("fetch", post);
  vi.stubEnv("PLAN_WEBHOOK_URL", WEBHOOK_URL);
  vi.stubEnv("PLAN_WEBHOOK_SECRET", SIGNING_KEY);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("a week nobody planned reads as an empty draft with everyone's targets", async () => {
  const { data } = await call<PlanReply>(botPlan.GET, { bot: "alex-bot", query: `?week_start=${WEEK}` });
  expect(data.plan).toMatchObject({ status: "draft", batch1_day: "Sunday", batch2_day: "Wednesday", updated_by: null });
  expect(data.plan.meals).toHaveLength(10);
  expect(data.targets.map(({ person_key, needs_info }) => [person_key, needs_info])).toEqual([["alex", true], ["sam", true], ["robin", true]]);
});

test("a bot plans meals and cook days, and the reply names the recipes", async () => {
  const tacos = await addRecipe();
  const { status, data } = await call<PlanReply>(botPlan.PATCH, {
    bot: "sam-bot", method: "PATCH",
    body: { week_start: WEEK, slots: { monDinner: tacos.id }, batch1_day: "Saturday", targets: { sam: { protein_min: 90 } } },
  });
  expect(status).toBe(200);
  expect(data).toMatchObject({ plan: { batch1_day: "Saturday", updated_by: "sam-bot" }, recipe_titles: { [tacos.id]: "Tacos" } });
  expect(data.plan.meals.filter(({ title }) => title)).toMatchObject([{ day: "Monday", meal: "Dinner", title: "Tacos" }]);
  expect(data.targets[1]).toMatchObject({ protein_min: "90", needs_info: false, updated_by: "sam-bot" });
});

test.each([
  [{ slots: { monDinner: "no-such-recipe" } }, "slots.monDinner"],
  [{ slots: { sunBrunch: null } }, "slots.sunBrunch"],
  [{ batch1_day: "Someday" }, "batch1_day"],
  [{ status: "done" }, "status"],
  [{ targets: { sam: { kcal: "lots" } } }, "targets.sam.kcal"],
  [{ targets: { grandma: { kcal: 1 } } }, "targets.grandma"],
  [{}, "body"],
])("a plan change of %j is refused by field and changes nothing", async (body, field) => {
  const { status, data } = await call<{ problems: { field: string }[] }>(plan.PATCH, { method: "PATCH", body: { week_start: WEEK, ...body } });
  expect(status).toBe(422);
  expect(data.problems.map((problem) => problem.field)).toEqual([field]);
  expect(await lastAudit()).toBeUndefined();
});

test("a week has to start on a Monday", async () => {
  expect(await call(plan.GET, { query: "?week_start=2027-03-02" })).toMatchObject({ status: 422, data: { message: expect.stringContaining(WEEK) } });
  expect((await call(plan.GET, { query: "?week_start=2027-02-30" })).status).toBe(422);
});

test("the current week follows the clock at home, not UTC", () => {
  // Monday 03:00 in UTC is still Sunday evening in Chicago.
  expect(currentWeek(new Date("2027-03-01T03:00:00Z"))).toBe("2027-02-22");
  expect(currentWeek(new Date("2027-03-01T07:00:00Z"))).toBe("2027-03-01");
});

test("putting another meal in a cooked slot makes it uncooked again", async () => {
  const [tacos, soup] = [await addRecipe(), await addRecipe({ title: "Soup" })];
  await planMeals({ monDinner: tacos.id, tueDinner: tacos.id });
  for (const slot of ["monDinner", "tueDinner"]) await call(cooked.POST, { id: tacos.id, body: { slot, week_start: WEEK } });
  const { data } = await change({ slots: { monDinner: soup.id, tueDinner: tacos.id } });
  expect(Object.keys(data.plan.cooked_slots)).toEqual(["tueDinner"]);
});

test("marking the week ready posts the exact payload, signed with the time it was sent", async () => {
  const tacos = await addRecipe();
  await planMeals({ monDinner: tacos.id });
  expect(post).not.toHaveBeenCalled();
  const earliest = Math.floor(Date.now() / 1000);
  const { data } = await change({ status: "ready" }, "sam");
  expect(data.plan.ready_at).not.toBeNull();
  await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  const { url, method, headers, raw } = sentAt(0);
  expect([url, method, headers.get("content-type")]).toEqual([WEBHOOK_URL, "POST", "application/json"]);
  expect(JSON.parse(raw)).toStrictEqual({ event: "plan.ready", plan_id: WEEK, week_start: WEEK });
  const [, t, v1] = headers.get("x-meals-signature")?.match(/^t=(\d+),v1=([0-9a-f]{64})$/) ?? [];
  expect(Number(t)).toBeGreaterThanOrEqual(earliest);
  expect(Number(t)).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
  expect(v1).toBe(createHmac("sha256", SIGNING_KEY).update(`${t}.${raw}`).digest("hex"));
  expect(await lastAudit()).toMatchObject({ actor: "sam", action: "plan.ready" });
});

test.each([undefined, " "])("without a signing secret (%j) nothing is sent, the log says so and the plan is saved", async (secret) => {
  const complaint = vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubEnv("PLAN_WEBHOOK_SECRET", secret);
  const { status, data } = await change({ status: "ready" });
  expect([status, data.plan.status]).toEqual([200, "ready"]);
  await vi.waitFor(() => expect(complaint).toHaveBeenCalledWith(expect.stringMatching(/not sent.*PLAN_WEBHOOK_SECRET/)));
  expect(post).not.toHaveBeenCalled();
  complaint.mockRestore();
});

test("without an address nothing is sent or logged", async () => {
  const complaint = vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubEnv("PLAN_WEBHOOK_URL", undefined);
  expect((await change({ status: "ready" })).status).toBe(200);
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(post).not.toHaveBeenCalled();
  expect(complaint).not.toHaveBeenCalled();
  complaint.mockRestore();
});

test("a ready week posts real changes only", async () => {
  const tacos = await addRecipe();
  await change({ status: "ready" });
  await vi.waitFor(() => expect(events()).toEqual(["plan.ready"]));
  await change({ status: "ready" });
  // The bot that shops sends this one itself, so telling it back would go round in circles.
  await call(sentToCart.POST, { bot: "shopping-bot", body: { store: "Costco", week_start: WEEK } });
  await change({ slots: { monDinner: tacos.id } });
  await vi.waitFor(() => expect(events()).toEqual(["plan.ready", "plan.changed"]));
  await change({ status: "draft" });
  const { data } = await change({ batch2_day: "Thursday" });
  expect(data.plan.ready_at).toBeNull();
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(events()).toEqual(["plan.ready", "plan.changed"]);
});

test("the plan is saved when the message is refused or cannot be delivered", async () => {
  const complaint = vi.spyOn(console, "error").mockImplementation(() => undefined);
  post.mockResolvedValueOnce(new Response(null, { status: 500 })).mockRejectedValueOnce(new TypeError("fetch failed"));
  expect((await change({ status: "ready" })).status).toBe(200);
  await vi.waitFor(() => expect(complaint).toHaveBeenCalledTimes(1));
  const { status, data } = await change({ batch1_day: "Friday" });
  expect([status, data.plan.batch1_day]).toEqual([200, "Friday"]);
  await vi.waitFor(() => expect(complaint).toHaveBeenCalledTimes(2));
  complaint.mockRestore();
});
