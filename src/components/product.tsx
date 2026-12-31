import { useState, type ReactNode } from "react";
import { formatNumber } from "@/client/format";
import type { Additive } from "@/lib/additives";
import { MOST, type Concern, type Rating, type Score } from "@/lib/food/score";
import type { Product } from "@/lib/products";
import { Alert, Jar, Missing, Out, Ready, Tick, Warning } from "./icons";
import { Tag } from "./pieces";

type Look = { word: string; Icon: typeof Alert; tone: "calm" | "good" | "attention" };
const RATINGS: Record<Rating, Look> = {
  excellent: { word: "Excellent", Icon: Ready, tone: "good" },
  good: { word: "Good", Icon: Tick, tone: "good" },
  poor: { word: "Poor", Icon: Alert, tone: "attention" },
  bad: { word: "Bad", Icon: Warning, tone: "attention" },
};
const CONCERNS: Record<Concern, Look> = {
  high: { word: "High concern", Icon: Warning, tone: "attention" },
  moderate: { word: "Moderate concern", Icon: Alert, tone: "attention" },
  low: { word: "Low concern", Icon: Alert, tone: "calm" },
  none: { word: "No concern", Icon: Tick, tone: "good" },
  unrated: { word: "Not rated", Icon: Missing, tone: "calm" },
};

function Verdict({ look: { word, Icon, tone } }: { look: Look }) {
  return <Tag icon={<Icon size={18} />} tone={tone}>{word}</Tag>;
}

const PARTS = [["Nutrition", "nutrition"], ["Additives", "additives"], ["Organic", "organic"]] as const;

function ScoreParts({ score }: { score: Score }) {
  return (
    <section className="part">
      <p className="score">
        <span className="score-number">{score.total}</span>
        <span className="soft">out of 100</span>
        <Verdict look={RATINGS[score.rating]} />
      </p>
      <ul>
        {PARTS.map(([label, key]) => (
          <li key={key} className="line">
            <span>{label}</span>
            <span className="amount">{score[key]} of {MOST[key]}</span>
          </li>
        ))}
      </ul>
      {score.capped && <p className="soft">An additive of high concern holds the score at {score.total}.</p>}
    </section>
  );
}

function Additives({ additives }: { additives: Additive[] }) {
  return (
    <section className="part">
      <h3>Additives</h3>
      <ul className="rows">
        {additives.map(({ code, name, concern, reason }) => (
          <li key={code} className="row">
            <span className="row-text">
              <span className="row-name">{name}</span>
              <Verdict look={CONCERNS[concern]} />
              {reason && <span className="soft">{reason}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ProductPhoto({ url }: { url: string | null }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="photo">
      {url && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
      ) : (
        <Jar size={28} />
      )}
    </span>
  );
}

export function ProductTop({ product: { name, brand, size, photo_url } }: { product: Product }) {
  const about = [name.toLowerCase().includes(brand.toLowerCase()) ? "" : brand, size].filter(Boolean);
  return (
    <div className="product-top">
      <ProductPhoto url={photo_url} />
      <div className="card-text">
        <h3 className="product-name" data-user-content="">{name}</h3>
        <span className="facts soft" data-user-content="">{about.map((text) => <span key={text}>{text}</span>)}</span>
      </div>
    </div>
  );
}

/** The verdict first, then what can be done with it, then why. */
export function ProductView({ product, children }: { product: Product; children: ReactNode }) {
  const { score, missing, additives, facts, source_url } = product;
  return (
    <>
      <ProductTop product={product} />
      {score ? <ScoreParts score={score} /> : (
        <Tag icon={<Missing size={18} />}>No score. Open Food Facts has no {missing.join(" or ")} for it.</Tag>
      )}
      {children}
      {additives.length > 0 && <Additives additives={additives} />}
      {facts.length > 0 && (
        <section className="part">
          <h3>In 100 {product.amount?.unit ?? "g"}</h3>
          <dl className="product-facts">
            {facts.map(({ label, amount, unit }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{formatNumber(amount)}{unit === "kcal" ? "" : ` ${unit}`}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <a className="source" href={source_url} target="_blank" rel="noreferrer">
        Data from Open Food Facts
        <Out size={18} />
      </a>
    </>
  );
}
