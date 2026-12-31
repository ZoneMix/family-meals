import { useState } from "react";
import { cook, placeMeal } from "@/client/actions";
import { retry, useApi, useTask } from "@/client/api";
import { formatNumber } from "@/client/format";
import { useHousehold } from "@/client/person";
import { slotLabel, type PlanReply, type Recipe, type SlotKey } from "@/lib/types";
import { AsyncView } from "@/primitives/AsyncView";
import { Button, Select } from "@/primitives/controls";
import { Dialog } from "@/primitives/Dialog";
import { Calendar, Pot, Ready } from "./icons";
import { Blocks, Failure, Problem, SheetHead, Tag, WeekSwitch } from "./pieces";

export const planPath = (week: string | null) => `/api/plan${week ? `?week_start=${week}` : ""}`;

type Props = { recipe: Recipe; week: string | null };
const inWords = new Intl.ListFormat("en-US");

function PickSlot({ recipe, week: first, onClose }: Props & { onClose: () => void }) {
  const [week, setWeek] = useState(first);
  const path = planPath(week);
  const { busy, problem, run } = useTask();
  const pick = (reply: PlanReply, slot: SlotKey) => run(async () => {
    await placeMeal(reply.week_start, slot, recipe);
    onClose();
  });
  return (
    <div className="sheet">
      <SheetHead title="Plan this meal" onClose={onClose} />
      <Problem text={problem} />
      <AsyncView
        result={useApi<PlanReply>(path)}
        skeleton={<Blocks count={8} />}
        empty={null}
        error={(error) => <Failure error={error} onRetry={() => retry(path)} />}
      >
        {(reply) => (
          <>
            <WeekSwitch week={reply.week_start} onChange={setWeek} heading="h3" />
            <ul className="places">
              {reply.plan.meals.map((meal) => (
                <li key={meal.slot}>
                  <Button look="quiet" disabled={busy} onClick={() => pick(reply, meal.slot)}>
                    <span>{slotLabel(meal.slot)}</span>
                    <span className="soft">{meal.recipe_id === null ? "Free" : `Now ${meal.title ?? "a recipe no longer in the book"}`}</span>
                  </Button>
                </li>
              ))}
            </ul>
          </>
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
        {picking && <PickSlot recipe={recipe} week={week} onClose={close} />}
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
