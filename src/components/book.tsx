import { useMemo, useState, type ReactNode } from "react";
import { follow, go, hrefFor } from "@/client/address";
import { retry, useApi } from "@/client/api";
import { capitalized, formatNumber, numberIn } from "@/client/format";
import { MAKE_STATES, type MakeState, type Shelf } from "@/lib/food/can-make";
import { MEAL_TYPES, type LinkImports, type RecipeCard } from "@/lib/types";
import { AsyncView, type AsyncResult } from "@/primitives/AsyncView";
import { Button, Input, Select, Toggle } from "@/primitives/controls";
import { LinkRow } from "@/primitives/LinkRow";
import { useUrlState } from "@/primitives/useUrlState";
import { useUrlText } from "@/primitives/useUrlText";
import { byNeed, MAKE_LABELS, MakeFilter, makeOf, MakeTag, PantryNote, stockOf, UNCLEAR, useShelf, type Make } from "./can-make";
import { Book, Link, Plus, Right } from "./icons";
import { Blocks, Empty, Failure, Flags, MacroLine, RecipePhoto } from "./pieces";

const MEALS = [{ value: "all", label: "All meals" }, ...MEAL_TYPES.map((meal) => ({ value: meal, label: capitalized(meal) }))] as const;
const MEAL_VALUES = ["all", ...MEAL_TYPES] as const;
const MAKE_VALUES = ["all", ...MAKE_STATES] as const;
const PAGE = 24;

type Scored = { recipe: RecipeCard; make: Make };
type Filters = { words: string; meal: string; protein: number | null; kcal: number | null };

const matches = ({ recipe }: Scored, { words, meal, protein, kcal }: Filters) =>
  (meal === "all" || recipe.meal_type === meal) &&
  (protein === null || recipe.macros.protein >= protein) &&
  (kcal === null || (recipe.macros.kcal > 0 && recipe.macros.kcal <= kcal)) &&
  words.toLowerCase().split(/\s+/).every((word) => [recipe.title, ...recipe.ingredient_names].some((text) => text.toLowerCase().includes(word)));

export function Card({ recipe, make }: Scored) {
  return (
    <LinkRow className="card" href={hrefFor({ recipe: recipe.id })} onOpen={(event) => follow(event, { recipe: recipe.id })} cue={<Right />}>
      <RecipePhoto id={recipe.id} has={recipe.has_photo} faded={make?.state === "cannot"} />
      <span className="card-text">
        <span className="card-title" data-user-content="">{recipe.title}</span>
        <MakeTag make={make} />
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

const Cards = ({ of }: { of: Scored[] }) => <ul className="cards">{of.map((entry) => <Card key={entry.recipe.id} {...entry} />)}</ul>;

/** Every recipe under what it is: can be made, nearly, or not. */
function Groups({ of }: { of: Scored[] }): ReactNode {
  const groups: [string, MakeState | undefined][] = [...MAKE_STATES.map((state): [string, MakeState] => [MAKE_LABELS[state], state]), [UNCLEAR, undefined]];
  return groups.map(([label, state]) => {
    const group = of.filter(({ make }) => make?.state === state);
    return group.length > 0 && <section key={label} className="group-of"><h2>{label}</h2><Cards of={group} /></section>;
  });
}

function Results({ found, grouped }: { found: Scored[]; grouped: boolean }) {
  const [shown, setShown] = useState(PAGE);
  if (found.length === 0) {
    return <Empty icon={<Book size={32} />}><p>No recipe fits these filters. Clear one to see more.</p></Empty>;
  }
  const page = found.slice(0, shown);
  return (
    <>
      {grouped ? <Groups of={page} /> : <Cards of={page} />}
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

/** The pantry decides the order, so the list waits for it. A pantry filter cannot be answered without it. */
function booked(recipes: AsyncResult<{ recipes: RecipeCard[] }>, shelf: AsyncResult<Shelf>, make: string) {
  return shelf.status === "pending" || (make !== "all" && recipes.status === "success" && shelf.status === "error") ? shelf : recipes;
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
  const stock = stockOf(shelf);
  const scored = useMemo(() => (all ?? []).map((recipe) => ({ recipe, make: makeOf(recipe.ingredient_names, stock) })).sort(byNeed), [all, stock]);
  const filters: Filters = { words: words.trim(), meal, protein: numberIn(protein), kcal: numberIn(kcal) };
  const fitting = scored.filter((entry) => matches(entry, filters));
  const counted = (state: MakeState) => fitting.filter((entry) => entry.make?.state === state).length;
  const found = make === "all" || stock === null ? fitting : fitting.filter((entry) => entry.make?.state === make);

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
        <Input label="Search recipes" kind="search" hideLabel placeholder="Search recipes" value={words} onChange={setWords} />
        <Select label="Meal" hideLabel value={meal} options={MEALS} onChange={setMeal} />
        <Toggle pressed={isLimited} onChange={limitMacros}>Limit macros</Toggle>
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
        {() => (
          <>
            {stock && <MakeFilter value={make} counts={{ can: counted("can"), few: counted("few"), cannot: counted("cannot") }} onChange={setMake} />}
            <PantryNote shelf={shelf} />
            <Results key={JSON.stringify({ ...filters, make })} found={found} grouped={stock !== null && make === "all"} />
          </>
        )}
      </AsyncView>
    </section>
  );
}
