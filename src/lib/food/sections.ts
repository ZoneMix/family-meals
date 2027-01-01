export const SECTIONS = [
  "Produce", "Meat & Seafood", "Dairy & Eggs", "Bakery", "Pantry", "Frozen", "Spices & Sauces",
] as const;
export type Section = (typeof SECTIONS)[number];

/** The first match wins, so the narrower foods come before the words they contain. */
const RULES: [RegExp, Section][] = [
  [/\bfrozen (?!.*(meat|chicken|beef|shrimp))/, "Frozen"],
  [/\bice cream|\bpotsticker/, "Frozen"],
  [/\b(peanut|almond|cashew|nut) butter|\bcoconut (milk|oil|sugar)|\bbroth|\bstock\b|\bbouillon|\bcream of\b/, "Pantry"],
  [/\bgarlic (powder|salt)|\bgranulated garlic|\bonion powder|\bmustard|\bvinegar|\bsauce(?! ?dish)|\bsriracha|\bsalsa|\bketchup|\bmayo/, "Spices & Sauces"],
  [/\bapplesauce|\bapple sauce|\bpumpkin (puree|purée)|\bbaking (soda|powder)|\boil\b|\bcocoa|\bespresso|\bcooking spray/, "Pantry"],
  [/\btortillas?\b(?! (chip|strip))/, "Bakery"],
  [/\bseasoning|\bspice|\brub\b|\bpowder(?!ed)|\bpaprika|\bcumin|\bcinnamon|\bturmeric|\boregano|\bnutmeg|\bcurry|\bmasala|\bsalt\b|\bblack pepper|\bpepper flake|\bcayenne|\bbay lea|\bextract|\bvanilla|\bhoney|\bsyrup|\bherbs?\b|\bdried (thyme|rosemary|basil|parsley|dill|sage)|\bground (ginger|clove|pepper)|^(freshly )?(cracked )?pepper$|(?<!garlic )\bcloves$/, "Spices & Sauces"],
  [/\bbaking (soda|powder)|\bcornstarch|\bcorn starch|\bflour\b|\bsugar|\byeast|\bcocoa|\bchocolate|\btomato (paste|sauce)|\bcan(ned|s)?\b|\bcrushed tomato|\bsun.?dried/, "Pantry"],
  [/\btortilla|\bbread(?!crumb| ?flour| crumb)|\bbun\b|\bbuns\b|\brolls?\b|\bbagel|\bpita|\bnaan/, "Bakery"],
  [/\begg noodle|\bpasta|\bnoodle|\bmacaroni|\brice\b|\borzo|\blasagna|\bcracker|\boats?\b|\bbreadcrumb|\bpanko/, "Pantry"],
  [/\bchicken|\bbeef|\bpork|\bturkey|\bsausage|\bbacon|\bham\b|\blamb|\bbison|\bsteak|\broast\b|\bribs\b|\bmeatball|\bshrimp|\bsalmon|\bcod\b|\btuna|\bfish/, "Meat & Seafood"],
  [/\bmilk|\bcheese|\bcream|\bbutter|\byogurt|\beggs?\b|\bmozzarella|\bcheddar|\bparmesan|\bfeta|\bricotta|\bhalf.and.half|\bhalf n half/, "Dairy & Eggs"],
  [/\bonion|\bgarlic|\bpotato|\bcarrot|\bcelery|\bpepper|\btomato|\bspinach|\bkale|\bcabbage|\bcoleslaw(?! dressing)|\blettuce|\barugula|\bbroccoli|\bzucchini|\bsquash|\basparagus|\bmushroom|\bcucumber|\bcorn\b|\bavocado|\blemon|\blime|\bapple|\bbanana|\bberr|\w+berr|\bpineapple|\bcilantro|\bparsley|\bbasil|\brosemary|\bthyme|\bdill|\bchive|\bginger|\bscallion|\bshallot|\bjalape|\bpoblano|\bbok choy|\bsprout|\bpumpkin|\bpeas\b|\bgreen bean|\bfig/, "Produce"],
];

export function guessSection(name: string): Section {
  const lower = name.toLowerCase();
  return RULES.find(([pattern]) => pattern.test(lower))?.[1] ?? "Pantry";
}
