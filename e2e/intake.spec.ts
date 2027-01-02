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
  await expect(page.locator(".photo.large img")).toHaveCSS("opacity", "1");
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
  await expect(waiting.first().locator("img")).toHaveCSS("opacity", "1");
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

test.describe("with the pantry's answer held or changed", () => {
  // The service worker asks for the pantry itself, past `page.route`.
  test.use({ serviceWorkers: "block" });
  test("the book sorts recipes by what the pantry can make, and waits for the pantry first", async ({ page, app }) => {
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
    await page.goto(`${app.url}/?q=teff`);
    const card = (name: string) => page.getByRole("link", { name: new RegExp(name) });
    await expect(page.locator("main [data-state=loading]")).toBeVisible();
    await expect(page.getByText("The pantry is slow to load.")).toBeVisible();
    await expect(page.getByText("Can make", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Load the pantry again" }).click();
    await expect(page.getByRole("button", { name: "Load the pantry again" })).toBeDisabled();
    await expect(page.locator(".card")).toHaveCount(3);
    release();
    await expect(page.locator(".card-title")).toHaveText(["Teff Porridge", "Teff Salad", "Teff Feast"]);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Can make", "Missing 1 or 2 items", "Can't make"]);
    await expect(card("Teff Porridge")).toContainText("Can make");
    await expect(card("Teff Salad")).toContainText(/Missing 2 items.*Needs fennel and radishes/);
    await expect(card("Teff Feast")).toContainText(/Can't make.*Needs fennel, radishes, and venison/);
    await expect(page.locator(".photo.faded")).toHaveCount(1);
    const filter = page.getByRole("group", { name: "With this pantry" });
    for (const [label, title] of [["Can make", "Teff Porridge"], ["Missing 1-2", "Teff Salad"], ["Can't make", "Teff Feast"]] as const) {
      const tile = filter.getByRole("button", { name: label });
      await expect(tile).toContainText("1");
      await tile.click();
      await expect(page.locator(".card")).toHaveCount(1);
      await expect(card(title)).toBeVisible();
    }
    await filter.getByRole("button", { name: "Can't make" }).click();
    await expect(page.locator(".card")).toHaveCount(3);
    await card("Teff Feast").click();
    await expect(page.getByText("You still need fennel, radishes, and venison.")).toBeVisible();
    await expect(page.locator(".line").filter({ hasText: "Need" })).toHaveText([/fennel/, /radishes/, /venison/]);
  });

  test("the plan and the picker say what cannot be made, and the picker lists that last", async ({ page, app }) => {
    const add = (title: string, ingredients: string[]) => app.bot<{ recipe: { id: string } }>("POST", "recipes", { title, meal_type: "dinner", ingredients, steps: ["Cook."] });
    const { recipe } = await add("Amaranth Banquet", ["1 cup amaranth", "1 lb goat", "2 leeks", "1 lb eel"]);
    await add("Amaranth Porridge", ["1 cup amaranth"]);
    await add("Amaranth Riddle", ["For the sauce:"]);
    await app.bot("POST", "pantry", { name: "Amaranth", quantity: 1, unit: "bag" });
    await app.bot("PATCH", "plan", { week_start: "2027-11-08", slots: { monDinner: recipe.id } });
    await open(page, app, "/?view=plan&week=2027-11-08");
    await expect(page.locator(".slot")).toContainText(/Can't make.*Needs goat, leeks, and eel/);
    await page.getByRole("button", { name: "Change Monday dinner" }).click();
    await page.getByRole("dialog").getByLabel("Search recipes").fill("amaranth");
    await expect(page.locator(".picks li")).toContainText([/Porridge.*Can make/, /Banquet.*Can't make/, /Riddle.*Not enough detail to tell/]);
  });

  test("a pantry that does not load is said, and can be loaded again", async ({ page, app }) => {
    await app.bot("POST", "recipes", { title: "Freekeh Soup", ingredients: ["1 cup freekeh", "1 lb oxtail", "2 parsnips"], steps: ["Cook."] });
    await app.bot("POST", "pantry", { name: "Bulgur", quantity: 1, unit: "bag" });
    await page.route("**/api/pantry", (route) => route.fulfill({ status: 500, json: { message: "The pantry broke." } }));
    await open(page, app, "/?q=freekeh");
    await expect(page.getByText("Can't tell what you can make")).toBeVisible();
    await page.getByRole("link", { name: /Freekeh Soup/ }).click();
    await expect(page.getByText("The pantry broke.")).toBeVisible();
    await page.unroute("**/api/pantry");
    await page.getByRole("button", { name: "Load the pantry again" }).click();
    await expect(page.getByText("You still need freekeh, oxtail, and parsnips.")).toBeVisible();
  });

  test("an empty pantry is said once, and not on every recipe", async ({ page, app }) => {
    const { recipe } = await app.bot<{ recipe: { id: string } }>("POST", "recipes", { title: "Sorghum Bowl", ingredients: ["1 cup sorghum", "1 cup okra", "1 lb catfish"], steps: ["Cook."] });
    await page.route("**/api/pantry", (route) => route.fulfill({ json: { items: [] } }));
    await open(page, app, "/?q=sorghum");
    await expect(page.getByText("Can't make any yet")).toBeVisible();
    await expect(page.getByRole("link", { name: /Sorghum Bowl/ })).not.toContainText("Can't make");
    await page.getByRole("link", { name: /Sorghum Bowl/ }).click();
    await expect(page.getByText("Can't make", { exact: true })).toBeVisible();
    await expect(page.getByText("Your pantry is empty.")).toBeVisible();
    await app.bot("PATCH", "plan", { week_start: "2027-11-01", slots: { monDinner: recipe.id } });
    await page.goto(`${app.url}/?view=plan&week=2027-11-01`);
    await expect(page.getByText("Can't make any yet")).toBeVisible();
    await page.getByRole("button", { name: "Change Monday dinner" }).click();
    await expect(page.getByRole("dialog").getByText("Can't make any yet")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("link", { name: "Fill the pantry" }).click();
    await expect(page.getByRole("heading", { name: "Pantry", level: 1 })).toBeVisible();
  });
});
