# Family Meals

A self-hosted app for a family's recipes, weekly plan, pantry and grocery list. It installs on a phone, works without a connection, and gives household bots an API to the same data.

<p align="center"><img src="docs/demo.gif" width="400" alt="A run through the app on a phone: finding a recipe the pantry can make, planning it for Friday lunch, checking off groceries, and scanning a box of oats into the pantry"></p>

- **Recipe book.** Add a recipe from a link or type it in. Each one says whether the pantry has what it needs.
- **Week plan.** Lunch and dinner from Monday to Friday, with 2 days to cook ahead and daily targets for each person.
- **Pantry.** Scan a barcode, take a photo for a bot to list, or type an item. A scanned food gets a score out of 100.
- **Grocery list.** What the plan needs, less what the pantry has.

![The recipe book, the week's plan, the pantry and the grocery list on a phone](docs/screens.png)

## Set it up with your agent

Paste this to Claude, Grok or any other agent that can run commands on the computer the app will live on:

```text
Read https://raw.githubusercontent.com/ZoneMix/family-meals/main/SETUP.md and set up Family Meals for me.
```

It asks who the app is for, starts it, checks it, and can then keep adding recipes and planning weeks through the bot API. The same page works by hand.

## Use it with bots

[docs/BOTS.md](docs/BOTS.md) shows how the household behind this app runs it with Grok bots: which bot does what, how they connect, and instructions to paste into your own.

## Try it

You need Node 22.18 or newer.

```sh
npm install
MEALS_PEOPLE="Alex, Sam" MEALS_KIDS=Robin npm run dev
```

The app opens on http://localhost:3220, with nothing in it. In a second terminal, this moves in a made-up household:

```sh
npm run example
```

It adds 12 recipes you can really cook, with photos, and a stocked pantry, a planned week and daily targets. The recipes were written for this project, and their macros are estimates. The people and their targets are invented. The photos show the same or a similar dish, and [their credits](examples/photos/CREDITS.md) name who took them.

Without `DATABASE_URL`, development keeps its data in the `.pglite` folder and its photos in `.photos`. To empty both, stop the app and run `npm run reset`.

## Run it at home

[SETUP.md](SETUP.md) has the steps, with Docker and Compose. The app then answers on http://127.0.0.1:3220, on that machine only. **It has no sign-in of its own**, so anyone who can reach it can change everything in it. Put a proxy in front that signs people in and serves https. A phone also needs https before it installs the app or opens the camera.

The proxy has to let `/api/bot/` and `/healthz` through, because bots send their own tokens. It also has to allow requests of a little over 15 MB, for pantry photos.

To use your own Postgres, build the image and set `DATABASE_URL`. The container applies new migrations, then serves on `PORT`. It runs as user 1000, so a photo folder mounted from the host has to be writable by that user.

```sh
docker build -t family-meals .
docker run --env-file .env -p 127.0.0.1:3220:3220 -v meals-photos:/data/photos family-meals
```

`GET /healthz` answers 200 with the recipe count, or 503 when the database cannot be reached.

## Settings

| Setting | What it does |
| --- | --- |
| `DATABASE_URL` | The Postgres to use. Compose sets it, and production does not start without it. |
| `MEALS_PEOPLE` | Who uses the app, such as `Alex, Sam`. Each phone picks a name, which only labels its changes in the log. |
| `MEALS_KIDS` | Children, who only have daily targets. Each name counts once, here and in `MEALS_PEOPLE`. |
| `MEALS_SERVINGS` | Servings to buy and cook for each planned meal, up to 50. The default is 2. |
| `MEALS_STORES` | Stores for the grocery list. The default is `Costco, Walmart, Target`. |
| `MEALS_TIMEZONE` | Decides when a new week starts, such as `America/Chicago`. The default is the server's own. |
| `MEALS_TOKEN_<NAME>` | A bot's token, 32 characters or more. `MEALS_TOKEN_SHOPPING_BOT` belongs to `shopping-bot`. A bot cannot have a person's name. |
| `MEALS_BOT_TOKENS` | More bots, as a JSON object of name to token. |
| `PLAN_WEBHOOK_URL`, `PLAN_WEBHOOK_SECRET` | Where to post when a week is ready, and the key that signs it. |
| `OPEN_FOOD_FACTS_URL` | Where barcodes are looked up, if not at https://world.openfoodfacts.org. |
| `PHOTOS_DIR` | Where photos are kept. The default is `/data/photos`, or `.photos` in development. |
| `MEALS_PORT` | The port Compose opens on the host. The default is 3220. |
| `PORT` | The port the app listens on. Compose sets it. The default is 3220. |

When it starts, the app logs each setting it cannot use, on a line that begins with `settings:`.

Renaming someone in `MEALS_PEOPLE` makes a new person, whose targets start empty. Every change is written to `audit_log` with who made it.

## Import from Mealie

```sh
MEALIE_BASE_URL=https://recipes.example.com npm run import:mealie
```

The import only reads from Mealie, and only what Mealie shows to guests in its `home` group. It copies every recipe and photo, and running it again changes only what changed in Mealie. It needs `DATABASE_URL`, and in a running container it is `node scripts/import-mealie.mjs`.

`CANVAS_FILE` can name a file that adds macros, gram estimates, meal types and kid notes. `scripts/mealie/canvas.ts` describes it. Later imports without the file keep them.

If Mealie's certificate comes from a home authority, point `NODE_EXTRA_CA_CERTS` at that authority's certificate file.

## Scan a barcode

The pantry's scan button reads the barcode on a pack with the phone's camera, scores the food and adds it to the pantry. The camera only works over https. The number can also be typed.

The server looks the number up at Open Food Facts and sends nothing else. The phone loads the pack's photo from there. The data is open, under the ODbL license, and people enter it by hand, so it can be wrong or missing.

The score follows the method Yuka publishes. This project has no ties to Yuka.

- Nutrition gives up to 60 points, from the 2021 Nutri-Score, which Yuka's table is written for.
- Additives give up to 30. Each one of moderate concern costs 10 and each one of low concern costs 5. One of high concern costs all 30 and holds the total at 49 or less.
- Organic food gets 10.

Yuka does not publish its ratings of additives, so the same food can score differently there. Here the app has its own list of additives of high concern. It holds ones the WHO's cancer agency rates as a possible or probable cause of cancer, and ones the FDA or the EU has stopped allowing in food. It does not claim to hold them all.

Moderate and low come from what the EU's food safety agency found. It looked at how likely people are to get more than the safe daily amount. Most additives have no finding, so they are shown as not rated and cost nothing.

`node scripts/additives.mjs` fetches those findings again. The list of high concern is in `src/lib/additives.ts`.

## Bot API

Send `Authorization: Bearer <token>` with every request. Weeks start on a Monday, written as `2027-01-04`, and the current week is used when none is given. A refused request answers 422 and names each field to fix. Send an `X-Request-Id` of 16 to 64 letters, digits or hyphens to retry a change safely, because the same id is only applied once. `docs/API.md` has every field, reply and error.

| Address | What it does |
| --- | --- |
| `GET /api/bot/recipes` | Lists recipes. Filters: `q`, `meal_type`, `min_protein`, `max_kcal`. |
| `POST /api/bot/recipes` | Adds a recipe. Ingredients can be written lines or objects. |
| `POST /api/bot/recipes/import` | Reads a recipe from a link, or keeps the link for a bot to finish. |
| `GET /api/bot/recipes/imports` | Lists the links that needed a bot. `status=pending` gives the open ones. |
| `POST /api/bot/recipes/imports/:id/complete` | Finishes a link with the recipe's fields. |
| `GET /api/bot/plan` | The week's plan, targets and recipe titles. |
| `PATCH /api/bot/plan` | Changes `slots`, `batch1_day`, `batch2_day`, `status` or `targets`. |
| `GET /api/bot/groceries` | What the plan needs and the pantry lacks, by section. |
| `POST /api/bot/groceries/sent-to-cart` | Records the `store`, with optional `timestamp`, `week_start` and `notes`. |
| `GET`, `POST /api/bot/pantry` | Lists the pantry, or sets an item by its name. |
| `PATCH`, `DELETE /api/bot/pantry/:id` | Changes or deletes an item. |
| `GET /api/bot/pantry/photos` | Lists pantry photos. `status=waiting` gives the ones a bot has not read. |
| `GET /api/bot/pantry/photos/:id` | Sends 1 photo. |
| `GET`, `POST /api/bot/pantry/photo-imports` | Lists imports with what they would change, or submits one for review. |
| `GET /api/bot/audit` | The latest changes, 50 unless `limit` says otherwise. |

Each recipe carries `macros_unverified`, for macros that do not add up, and `needs_review`, for a title that looks like a list or junk. Hidden recipes are left out of every list and answer 404.

```sh
curl -s -X PATCH "$MEALS_URL/api/bot/plan" \
  -H "Authorization: Bearer $MEALS_TOKEN" -H "Content-Type: application/json" \
  -d '{"slots":{"monDinner":"taco-night"},"status":"ready"}' | jq .
```

## Links and photos

"Add recipe" takes a link and reads the recipe data its page carries for search engines. An imported recipe stays out of the book until a person approves it. A page without that data waits for a bot. The server only fetches public `http` and `https` addresses, and never one on a private network.

Pantry photos are kept in `PHOTOS_DIR/pantry`. Taking one changes nothing until a bot lists what it shows and a person accepts the list.

## Webhook

When a week is marked ready, the app posts `plan.ready` to `PLAN_WEBHOOK_URL`. A later change to a ready week posts `plan.changed`. Recording a cart does not, because the bot that shops does that itself. The body holds only `event`, `plan_id` and `week_start`, so the receiver reads the plan from the bot API.

`X-Meals-Signature` holds `t=<unix seconds>,v1=<hex>`, where the hex is the HMAC-SHA256 of `<t>.<raw body>` made with `PLAN_WEBHOOK_SECRET`. Without that secret nothing is sent, and the log says so. A failed post is logged and not sent again. `docs/API.md` shows how to check the signature.

## How amounts work

- Each planned meal is `MEALS_SERVINGS` servings. The grocery list buys that much, and marking the meal cooked takes that much off the shelf.
- Cooking a recipe outside the plan takes the whole recipe off the shelf.
- A staple with any amount left never goes on the grocery list.
- A recipe can be made when nothing is missing. Salt, pepper and water are never missing, and an oil that ran out is not missing when it is a staple.
- An item with an amount that cannot be weighed, such as 2 tubs, stays on the list with a note.

## Check a change

```sh
npm run typecheck
npm test
npm run build
npm run e2e
```

`npm run e2e` needs a build and Google Chrome.

## License

The code is under the [MIT License](LICENSE). The food data and the font have their own, listed in [THIRD_PARTY.md](THIRD_PARTY.md).
