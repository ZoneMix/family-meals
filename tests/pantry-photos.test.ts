import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import * as botImports from "@/app/api/bot/pantry/photo-imports/route";
import * as botPhoto from "@/app/api/bot/pantry/photos/[id]/route";
import * as botPhotos from "@/app/api/bot/pantry/photos/route";
import * as photo from "@/app/api/pantry/photos/[id]/route";
import * as photos from "@/app/api/pantry/photos/route";
import * as pantry from "@/app/api/pantry/route";
import { sql } from "@/lib/db";
import { MAX_PHOTO_BYTES, MAX_PHOTOS, MAX_UPLOAD_BYTES, type PantryPhoto, type PhotoImport } from "@/lib/types";
import { bearer, call, clean, lastAudit, useBots } from "./help";

let folder = "";
beforeEach(async () => {
  useBots();
  await clean();
  folder = await mkdtemp(path.join(tmpdir(), "meals-pantry-"));
  process.env.PHOTOS_DIR = folder;
});
afterEach(() => rm(folder, { recursive: true }));

const START = {
  jpg: Buffer.from([0xff, 0xd8, 0xff, 0xe0]), png: Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
  webp: Buffer.from("RIFF\0\0\0\0WEBP", "latin1"), heic: Buffer.from("\0\0\0\x18ftypheic", "latin1"),
};
const image = (kind: keyof typeof START, size = 100) => Buffer.concat([START[kind], Buffer.alloc(size - START[kind].length)]);
const file = (bytes: Buffer, name = "shelf.jpg", type = "image/jpeg") => new File([new Uint8Array(bytes)], name, { type });
const stored = () => readdir(path.join(folder, "pantry")).catch(() => []);

async function upload(files: File[], headers: Record<string, string> = {}): Promise<{ status: number; data: { photos: PantryPhoto[]; error?: string } }> {
  const body = new FormData();
  for (const entry of files) body.append("photos", entry);
  const response = await photos.POST(new Request("http://meals.test/", { method: "POST", body, headers: { "x-meals-user": "sam", ...headers } }));
  return { status: response.status, data: (await response.json()) as { photos: PantryPhoto[] } };
}
async function uploadOne(): Promise<PantryPhoto> {
  const { status, data } = await upload([file(image("jpg"))]);
  expect(status).toBe(201);
  return data.photos[0] as PantryPhoto;
}
const ask = (route: typeof botPhoto | typeof photo, id: string, headers: Record<string, string> = {}) =>
  route.GET(new Request("http://meals.test/", { headers }), { params: Promise.resolve({ id }) });
const submit = (body: Record<string, unknown>) =>
  call<{ import: PhotoImport }>(botImports.POST, { bot: "sam-bot", body: { items: [{ item: "Rice", quantity: 1, unit: "bag" }], ...body } });

test("photos are kept under made-up names, wait for a bot, and change nothing in the pantry", async () => {
  const { status, data } = await upload([
    file(image("jpg"), "../../etc/passwd.jpg"), file(image("png"), "a.png", "image/png"), file(image("webp"), "b.webp", "image/webp"), file(image("heic"), "c.heic", ""),
  ]);
  expect(status).toBe(201);
  expect(data.photos.map(({ content_type }) => content_type)).toEqual(["image/jpeg", "image/png", "image/webp", "image/heic"]);
  expect(data.photos[0]).toMatchObject({ status: "waiting", photo_ref: `pantry-photo:${data.photos[0]?.id}`, bytes: 100, uploaded_by: "sam", import_id: null });
  expect((await stored()).sort()).toEqual(data.photos.map(({ id }, index) => `${id}.${["jpg", "png", "webp", "heic"][index]}`).sort());
  expect(await readdir(folder)).toEqual(["pantry"]);
  expect((await call<{ items: unknown[] }>(pantry.GET)).data.items).toEqual([]);
  expect(await lastAudit()).toMatchObject({ actor: "sam", action: "pantry_photo.upload", entity_type: "pantry_photo" });
});

test.each<[string, () => File[], number, string]>([
  ["no photo", () => [], 422, "invalid"],
  ["too many photos", () => Array.from({ length: MAX_PHOTOS + 1 }, () => file(image("jpg"))), 422, "invalid"],
  ["a photo over the limit", () => [file(image("jpg", MAX_PHOTO_BYTES + 1))], 413, "too_big"],
  ["photos that are too much together", () => Array.from({ length: 4 }, () => file(image("jpg", 14_000_000))), 413, "too_big"],
  ["a page named like a photo", () => [file(Buffer.from("<script>alert(1)</script>"))], 415, "not_a_photo"],
  ["a photo sent as a page", () => [file(image("jpg"), "a.html", "text/html")], 415, "not_a_photo"],
  ["an SVG", () => [file(Buffer.from("<svg/>"), "a.svg", "image/svg+xml")], 415, "not_a_photo"],
  ["1 bad photo among good ones", () => [file(image("jpg")), file(Buffer.from("GIF89a"), "a.gif", "image/gif")], 415, "not_a_photo"],
])("an upload with %s is refused and nothing is kept", async (_, files, status, error) => {
  const reply = await upload(files());
  expect([reply.status, reply.data.error]).toEqual([status, error]);
  expect(await stored()).toEqual([]);
  expect(await sql("select 1 from pantry_photos")).toEqual([]);
});

test("an upload that says it is too large, or is not a form, is refused before it is read", async () => {
  const send = (headers: Record<string, string>) => photos.POST(new Request("http://meals.test/", { method: "POST", body: "x", headers }));
  expect((await send({ "content-type": "multipart/form-data; boundary=x", "content-length": String(MAX_UPLOAD_BYTES + 1) })).status).toBe(413);
  expect((await send({ "content-type": "application/json" })).status).toBe(415);
  expect((await send({ "content-type": "multipart/form-data; boundary=x" })).status).toBe(400);
  expect((await upload([file(image("jpg"))], { "sec-fetch-site": "cross-site" })).status).toBe(403);
});

test("a photo sent twice after a lost reply is kept once", async () => {
  const headers = { "x-request-id": "3f2b8c1e-1111-4222-8333-444455558888" };
  await upload([file(image("jpg"))], headers);
  expect((await upload([file(image("jpg"))], headers)).data).toEqual({ ok: true, replayed: true });
  expect(await stored()).toHaveLength(1);
});

test("a bot finds the photo, reads it and sends its list, and then the photo is no longer waiting", async () => {
  const { id, photo_ref } = await uploadOne();
  const other = await uploadOne();
  const list = async () => (await call<{ photos: PantryPhoto[]; waiting_count: number }>(botPhotos.GET, { bot: "sam-bot", query: "?status=waiting" })).data;
  expect((await list()).waiting_count).toBe(2);
  const image = await ask(botPhoto, id, { authorization: `Bearer ${bearer("sam-bot")}` });
  expect([image.status, image.headers.get("content-type"), (await image.arrayBuffer()).byteLength]).toEqual([200, "image/jpeg", 100]);

  const { status, data } = await submit({ photo_ref });
  expect([status, data.import.status, data.import.photo_ref]).toEqual([201, "pending", photo_ref]);
  expect((await list()).photos.map((entry) => entry.id)).toEqual([other.id]);
  const { data: done } = await call<{ photos: PantryPhoto[] }>(botPhotos.GET, { bot: "sam-bot", query: "?status=itemized" });
  expect(done.photos).toMatchObject([{ id, import_id: data.import.id }]);
  expect((await call<{ items: unknown[] }>(pantry.GET)).data.items).toEqual([]);
});

test("1 list can cover several photos, named on its lines", async () => {
  const [top, low] = [await uploadOne(), await uploadOne()];
  await submit({ items: [{ item: "Rice", quantity: 1, photo_ref: top.photo_ref }, { item: "Beans", quantity: 2, photo_ref: low.photo_ref }] });
  expect(await sql("select 1 from pantry_photos where status = 'waiting'")).toEqual([]);
});

test("a list for a photo that is done or unknown is refused whole, and a bot's own note is not looked up", async () => {
  const { photo_ref } = await uploadOne();
  await submit({ photo_ref });
  expect((await submit({ photo_ref })).status).toBe(409);
  expect((await submit({ photo_ref: "pantry-photo:00000000-0000-4000-8000-000000000000" })).status).toBe(404);
  expect((await submit({ photo_ref: "pantry-photo:../../x" })).status).toBe(404);
  expect((await submit({ photo_ref: "shelf.jpg" })).status).toBe(201);
  expect(await sql("select 1 from pantry_photo_imports")).toHaveLength(2);
});

test("a stored photo is served only by its id, and to a bot only with a token", async () => {
  const { id } = await uploadOne();
  expect((await ask(botPhoto, id)).status).toBe(401);
  const served = await ask(photo, id);
  expect([served.status, served.headers.get("x-content-type-options"), served.headers.get("cross-origin-resource-policy")]).toEqual([200, "nosniff", "same-origin"]);
  expect((await ask(photo, id, { "if-none-match": served.headers.get("etag") ?? "" })).status).toBe(304);
  for (const bad of ["../private", "..%2Fprivate", `${id}.jpg`, "", "00000000-0000-4000-8000-000000000000"]) expect((await ask(photo, bad)).status).toBe(404);
  await writeFile(path.join(folder, "private.jpg"), "not for anyone");
  await sql("update pantry_photos set file_name = '../private.jpg'");
  expect((await ask(photo, id)).status).toBe(404);
});

test("a waiting photo can be deleted, and one already listed cannot", async () => {
  const wrong = await uploadOne();
  expect((await call(photo.DELETE, { person: "alex", id: wrong.id, body: {} })).status).toBe(200);
  await vi.waitFor(async () => expect(await stored()).toEqual([]));
  expect(await lastAudit()).toMatchObject({ actor: "alex", action: "pantry_photo.delete", entity_id: wrong.id });
  const listed = await uploadOne();
  await submit({ photo_ref: listed.photo_ref });
  expect((await call(photo.DELETE, { id: listed.id, body: {} })).status).toBe(409);
  expect(await stored()).toHaveLength(1);
});
