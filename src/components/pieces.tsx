import { useState, type ReactNode } from "react";
import { formatWeek, moveWeek } from "@/client/format";
import { go } from "@/client/address";
import type { Macros, RecipeFlags } from "@/lib/types";
import { formatNumber, hasMacros } from "@/client/format";
import { Button } from "@/primitives/controls";
import { Alert, Close, Left, Pot, Right } from "./icons";

/** A state in words with an icon. Colour only repeats what they say. */
export function Tag({ icon, children, tone = "calm" }: { icon: ReactNode; children: ReactNode; tone?: "calm" | "good" | "attention" }) {
  return (
    <span className={`tag ${tone}`}>
      {icon}
      <span>{children}</span>
    </span>
  );
}

export function Problem({ text }: { text: string | null }) {
  return text === null ? null : (
    <p className="problem" role="alert">
      <Alert size={18} />
      <span>{text}</span>
    </p>
  );
}

export function Failure({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div className="empty">
      <Problem text={error instanceof Error ? error.message : "This did not load."} />
      <Button onClick={onRetry}>Load again</Button>
    </div>
  );
}

export function Empty({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="empty" data-empty="">
      <span className="empty-icon">{icon}</span>
      {children}
    </div>
  );
}

const markLoaded = (image: HTMLImageElement) => void (image.dataset.loaded = "");

/** `faded` is for a recipe that cannot be made. Its label says so too. */
export function RecipePhoto({ id, has, large, faded }: { id: string | null; has: boolean; large?: boolean; faded?: boolean }) {
  const [broken, setBroken] = useState<string | null>(null);
  const shows = id !== null && has && broken !== id;
  return (
    <span className={["photo", large && "large", faded && "faded"].filter(Boolean).join(" ")}>
      {shows ? (
        // The photo sits next to the recipe's name, so reading it out would only repeat that.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          data-fades=""
          ref={(image) => void (image?.complete && markLoaded(image))}
          src={`/api/recipes/${id}/photo`}
          alt=""
          loading={large ? "eager" : "lazy"}
          decoding="async"
          onLoad={(event) => markLoaded(event.currentTarget)}
          onError={() => setBroken(id)}
        />
      ) : (
        <Pot size={large ? 40 : 28} />
      )}
    </span>
  );
}

export function MacroLine({ macros }: { macros: Macros }) {
  if (!hasMacros(macros)) return <Tag icon={<Alert size={16} />}>Macros need info</Tag>;
  return (
    <span className="facts">
      <span>{formatNumber(macros.protein)} g protein</span>
      <span>{formatNumber(macros.kcal)} kcal</span>
    </span>
  );
}

export function Flags({ recipe: { macros, macros_unverified, needs_review } }: { recipe: RecipeFlags & { macros: Macros } }) {
  // Without macros the recipe already says they need info, and there is nothing to verify.
  const isDoubtful = macros_unverified && hasMacros(macros);
  if (!isDoubtful && !needs_review) return null;
  return (
    <span className="facts">
      {isDoubtful && <Tag icon={<Alert size={18} />}>Macros unverified</Tag>}
      {needs_review && <Tag icon={<Alert size={18} />} tone="attention">Needs review</Tag>}
    </span>
  );
}

type WeekSwitchProps = { week: string; onChange?: (week: string) => void; heading?: "h1" | "h3" };

export function WeekSwitch({ week, onChange = (next) => go({ week: next }), heading: Heading = "h1" }: WeekSwitchProps) {
  return (
    <div className="week">
      <Button look="icon" label="Previous week" onClick={() => onChange(moveWeek(week, -1))}>
        <Left />
      </Button>
      <Heading>{formatWeek(week)}</Heading>
      <Button look="icon" label="Next week" onClick={() => onChange(moveWeek(week, 1))}>
        <Right />
      </Button>
    </div>
  );
}

export function SheetHead({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="sheet-head">
      <h2>{title}</h2>
      <Button look="icon" label={`Close ${title.toLowerCase()}`} onClick={onClose}>
        <Close />
      </Button>
    </div>
  );
}

export function Blocks({ count, tall }: { count: number; tall?: boolean }) {
  return (
    <div className="blocks">
      <span className="sr">Loading</span>
      {Array.from({ length: count }, (_, index) => <div key={index} className={tall ? "block tall" : "block"} />)}
    </div>
  );
}
