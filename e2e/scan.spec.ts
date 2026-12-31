import type { Page } from "@playwright/test";
import { expect, open, test } from "./app";
import { filmOf } from "./camera";

const CODE = "3017620422003";
const spread = {
  product_name: "Hazelnut Spread", brands: "Nutty", quantity: "400 g", product_quantity: 400, product_quantity_unit: "g",
  nutriments: { "energy-kcal_100g": 539, sugars_100g: 56.3, "saturated-fat_100g": 10.6, proteins_100g: 6.3 },
  nutriscore: { "2021": { score: 31, nutriscore_computed: 1, estimated: 0, data: { is_beverage: 0, is_water: 0 } } },
  additives_tags: ["en:e322"], ingredients_n: 7, labels_tags: [],
};

test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${filmOf(CODE)}`] } });

test("a pack held up to the camera is scored, and scanning it again adds to the shelf", async ({ page, app, context }) => {
  app.foods.set(CODE, spread);
  await context.grantPermissions(["camera"]);
  const elsewhere: string[] = [];
  page.on("request", (request) => {
    if (!request.url().startsWith(app.url)) elsewhere.push(request.url());
  });
  await open(page, app, "/?view=pantry");
  for (const [note, grams] of [[null, 400], ["You have 400 g. This adds to it.", 800]] as const) {
    await page.getByRole("button", { name: "Scan barcode" }).click();
    const sheet = page.getByRole("dialog", { name: "Scan barcode" });
    await expect(sheet.getByRole("heading", { name: "Hazelnut Spread" })).toBeVisible();
    await expect(sheet.locator(".score")).toHaveText(/30\s*out of 100\s*Poor/);
    await expect(sheet.getByRole("listitem").filter({ hasText: "Lecithins" })).toContainText("Not rated");
    await sheet.getByRole("button", { name: "Add to pantry" }).click();
    if (note) await expect(sheet.getByText(note)).toBeVisible();
    await sheet.getByRole("button", { name: "Add to pantry" }).click();
    await expect(sheet).toBeHidden();
    await expect.poll(async () => (await app.shelf("Hazelnut Spread"))?.quantity).toBe(grams);
  }
  // The barcode reader comes from this server, so nobody else learns what is scanned.
  expect(elsewhere).toEqual([]);
});

test("a scan adds to what someone else left on the shelf since this phone last looked", async ({ page, app }) => {
  app.foods.set("4000177003039", { ...spread, product_name: "Peanut Spread" });
  await app.bot("POST", "pantry", { name: "Peanut Spread", quantity: 400, unit: "g" });
  await open(page, app, "/?view=pantry");
  await expect(page.getByText("Peanut Spread")).toBeVisible();
  await app.bot("POST", "pantry", { name: "Peanut Spread", quantity: 100, unit: "g" });
  await page.getByRole("button", { name: "Scan barcode" }).click();
  await page.getByLabel("Or type the number under the bars").fill("4000177003039");
  await page.getByRole("button", { name: "Look up number" }).click();
  const sheet = page.getByRole("dialog", { name: "Scan barcode" });
  await sheet.getByRole("button", { name: "Add to pantry" }).click();
  await sheet.getByRole("button", { name: "Add to pantry" }).click();
  await expect(page.getByText("The pantry now has Peanut Spread: 500 g.")).toBeVisible();
  expect((await app.shelf("Peanut Spread"))?.quantity).toBe(500);
});

test("a pack of something kept by the can is 1 more can", async ({ page, app }) => {
  app.foods.set("4000177003046", { ...spread, product_name: "Tuna", product_quantity: 142 });
  await app.bot("POST", "pantry", { name: "Tuna", quantity: 2, unit: "can" });
  await open(page, app, "/?view=pantry");
  await page.getByRole("button", { name: "Scan barcode" }).click();
  await page.getByLabel("Or type the number under the bars").fill("4000177003046");
  await page.getByRole("button", { name: "Look up number" }).click();
  const sheet = page.getByRole("dialog", { name: "Scan barcode" });
  await sheet.getByRole("button", { name: "Add to pantry" }).click();
  await sheet.getByRole("button", { name: "Add to pantry" }).click();
  await expect.poll(async () => (await app.shelf("Tuna"))?.quantity).toBe(3);
});

test("a reply that only says the pack was added already still closes the sheet", async ({ page, app }) => {
  app.foods.set("4000177003053", { ...spread, product_name: "Sesame Paste" });
  await open(page, app, "/?view=pantry");
  // The phone's network layer can send 1 request twice, and the page then reads the second reply.
  await page.route("**/api/pantry", async (route) => {
    if (route.request().method() === "POST") await route.fetch();
    await route.continue();
  });
  await page.getByRole("button", { name: "Scan barcode" }).click();
  await page.getByLabel("Or type the number under the bars").fill("4000177003053");
  await page.getByRole("button", { name: "Look up number" }).click();
  const sheet = page.getByRole("dialog", { name: "Scan barcode" });
  await sheet.getByRole("button", { name: "Add to pantry" }).click();
  await sheet.getByRole("button", { name: "Add to pantry" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText("Sesame Paste is in the pantry.")).toBeVisible();
  expect((await app.shelf("Sesame Paste"))?.quantity).toBe(400);
});

/** The camera's own light goes out only when its track has ended. */
const cameraIs = (page: Page) => page.evaluate(() => (window as unknown as { track?: MediaStreamTrack }).track?.readyState);
const holdCamera = (page: Page) => page.waitForFunction(() => {
  const stream = document.querySelector("video")?.srcObject;
  if (!(stream instanceof MediaStream)) return false;
  Object.assign(window, { track: stream.getVideoTracks()[0] });
  return true;
});

test("closing the sheet turns the camera off, even while the reader still loads", async ({ page, app, context }) => {
  await context.grantPermissions(["camera"]);
  await page.route("**/*.wasm", () => new Promise(() => undefined));
  await open(page, app, "/?view=pantry");
  await page.getByRole("button", { name: "Scan barcode" }).click();
  await holdCamera(page);
  expect(await cameraIs(page)).toBe("live");
  await page.keyboard.press("Escape");
  await expect.poll(() => cameraIs(page)).toBe("ended");
});

test("a camera the phone takes away says so, and can be started again", async ({ page, app, context }) => {
  await context.grantPermissions(["camera"]);
  // Keeps the pack in view from being read, which would close the camera first.
  await page.addInitScript(() => {
    CanvasRenderingContext2D.prototype.drawImage = () => undefined;
  });
  await open(page, app, "/?view=pantry");
  await page.getByRole("button", { name: "Scan barcode" }).click();
  await holdCamera(page);
  await page.evaluate(() => (window as unknown as { track: MediaStreamTrack }).track.stop());
  await expect(page.getByRole("dialog", { name: "Scan barcode" }).getByRole("alert")).toContainText("The camera stopped.");
  await page.getByRole("button", { name: "Try the camera again" }).click();
  await holdCamera(page);
  expect(await cameraIs(page)).toBe("live");
});

test("without a camera a number can be typed, and an unknown pack is added by name", async ({ page, app }) => {
  await open(page, app, "/?view=pantry");
  await page.getByRole("button", { name: "Scan barcode" }).click();
  const sheet = page.getByRole("dialog", { name: "Scan barcode" });
  await expect(sheet.getByRole("alert")).toContainText("The camera is not allowed here.");
  await sheet.getByLabel("Or type the number under the bars").fill("4006381333932");
  await sheet.getByRole("button", { name: "Look up number" }).click();
  await expect(sheet.getByText("That is not a whole product barcode. Check the digits.")).toBeVisible();
  await sheet.getByLabel("Or type the number under the bars").fill("4006381333931");
  await sheet.getByRole("button", { name: "Look up number" }).click();
  await expect(sheet.getByText(/Open Food Facts does not know 4006381333931/)).toBeVisible();
  await sheet.getByRole("textbox", { name: "Name" }).fill("Pencil Pasta");
  await sheet.getByRole("button", { name: "Add to pantry" }).click();
  await expect.poll(async () => (await app.shelf("Pencil Pasta"))?.quantity).toBe(1);
});

test("an amount that cannot be added to what is there is refused, and the shelf keeps what it had", async ({ page, app }) => {
  app.foods.set("5901234123457", { ...spread, product_name: "Fig Jam", product_quantity: undefined });
  await app.bot("POST", "pantry", { name: "Fig Jam", quantity: 2, unit: "tub" });
  await open(page, app, "/?view=pantry");
  await page.getByRole("button", { name: "Scan barcode" }).click();
  const sheet = page.getByRole("dialog", { name: "Scan barcode" });
  await sheet.getByLabel("Or type the number under the bars").fill("5901234123457");
  await sheet.getByRole("button", { name: "Look up number" }).click();
  await sheet.getByRole("button", { name: "Add to pantry" }).click();
  await expect(sheet.getByLabel("Unit")).toHaveValue("tub");
  await sheet.getByLabel("Unit").fill("g");
  await sheet.getByRole("button", { name: "Add to pantry" }).click();
  await expect(sheet.getByRole("alert")).toContainText("You have 2 tubs of this.");
  expect((await app.shelf("Fig Jam"))?.quantity).toBe(2);
  await sheet.getByLabel("Unit").fill("tub");
  await sheet.getByRole("button", { name: "Add to pantry" }).click();
  await expect.poll(async () => (await app.shelf("Fig Jam"))?.quantity).toBe(3);
});

test("on a computer a dialog stays narrow enough to read", async ({ page, app }) => {
  await page.setViewportSize({ width: 1200, height: 900 });
  await open(page, app, "/?view=pantry");
  for (const name of ["Scan barcode", "Type an item"]) {
    await page.getByRole("button", { name }).click();
    expect((await page.getByRole("dialog").filter({ visible: true }).boundingBox())?.width).toBe(560);
    await page.keyboard.press("Escape");
  }
});

for (const width of [360, 390, 430]) {
  test(`a scanned pack fits a phone ${width} pixels wide`, async ({ page, app }) => {
    const code = { 360: "9780201379624", 390: "7612345678900", 430: "8711234567895" }[width] as string;
    app.foods.set(code, { ...spread, product_name: `${"Unbelievably".repeat(6)} Good`, brands: "B".repeat(60), additives_tags: ["en:e250", "en:e407"] });
    await page.setViewportSize({ width, height: 800 });
    await open(page, app, "/?view=pantry");
    await page.getByRole("button", { name: "Scan barcode" }).click();
    await page.getByLabel("Or type the number under the bars").fill(code);
    await page.getByRole("button", { name: "Look up number" }).click();
    await expect(page.getByText("Sodium nitrite")).toBeVisible();
    const outside = await page.evaluate(() =>
      [...document.querySelectorAll("dialog[open] *")]
        .filter((node) => !node.closest(".sr") && node.getBoundingClientRect().right > window.innerWidth + 0.5)
        .map((node) => `${node.tagName}.${node.getAttribute("class")}`),
    );
    expect(outside).toEqual([]);
  });
}
