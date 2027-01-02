import { goBack } from "@/client/address";
import { retry, useApi } from "@/client/api";
import { capitalized, formatGrams, formatNumber, formatPounds, hasMacros } from "@/client/format";
import { lacks, type Shelf } from "@/lib/food/can-make";
import { isSalty } from "@/lib/food/names";
import type { Ingredient, Recipe } from "@/lib/types";
import { AsyncView, type AsyncResult } from "@/primitives/AsyncView";
import { Button, Segments, Toggle } from "@/primitives/controls";
import { useUrlState } from "@/primitives/useUrlState";
import { MakePanel, stockOf, useShelf } from "./can-make";
import { Alert, Left, Missing, Out } from "./icons";
import { Blocks, Failure, Flags, RecipePhoto, Tag } from "./pieces";
import { RecipeReview } from "./recipe-review";
import { CookedIt, PlanIt } from "./use-recipe";

const UNITS = [{ value: "grams", label: "Grams" }, { value: "us", label: "US units" }] as const;
/** A small child eats about a third of an adult serving. */
const KID_SHARE = 0.35;
const KID_NOTES = [
  "No added salt. Season the adult plates after serving.",
  "Cook vegetables until a fork goes in easily, and shred or flake the meat.",
  "Amounts are for 1 child, about a third of an adult serving.",
];

const isSkipped = ({ name }: Ingredient, { kid_info }: Recipe) => isSalty(name) || (kid_info?.skips?.some((skip) => skip.toLowerCase() === name.toLowerCase()) ?? false);

type LineProps = { line: Ingredient; recipe: Recipe; us: boolean; kid: boolean; stock: Shelf | null };

function Line({ line, recipe, us, kid, stock }: LineProps) {
  if (kid && isSkipped(line, recipe)) {
    return (
      <li className="line">
        <span data-user-content="">{line.name}</span>
        <Tag icon={<Alert size={18} />} tone="attention">Skip for kids</Tag>
      </li>
    );
  }
  const isText = us && !kid;
  const grams = kid ? Math.max(1, (line.grams / recipe.servings) * KID_SHARE) : line.grams;
  return (
    <li className="line">
      <span className="line-name">
        <span data-user-content="">{isText ? line.unit_text || line.name : line.name}</span>
        {stock && lacks(line.name, stock) && <Tag icon={<Missing size={16} />} tone="attention">Need</Tag>}
      </span>
      {!isText && <span className="amount">{(line.estimated || kid) && "about "}{us ? formatPounds(grams) : formatGrams(grams)}</span>}
    </li>
  );
}

function MacroTable({ recipe: { macros } }: { recipe: Recipe }) {
  if (!hasMacros(macros)) return <Tag icon={<Alert size={18} />}>Macros need info</Tag>;
  const cells = [["Calories", formatNumber(macros.kcal)], ["Protein", `${formatNumber(macros.protein)} g`], ["Carbs", `${formatNumber(macros.carbs)} g`], ["Fat", `${formatNumber(macros.fat)} g`]];
  return (
    <section className="part">
      <h2>{macros.estimated ? "Estimated macros per serving" : "Macros per serving"}</h2>
      <dl className="macros">
        {cells.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
      </dl>
    </section>
  );
}

function Details({ recipe, week, shelf }: { recipe: Recipe; week: string | null; shelf: AsyncResult<Shelf> }) {
  const [units, setUnits] = useUrlState("units", ["grams", "us"]);
  const [macros, setMacros] = useUrlState("macros", ["hidden", "shown"]);
  const [kid, setKid] = useUrlState("for", ["adults", "kids"]);
  const isKid = kid === "kids";
  return (
    <article className="recipe">
      {recipe.awaiting_review && <RecipeReview recipe={recipe} />}
      <div className="recipe-top">
        <RecipePhoto id={recipe.id} has={recipe.photo_filename !== null} large />
        <div className="recipe-about">
          <h1 data-user-content="">{recipe.title}</h1>
          <p className="facts soft">
            <span>{capitalized(recipe.meal_type)}</span>
            <span>{formatNumber(recipe.servings)} servings</span>
            {recipe.prep_minutes > 0 && <span>{formatNumber(recipe.prep_minutes)} min</span>}
          </p>
          <Flags recipe={recipe} />
          <MakePanel names={recipe.ingredients.filter((line) => !isKid || !isSkipped(line, recipe)).map(({ name }) => name)} shelf={shelf} />
          {!recipe.awaiting_review && <PlanIt recipe={recipe} week={week} />}
          {recipe.source_url !== "" && (
            <a className="source" href={recipe.source_url} target="_blank" rel="noreferrer">
              <Out size={18} />
              <span data-user-content="">{recipe.source_host || "Original recipe"}</span>
            </a>
          )}
        </div>
      </div>
      <div className="switches reading" data-filter="">
        <Segments label="Units" value={units} options={UNITS} onChange={setUnits} />
        <Toggle pressed={macros === "shown"} onChange={(on) => setMacros(on ? "shown" : "hidden")}>Show macros</Toggle>
        <Toggle pressed={isKid} onChange={(on) => setKid(on ? "kids" : "adults")}>Kid version</Toggle>
      </div>
      {macros === "shown" && <MacroTable recipe={recipe} />}
      {isKid && (
        <section className="part">
          <h2>For kids</h2>
          <ul className="notes">
            {(recipe.kid_info?.notes?.length ? recipe.kid_info.notes : KID_NOTES).map((note) => <li key={note}>{note}</li>)}
          </ul>
        </section>
      )}
      <div className="recipe-body">
        <section className="part">
          <h2>{isKid ? "Ingredients for 1 child" : "Ingredients"}</h2>
          <ul className="lines">
            {recipe.ingredients.map((line, index) => <Line key={index} line={line} recipe={recipe} us={units === "us"} kid={isKid} stock={stockOf(shelf)} />)}
          </ul>
        </section>
        <section className="part">
          <h2>Steps</h2>
          <ol className="steps" data-user-content="">
            {recipe.steps.map((step, index) => <li key={index}>{step}</li>)}
          </ol>
        </section>
      </div>
      {!recipe.awaiting_review && <CookedIt recipe={recipe} week={week} />}
    </article>
  );
}

export function RecipeScreen({ id, week }: { id: string; week: string | null }) {
  const path = `/api/recipes/${encodeURIComponent(id)}`;
  const recipe = useApi<{ recipe: Recipe }>(path);
  const shelf = useShelf();
  return (
    <section className="screen recipe-screen">
      <Button look="quiet" onClick={goBack}>
        <Left />
        Back
      </Button>
      <AsyncView
        result={recipe}
        skeleton={<Blocks count={3} tall />}
        empty={null}
        error={(error) => <Failure error={error} onRetry={() => retry(path)} />}
      >
        {({ recipe }) => <Details recipe={recipe} week={week} shelf={shelf} />}
      </AsyncView>
    </section>
  );
}
