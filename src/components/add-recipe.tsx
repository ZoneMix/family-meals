import { useState } from "react";
import { swap } from "@/client/address";
import { send } from "@/client/queue";
import { say } from "@/client/store";
import type { Recipe } from "@/lib/types";
import { Dialog } from "@/primitives/Dialog";
import { SheetHead } from "./pieces";
import { RecipeForm } from "./recipe-form";

export function AddRecipe({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [saved, setSaved] = useState(0);
  const save = async (body: Record<string, unknown>) => {
    const outcome = await send<{ recipe: Recipe }>({ method: "POST", path: "/api/recipes", body, label: `Recipe ${String(body.title)}` });
    // A new key empties the form. Closing the sheet without saving keeps what was typed.
    setSaved(saved + 1);
    onClose();
    if (outcome.state === "waiting") say("The recipe is kept on this phone and goes into the book once you are back online.");
    else if (outcome.data.recipe) swap({ recipe: outcome.data.recipe.id });
    else say("The recipe is in the book.");
  };
  return (
    <Dialog open={open} onClose={onClose} label="Add recipe">
      <div className="sheet">
        <SheetHead title="Add recipe" onClose={onClose} />
        <RecipeForm key={saved} action="Save recipe" onSave={save} />
      </div>
    </Dialog>
  );
}
