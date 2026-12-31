import { useState, type FormEvent } from "react";
import { useTask } from "@/client/api";
import { capitalized, hasMacros, numberIn } from "@/client/format";
import { MEAL_TYPES, type Macros, type MealType, type Recipe } from "@/lib/types";
import { Button, Input, Select } from "@/primitives/controls";
import { Problem } from "./pieces";

const BLANK = { title: "", source_url: "", servings: "4", prep_minutes: "30", ingredients: "", steps: "", kcal: "", protein: "", carbs: "", fat: "" };
type Form = typeof BLANK;
const MEALS = MEAL_TYPES.map((meal) => ({ value: meal, label: capitalized(meal) }));
const linesOf = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean);

function recipeFrom(form: Form, meal_type: MealType): Record<string, unknown> {
  const macros = [form.kcal, form.protein, form.carbs, form.fat].map(numberIn);
  const [kcal, protein, carbs, fat] = macros.map((value) => value ?? 0);
  return {
    title: form.title.trim(),
    meal_type,
    servings: numberIn(form.servings) ?? 4,
    prep_minutes: numberIn(form.prep_minutes) ?? 30,
    ingredients: linesOf(form.ingredients),
    steps: linesOf(form.steps),
    source_url: form.source_url.trim(),
    macros: { kcal, protein, carbs, fat, estimated: macros.includes(null) },
  };
}

function formFrom(recipe: Recipe): Form {
  const { macros } = recipe;
  const known = hasMacros(macros);
  const macro = (value: number) => (known ? String(value) : "");
  return {
    title: recipe.title, source_url: recipe.source_url, servings: String(recipe.servings), prep_minutes: String(recipe.prep_minutes),
    ingredients: recipe.ingredients.map(({ unit_text, name }) => unit_text || name).join("\n"), steps: recipe.steps.join("\n"),
    kcal: macro(macros.kcal), protein: macro(macros.protein), carbs: macro(macros.carbs), fat: macro(macros.fat),
  };
}

const MACROS = ["kcal", "protein", "carbs", "fat"] as const;

/** Only what the person changed, so an estimate they left alone is not sent back as exact. */
function correctionsTo(start: Recipe, form: Form, meal: MealType): Record<string, unknown> {
  const before = formFrom(start);
  const isChanged = (field: keyof Form) => form[field] !== before[field];
  const kept = MACROS.some((field) => !isChanged(field));
  const { meal_type, macros, ...rest } = recipeFrom(form, meal);
  return {
    ...Object.fromEntries(Object.entries(rest).filter(([field]) => isChanged(field as keyof Form))),
    ...(meal !== start.meal_type && { meal_type }),
    ...(MACROS.some(isChanged) && { macros: { ...(macros as Macros), estimated: (macros as Macros).estimated || (kept && start.macros.estimated) } }),
  };
}

type Props = { start?: Recipe; action: string; onSave: (body: Record<string, unknown>) => Promise<void> };

export function RecipeForm({ start, action, onSave }: Props) {
  const [form, setForm] = useState(() => (start ? formFrom(start) : BLANK));
  const [meal, setMeal] = useState<MealType>(start?.meal_type ?? "dinner");
  const { busy, problem, run } = useTask();
  const field = (name: keyof Form) => ({ value: form[name], onChange: (value: string) => setForm({ ...form, [name]: value }) });
  const save = (event: FormEvent) => {
    event.preventDefault();
    run(() => onSave(start ? correctionsTo(start, form, meal) : recipeFrom(form, meal)));
  };
  return (
    <form className="recipe-form" onSubmit={save}>
      <Input label="Title" required {...field("title")} />
      <Input label="Link to the recipe" kind="url" {...field("source_url")} />
      <div className="columns">
        <Select label="Meal" value={meal} options={MEALS} onChange={setMeal} />
        <Input label="Servings" kind="number" required {...field("servings")} />
        <Input label="Minutes" kind="number" required {...field("prep_minutes")} />
      </div>
      <Input label="Ingredients, one per line" kind="lines" required placeholder={"1 lb ground beef\n2 cups rice"} {...field("ingredients")} />
      <Input label="Steps, one per line" kind="lines" required {...field("steps")} />
      <fieldset className="group">
        <legend>Macros per serving</legend>
        <div className="columns">
          <Input label="Calories" kind="number" {...field("kcal")} />
          <Input label="Protein (g)" kind="number" {...field("protein")} />
          <Input label="Carbs (g)" kind="number" {...field("carbs")} />
          <Input label="Fat (g)" kind="number" {...field("fat")} />
        </div>
      </fieldset>
      <Problem text={problem} />
      <Button type="submit" look="primary" disabled={busy}>{action}</Button>
    </form>
  );
}
