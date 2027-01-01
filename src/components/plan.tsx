import { useEffect, useRef, useState } from "react";
import { changePlan, cook, placeMeal } from "@/client/actions";
import { follow, hrefFor } from "@/client/address";
import { retry, useApi, useTask } from "@/client/api";
import { daysInto, formatNumber, weekOn } from "@/client/format";
import { COOK_DAYS, DAYS, slotLabel, type PlannedMeal, type PlanReply, type RecipeCard, type SlotKey } from "@/lib/types";
import { AsyncView } from "@/primitives/AsyncView";
import { Button, Select } from "@/primitives/controls";
import { Calendar, Draft, Plus, Pot, Ready } from "./icons";
import { Blocks, Failure, Problem, RecipePhoto, Tag, WeekSwitch } from "./pieces";
import { RecipePicker } from "./recipe-picker";
import { Targets } from "./targets";
import { planPath } from "./use-recipe";

type SlotProps = { meal: PlannedMeal; hasPhoto: boolean; week: string; onPick: (meal: PlannedMeal) => void };

const pickId = (slot: SlotKey) => `pick-${slot}`;

/** Choosing a meal replaces the button that opened the picker, so the keyboard goes to the one now in its place. */
function usePicking() {
  const [picking, setPicking] = useState<PlannedMeal | null>(null);
  const last = useRef<SlotKey | null>(null);
  useEffect(() => {
    if (picking) last.current = picking.slot;
    else if (last.current && document.activeElement === document.body) document.getElementById(pickId(last.current))?.focus();
  }, [picking]);
  return [picking, setPicking] as const;
}

function Slot({ meal, hasPhoto, week, onPick }: SlotProps) {
  const { busy, problem, run } = useTask();
  const { recipe_id: id, title } = meal;
  const place = slotLabel(meal.slot);
  if (id === null) {
    return (
      <Button id={pickId(meal.slot)} label={`Choose ${place}`} onClick={() => onPick(meal)}>
        <Plus size={18} />
        Choose {meal.meal.toLowerCase()}
      </Button>
    );
  }
  const name = title ?? "A recipe no longer in the book";
  return (
    <article className="slot">
      <a
        className="slot-meal"
        href={hrefFor({ view: "plan", recipe: id, week })}
        onClick={(event) => follow(event, { recipe: id, week })}
      >
        <RecipePhoto id={id} has={hasPhoto} />
        <div>
          <h3>{meal.meal}</h3>
          <span className="slot-title" data-user-content="">{name}</span>
        </div>
      </a>
      <div className="slot-actions">
        <Button id={pickId(meal.slot)} look="quiet" label={`Change ${place}`} onClick={() => onPick(meal)}>Change</Button>
        {meal.cooked ? (
          <Tag icon={<Ready size={18} />} tone="good">Cooked</Tag>
        ) : (
          <Button look="quiet" label={`Mark ${place} cooked`} disabled={busy} onClick={() => run(() => cook({ id, title: name }, { week, slot: meal.slot }))}>
            <Pot size={18} />
            Mark cooked
          </Button>
        )}
      </div>
      <Problem text={problem} />
    </article>
  );
}

function DayTotal({ meals }: { meals: PlannedMeal[] }) {
  const known = meals.flatMap(({ macros }) => (macros && macros.kcal > 0 ? [macros] : []));
  if (known.length === 0) return null;
  const sum = (field: "kcal" | "protein") => formatNumber(known.reduce((total, macros) => total + macros[field], 0));
  return <p className="facts soft"><span>{sum("protein")} g protein</span><span>{sum("kcal")} kcal</span></p>;
}

const DAY_OPTIONS = COOK_DAYS.map((day) => ({ value: day as string, label: day }));

function useChange(week: string) {
  const { busy, problem, run } = useTask();
  return { busy, problem, change: (body: Record<string, unknown>, label: string) => run(async () => void (await changePlan(week, body, label))) };
}

function Status({ reply: { plan, week_start: week } }: { reply: PlanReply }) {
  const { busy, problem, change } = useChange(week);
  const ready = plan.status === "ready";
  const planned = plan.meals.filter(({ recipe_id }) => recipe_id !== null).length;
  return (
    <>
      <div className={ready ? "status ready" : "status draft"}>
        <div>
          <Tag icon={ready ? <Ready /> : <Draft />} tone={ready ? "good" : "attention"}>{ready ? "Week is ready" : "Week is a draft"}</Tag>
          <p className="facts">{planned} of {plan.meals.length} meals planned</p>
        </div>
        <Button look={ready || planned === 0 ? "plain" : "primary"} disabled={busy} onClick={() => change({ status: ready ? "draft" : "ready" }, "The week's status")}>
          {ready ? "Move back to draft" : "Mark week ready"}
        </Button>
      </div>
      <Problem text={problem} />
    </>
  );
}

function CookDays({ reply: { plan, week_start: week } }: { reply: PlanReply }) {
  const { problem, change } = useChange(week);
  return (
    <section className="part">
      <h2>Cook days</h2>
      <div className="columns">
        <Select label="For Monday to Wednesday" value={plan.batch1_day} options={DAY_OPTIONS} onChange={(day) => change({ batch1_day: day }, "The first cook day")} />
        <Select label="For Thursday and Friday" value={plan.batch2_day} options={DAY_OPTIONS} onChange={(day) => change({ batch2_day: day }, "The second cook day")} />
      </div>
      <Problem text={problem} />
    </section>
  );
}

function Week({ reply }: { reply: PlanReply }) {
  const [picking, setPicking] = usePicking();
  const recipes = useApi<{ recipes: RecipeCard[] }>("/api/recipes");
  const cards = recipes.status === "success" ? recipes.data.recipes : [];
  const photos = new Set(cards.filter(({ has_photo }) => has_photo).map(({ id }) => id));
  const week = reply.week_start;
  const today = daysInto(week);
  return (
    <>
      <Status reply={reply} />
      <div className="days">
        {DAYS.map(({ key, label }, index) => {
          const meals = reply.plan.meals.filter(({ day }) => day === label);
          return (
            <section key={key} className="day" aria-label={label}>
              <div className="day-head">
                <div className="day-name">
                  <h2>{label}</h2>
                  {index === today && <Tag icon={<Calendar size={18} />} tone="good">Today</Tag>}
                </div>
                <DayTotal meals={meals} />
              </div>
              <div className="slots">
                {meals.map((meal) => <Slot key={meal.slot} meal={meal} hasPhoto={photos.has(meal.recipe_id ?? "")} week={week} onPick={setPicking} />)}
              </div>
            </section>
          );
        })}
      </div>
      <CookDays reply={reply} />
      <Targets targets={reply.targets} week={week} />
      <RecipePicker
        meal={picking}
        recipes={recipes}
        onClose={() => setPicking(null)}
        onPick={async (meal, recipe) => {
          await placeMeal(week, meal.slot, recipe);
          setPicking(null);
        }}
      />
    </>
  );
}

export function PlanScreen({ week }: { week: string | null }) {
  const path = planPath(week);
  const plan = useApi<PlanReply>(path);
  const shown = weekOn(week, plan.status === "success" ? plan.data : null);
  return (
    <section className="screen">
      {shown && <WeekSwitch week={shown} />}
      <AsyncView
        result={plan}
        skeleton={<Blocks count={5} tall />}
        empty={null}
        error={(error) => <Failure error={error} onRetry={() => retry(path)} />}
      >
        {(reply) => <Week key={reply.week_start} reply={reply} />}
      </AsyncView>
    </section>
  );
}
