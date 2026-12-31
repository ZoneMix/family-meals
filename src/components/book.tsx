import { useMemo, useState } from "react";
import { follow, go, hrefFor } from "@/client/address";
import { retry, useApi } from "@/client/api";
import { capitalized, formatNumber, numberIn } from "@/client/format";
import { canMake, MAKE_STATES, type CanMake, type Shelf } from "@/lib/food/can-make";
import { MEAL_TYPES, type LinkImports, type RecipeCard } from "@/lib/types";
import { AsyncView, type AsyncResult } from "@/primitives/AsyncView";
import { Button, Input, Select, Toggle } from "@/primitives/controls";
import { LinkRow } from "@/primitives/LinkRow";
import { useUrlState } from "@/primitives/useUrlState";
import { useUrlText } from "@/primitives/useUrlText";
import { MAKE_LABELS, MakeTag, useShelf } from "./can-make";
import { Link, Plus, Right } from "./icons";
import { Blocks, Failure, Flags, MacroLine, RecipePhoto } from "./pieces";

const MEALS = [{ value: "all", label: "All meals" }, ...MEAL_TYPES.map((meal) => ({ value: meal, label: capitalized(meal) }))] as const;
const MEAL_VALUES = ["all", ...MEAL_TYPES] as const;
const MAKES = [{ value: "all", label: "Any" }, ...MAKE_STATES.map((state) => ({ value: state, label: MAKE_LABELS[state] }))] as const;
const MAKE_VALUES = ["all", ...MAKE_STATES] as const;
const PAGE = 24;

type Scored = { recipe: RecipeCard; make: CanMake | null };
type Filters = { words: string; meal: string; protein: number | null; kcal: number | null; make: string };

const matches = ({ recipe, make: now }: Scored, { words, meal, protein, kcal, make }: Filters) =>
  (meal === "all" || recipe.meal_type === meal) &&
  (protein === null || recipe.macros.protein >= protein) &&
  (kcal === null || (recipe.macros.kcal > 0 && recipe.macros.kcal <= kcal)) &&
  (make === "all" || now?.state === make) &&
  words.toLowerCase().split(/\s+/).every((word) => [recipe.title, ...recipe.ingredient_names].some((text) => text.toLowerCase().includes(word)));

/** With a pantry filter on, the recipes that need the least come first. */
function search(scored: Scored[], filters: Filters): Scored[] {
  const found = scored.filter((entry) => matches(entry, filters));
  return filters.make === "all" ? found : found.sort((a, b) => (a.make?.missing.length ?? 0) - (b.make?.missing.length ?? 0));
}

export function Card({ recipe, make }: Scored) {
  return (
    <LinkRow className="card" href={hrefFor({ recipe: recipe.id })} onOpen={(event) => follow(event, { recipe: recipe.id })} cue={<Right />}>
      <RecipePhoto id={recipe.id} has={recipe.has_photo} />
      <span className="card-text">
        <span className="card-title" data-user-content="">{recipe.title}</span>
        <MakeTag result={make} />
        <span className="facts soft">
          <span>{capitalized(recipe.meal_type)}</span>
          {recipe.prep_minutes > 0 && <span>{formatNumber(recipe.prep_minutes)} min</span>}
        </span>
        <MacroLine macros={recipe.macros} />
        <Flags recipe={recipe} />
      </span>
    </LinkRow>
  );
}

function Results({ found }: { found: Scored[] }) {
  const [shown, setShown] = useState(PAGE);
  if (found.length === 0) {
    return <p className="empty" data-empty="">No recipe fits these filters. Clear one to see more.</p>;
  }
  return (
    <>
      <ul className="cards">{found.slice(0, shown).map((entry) => <Card key={entry.recipe.id} {...entry} />)}</ul>
      {found.length > shown && (
        <Button onClick={() => setShown(shown + PAGE)}>Show more recipes ({found.length - shown} left)</Button>
      )}
    </>
  );
}

function ImportsLink() {
  const imports = useApi<LinkImports>("/api/link-imports");
  if (imports.status !== "success") return null;
  const { links, recipes } = imports.data;
  if (links.length + recipes.length === 0) return null;
  return (
    <a className="button plain" href={hrefFor({ view: "imports" })} onClick={(event) => follow(event, { view: "imports" })}>
      <Link />
      <span>Imported recipes: {recipes.length} to review, {links.length} waiting for a bot</span>
    </a>
  );
}

/** A pantry filter cannot be answered without the pantry, so until then it shows why instead of a wrong list. */
function booked(recipes: AsyncResult<{ recipes: RecipeCard[] }>, shelf: AsyncResult<Shelf>, make: string) {
  return make !== "all" && recipes.status === "success" && shelf.status !== "success" ? shelf : recipes;
}

export function BookScreen() {
  const recipes = useApi<{ recipes: RecipeCard[] }>("/api/recipes");
  const shelf = useShelf();
  const [words, setWords] = useUrlText("q");
  const [meal, setMeal] = useUrlState("meal", MEAL_VALUES);
  const [protein, setProtein] = useUrlText("min_protein");
  const [kcal, setKcal] = useUrlText("max_kcal");
  const [make, setMake] = useUrlState("make", MAKE_VALUES);
  const [limits, setLimits] = useUrlState("limits", ["off", "on"]);
  const isLimited = limits === "on" || protein !== "" || kcal !== "";
  const all = recipes.status === "success" ? recipes.data.recipes : null;
  const stock = shelf.status === "success" ? shelf.data : null;
  const scored = useMemo(() => (all ?? []).map((recipe) => ({ recipe, make: stock && canMake(recipe.ingredient_names, stock) })), [all, stock]);
  const filters: Filters = { words: words.trim(), meal, protein: numberIn(protein), kcal: numberIn(kcal), make };

  const limitMacros = (on: boolean) => {
    setLimits(on ? "on" : "off");
    if (on) return;
    setProtein("");
    setKcal("");
  };
  return (
    <section className="screen">
      <div className="heading">
        <h1>Recipe book</h1>
        <Button look="primary" onClick={() => go({ view: "link" })}>
          <Plus />
          Add recipe
        </Button>
      </div>
      <ImportsLink />
      <div className="filters book-filters" role="search">
        <Input label="Search recipes" kind="search" value={words} onChange={setWords} />
        <Toggle pressed={isLimited} onChange={limitMacros}>Limit macros</Toggle>
        <Select label="With this pantry" value={make} options={MAKES} onChange={setMake} />
        <Select label="Meal" value={meal} options={MEALS} onChange={setMeal} />
        {isLimited && (
          <>
            <Input label="Min protein (g)" kind="number" value={protein} onChange={setProtein} />
            <Input label="Max kcal" kind="number" value={kcal} onChange={setKcal} />
          </>
        )}
      </div>
      <AsyncView
        result={booked(recipes, shelf, make)}
        skeleton={<Blocks count={6} tall />}
        error={(error) => <Failure error={error} onRetry={() => ["/api/recipes", "/api/pantry"].forEach(retry)} />}
        isEmpty={() => all?.length === 0}
        empty={<p className="empty">No recipes yet. Add the first one, or import them from Mealie.</p>}
      >
        {() => <Results key={JSON.stringify(filters)} found={search(scored, filters)} />}
      </AsyncView>
    </section>
  );
}
