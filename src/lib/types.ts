export const MEAL_TYPES = ["breakfast", "lunch", "dinner", "snack"] as const;
export type MealType = (typeof MEAL_TYPES)[number];
export const SOURCE_KINDS = ["mealie", "reel", "manual", "imported"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export type Macros = { kcal: number; protein: number; carbs: number; fat: number; estimated: boolean };
export type Ingredient = {
  name: string;
  unit_text: string;
  grams: number;
  estimated: boolean;
  section: string;
  quantity?: number;
  unit?: string;
};
export type KidInfo = { skips?: string[]; notes?: string[] };

export type RecipeFlags = { macros_unverified: boolean; needs_review: boolean };
export type Recipe = RecipeFlags & {
  id: string;
  title: string;
  source_host: string;
  source_url: string;
  source_kind: SourceKind;
  meal_type: MealType;
  servings: number;
  prep_minutes: number;
  high_protein: boolean;
  macros: Macros;
  ingredients: Ingredient[];
  steps: string[];
  kid_info: KidInfo | null;
  photo_filename: string | null;
  /** Read from a link, and not in the book until a person has looked at it. */
  awaiting_review: boolean;
  created_by: string;
  created_at: string;
  updated_at: string;
};
export type RecipeCard = Omit<
  Recipe,
  "ingredients" | "steps" | "kid_info" | "photo_filename" | "awaiting_review" | "source_url" | "created_by" | "created_at" | "updated_at"
> & { has_photo: boolean; ingredient_names: string[] };

/** Why a link needs a bot: the page holds no recipe data, did not answer, or is too large to read. */
export type LinkReason = "no_recipe" | "unreachable" | "too_big";
export type LinkImport = {
  id: string;
  url: string;
  source_host: string;
  page_title: string | null;
  status: "pending" | "done" | "dismissed";
  reason: LinkReason;
  recipe_id: string | null;
  submitted_by: string;
  created_at: string;
  finished_by: string | null;
  finished_at: string | null;
};
/** What the app shows: links a bot still has to finish, and imported recipes a person still has to review. */
export type LinkImports = { links: LinkImport[]; recipes: RecipeCard[] };

export type PantryItem = {
  id: string;
  name: string;
  normalized_name: string;
  quantity: number;
  unit: string;
  grams: number | null;
  category: string;
  is_staple: boolean;
  updated_by: string;
  updated_at: string;
};

/** Starts the reference of a photo stored here. Any other `photo_ref` is a bot's own note. */
export const PHOTO_REF = "pantry-photo:";
export const MAX_PHOTOS = 10;
export const MAX_PHOTO_BYTES = 15_000_000;
export const MAX_UPLOAD_BYTES = 50_000_000;
export type PantryPhoto = {
  id: string;
  /** What a bot sends back as `photo_ref` with the list of what the photo shows. */
  photo_ref: string;
  status: "waiting" | "itemized";
  content_type: string;
  bytes: number;
  import_id: string | null;
  uploaded_by: string;
  created_at: string;
};
export type ImportItem = { item: string; quantity: number; unit: string; photo_ref?: string };
export type ImportLine = ImportItem & {
  index: number;
  change: "new" | "update" | "same";
  current: { id: string; name: string; quantity: number; unit: string } | null;
};
export type PhotoImport = {
  id: string;
  status: "pending" | "applied" | "dismissed";
  submitted_by: string;
  photo_ref: string | null;
  notes: string | null;
  items: ImportItem[];
  created_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  diff: ImportLine[];
};

export const DAYS = [
  { key: "mon", label: "Monday", batch: 1 },
  { key: "tue", label: "Tuesday", batch: 1 },
  { key: "wed", label: "Wednesday", batch: 1 },
  { key: "thu", label: "Thursday", batch: 2 },
  { key: "fri", label: "Friday", batch: 2 },
] as const;
export const COOK_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
export type SlotKey = `${(typeof DAYS)[number]["key"]}${"Lunch" | "Dinner"}`;
export const SLOTS = DAYS.flatMap(({ key, label }) =>
  (["Lunch", "Dinner"] as const).map((meal) => ({ key: `${key}${meal}` as SlotKey, day: label, meal })),
);
export const slotLabel = (key: SlotKey) => {
  const slot = SLOTS.find((entry) => entry.key === key);
  return slot ? `${slot.day} ${slot.meal.toLowerCase()}` : key;
};
export type Slots = Record<SlotKey, string | null>;
export type CookedSlot = { at: string; actor: string; recipe_id: string };
export type SentToCart = { store: string; timestamp: string; actor: string; notes?: string };
export type PlannedMeal = {
  slot: SlotKey;
  day: string;
  meal: "Lunch" | "Dinner";
  recipe_id: string | null;
  title: string | null;
  high_protein: boolean;
  macros: Macros | null;
  cooked: CookedSlot | null;
};
export type Plan = {
  week_start: string;
  slots: Slots;
  cooked_slots: Partial<Record<SlotKey, CookedSlot>>;
  batch1_day: string;
  batch2_day: string;
  status: "draft" | "ready";
  ready_at: string | null;
  sent_to_cart: SentToCart | null;
  updated_by: string | null;
  updated_at: string | null;
  meals: PlannedMeal[];
};

export type Member = { key: string; name: string };
export type Household = {
  /** Everyone who uses the app. */
  people: Member[];
  /** They have daily targets, and never hold the phone. */
  kids: Member[];
  stores: string[];
  /** What the grocery list buys for each planned meal, and what a cooked one uses up. */
  servings: number;
};
export const TARGET_FIELDS = ["kcal", "protein_min", "protein_max", "carbs", "fat", "rule"] as const;
export type TargetField = (typeof TARGET_FIELDS)[number];
export type Target = Record<TargetField, string> & {
  person_key: string;
  display_name: string;
  needs_info: boolean;
  updated_by: string | null;
  updated_at: string | null;
};
export type PlanReply = { week_start: string; plan: Plan; targets: Target[]; recipe_titles: Record<string, string> };

export type GroceryItem = {
  key: string;
  name: string;
  section: string;
  /** What to buy, after the pantry is taken off. */
  grams: number;
  needed_grams: number;
  pantry_grams: number;
  estimated: boolean;
  recipes: string[];
  /** On the shelf in an amount that cannot be compared, such as "2 jar". */
  on_hand: string[];
};
export type GroceryList = {
  week_start: string;
  servings_per_meal: number;
  sections: { section: string; items: GroceryItem[] }[];
  item_count: number;
  /** Cooked ones included, so an empty list can tell a finished week from an unplanned one. */
  meals_planned: number;
  sent_to_cart: SentToCart | null;
};

export type AuditEntry = {
  id: number;
  actor: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
};
