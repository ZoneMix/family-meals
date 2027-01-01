import { useState } from "react";
import { cook, placeMeal } from "@/client/actions";
import { retry, useApi, useTask } from "@/client/api";
import { formatNumber, weekOn } from "@/client/format";
import { useHousehold } from "@/client/person";
import { slotLabel, type PlannedMeal, type PlanReply, type Recipe, type RecipeCard, type SlotKey } from "@/lib/types";
import { AsyncView } from "@/primitives/AsyncView";
import { Button, Select } from "@/primitives/controls";
import { Dialog } from "@/primitives/Dialog";
import { Calendar, Pot, Ready } from "./icons";
import { Blocks, Failure, Problem, SheetHead, Tag, WeekSwitch } from "./pieces";

export const planPath = (week: string | null) => `/api/plan${week ? `?week_start=${week}` : ""}`;

type Props = { recipe: Recipe; week: string | null };
const inWords = new Intl.ListFormat("en-US");

function InSlot({ meal: { recipe_id: id, title, cooked }, recipe }: { meal: PlannedMeal; recipe: Recipe }) {
  if (id === null) return <span className="soft">Free</span>;
  // Without a connection the app may not have the title of a recipe it has just planned.
  const name = title ?? (id === recipe.id ? recipe.title : "a recipe no longer in the book");
  return <span className="soft">{cooked ? "Cooked" : "Now"} {name}</span>;
}

function PickSlot({ recipe, week: first, home, onClose }: Props & { home: string | null; onClose: () => void }) {
  const [week, setWeek] = useState(first);
  const path = planPath(week);
  const plan = useApi<PlanReply>(path);
  const shown = weekOn(week, plan.status === "success" ? plan.data : null);
  useApi<{ recipes: RecipeCard[] }>("/api/recipes");
  const { busy, problem, run } = useTask();
  const pick = (reply: PlanReply, slot: SlotKey) => run(async () => {
    await placeMeal(reply.week_start, slot, recipe, reply.week_start !== home);
    onClose();
  });
  return (
    <div className="sheet">
      <SheetHead title="Plan this meal" onClose={onClose} />
      {shown && <WeekSwitch week={shown} onChange={setWeek} heading="h3" />}
      <Problem text={problem} />
      <AsyncView
        result={plan}
        skeleton={<Blocks count={8} />}
        empty={null}
        error={(error) => <Failure error={error} onRetry={() => retry(path)} />}
      >
        {(reply) => (
          <ul className="places">
            {reply.plan.meals.map((meal) => (
              <li key={meal.slot}>
                <Button look="quiet" disabled={busy} onClick={() => pick(reply, meal.slot)}>
                  <span>{slotLabel(meal.slot)}</span>
                  <InSlot meal={meal} recipe={recipe} />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </AsyncView>
    </div>
  );
}

export function PlanIt({ recipe, week }: Props) {
  const [picking, setPicking] = useState(false);
  const plan = useApi<PlanReply>(planPath(week));
  const planned = plan.status === "success" ? plan.data.plan.meals.filter(({ recipe_id }) => recipe_id === recipe.id) : [];
  const close = () => setPicking(false);
  return (
    <div className="plan-it">
      <Button look="primary" onClick={() => setPicking(true)}>
        <Calendar />
        Plan this meal
      </Button>
      {planned.length > 0 && <Tag icon={<Ready size={18} />} tone="good">Planned for {inWords.format(planned.map(({ slot }) => slotLabel(slot)))}</Tag>}
      <Dialog open={picking} onClose={close} label="Plan this meal">
        {picking && <PickSlot recipe={recipe} week={week} home={weekOn(week, plan.status === "success" ? plan.data : null)} onClose={close} />}
      </Dialog>
    </div>
  );
}

export function CookedIt({ recipe, week }: Props) {
  const { servings } = useHousehold();
  const plan = useApi<PlanReply>(planPath(week));
  const reply = plan.status === "success" ? plan.data : null;
  const { busy, problem, run } = useTask();
  const planned = (reply?.plan.meals ?? []).filter((meal) => meal.recipe_id === recipe.id && !meal.cooked).map(({ slot }) => slot);
  const [picked, setPicked] = useState<SlotKey | "none" | null>(null);
  const chosen = picked ?? planned[0] ?? "none";
  const slot = planned.find((key) => key === chosen) ?? null;
  const options = [
    ...planned.map((key) => ({ value: key as SlotKey | "none", label: `${slotLabel(key)}, ${formatNumber(servings)} ${servings === 1 ? "serving" : "servings"}` })),
    { value: "none" as const, label: `Whole recipe, ${formatNumber(recipe.servings)} servings` },
  ];
  return (
    <section className="part use">
      <h2>After cooking</h2>
      <Select label="What you cooked" value={slot ?? "none"} options={options} onChange={setPicked} />
      <Button disabled={busy} onClick={() => run(() => cook(recipe, slot && reply ? { slot, week: reply.week_start } : null))}>
        <Pot />
        Cooked this meal
      </Button>
      <Problem text={problem} />
    </section>
  );
}
