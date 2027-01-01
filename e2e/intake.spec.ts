import { expect, open, screen, test } from "./app";

const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const ld = (recipe: object) => `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": [{ "@type": "Recipe", ...recipe }] })}</script>`;

test("a recipe link is read, corrected and only then in the book", async ({ page, app }) => {
  app.web("/orzo.png", PIXEL, "image/png");
  app.web("/orzo", ld({ name: "Lemon Orzo", recipeIngredient: ["1 cup orzo", "2 lemons"], totalTime: "PT1H5M", nutrition: { calories: "410 kcal", proteinContent: "12 g" }, image: { "@type": "ImageObject", url: "/orzo.png" },
    recipeInstructions: [{ "@type": "HowToSection", name: "Pasta", itemListElement: [{ "@type": "HowToStep", text: "Boil the orzo." }] }] }));
  await open(page, app);
  await page.getByRole("button", { name: "Add recipe" }).click();
  await page.getByLabel("Link to a recipe, pin or reel").fill("http://127.0.0.1/orzo");
  await page.getByRole("button", { name: "Get the recipe" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("private network");
  await page.getByLabel("Link to a recipe, pin or reel").fill("http://food.example/orzo");
  await page.getByRole("button", { name: "Get the recipe" }).click();

  const review = page.getByRole("region", { name: "Review this import" });
  await expect(review.getByText("Imported, not in the book yet")).toBeVisible();
  await expect(page.getByText("Pasta: Boil the orzo.")).toBeVisible();
  await expect(page.getByText("65 min")).toBeVisible();
  await expect(page.locator(".photo.large img")).toBeVisible();
  await expect(page.getByRole("button", { name: "Plan this meal" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cooked this meal" })).toHaveCount(0);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("link", { name: "Imported recipes: 1 to review, 0 waiting for a bot" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Lemon Orzo/ })).toHaveCount(0);
  await page.getByRole("link", { name: /^Imported recipes/ }).click();
  await page.getByRole("link", { name: /Lemon Orzo/ }).click();

  await review.getByRole("button", { name: "Correct it" }).click();
  const form = page.getByRole("dialog");
  await expect(form.getByLabel("Ingredients, one per line")).toHaveValue("1 cup orzo\n2 lemons");
  await form.getByLabel("Title").fill("Lemon Orzo Bowl");
  await form.getByRole("button", { name: "Save and add to book" }).click();
  await expect(page.getByRole("heading", { name: "Lemon Orzo Bowl" })).toBeVisible();
  await expect(review).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Plan this meal" })).toBeVisible();
  const { recipes } = await app.bot<{ recipes: { macros: object }[] }>("GET", "recipes?q=orzo%20bowl");
  expect(recipes[0]?.macros).toEqual({ kcal: 410, protein: 12, carbs: 0, fat: 0, estimated: true });
  await screen(page, "Book");
  await page.getByLabel("Search recipes").fill("orzo bowl");
  await expect(page.getByRole("link", { name: /Lemon Orzo Bowl/ })).toBeVisible();
});

test("a link without a recipe waits for a bot, and what the bot sends waits for a person", async ({ page, app }) => {
  app.web("/reel", "<title>Birria in 60 seconds</title>");
  await open(page, app, "/?view=link");
  await page.getByLabel("Link to a recipe, pin or reel").fill("http://reel.example/reel");
  await page.getByRole("button", { name: "Get the recipe" }).click();
  const link = page.getByRole("listitem").filter({ hasText: "Birria in 60 seconds" });
  await expect(link).toContainText("Waiting for a bot");
  await expect(link).toContainText("The page has no recipe the app can read");

  const { imports } = await app.bot<{ imports: { id: string; page_title: string }[] }>("GET", "recipes/imports?status=pending");
  const id = imports.find(({ page_title }) => page_title === "Birria in 60 seconds")?.id;
  await app.bot("POST", `recipes/imports/${id}/complete`, { title: "Birria", ingredients: ["3 lb beef chuck"], steps: ["Braise."] });
  await page.reload();
  await expect(link).toHaveCount(0);
  await page.getByRole("link", { name: /Birria/ }).click();
  await page.getByRole("button", { name: "Delete import" }).click();
  await expect(page.getByText("Birria is deleted.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Imported recipes" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Birria/ })).toHaveCount(0);
});

test("photos of the shelf wait for a bot, and only an accepted list reaches the pantry", async ({ page, app }) => {
  await open(page, app, "/?view=pantry");
  await expect(page.getByLabel("Take a photo")).toHaveAttribute("capture", "environment");
  await page.getByLabel("Upload photos").setInputFiles([
    { name: "top.png", mimeType: "image/png", buffer: PIXEL }, { name: "low.png", mimeType: "image/png", buffer: PIXEL },
  ]);
  await expect(page.getByText("2 photos are saved for a bot to list.")).toBeVisible();
  const waiting = page.getByRole("region", { name: "Add food" }).getByRole("listitem");
  await expect(waiting).toHaveCount(2);
  await expect(waiting.first()).toContainText("Waiting for a bot");
  await waiting.first().getByRole("button", { name: /^Delete photo/ }).click();
  await expect(waiting).toHaveCount(1);
  await waiting.first().getByRole("button", { name: /^Delete photo/ }).click();
  await expect(waiting).toHaveCount(0);
  await page.getByLabel("Upload photos").setInputFiles({ name: "top.png", mimeType: "image/png", buffer: PIXEL });
  await expect(waiting).toHaveCount(1);

  await page.getByLabel("Take a photo").setInputFiles({ name: "notes.png", mimeType: "image/png", buffer: Buffer.from("not a photo") });
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Send JPEG, PNG, WebP or HEIC photos.");

  const { photos } = await app.bot<{ photos: { photo_ref: string }[] }>("GET", "pantry/photos?status=waiting");
  await app.bot("POST", "pantry/photo-imports", { photo_ref: photos[0]?.photo_ref, items: [{ item: "Hominy", quantity: 2, unit: "can" }] });
  await page.reload();
  await expect(waiting).toHaveCount(0);
  const review = page.getByRole("region", { name: /Photo import from/ }).filter({ has: page.getByLabel("Amount of Hominy") });
  await expect(review.getByRole("img", { name: "Pantry photo 1" })).toBeVisible();
  expect(await app.shelf("Hominy")).toBeUndefined();
  await review.getByRole("button", { name: "Accept selected" }).click();
  await expect(review).toHaveCount(0);
  await expect.poll(async () => (await app.shelf("Hominy"))?.quantity).toBe(2);
});

test.describe("while the pantry is held back", () => {
  // The service worker asks for the pantry itself, past `page.route`.
  test.use({ serviceWorkers: "block" });
  test("every recipe says if the pantry can make it, and no state shows until the pantry has loaded", async ({ page, app }) => {
    const add = (title: string, ingredients: string[]) => app.bot("POST", "recipes", { title, ingredients, steps: ["Cook."] });
    await add("Teff Porridge", ["1 cup teff", "1 pinch salt", "2 cups water", "1 tbsp olive oil"]);
    await add("Teff Salad", ["1 cup teff", "1 cup fennel", "2 radishes"]);
    await add("Teff Feast", ["1 cup teff", "1 cup fennel", "2 radishes", "1 lb venison"]);
    await app.bot("POST", "pantry", { name: "Teff", quantity: 1, unit: "bag" });
    await app.bot("POST", "pantry", { name: "Olive oil", quantity: 0, unit: "bottle", is_staple: true });

    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/api/pantry", async (route) => {
      await held;
      await route.continue();
    });
    await open(page, app, "/?q=teff");
    const card = (name: string) => page.getByRole("link", { name: new RegExp(name) });
    await expect(card("Teff Feast")).toBeVisible();
    await expect(page.locator(".card")).not.toContainText([/Can make|Missing|Can't make/]);
    release();
    await expect(card("Teff Porridge")).toContainText("Can make");
    await expect(card("Teff Salad")).toContainText("Missing 2 items: fennel, radishes");
    await expect(card("Teff Feast")).toContainText("Can't make, missing 3 items");
    for (const [label, title] of [["Can make", "Teff Porridge"], ["Missing 1 to 2 items", "Teff Salad"], ["Can't make", "Teff Feast"]] as const) {
      await page.getByLabel("With this pantry").selectOption({ label });
      await expect(page.locator(".card")).toHaveCount(1);
      await expect(card(title)).toBeVisible();
    }
    await card("Teff Feast").click();
    await expect(page.getByText("Can't make, missing 3 items")).toBeVisible();
  });
});
