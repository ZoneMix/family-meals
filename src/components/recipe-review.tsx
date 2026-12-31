import { useState } from "react";
import { go } from "@/client/address";
import { useTask } from "@/client/api";
import { send } from "@/client/queue";
import { say } from "@/client/store";
import type { Recipe } from "@/lib/types";
import { Button } from "@/primitives/controls";
import { Dialog } from "@/primitives/Dialog";
import { Alert } from "./icons";
import { Problem, SheetHead, Tag } from "./pieces";
import { RecipeForm } from "./recipe-form";

/** An imported recipe stays out of the book, the plan and the groceries until someone answers this. */
export function RecipeReview({ recipe }: { recipe: Recipe }) {
  const [editing, setEditing] = useState(false);
  const { busy, problem, run } = useTask();
  const approve = async (body: Record<string, unknown>) => {
    const title = String(body.title ?? recipe.title);
    await send({ method: "POST", path: `/api/recipes/${recipe.id}/approve`, body, label: title });
    setEditing(false);
    say(`${title} is in the book.`);
  };
  const discard = async () => {
    await send({ method: "POST", path: `/api/recipes/${recipe.id}/discard`, label: recipe.title });
    say(`${recipe.title} is deleted.`);
    go({ view: "imports", recipe: null });
  };
  return (
    <section className="review" aria-label="Review this import">
      <Tag icon={<Alert />} tone="attention">Imported, not in the book yet</Tag>
      <p>Check the ingredients and steps against the original first.</p>
      <Problem text={problem} />
      <div className="actions">
        <Button look="primary" disabled={busy} onClick={() => run(() => approve({}))}>Add to book</Button>
        <Button disabled={busy} onClick={() => setEditing(true)}>Correct it</Button>
        <Button look="quiet" disabled={busy} onClick={() => run(discard)}>Delete import</Button>
      </div>
      <Dialog open={editing} onClose={() => setEditing(false)} label="Correct the recipe">
        <div className="sheet">
          <SheetHead title="Correct the recipe" onClose={() => setEditing(false)} />
          {editing && <RecipeForm start={recipe} action="Save and add to book" onSave={approve} />}
        </div>
      </Dialog>
    </section>
  );
}
