import { expect, open, test } from "./app";

test("a recipe is planned from the top of its page, into a week that is not this one", async ({ page, app }) => {
  const { recipe } = await app.bot<{ recipe: { id: string } }>("POST", "recipes", { title: "Turnip Bake", ingredients: ["1 lb turnips"], steps: ["Bake."] });
  await app.bot("POST", "recipes", { title: "Okra Stew", ingredients: ["1 lb okra"], steps: ["Stew."] }).then(({ recipe: okra }) =>
    app.bot("PATCH", "plan", { week_start: "2027-08-09", slots: { monLunch: (okra as { id: string }).id } }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, app, `/?recipe=${recipe.id}&week=2027-08-02`);
  await expect(page.getByRole("button", { name: "Plan this meal" })).toBeInViewport();
  await page.getByRole("button", { name: "Plan this meal" }).click();
  const sheet = page.getByRole("dialog", { name: "Plan this meal" });
  await expect(sheet.getByText("Week of August 2")).toBeVisible();
  await sheet.getByRole("button", { name: "Next week" }).click();
  await expect(sheet.getByRole("button", { name: /Monday lunch/ })).toContainText("Now Okra Stew");
  await sheet.getByRole("button", { name: /Tuesday dinner/ }).click();
  await expect(sheet).toBeHidden();
  const { plan } = await app.bot<{ plan: { slots: Record<string, string | null> } }>("GET", "plan?week_start=2027-08-09");
  expect(plan.slots).toMatchObject({ tueDinner: recipe.id, tueLunch: null });
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page.getByRole("heading", { name: "Recipe book" })).toBeVisible();
});

test("a recipe says which meals of the week it is already planned for", async ({ page, app }) => {
  const { recipe } = await app.bot<{ recipe: { id: string } }>("POST", "recipes", { title: "Leek Pie", ingredients: ["2 leeks"], steps: ["Bake."] });
  await app.bot("PATCH", "plan", { week_start: "2027-08-16", slots: { wedLunch: recipe.id, friDinner: recipe.id } });
  await open(page, app, `/?recipe=${recipe.id}&week=2027-08-16`);
  await expect(page.getByText("Planned for Wednesday lunch and Friday dinner")).toBeVisible();
});

test("the plan marks today, and only in the week it is", async ({ page, app }) => {
  await page.clock.setFixedTime(new Date("2027-07-07T12:00:00"));
  await open(page, app, "/?view=plan&week=2027-07-05");
  await expect(page.getByRole("region", { name: "Wednesday" }).getByText("Today")).toBeVisible();
  await expect(page.getByText("Today")).toHaveCount(1);
  await page.getByRole("button", { name: "Next week" }).click();
  await expect(page.getByRole("heading", { name: "Week of July 12" })).toBeVisible();
  await expect(page.getByText("Today")).toHaveCount(0);
});

test("an empty week fits on 1 phone screen, and an empty grocery list leads to it", async ({ page, app }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, app, "/?view=groceries&week=2027-09-06");
  await page.getByRole("link", { name: "Plan this week" }).click();
  await expect(page.getByText("0 of 10 meals planned")).toBeVisible();
  const last = await page.getByRole("button", { name: "Choose Friday dinner" }).boundingBox();
  const bar = await page.getByRole("navigation", { name: "Screens" }).boundingBox();
  expect(last && last.y + last.height).toBeLessThanOrEqual(bar?.y ?? 0);
});

test("choosing a dinner starts with dinners, and all recipes are 1 tap away", async ({ page, app }) => {
  await app.bot("POST", "recipes", { title: "Chard Gratin", meal_type: "dinner", ingredients: ["1 lb chard"], steps: ["Bake."] });
  await app.bot("POST", "recipes", { title: "Chard Omelet", meal_type: "breakfast", ingredients: ["1 cup chard"], steps: ["Fry."] });
  await open(page, app, "/?view=plan&week=2027-09-20");
  await page.getByRole("button", { name: "Choose Monday dinner" }).click();
  const picker = page.getByRole("dialog");
  await picker.getByLabel("Search recipes").fill("chard");
  await expect(picker.getByRole("button", { name: /Chard Gratin/ })).toBeVisible();
  await expect(picker.getByRole("button", { name: /Chard Omelet/ })).toHaveCount(0);
  await picker.getByText("All recipes").click();
  await expect(picker.getByRole("button", { name: /Chard Omelet/ })).toBeVisible();
});

test("turning off the macro limits clears them, so no hidden filter is left on", async ({ page, app }) => {
  await app.bot("POST", "recipes", { title: "Celeriac Soup", ingredients: ["1 lb celeriac"], steps: ["Simmer."], macros: { kcal: 900, protein: 5, carbs: 80, fat: 60 } });
  await open(page, app, "/?q=celeriac&max_kcal=500");
  await expect(page.getByText("No recipe fits these filters.")).toBeVisible();
  await page.getByRole("button", { name: "Limit macros" }).click();
  await expect(page.getByLabel("Max kcal")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Celeriac Soup/ })).toBeVisible();
});

test("the grocery list counts what is left to buy and what is bought", async ({ page, app }) => {
  const week = "2027-09-13";
  const { recipe } = await app.bot<{ recipe: { id: string } }>("POST", "recipes", { title: "Rutabaga Mash", ingredients: ["2 lb rutabaga", "1 lb parsnips"], steps: ["Mash."], servings: 2 });
  await app.bot("PATCH", "plan", { week_start: week, slots: { monDinner: recipe.id } });
  await open(page, app, `/?view=groceries&week=${week}`);
  await expect(page.getByText("2 to buy")).toBeVisible();
  await page.getByRole("checkbox", { name: /^rutabaga/ }).click();
  await expect(page.getByText("1 to buy")).toBeVisible();
  await expect(page.getByText("1 bought")).toBeVisible();
});
