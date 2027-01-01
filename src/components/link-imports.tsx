import { useEffect, useRef, useState, type FormEvent } from "react";
import { follow, hrefFor, swap } from "@/client/address";
import { retry, useApi, useTask } from "@/client/api";
import { formatTime } from "@/client/format";
import { useActorName } from "@/client/person";
import { send } from "@/client/queue";
import { say } from "@/client/store";
import type { Imported } from "@/lib/links";
import type { LinkImport, LinkImports, LinkReason } from "@/lib/types";
import { AsyncView } from "@/primitives/AsyncView";
import { Button, Input } from "@/primitives/controls";
import { AddRecipe } from "./add-recipe";
import { Card } from "./book";
import { Clock, Draft, Left, Link, Out } from "./icons";
import { Blocks, Failure, Problem, Tag } from "./pieces";

const IMPORTS = "/api/link-imports";
const REASONS: Record<LinkReason, string> = {
  no_recipe: "The page has no recipe the app can read",
  unreachable: "The site did not let the app read the page",
  too_big: "The page is too large for the app to read",
};

function BackToBook() {
  return (
    <a className="button quiet" href={hrefFor({ view: "book" })} onClick={(event) => follow(event, { view: "book" })}>
      <Left />
      Recipe book
    </a>
  );
}

export function LinkScreen() {
  const [url, setUrl] = useState("");
  const [typing, setTyping] = useState(false);
  const isOpen = useRef(false);
  useEffect(() => {
    isOpen.current = true;
    return () => void (isOpen.current = false);
  }, []);
  const { busy, problem, run } = useTask();
  const save = (event: FormEvent) => {
    event.preventDefault();
    run(async () => {
      const outcome = await send<Imported>({ method: "POST", path: IMPORTS, body: { url: url.trim() }, label: "The recipe link" });
      setUrl("");
      if (outcome.state === "waiting") say("The link is kept on this phone and goes out once you are back online.");
      else if (!isOpen.current) say("The link is read. It is with the imported recipes in the book.");
      else if (outcome.data.recipe) swap({ recipe: outcome.data.recipe.id });
      else swap({ view: "imports" });
    });
  };
  return (
    <section className="screen">
      <BackToBook />
      <form className="link-form" onSubmit={save}>
        <h1>Add recipe</h1>
        <Input label="Link to a recipe, pin or reel" kind="url" required placeholder="https://" value={url} onChange={setUrl} />
        <Problem text={problem} />
        <div className="actions">
          <Button type="submit" look="primary" disabled={busy}>
            <Link />
            {busy ? "Reading the page" : "Get the recipe"}
          </Button>
          <Button onClick={() => setTyping(true)}>
            <Draft />
            Type it in
          </Button>
        </div>
      </form>
      <AddRecipe open={typing} onClose={() => setTyping(false)} />
    </section>
  );
}

function PendingLink({ link }: { link: LinkImport }) {
  const { busy, problem, run } = useTask();
  const actorName = useActorName();
  const name = link.page_title ?? link.source_host;
  const remove = () => run(async () => {
    await send({ method: "POST", path: `${IMPORTS}/${link.id}/dismiss`, label: "The recipe link" });
    say("The link is removed.");
  });
  return (
    <li className="pending">
      <span className="row-name" data-user-content="">{name}</span>
      <Tag icon={<Clock size={18} />} tone="attention">Waiting for a bot</Tag>
      <span className="soft">{REASONS[link.reason]}</span>
      <span className="facts soft"><span>Added by {actorName(link.submitted_by)}</span><span>{formatTime(link.created_at)}</span></span>
      <span className="actions">
        <a className="button quiet" href={link.url} target="_blank" rel="noreferrer">
          <Out size={18} />
          <span data-user-content="">{link.source_host}</span>
        </a>
        <Button look="quiet" label={`Remove the link to ${name}`} disabled={busy} onClick={remove}>Remove</Button>
      </span>
      <Problem text={problem} />
    </li>
  );
}

export function ImportsScreen() {
  return (
    <section className="screen">
      <BackToBook />
      <h1>Imported recipes</h1>
      <AsyncView
        result={useApi<LinkImports>(IMPORTS)}
        skeleton={<Blocks count={3} tall />}
        isEmpty={({ links, recipes }) => links.length + recipes.length === 0}
        empty={<p className="empty">Nothing to review, and no links are waiting. Add one from the recipe book.</p>}
        error={(error) => <Failure error={error} onRetry={() => retry(IMPORTS)} />}
      >
        {({ links, recipes }) => (
          <>
            {recipes.length > 0 && (
              <section className="part">
                <h2>To review</h2>
                <ul className="cards">{recipes.map((recipe) => <Card key={recipe.id} recipe={recipe} make={null} />)}</ul>
              </section>
            )}
            {links.length > 0 && (
              <section className="part">
                <h2>Links to finish</h2>
                <ul className="pendings">{links.map((link) => <PendingLink key={link.id} link={link} />)}</ul>
              </section>
            )}
          </>
        )}
      </AsyncView>
    </section>
  );
}
