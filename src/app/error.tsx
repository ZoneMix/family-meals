"use client";

import { Button } from "@/primitives/controls";

export default function Failure() {
  return (
    <main>
      <section className="screen">
        <h1>This did not load</h1>
        <p>Your recipes, plan and pantry are safe. Edits you made offline are still on this phone.</p>
        <Button look="primary" onClick={() => window.location.reload()}>Load again</Button>
      </section>
    </main>
  );
}
