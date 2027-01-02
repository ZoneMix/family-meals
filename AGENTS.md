# Family Meals

To set the app up for someone, follow `SETUP.md`. The rest of this file is for changing the code.

Next.js 16, React 19 and Postgres. `README.md` covers running it, the settings and the bot API.

## Where things are

- `src/lib` holds the server code, 1 file per subject. Routes in `src/app` only connect an address to it.
- `src/lib/food` reads ingredient lines and matches food names. The server, the phone and the Mealie import share it, so its imports end in `.ts` and it uses nothing from Node or the browser.
- `src/lib/web` fetches and reads a page someone linked to. `src/lib/web/wire.ts` is the only file there that touches the network.
- `src/client` holds the data the screens show, the offline queue and the changes laid over saved data.
- `src/components` holds the screens. Every button, input and dialog comes from `src/primitives`.
- `scripts/mealie` is the import. It only ever sends GET requests to Mealie.

## Rules

- Write through `appWrite` or `botWrite`. The handler gets 1 transaction and has to call `audit` at least once, because that row is also how a repeated request is recognised.
- Inside a handler use only the `q` it is given. Anything else runs outside the transaction and can deadlock.
- Read numbers with `::float8` and `week_start` with `to_char`. Postgres otherwise returns text and a local date.
- Fetch an address a person or a bot sent only through `fetchPublic`. It refuses private addresses on every redirect and connects to the one it checked.
- Do slow work, such as a fetch or reading an upload, in the first argument of `appWriteOf` or `botWriteOf`. It runs before the transaction opens.
- A change made on a screen goes through `send` in `src/client/queue.ts`. If a screen should show it before the server answers, add it to `src/client/overlay.ts`. Photos are too large for that queue and go through `src/client/upload.ts`.
- A state always has an icon and words. Colour only repeats them, in blue or orange. The 1 exception is the slight red behind a "Can't make" box.
- Migrations are numbered and never edited after release.

## Check a change

`npm run typecheck`, `npm test`, `npm run build`, then `npm run e2e`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
