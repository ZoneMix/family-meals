import { expect, open, screen, test } from "./app";

test("edits made offline survive a reload and go out once, signed by who made them", async ({ page, app, context }) => {
  await app.bot("POST", "pantry", { name: "Tofu", quantity: 2, unit: "block" });
  await app.bot("POST", "pantry", { name: "Miso", quantity: 1, unit: "tub" });
  await open(page, app, "/?view=pantry");
  await page.getByText("Alex", { exact: true }).first().click();
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await expect.poll(() => page.evaluate(async () => (await (await caches.open("meals-data-v1")).keys()).some(({ url }) => url.endsWith("/api/pantry")))).toBe(true);

  await context.setOffline(true);
  const more = page.getByRole("button", { name: "More Tofu" });
  await more.click();
  await more.click();
  await more.click();
  await page.getByRole("button", { name: "Edit Miso" }).click();
  await page.getByRole("button", { name: "Delete Miso" }).click();
  await expect(page.getByText(/^Offline, \d edits waiting$/)).toBeVisible();
  await expect(page.getByText("5 blocks")).toBeVisible();

  await page.reload();
  await expect(page.getByText("5 blocks")).toBeVisible();
  await expect(page.getByText("Miso", { exact: true })).toHaveCount(0);
  await screen(page, "Plan");
  await expect(page.getByText("This needs a connection the first time it opens.")).toBeVisible();
  expect((await app.shelf("Tofu"))?.quantity).toBe(2);

  await context.setOffline(false);
  await expect(page.getByText(/edits? waiting|Sending/)).toHaveCount(0);
  await expect.poll(async () => (await app.shelf("Tofu"))?.quantity).toBe(5);
  await expect.poll(() => app.shelf("Miso")).toBeUndefined();
  expect((await app.shelf("Tofu"))?.updated_by).toBe("alex");
});

test("a change the server refuses after the phone was offline is reported", async ({ page, app, context }) => {
  await app.bot("POST", "pantry", { name: "Natto", quantity: 1, unit: "pack" });
  await open(page, app, "/?view=pantry");
  await context.setOffline(true);
  await page.getByRole("button", { name: "More Natto" }).click();
  await expect(page.getByText("Offline, 1 edit waiting")).toBeVisible();
  await app.bot("DELETE", `pantry/${(await app.shelf("Natto"))?.id}`);
  await context.setOffline(false);
  await expect(page.getByText(/^Natto was not (saved|changed)\. There is no pantry item with that id\.$/)).toBeVisible();
  await expect(page.getByText("Natto", { exact: true })).toHaveCount(0);
});

test("nothing moves on a phone that asks for less motion", async ({ page, app }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, app, "/?view=plan");
  await page.evaluate(() => {
    for (const type of ["animationstart", "transitionrun"]) document.addEventListener(type, ({ target }) => document.body.setAttribute("data-moved", (target as Element).className), true);
  });
  await screen(page, "Pantry");
  await page.getByRole("button", { name: "Type an item" }).click();
  await expect(page.getByRole("dialog").getByRole("textbox").first()).toBeVisible();
  await expect(page.locator("body")).not.toHaveAttribute("data-moved");
});

for (const width of [360, 390, 430]) {
  test(`nothing runs off the side at ${width} pixels`, async ({ page, app }) => {
    const long = `Slow Roasted ${"Unbelievably".repeat(6)} Good Dinner ${width}`;
    const { recipe } = await app.bot<{ recipe: { id: string } }>("POST", "recipes", { title: long, ingredients: [`2 cups ${"superlongberry".repeat(5)}`, "1 lb chicken"], steps: ["Cook."], source_url: `https://${"a".repeat(60)}.example.com/` });
    await app.bot("PATCH", "plan", { slots: { monDinner: recipe.id }, status: "ready" });
    await app.bot("POST", "pantry", { name: `${"Pickled".repeat(8)} ${width}`, quantity: 1234.5, unit: "container" });
    const submitted = await app.bot<{ import: { id: string } }>("POST", "pantry/photo-imports", { photo_ref: "IMG".repeat(40), notes: "word".repeat(50), items: [{ item: "Milk", quantity: 1, unit: "gallon" }] });
    const long_name = "Unbroken".repeat(12);
    const imported = await app.bot<{ recipe: { id: string } }>("POST", "recipes", { title: `Imported ${long_name} ${width}`, source_kind: "imported", ingredients: [long_name], steps: [long_name] });
    app.web(`/${width}`, `<title>${long_name}</title>`);
    const link = await app.bot<{ import: { id: string } }>("POST", "recipes/import", { url: `http://${"b".repeat(50)}.example/${width}` });
    const photo = await page.request.post(`${app.url}/api/pantry/photos`, { multipart: { photos: { name: "a.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0]) } } });
    const { photos } = (await photo.json()) as { photos: { id: string }[] };
    await app.bot("POST", "groceries/sent-to-cart", { store: "Costco".repeat(8) });
    await page.setViewportSize({ width, height: 800 });
    const addresses = ["/", "/?make=cannot", "/?view=link", "/?view=imports", `/?recipe=${imported.recipe.id}`, "/?view=plan", "/?view=pantry", "/?view=groceries", `/?recipe=${recipe.id}`, `/?recipe=${recipe.id}&for=kids&macros=shown&units=us`];
    const fits = async (where: string) => {
      const outside = await page.evaluate(() =>
        [...document.querySelectorAll("body *")]
          .filter((node) => !node.closest(".sr") && node.getBoundingClientRect().right > window.innerWidth + 0.5)
          .map((node) => `${node.tagName}.${node.getAttribute("class")}`),
      );
      expect(outside, where).toEqual([]);
    };
    for (const address of addresses) {
      await open(page, app, address);
      await fits(address);
    }
    const sheets = [[`/?recipe=${recipe.id}`, "Plan this meal"], ["/?view=plan", "Change Monday dinner"], ["/?view=link", "Type it in"], ["/?view=pantry", "Type an item"]] as const;
    for (const [address, button] of sheets) {
      await open(page, app, address);
      await page.getByRole("button", { name: button, exact: true }).click();
      await expect(page.locator("dialog[open] .sheet :is(li, input)").first()).toBeVisible();
      await fits(`${button} on ${address}`);
    }
    await open(page, app, "/?view=groceries");
    const { height = 0 } = (await page.getByRole("button", { name: "Copy plain list" }).boundingBox()) ?? {};
    expect(height, "the label of the copy button stays on 1 line").toBeLessThan(60);
    // Other tests on this server count the imports still waiting.
    const dismissed = await page.request.post(`${app.url}/api/pantry/photo-imports/${submitted.import.id}/dismiss`);
    expect(dismissed.ok()).toBe(true);
    expect((await page.request.post(`${app.url}/api/recipes/${imported.recipe.id}/discard`)).ok()).toBe(true);
    expect((await page.request.post(`${app.url}/api/link-imports/${link.import.id}/dismiss`)).ok()).toBe(true);
    expect((await page.request.delete(`${app.url}/api/pantry/photos/${photos[0]?.id}`)).ok()).toBe(true);
  });
}
