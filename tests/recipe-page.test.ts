import { expect, test } from "vitest";
import { imageOf, minutesIn, readRecipePage } from "@/lib/web/recipe-page";
import { withJsonLd } from "./fake-web";

const BASE = "https://food.example/tacos/";
const tacos = {
  "@context": "https://schema.org", "@type": "Recipe", name: "Tacos", recipeIngredient: ["1 lb ground beef", "8 tortillas"],
  recipeInstructions: ["Brown the beef.", "Fill the tortillas."],
};
const read = (...blocks: unknown[]) => readRecipePage(withJsonLd(...blocks), BASE);

test("a plain Recipe is read into the fields a new recipe takes", () => {
  const { recipe, title } = read({
    ...tacos, recipeYield: ["6", "6 servings"], totalTime: "PT1H30M", recipeCategory: ["Lunch"],
    nutrition: { calories: "1,020 kcal", proteinContent: "35 g", carbohydrateContent: "45g", fatContent: "22 grams" },
  });
  expect(title).toBe("Tacos");
  expect(recipe).toEqual({
    title: "Tacos", ingredients: ["1 lb ground beef", "8 tortillas"], steps: ["Brown the beef.", "Fill the tortillas."],
    servings: 6, prep_minutes: 90, meal_type: "lunch", macros: { kcal: 1020, protein: 35, carbs: 45, fat: 22, estimated: false },
  });
});

test.each<[string, unknown]>([
  ["an array", [{ "@type": "WebSite", name: "Food" }, tacos]],
  ["@graph", { "@context": "https://schema.org", "@graph": [{ "@type": "WebPage", name: "Page" }, { "@type": "Person", name: "Cook" }, tacos] }],
  ["a list of types", { ...tacos, "@type": ["NewsArticle", "Recipe"] }],
  ["a full type address", { ...tacos, "@type": "http://schema.org/Recipe" }],
  ["the main entity of a page", { "@type": "WebPage", mainEntity: tacos }],
])("a Recipe inside %s is found", (_, block) => expect(read(block).recipe?.title).toBe("Tacos"));

test("a broken block, and a recipe that is only mentioned, do not hide the page's own", () => {
  const mention = { "@type": "ItemList", itemListElement: [{ "@type": "ListItem", item: { "@type": "Recipe", name: "Other" } }] };
  expect(read("{ not json", mention, tacos).recipe?.title).toBe("Tacos");
});

test("raw line breaks inside a block are allowed", () => {
  expect(read('{"@type":"Recipe","name":"Soup","recipeIngredient":["1 onion"],"recipeInstructions":"Chop.\nSimmer."}').recipe?.steps).toEqual(["Chop. Simmer."]);
});

test("sections and steps become 1 list, with each section named at its first step", () => {
  const { recipe } = read({
    ...tacos,
    recipeInstructions: [
      { "@type": "HowToSection", name: "Filling:", itemListElement: [{ "@type": "HowToStep", text: "Brown the beef." }, { "@type": "HowToStep", name: "Drain it." }] },
      { "@type": "HowToSection", name: "Serve", itemListElement: { "@type": "HowToStep", itemListElement: [{ "@type": "HowToDirection", text: "Warm the tortillas." }, { "@type": "HowToTip", text: "Use a dry pan." }] } },
      { "@type": "HowToStep", name: "Rest", text: "Wait 5 minutes." },
    ],
  });
  expect(recipe?.steps).toEqual(["Filling: Brown the beef.", "Drain it.", "Serve: Warm the tortillas.", "Use a dry pan.", "Wait 5 minutes."]);
});

test("steps written as 1 piece of HTML are split, and encoded characters are read", () => {
  expect(read({ ...tacos, name: "So\u0001up \u202eoga\u2066\u061c pie" }).recipe?.title).toBe("So up oga pie");
  const { recipe } = read({ ...tacos, name: "Mac &amp; Cheese", recipeIngredient: ["&amp;frac12; cup <b>milk</b>", "2 cups&nbsp;cheddar", " "], recipeInstructions: "<ol><li>Boil at 350&#176;.</li><li>Mix.</li></ol>" });
  expect(recipe).toMatchObject({ title: "Mac & Cheese", ingredients: ["½ cup milk", "2 cups cheddar"], steps: ["Boil at 350°.", "Mix."] });
});

test.each<[unknown, number | null]>([
  ["PT1H30M", 90], ["PT45M", 45], ["PT2H", 120], ["P0DT0H25M", 25], ["P1DT2H", 1560], ["PT90S", 2], ["PT1.5H", 90], ["pt20m", 20], ["PT0M", null],
  ["P", null], ["90 minutes", null], ["", null], [90, null], [undefined, null],
])("the duration %j is %j minutes", (value, minutes) => expect(minutesIn(value)).toBe(minutes));

test("without a total, preparing and cooking are added up", () => {
  expect(read({ ...tacos, prepTime: "PT15M", cookTime: "PT1H" }).recipe?.prep_minutes).toBe(75);
  expect(read(tacos).recipe).not.toHaveProperty("prep_minutes");
});

test.each<[string, unknown, string | null]>([
  ["an address", "https://cdn.example/a.jpg", "https://cdn.example/a.jpg"],
  ["a list", ["https://cdn.example/a.jpg", "https://cdn.example/b.jpg"], "https://cdn.example/a.jpg"],
  ["an ImageObject", { "@type": "ImageObject", url: "https://cdn.example/a.jpg" }, "https://cdn.example/a.jpg"],
  ["a list of ImageObjects", [{ "@type": "ImageObject", contentUrl: "/a.jpg" }], "https://food.example/a.jpg"],
  ["a file address", "file:///etc/passwd", null],
  ["an inline image", "data:image/png;base64,AAAA", null],
  ["a reference", { "@id": "#photo" }, null],
  ["nothing", undefined, null],
])("the image is read from %s", (_, image, expected) => {
  expect(imageOf(image, BASE)).toBe(expected);
  expect(read({ ...tacos, image }).image).toBe(expected);
});

test.each<[string, unknown]>([
  ["no food", { ...tacos, recipeIngredient: [] }],
  ["no steps", { ...tacos, recipeInstructions: undefined }],
  ["no name", { ...tacos, name: "" }],
  ["another kind of thing", { "@type": "VideoObject", name: "Tacos" }],
])("a page with %s has no usable recipe, and gives its own title", (_, block) => {
  expect(read(block)).toEqual({ title: "A page", recipe: null, image: null });
});

test("text cut at its limit never ends in half a character", () => {
  const long = (max: number) => `${"a".repeat(max - 1)}🍕 and more`;
  const { recipe } = read({
    ...tacos, name: long(200), recipeIngredient: [long(300)], recipeInstructions: [long(4000), { "@type": "HowToSection", name: "Dough", text: long(3993) }, "Rest \ud83c."],
  });
  const all = [recipe?.title, ...(recipe?.ingredients ?? []), ...(recipe?.steps ?? [])].map(String);
  expect(all).toHaveLength(5);
  expect(all.filter((text) => !text.isWellFormed())).toEqual([]);
});

test("a type that is not text is passed over", () => {
  expect(read({ "@type": { toString: "x" }, mainEntity: tacos }).recipe?.title).toBe("Tacos");
});

test("a page of broken tags is read in good time", () => {
  const started = Date.now();
  expect(readRecipePage("<script ".repeat(250_000), BASE).recipe).toBeNull();
  expect(readRecipePage('<script type="application/ld+json">'.repeat(50_000), BASE).recipe).toBeNull();
  expect(Date.now() - started).toBeLessThan(2000);
});
