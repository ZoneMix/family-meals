import { expect, open, screen, test } from "./app";

test("from picking a dinner to groceries, the shelf and a cooked meal", async ({ page, app }) => {
  const week = "2027-05-03";
  await app.bot("POST", "recipes", { title: "Bison Skillet", ingredients: ["1 lb ground bison", "2 cups farro", "1 tsp salt"], steps: ["Cook it."], servings: 2, macros: { kcal: 600, protein: 45, carbs: 50, fat: 20 } });
  await app.bot("POST", "pantry", { name: "Farro", quantity: 5, unit: "lb" });
  await open(page, app, `/?view=plan&week=${week}`);
  await page.getByText("Sam", { exact: true }).first().click();

  await page.getByRole("button", { name: "Choose Monday dinner" }).click();
  const picker = page.getByRole("dialog");
  await picker.getByLabel("Search recipes").fill("bison");
  await picker.getByRole("button", { name: /Bison Skillet/ }).click();
  await expect(picker).toBeHidden();
  await expect(page.getByRole("link", { name: "Bison Skillet" })).toBeVisible();
  await page.getByRole("button", { name: "Mark week ready" }).click();
  await expect(page.getByText("Week is ready")).toBeVisible();

  await screen(page, "Groceries");
  await expect(page.getByRole("heading", { name: "Week of May 3" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /farro/ })).toHaveCount(0);
  await page.getByRole("checkbox", { name: /ground bison/ }).click();
  await expect(page.getByRole("button", { name: "Undo ground bison" })).toBeEnabled();
  await expect.poll(async () => (await app.shelf("ground bison"))?.updated_by).toBe("sam");
  await page.getByRole("button", { name: "Undo ground bison" }).click();
  await expect(page.getByRole("checkbox", { name: /ground bison/ })).toBeVisible();
  expect(await app.shelf("ground bison")).toBeUndefined();
  await page.getByRole("checkbox", { name: /ground bison/ }).click();
  await expect(page.getByRole("button", { name: "Undo ground bison" })).toBeEnabled();

  await screen(page, "Plan");
  await page.getByRole("button", { name: "Mark Monday dinner cooked" }).click();
  await expect(page.getByText(/^Marked cooked\. Took from the pantry/)).toBeVisible();
  await expect(page.getByText("Cooked", { exact: true })).toBeVisible();
  expect((await app.shelf("ground bison"))?.quantity).toBe(0);
  expect((await app.shelf("Farro"))?.quantity).toBeLessThan(5);
});

test("the book finds what the pantry can make, and a recipe reads in grams, US units and for kids", async ({ page, app }) => {
  await app.bot("POST", "recipes", { title: "Quinoa Pilaf", ingredients: ["1 cup quinoa", "2 tbsp soy sauce", "1 cup water"], steps: ["Simmer."], macros: { kcal: 300, protein: 12, carbs: 40, fat: 5 }, kid_info: { notes: ["Mash it well."] } });
  await app.bot("POST", "recipes", { title: "Quail Roast", ingredients: ["2 lb quail", "1 cup plums"], steps: ["Roast."], macros: { kcal: 700, protein: 60, carbs: 5, fat: 40 } });
  await app.bot("POST", "pantry", { name: "Quinoa", quantity: 1, unit: "lb" });
  await open(page, app);
  await page.getByLabel("Search recipes").fill("qu");
  await page.getByRole("button", { name: "Limit macros" }).click();
  await page.getByLabel("Max kcal").fill("500");
  await expect(page.getByRole("link", { name: /Quail Roast/ })).toHaveCount(0);
  await page.getByLabel("Max kcal").fill("");
  await page.getByLabel("With this pantry").selectOption({ label: "Missing 1 to 2 items" });
  await expect(page.locator(".card").first()).toContainText("Quinoa Pilaf");
  await expect(page.locator(".card").first()).toContainText("Missing 1 item: soy sauce");

  await page.getByRole("link", { name: /Quinoa Pilaf/ }).click();
  await expect(page.getByRole("heading", { name: "Quinoa Pilaf" })).toBeVisible();
  await page.getByText("US units").click();
  await expect(page.getByText("1 cup quinoa")).toBeVisible();
  await page.getByRole("button", { name: "Kid version" }).click();
  await expect(page.getByText("Mash it well.")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "soy sauce" })).toContainText("Skip for kids");
  await page.reload();
  await expect(page.getByText("Mash it well.")).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByLabel("Search recipes")).toHaveValue("qu");
});

test("a recipe with doubtful macros and a junk title says so in the book and on its page", async ({ page, app }) => {
  await app.bot("POST", "recipes", { title: "15 Zesty Sushi Bowl Recipes to Make Tonight", meal_type: "lunch", ingredients: ["1 cup rice"], steps: ["Mix."], macros: { kcal: 40, protein: 1, carbs: 8, fat: 0.5 } });
  await app.bot("POST", "recipes", { title: "Zesty Salmon", ingredients: ["1 lb salmon"], steps: ["Bake."], macros: { kcal: 592, protein: 45, carbs: 50, fat: 23 } });
  await app.bot("POST", "recipes", { title: "Zesty Broth", ingredients: ["1 cup broth"], steps: ["Warm it."] });
  await open(page, app);
  await page.getByLabel("Search recipes").fill("zesty");
  const junk = page.getByRole("link", { name: /Sushi Bowl/ });
  await expect(junk).toContainText("Macros unverified");
  await expect(junk).toContainText("Needs review");
  await expect(page.getByRole("link", { name: /Zesty Salmon/ })).not.toContainText(/unverified|review/);
  await expect(page.getByRole("link", { name: /Zesty Broth/ })).not.toContainText("unverified");
  await junk.click();
  await expect(page.getByRole("heading", { name: /Sushi Bowl/ })).toBeVisible();
  await expect(page.getByText("Macros unverified")).toBeVisible();
  await expect(page.getByText("Needs review")).toBeVisible();
});

test("a photo import is corrected, partly accepted and gone from the badge", async ({ page, app }) => {
  await app.bot("POST", "pantry", { name: "Oat milk", quantity: 1, unit: "carton" });
  await app.bot("POST", "pantry/photo-imports", { photo_ref: "IMG_7", items: [{ item: "Oat milk", quantity: 9, unit: "carton" }, { item: "Kimchi", quantity: 1, unit: "jar" }, { item: "Blurry thing", quantity: 1, unit: "count" }] });
  await open(page, app, "/?view=pantry");
  const review = page.getByRole("region", { name: /Photo import from Sam bot/ });
  await expect(page.getByRole("link", { name: "Pantry 1 photo imports to review" })).toBeVisible();
  await expect(review.getByText("Update: 1 carton to 9 cartons")).toBeVisible();
  await expect(review.getByText("New: 1 jar")).toBeVisible();
  await review.getByLabel("Amount of Oat milk").fill("2");
  await expect(review.getByText("Update: 1 carton to 2 cartons")).toBeVisible();
  await review.getByRole("checkbox", { name: "Accept Blurry thing" }).click();
  await review.getByRole("button", { name: "Accept selected" }).click();
  await expect(review).toBeHidden();
  await expect(page.getByRole("link", { name: "Pantry", exact: true })).toBeVisible();
  await expect.poll(async () => (await app.shelf("Oat milk"))?.quantity).toBe(2);
  expect((await app.shelf("Kimchi"))?.quantity).toBe(1);
  expect(await app.shelf("Blurry thing")).toBeUndefined();
});

test("a recipe is added by hand, and a refused one says why without losing what was typed", async ({ page, app }) => {
  await open(page, app, "/?week=2027-08-30");
  await page.getByLabel("Search recipes").fill("stew");
  await page.getByRole("button", { name: "Add recipe" }).click();
  await page.getByRole("button", { name: "Type it in" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Title").fill("Grandma's Stew");
  await form.getByLabel("Servings").fill("999");
  await form.getByLabel("Ingredients, one per line").fill("1 lb beef chuck\n3 carrots");
  await form.getByLabel("Steps, one per line").fill("Brown the beef.\nSimmer 2 hours.");
  await form.getByRole("button", { name: "Save recipe" }).click();
  await expect(form.getByRole("alert")).toContainText("servings");
  await form.getByLabel("Servings").fill("6");
  await form.getByRole("button", { name: "Save recipe" }).click();
  await expect(page.getByRole("heading", { name: "Grandma's Stew" })).toBeVisible();
  await expect(page.getByText("Simmer 2 hours.")).toBeVisible();
  await page.getByRole("button", { name: "Plan this meal" }).click();
  await expect(form.getByRole("heading", { name: "Week of August 30" })).toBeVisible();
  await form.getByRole("button", { name: "Next week" }).click();
  await form.getByRole("button", { name: "Previous week" }).click();
  await form.getByRole("button", { name: /Friday dinner/ }).click();
  await expect(page.getByText("Grandma's Stew is planned for Friday dinner.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByLabel("Search recipes")).toHaveValue("stew");
});

test("targets ask for info until someone sets them", async ({ page, app }) => {
  await open(page, app, "/?view=plan&week=2027-06-07");
  const kid = page.getByRole("listitem").filter({ hasText: "Robin" });
  await expect(kid).toContainText("Needs info");
  await kid.getByRole("button", { name: "Edit targets for Robin" }).click();
  await page.getByRole("dialog").getByLabel("Calories").fill("1200");
  await page.getByRole("button", { name: "Save targets" }).click();
  await expect(kid).toContainText("1200 kcal");
  await expect(kid).not.toContainText("Needs info");
});
