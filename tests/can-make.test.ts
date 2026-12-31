import { expect, test } from "vitest";
import { canMake, shelfFrom } from "@/lib/food/can-make";

const stock = (name: string, quantity = 1, is_staple = false) => ({ name, quantity, is_staple });
const judge = (names: string[], ...pantry: ReturnType<typeof stock>[]) => canMake(names, shelfFrom(pantry));

test("a recipe is ready, lacks 1 or 2 items, or cannot be made", () => {
  const wanted = ["ground beef", "rice", "black beans", "salsa"];
  const shelf = wanted.map((name) => stock(name));
  expect(judge(wanted, ...shelf)).toEqual({ state: "can", missing: [] });
  expect(judge(wanted, ...shelf.slice(1))).toEqual({ state: "few", missing: ["ground beef"] });
  expect(judge(wanted, ...shelf.slice(2))).toEqual({ state: "few", missing: ["ground beef", "rice"] });
  expect(judge(wanted, ...shelf.slice(3))).toEqual({ state: "cannot", missing: ["ground beef", "rice", "black beans"] });
});

test.each([
  "salt", "Kosher salt", "fine sea salt", "table salt", "pepper", "black pepper", "freshly ground pepper", "Freshly Ground Black Pepper", "salt and pepper",
  "water", "warm water", "boiling water", "pinch of salt", "sea salt flakes", "Diamond Crystal kosher salt", "pink himalayan salt", "splash of water",
  "cool water", "reserved pasta water", "white pepper", "black peppercorns", "salt & pepper", "pinch of pepper",
])("%s never counts as missing", (name) => expect(judge([name, "rice"], stock("Rice"))).toEqual({ state: "can", missing: [] }));

test.each([
  "bell pepper", "red pepper flakes", "pepper flakes", "garlic salt", "celery salt", "coconut water", "peppers", "hot peppers", "red peppers", "red pepper",
  "sweet peppers", "diced peppers", "serrano pepper", "banana peppers", "lemon pepper", "chicken, salt and pepper",
])("%s is food of its own and does count", (name) => {
  expect(judge([name])).toEqual({ state: "few", missing: [name] });
});

test.each<[string, ReturnType<typeof stock>[], boolean]>([
  ["a staple that ran out", [stock("Olive oil", 0, true)], true],
  ["a staple in stock", [stock("Olive oil", 1, true)], true],
  ["not a staple but in stock", [stock("Olive oil", 1)], true],
  ["not a staple and ran out", [stock("Olive oil", 0)], false],
  ["not in the pantry at all", [], false],
  ["another oil that is a staple", [stock("Sesame oil", 0, true)], false],
])("olive oil that is %s", (_, pantry, there) => {
  expect(judge(["extra virgin olive oil"], ...pantry)?.missing).toEqual(there ? [] : ["extra virgin olive oil"]);
});

test.each(["red peppers", "serrano pepper", "sweet peppers", "hot peppers", "lemon pepper"])("black pepper in the pantry is not %s", (name) => {
  expect(judge([name], stock("Black pepper"), stock("Pepper"))?.missing).toEqual([name]);
});

test("a pepper is the same food under its usual names", () => {
  expect(judge(["red peppers"], stock("Bell pepper"))?.state).toBe("can");
  expect(judge(["jalapeño peppers"], stock("Jalapeños"))?.state).toBe("can");
  expect(judge(["bell pepper"], stock("Banana peppers"))?.state).toBe("few");
});

test("only oil is forgiven for being a staple that ran out", () => {
  expect(judge(["rice"], stock("Rice", 0, true))).toEqual({ state: "few", missing: ["rice"] });
});

test("the same food on 2 lines is missing once, and lines that name no food are left out", () => {
  expect(judge(["garlic", "garlic cloves", "For the sauce:"])).toEqual({ state: "few", missing: ["garlic cloves"] });
  expect(judge(["For the sauce:"])).toBeNull();
  expect(judge([])).toBeNull();
});
