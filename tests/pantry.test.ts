import { beforeEach, expect, test } from "vitest";
import * as botItem from "@/app/api/bot/pantry/[id]/route";
import * as botImports from "@/app/api/bot/pantry/photo-imports/route";
import * as apply from "@/app/api/pantry/photo-imports/[id]/apply/route";
import * as dismiss from "@/app/api/pantry/photo-imports/[id]/dismiss/route";
import * as imports from "@/app/api/pantry/photo-imports/route";
import * as pantry from "@/app/api/pantry/route";
import { withChanges } from "@/client/overlay";
import { sql, tx, type Query } from "@/lib/db";
import { addBought } from "@/lib/groceries";
import type { Writing } from "@/lib/http";
import { upsertPantry } from "@/lib/pantry";
import type { PantryItem, PhotoImport } from "@/lib/types";
import { addPantry, call, clean, lastAudit, shelf, useBots } from "./help";

beforeEach(async () => {
  useBots();
  await clean();
});

async function submit(items: unknown[]): Promise<PhotoImport> {
  const { status, data } = await call<{ import: PhotoImport }>(botImports.POST, { bot: "sam-bot", body: { items, photo_ref: "IMG_1201" } });
  expect(status).toBe(201);
  return data.import;
}

test("adding a food that is already there sets it instead of listing it twice", async () => {
  await addPantry({ name: "Eggs", quantity: 12 });
  await addPantry({ name: "egg", quantity: 6 });
  const { data } = await call<{ items: PantryItem[] }>(pantry.GET);
  expect(data.items).toMatchObject([{ name: "egg", quantity: 6 }]);
});

test("changing how much there is changes its weight too", async () => {
  const rice = await addPantry({ name: "Rice", quantity: 2, unit: "lb" });
  const { data } = await call<{ item: PantryItem }>(botItem.PATCH, { bot: "shopping-bot", id: rice.id, body: { quantity: 1 } });
  expect(data.item).toMatchObject({ quantity: 1, unit: "lb", updated_by: "shopping-bot" });
  expect(data.item.grams).toBeCloseTo(453.6, 0);
});

test("an item cannot be renamed onto another one", async () => {
  await addPantry({ name: "Rice" });
  const beans = await addPantry({ name: "Black beans" });
  const { status } = await call(botItem.PATCH, { bot: "alex-bot", id: beans.id, body: { name: "rice" } });
  expect(status).toBe(409);
  expect(await shelf("Black beans")).toBeDefined();
});

test("a deleted item is gone, and the log keeps what it was", async () => {
  const rice = await addPantry({ name: "Rice", quantity: 3, unit: "lb" });
  expect((await call(botItem.DELETE, { bot: "sam-bot", id: rice.id, body: {} })).status).toBe(200);
  expect(await shelf("Rice")).toBeUndefined();
  expect(await lastAudit()).toMatchObject({ actor: "sam-bot", action: "pantry.delete", details: { name: "Rice", before: { quantity: 3 } } });
  expect((await call(botItem.DELETE, { bot: "sam-bot", id: "nope", body: {} })).status).toBe(404);
});

test("a refused item names every field to fix", async () => {
  const { status, data } = await call<{ problems: { field: string }[] }>(pantry.POST, { body: { name: " ", quantity: -1, is_staple: "yes" } });
  expect(status).toBe(422);
  expect(data.problems.map(({ field }) => field)).toEqual(["name", "quantity", "is_staple"]);
});

test("a photo import waits for review and shows what it would change", async () => {
  await addPantry({ name: "Milk", quantity: 1, unit: "gallon" });
  await addPantry({ name: "Eggs", quantity: 12, unit: "count" });
  const waiting = await submit([
    { item: "milk", quantity: 2, unit: "gallon" },
    { item: "eggs", quantity: 12, unit: "count" },
    { item: "Greek yogurt", quantity: 3, unit: "cup" },
  ]);
  expect(waiting).toMatchObject({ status: "pending", submitted_by: "sam-bot" });
  expect(waiting.diff.map(({ change, current }) => [change, current?.quantity ?? null])).toEqual([["update", 1], ["same", 12], ["new", null]]);
  expect(await shelf("Milk")).toMatchObject({ quantity: 1 });
  expect(await shelf("Greek yogurt")).toBeUndefined();
  const { data } = await call<{ imports: PhotoImport[]; pending_count: number }>(imports.GET, { query: "?status=pending" });
  expect(data).toMatchObject({ pending_count: 1, imports: [{ id: waiting.id }] });
});

test("accepting some lines, one of them corrected, changes only those", async () => {
  await addPantry({ name: "Milk", quantity: 1, unit: "gallon", is_staple: true });
  const waiting = await submit([
    { item: "milk", quantity: 4, unit: "gallon" },
    { item: "Greek yogurt", quantity: 3, unit: "cup" },
    { item: "Mystery jar", quantity: 1, unit: "jar" },
  ]);
  const { status, data } = await call<{ import: PhotoImport }>(apply.POST, {
    person: "sam", id: waiting.id,
    body: { lines: [{ item: "milk", quantity: 2, unit: "gallon" }, { item: "Greek yogurt", quantity: 3, unit: "cup" }] },
  });
  expect(status).toBe(200);
  expect(data.import).toMatchObject({ status: "applied", reviewed_by: "sam" });
  expect(await shelf("Milk")).toMatchObject({ quantity: 2, is_staple: true, updated_by: "sam" });
  expect(await shelf("Greek yogurt")).toMatchObject({ quantity: 3, unit: "cup" });
  expect(await shelf("Mystery jar")).toBeUndefined();
  expect(await lastAudit()).toMatchObject({ actor: "sam", action: "pantry_import.apply", entity_id: waiting.id, details: { proposed: 3 } });
});

test("the same food seen twice in a photo adds up, and differing units are refused", async () => {
  const twice = await submit([{ item: "can of beans", quantity: 2, unit: "can" }]);
  const lines = [{ item: "Beans", quantity: 2, unit: "can" }, { item: "beans", quantity: 1, unit: "cans" }];
  await call(apply.POST, { id: twice.id, body: { lines } });
  expect(await shelf("Beans")).toMatchObject({ quantity: 3 });

  const mixed = await submit([{ item: "rice", quantity: 1, unit: "bag" }]);
  const refused = await call(apply.POST, { id: mixed.id, body: { lines: [{ item: "rice", quantity: 1, unit: "bag" }, { item: "rice", quantity: 2, unit: "lb" }] } });
  expect(refused.status).toBe(422);
  expect(await shelf("rice")).toBeUndefined();
});

test("a reviewed import cannot be reviewed again", async () => {
  const waiting = await submit([{ item: "Rice", quantity: 1, unit: "bag" }]);
  const { data } = await call<{ import: PhotoImport }>(dismiss.POST, { person: "alex", id: waiting.id, body: {} });
  expect(data.import).toMatchObject({ status: "dismissed", reviewed_by: "alex" });
  const late = await call(apply.POST, { id: waiting.id, body: { lines: [{ item: "Rice", quantity: 1, unit: "bag" }] } });
  expect(late.status).toBe(409);
  expect(await shelf("Rice")).toBeUndefined();
});

test("adding goes on top of what is there now, and the log says how much was added", async () => {
  await addPantry({ name: "Hazelnut Spread", quantity: 100, unit: "g", category: "Baking" });
  const add = (body: object) => call<{ item: PantryItem }>(pantry.POST, { body: { name: "hazelnut spread", add: true, ...body } });
  expect((await add({ quantity: 400, unit: "g" })).data.item).toMatchObject({ quantity: 500, unit: "g", grams: 500, category: "Baking" });
  expect(await lastAudit()).toMatchObject({ details: { added: { quantity: 400 }, before: { quantity: 100 }, after: { quantity: 500 } } });
  expect((await add({ quantity: 1, unit: "kg" })).data.item).toMatchObject({ quantity: 1500, unit: "g" });
  // Left out, the amount is 1 more, and never the shelf's own amount again.
  expect((await add({})).data.item.quantity).toBe(1501);
  expect((await call<{ item: PantryItem }>(pantry.POST, { body: { name: "Capers", quantity: 2, unit: "jar", add: true } })).data.item.quantity).toBe(2);
});

test.each([{}, { quantity: null, unit: null }])("a weight on its own is all that is added, with %j beside it", async (rest) => {
  await addPantry({ name: "Rice", quantity: 2, unit: "lb" });
  const { data } = await call<{ item: PantryItem }>(pantry.POST, { body: { name: "Rice", grams: 226.8, add: true, ...rest } });
  expect(data.item.quantity).toBeCloseTo(2.5, 2);
  expect(data.item.grams).toBeCloseTo(1134, 0);
});

test.each([
  ["a scan", upsertPantry, { quantity: 1, unit: "carton", add: true }],
  ["a checked-off grocery", addBought, { quantity: 1, unit: "carton" }],
] as const)("%s counts when another phone adds the same new food at the same moment", async (_, add, amount) => {
  const phone = (q: Query, actor: string): Promise<{ item: PantryItem }> => add({
    q, actor, url: new URL("http://meals.test"), id: "", headers: new Headers(), body: { name: "Oat milk", ...amount }, requestId: null, afterCommit: () => undefined,
  } as Writing);
  let other: Promise<unknown> | null = null;
  // The other phone saves right after this one looked and found nothing there to lock.
  const slow: Query = async <T>(text: string, params?: unknown[]) => {
    const rows = await sql<T>(text, params);
    if (/for update/.test(text) && other === null) await (other = tx((q) => phone(q, "sam")));
    return rows;
  };
  await phone(slow, "alex");
  expect(await shelf("Oat milk")).toMatchObject({ quantity: 2, unit: "carton" });
});

test("a phone without a connection shows the weight the server will work out", async () => {
  const salsa = await addPantry({ name: "Salsa", quantity: 2, unit: "jar", grams: 900 });
  const body = { name: "Salsa", quantity: 1, unit: "jar", add: true };
  const change = { method: "POST", path: "/api/pantry", body, label: "", id: "1", user: "alex", at: "2027-01-04T15:00:00Z" } as const;
  const shown = withChanges("/api/pantry", { items: [salsa] }, [change], []) as { items: PantryItem[] };
  expect(shown.items).toMatchObject([{ quantity: 3, grams: 1350 }]);
  expect((await call<{ item: PantryItem }>(pantry.POST, { body })).data.item).toMatchObject({ quantity: 3, grams: 1350 });
});

test("an amount that cannot be added up is refused, and the shelf keeps what it had", async () => {
  await addPantry({ name: "Fig Jam", quantity: 2, unit: "tub" });
  const { status, data } = await call<{ error: string }>(pantry.POST, { body: { name: "Fig Jam", quantity: 340, unit: "g", add: true } });
  expect([status, data.error]).toEqual([422, "unit_mismatch"]);
  expect((await shelf("Fig Jam"))?.quantity).toBe(2);
});
