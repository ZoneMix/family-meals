import { useState } from "react";
import { useTask } from "@/client/api";
import { slotLabel, type MealType, type PlannedMeal, type RecipeCard } from "@/lib/types";
import { AsyncView, type AsyncResult } from "@/primitives/AsyncView";
import { Button, Input, Segments } from "@/primitives/controls";
import { Dialog } from "@/primitives/Dialog";
import { byNeed, makeOf, MakeTag, PantryNote, stockOf, useShelf } from "./can-make";
import { Blocks, Failure, MacroLine, Problem, RecipePhoto, SheetHead } from "./pieces";

type Props = {
  meal: PlannedMeal | null;
  recipes: AsyncResult<{ recipes: RecipeCard[] }>;
  onClose: () => void;
  onPick: (meal: PlannedMeal, recipe: RecipeCard | null) => Promise<void>;
};
const SHOWN = 40;

function Picking({ meal, recipes, onClose, onPick }: Props & { meal: PlannedMeal }) {
  const [words, setWords] = useState("");
  const [shown, setShown] = useState(SHOWN);
  const [kind, setKind] = useState<"same" | "all">("same");
  const shelf = useShelf();
  const stock = stockOf(shelf);
  const { busy, problem, run } = useTask();
  const place = slotLabel(meal.slot);
  const wanted = words.trim().toLowerCase();
  const type = meal.meal.toLowerCase() as MealType;
  const kinds = [{ value: "same", label: `${meal.meal} recipes` }, { value: "all", label: "All recipes" }] as const;
  const pick = (recipe: RecipeCard | null) => run(() => onPick(meal, recipe));
  return (
    <div className="sheet">
      <SheetHead title={`Choose ${place}`} onClose={onClose} />
      <Input label="Search recipes" kind="search" value={words} onChange={setWords} />
      <div className="switches" data-filter="">
        <Segments label="Which recipes" value={kind} options={kinds} onChange={setKind} />
      </div>
      {meal.recipe_id && <Button disabled={busy} onClick={() => pick(null)}>Leave {place} empty</Button>}
      <Problem text={problem} />
      <AsyncView
        result={shelf.status === "pending" ? shelf : recipes}
        skeleton={<Blocks count={5} />}
        empty={<p className="empty">No recipes yet. Add one in the book first.</p>}
        isEmpty={(data) => data.recipes.length === 0}
        error={(error) => <Failure error={error} onRetry={onClose} />}
      >
        {(data) => {
          const found = data.recipes
            .filter(({ title, meal_type }) => title.toLowerCase().includes(wanted) && (kind === "all" || meal_type === type))
            .map((recipe) => ({ recipe, make: makeOf(recipe.ingredient_names, stock) }))
            .sort(byNeed);
          return (
            <>
              <PantryNote shelf={shelf} />
              {found.length === 0 && <p className="empty">{kind === "all" ? "No recipe has that in its name." : `No ${type} recipe fits. Look in all recipes.`}</p>}
              <ul className="picks">
                {found.slice(0, shown).map(({ recipe, make }) => (
                  <li key={recipe.id}>
                    <Button look="quiet" disabled={busy} onClick={() => pick(recipe)}>
                      <RecipePhoto id={recipe.id} has={recipe.has_photo} faded={make?.state === "cannot"} />
                      <span className="card-text">
                        <span className="card-title" data-user-content="">{recipe.title}</span>
                        <MakeTag make={make} />
                        <MacroLine macros={recipe.macros} />
                      </span>
                    </Button>
                  </li>
                ))}
              </ul>
              {found.length > shown && <Button onClick={() => setShown(shown + SHOWN)}>Show more recipes</Button>}
            </>
          );
        }}
      </AsyncView>
    </div>
  );
}

export function RecipePicker({ meal, ...rest }: Props) {
  return (
    <Dialog open={meal !== null} onClose={rest.onClose} label={meal ? `Choose ${slotLabel(meal.slot)}` : "Choose a meal"}>
      {meal && <Picking key={meal.slot} meal={meal} {...rest} />}
    </Dialog>
  );
}
