# Bot API

Household bots read and change the recipes, weekly plan, groceries and pantry here. The app also posts a signed [webhook](#webhook) when a week is ready or a ready week changes.

The base URL is `https://meals.example.com`, the address you serve the app at. Every request and reply body is JSON, except a photo.

## Sign in

Send `Authorization: Bearer <token>` with every request. Each bot has its own token, set on the server in a variable that starts with `MEALS_TOKEN_`. The rest of that variable is the bot's name, so `MEALS_TOKEN_SHOPPING_BOT` holds the token of `shopping-bot`. The name is what `updated_by`, `created_by` and the audit log show.

Every bot can use every route below. A token shorter than 32 characters never works. The examples read the token from `$MEALS_TOKEN`, a placeholder for the caller's own token.

## Conventions

**Weeks.** `week_start` is a Monday written as `YYYY-MM-DD`. Without one, a route uses the current week in the server's `MEALS_TIMEZONE`, which is the server's own time zone unless set.

**Times.** Every time in a reply is ISO 8601 in UTC, such as `2027-01-02T18:30:00.000Z`.

**Bodies.** A body holds up to 1,000,000 characters. Unknown top-level fields are ignored. Text is trimmed.

**Retries.** Send `X-Request-Id` with a `POST`, `PATCH` or `DELETE` to retry it safely. The id is 16 to 64 letters, digits or hyphens, such as a UUID. An id in any other form is ignored without an error.

A change that was already applied under that id is not applied again and answers `HTTP 200` with this body:

```json
{ "ok": true, "replayed": true }
```

That reply does not repeat the first one, so read the data again if you need it. Use a new id for each new change, because ids are shared by all bots and routes. A refused request does not use up its id.

## Errors

Every error listed here has `error`, a fixed code, and `message`, a sentence for people. When fields in the body are wrong, `problems` names each one.

```json
{
  "error": "invalid",
  "message": "Fix these fields: title cannot be empty; steps has to be a list of 1 to 200.",
  "problems": [
    { "field": "title", "message": "cannot be empty" },
    { "field": "steps", "message": "has to be a list of 1 to 200" }
  ]
}
```

| Status | `error` | When |
| --- | --- | --- |
| 400 | `bad_json` | The body is not a JSON object. |
| 401 | `unauthorized` | The token is missing or wrong. |
| 404 | `not_found` | There is nothing with that id. |
| 409 | `taken` | The recipe id or pantry name is already used. |
| 409 | `conflict` | Another request saved the same name first. |
| 409 | `finished` | The recipe link is already done or dismissed. |
| 409 | `itemized` | A list of what the photo shows was already sent. |
| 413 | `too_big` | The body is over the limit. |
| 422 | `invalid` | A field or query parameter is wrong. `problems` is only there for body fields. |
| 422 | `blocked_url`, `no_such_site` | A recipe link leads to a private address, or to no website. |
| 422 | `bad_week` | `week_start` is not a date or not a Monday. It has no `problems`. |
| 500 | `server` | Something failed on the server, and nothing was changed. |
| 503 | `unavailable` | The database cannot be reached. Try again in a moment. |

Any route can answer 401, 500 or 503. Any route that changes data can also answer 400 or 413. The routes below list only the other errors. A method a route does not have answers 405 with an empty body.

## Recipes

### `GET /api/bot/recipes`

Lists recipes by title. Hidden recipes and imported ones that wait for a review are left out. All query parameters are optional.

| Parameter | Meaning |
| --- | --- |
| `q` | Text found in the title or an ingredient name, in any case. |
| `meal_type` | `breakfast`, `lunch`, `dinner` or `snack`. |
| `min_protein` | Least grams of protein per serving, from 0 to 100000. |
| `max_kcal` | Most kcal per serving, from 0 to 100000. |

```sh
curl -sS "https://meals.example.com/api/bot/recipes?q=taco&meal_type=dinner&min_protein=30" \
  -H "Authorization: Bearer $MEALS_TOKEN"
```

Answers 200, or 422 for a wrong parameter.

```json
{
  "recipes": [
    {
      "id": "taco-night",
      "title": "Taco night",
      "source_host": "example.com",
      "source_url": "https://www.example.com/tacos",
      "source_kind": "manual",
      "meal_type": "dinner",
      "servings": 4,
      "prep_minutes": 25,
      "high_protein": true,
      "macros": { "kcal": 520, "protein": 35, "carbs": 45, "fat": 22, "estimated": true },
      "ingredients": [
        {
          "name": "ground beef",
          "unit_text": "1 lb ground beef",
          "quantity": 1,
          "unit": "lb",
          "grams": 453.6,
          "estimated": false,
          "section": "Meat & Seafood"
        }
      ],
      "steps": ["Brown the beef.", "Fill the tortillas."],
      "kid_info": { "notes": ["Serve the filling on the side."] },
      "photo_filename": null,
      "awaiting_review": false,
      "created_by": "shopping-bot",
      "created_at": "2027-01-02T18:00:00.000Z",
      "updated_at": "2027-01-02T18:00:00.000Z",
      "macros_unverified": false,
      "needs_review": false
    }
  ],
  "count": 1
}
```

- `macros` are per serving. `estimated` marks a value that is a guess, both there and on an ingredient.
- An ingredient has no `quantity` or `unit` when its line gave no amount.
- `source_kind` is `mealie`, `reel`, `manual` or `imported`. `kid_info` is null or holds `skips`, `notes` or both.
- `macros_unverified` is true when the macros are missing, do not add up, or look too low for a lunch or dinner.
- `needs_review` is true when the title looks like a list or junk.
- `awaiting_review` is true for an imported recipe no person has approved yet. It is always false in this list.

### `POST /api/bot/recipes`

Adds a recipe.

| Field | Required | Value |
| --- | --- | --- |
| `title` | yes | Up to 200 characters. |
| `ingredients` | yes | 1 to 200 written lines or objects, in any mix. |
| `steps` | yes | 1 to 200 texts of up to 4000 characters. |
| `id` | no | Lowercase letters, digits and single hyphens, up to 160 characters. Made from the title when left out. |
| `meal_type` | no | `breakfast`, `lunch`, `dinner` or `snack`. Default `dinner`. |
| `servings` | no | 0.5 to 200. Default 4. |
| `prep_minutes` | no | 0 to 20000, rounded to a whole number. Default 30. |
| `macros` | no | Needs `kcal` (up to 20000), `protein`, `carbs` and `fat` (up to 2000 each). `estimated` is optional and true by default. Without `macros`, all 4 are 0. |
| `high_protein` | no | True or false. Default is true from 20 g of protein. |
| `source_url` | no | An `http` or `https` address, up to 2000 characters. |
| `source_host` | no | Up to 200 characters. Default is the host in `source_url`, without `www.`. |
| `source_kind` | no | `mealie`, `reel`, `manual` or `imported`. Default `manual`. An `imported` recipe waits for a person's review. |
| `kid_info` | no | `skips` and `notes`, both optional, each 1 to 50 texts. |
| `photo_filename` | no | A plain file name such as `tacos.webp`. This route does not upload a photo. |

A written ingredient line, such as `"1 lb ground beef"`, holds up to 300 characters. The server reads the name, amount, weight and store section from it. An ingredient object takes these fields:

| Field | Required | Value |
| --- | --- | --- |
| `name` | yes | Up to 200 characters. |
| `unit_text` | no | The line as written, up to 300 characters. Default is made from `quantity`, `unit` and `name`. |
| `quantity` | no | 0 to 1000000. |
| `unit` | no | Up to 40 characters. |
| `grams` | no | 0 to 1000000. Worked out from the line when left out. |
| `estimated` | no | True or false. Default is false when you send `grams`. |
| `section` | no | Up to 60 characters. Guessed from the name when left out. |

```sh
curl -sS -X POST "https://meals.example.com/api/bot/recipes" \
  -H "Authorization: Bearer $MEALS_TOKEN" \
  -H "Content-Type: application/json" \
  -H "X-Request-Id: 0b8f5a0e-5d0c-4a53-8a55-0c5b7f7d1a01" \
  -d '{
    "title": "Taco night",
    "source_url": "https://www.example.com/tacos",
    "prep_minutes": 25,
    "macros": { "kcal": 520, "protein": 35, "carbs": 45, "fat": 22 },
    "ingredients": ["1 lb ground beef", { "name": "corn tortillas", "quantity": 8, "unit": "count" }],
    "steps": ["Brown the beef.", "Fill the tortillas."],
    "kid_info": { "notes": ["Serve the filling on the side."] }
  }'
```

Answers 201 with `{ "recipe": { ... } }`, where the recipe has the same fields as in the list. It answers 409 `taken` when the `id` you sent is used, and 422 `invalid` for wrong fields. Without an `id`, a repeated title gets a number instead, such as `taco-night-2`.

## Recipes from a link

The app can read a recipe from any public page that carries schema.org `Recipe` data. A page without it, such as most reels and pins, is kept as a pending link for a bot to finish. Either way the recipe waits for a person's review before it is in the book, the plan or `GET /api/bot/recipes`.

### `POST /api/bot/recipes/import`

| Field | Required | Value |
| --- | --- | --- |
| `url` | yes | An `http` or `https` address, up to 2000 characters once encoded, without a user name or password. |

```sh
curl -sS -X POST "https://meals.example.com/api/bot/recipes/import" \
  -H "Authorization: Bearer $MEALS_TOKEN" \
  -H "Content-Type: application/json" \
  -H "X-Request-Id: 0b8f5a0e-5d0c-4a53-8a55-0c5b7f7d1a08" \
  -d '{ "url": "https://www.example.com/tacos" }'
```

Answers 201 in both cases, after up to about 10 seconds. `status` tells them apart. A page with a recipe gives `imported`, and `recipe` has the same fields as in the list:

```json
{ "status": "imported", "recipe": { "id": "taco-night", "source_kind": "imported", "awaiting_review": true }, "import": null }
```

A page without one gives `pending`:

```json
{
  "status": "pending",
  "recipe": null,
  "import": {
    "id": "5b0f3c52-6f0e-4a55-9a0e-0c4b1a1f7a11",
    "url": "https://www.example.com/reel/123",
    "source_host": "example.com",
    "page_title": "Creamy pasta in 60 seconds",
    "status": "pending",
    "reason": "no_recipe",
    "recipe_id": null,
    "submitted_by": "shopping-bot",
    "created_at": "2027-01-02T18:00:00.000Z",
    "finished_by": null,
    "finished_at": null
  }
}
```

- `reason` is `no_recipe` when the page holds no usable recipe data. It is `unreachable` when the site refused, failed or took too long, and `too_big` when the page is over 2,000,000 bytes.
- `page_title` is null when the page could not be read.
- A photo is saved with the recipe when there is one of up to 5,000,000 bytes in JPEG, PNG or WebP. A photo that fails is left out, and the recipe is kept.

| Status | `error` | When |
| --- | --- | --- |
| 422 | `invalid` | `url` is missing, is not `http` or `https`, or holds a user name or password. |
| 422 | `blocked_url` | The link, or a page it redirects to, leads to a private or otherwise non-public address. |
| 422 | `no_such_site` | The host name does not exist. |

### `GET /api/bot/recipes/imports`

Lists the 100 newest links that needed a bot. The optional `status` query parameter is `pending`, `done` or `dismissed`.

```sh
curl -sS "https://meals.example.com/api/bot/recipes/imports?status=pending" \
  -H "Authorization: Bearer $MEALS_TOKEN"
```

Answers 200 with `{ "imports": [ ... ], "pending_count": 1 }`, or 422 `invalid` for a wrong `status`. Each import has the same fields as above. `pending_count` counts every pending link, whatever the filter.

### `POST /api/bot/recipes/imports/:id/complete`

Finishes a pending link with the recipe the bot read from it. It takes the same fields as `POST /api/bot/recipes`, checked the same way. `source_url` is the pending link unless you send another, and `source_kind` is always `imported`.

```sh
curl -sS -X POST "https://meals.example.com/api/bot/recipes/imports/$IMPORT_ID/complete" \
  -H "Authorization: Bearer $MEALS_TOKEN" \
  -H "Content-Type: application/json" \
  -H "X-Request-Id: 0b8f5a0e-5d0c-4a53-8a55-0c5b7f7d1a09" \
  -d '{
    "title": "Creamy pasta",
    "servings": 4,
    "prep_minutes": 20,
    "ingredients": ["1 lb pasta", "1 cup cream"],
    "steps": ["Boil the pasta.", "Stir in the cream."]
  }'
```

Answers 201 with `{ "import": { ... }, "recipe": { ... } }`. The import now has the `status` `done`, the new `recipe_id`, `finished_by` and `finished_at`. It answers 404 `not_found` for an unknown id and 422 `invalid` for wrong fields. It answers 409 `finished` when the link is already done or dismissed, and 409 `taken` when the recipe `id` you sent is used.

## Weekly plan

A plan covers lunch and dinner from Monday to Friday. Its 10 slots are `monLunch`, `monDinner`, `tueLunch`, `tueDinner`, `wedLunch`, `wedDinner`, `thuLunch`, `thuDinner`, `friLunch` and `friDinner`.

### `GET /api/bot/plan`

Takes an optional `week_start` query parameter.

```sh
curl -sS "https://meals.example.com/api/bot/plan?week_start=2027-01-04" \
  -H "Authorization: Bearer $MEALS_TOKEN"
```

Answers 200, or 422 `bad_week`. In this example `meals` is cut to 1 of its 10 entries and `targets` to 1 of its 3.

```json
{
  "week_start": "2027-01-04",
  "plan": {
    "week_start": "2027-01-04",
    "slots": {
      "monLunch": null, "monDinner": "taco-night",
      "tueLunch": null, "tueDinner": null,
      "wedLunch": null, "wedDinner": null,
      "thuLunch": null, "thuDinner": null,
      "friLunch": null, "friDinner": null
    },
    "cooked_slots": {
      "monDinner": { "at": "2027-01-05T00:10:00.000Z", "actor": "sam", "recipe_id": "taco-night" }
    },
    "batch1_day": "Sunday",
    "batch2_day": "Wednesday",
    "status": "ready",
    "ready_at": "2027-01-02T18:30:00.015Z",
    "sent_to_cart": {
      "store": "Costco",
      "timestamp": "2027-01-03T15:00:00.000Z",
      "actor": "shopping-bot",
      "notes": "Beef was out"
    },
    "updated_by": "sam",
    "updated_at": "2027-01-05T00:10:00.000Z",
    "meals": [
      {
        "slot": "monDinner",
        "day": "Monday",
        "meal": "Dinner",
        "recipe_id": "taco-night",
        "title": "Taco night",
        "high_protein": true,
        "macros": { "kcal": 520, "protein": 35, "carbs": 45, "fat": 22, "estimated": true },
        "cooked": { "at": "2027-01-05T00:10:00.000Z", "actor": "sam", "recipe_id": "taco-night" }
      }
    ]
  },
  "targets": [
    {
      "person_key": "alex",
      "display_name": "Alex",
      "kcal": "",
      "protein_min": "90",
      "protein_max": "120",
      "carbs": "",
      "fat": "",
      "rule": "No nuts",
      "updated_by": "sam",
      "updated_at": "2027-01-01T12:00:00.000Z",
      "needs_info": false
    }
  ],
  "recipe_titles": { "taco-night": "Taco night" }
}
```

- `slots` maps each slot to a recipe id or null. `cooked_slots` holds only the slots already cooked.
- `batch1_day` and `batch2_day` are the 2 cooking days.
- `ready_at` and `sent_to_cart` are null until they happen. `sent_to_cart` has no `notes` when none were sent.
- A week nobody has touched reads as an empty draft whose `updated_by` and `updated_at` are null.
- A slot whose recipe is hidden keeps its `recipe_id`, but its `title` is null.
- `targets` belong to the household and not to a week. Their values are text, and an empty text means not set. `needs_info` is true when all of them are empty. Nobody has set them when `updated_at` is null.

### `PATCH /api/bot/plan`

Changes only what you send. Put `week_start` in the body or the query. The body wins when both are there.

| Field | Value |
| --- | --- |
| `week_start` | The week to change. Default is the current week. |
| `slots` | Slot names to recipe ids. Null empties a slot, and slots you leave out stay as they are. |
| `batch1_day`, `batch2_day` | A day name from `Sunday` to `Saturday`. |
| `status` | `draft` or `ready`. |
| `targets` | a person's key to the fields to change. |

At least 1 field besides `week_start` is required. A target takes at least 1 of `kcal`, `protein_min`, `protein_max`, `carbs`, `fat` and `rule`. The first 5 take a number from 0 to 20000, or the number as text of up to 20 characters. An empty text clears one. `rule` is text of up to 300 characters.

```sh
curl -sS -X PATCH "https://meals.example.com/api/bot/plan" \
  -H "Authorization: Bearer $MEALS_TOKEN" \
  -H "Content-Type: application/json" \
  -H "X-Request-Id: 0b8f5a0e-5d0c-4a53-8a55-0c5b7f7d1a02" \
  -d '{
    "week_start": "2027-01-04",
    "slots": { "monDinner": "taco-night", "tueLunch": null },
    "status": "ready",
    "targets": { "sam": { "protein_min": 90 } }
  }'
```

Answers 200 with the same body as `GET /api/bot/plan`. It answers 422 `invalid` for wrong fields, including a recipe id that does not exist, and 422 `bad_week` for a wrong week. A refused request changes nothing. Putting a different recipe in a cooked slot makes that slot uncooked.

Setting `status` to `ready` or changing a ready week sends the [webhook](#webhook), whoever makes the change.

### Tell draft, ready and changed after ready apart

`plan.status` is either `draft` or `ready`. No field says that a plan changed after it was marked ready, so compare `updated_at` with `ready_at`:

| State | What the plan shows |
| --- | --- |
| Draft | `status` is `draft` and `ready_at` is null. |
| Ready, not touched since | `status` is `ready` and `updated_at` is not later than `ready_at`. |
| Ready, touched since | `status` is `ready` and `updated_at` is later than `ready_at`. |

`ready_at` stays the same while the week remains ready. Going back to draft clears it, and marking the week ready again sets a new time.

A later `updated_at` does not prove that the meals changed. It also moves when a cart is recorded, when a meal is marked cooked, and when a `PATCH` sends plan values that were already set. The 2 times come from the database clock and the app's clock, so a small gap can also come from clock drift. When a week is marked ready, `updated_at` is normally a few milliseconds earlier than `ready_at`.

The audit log settles it. Find the newest entry with `action` `plan.ready` and the week as its `entity_id`, then look at the entries after it:

- `plan.update` with the same `entity_id` is a real change when `details.before` and `details.after` differ. Both hold `slots`, `batch1_day`, `batch2_day` and `status`.
- `recipe.cooked` with the week in `details.week_start` means a planned meal was marked cooked.
- `groceries.sent_to_cart` and `targets.update` do not change the meals.

This prints `true` when a plan value changed after the week was last marked ready. It prints `null` when the `plan.ready` entry is not among the 500 newest, which means the log cannot tell.

```sh
curl -sS "https://meals.example.com/api/bot/audit?limit=500" \
  -H "Authorization: Bearer $MEALS_TOKEN" |
  jq --arg week "2027-01-04" '
    [.entries[] | select(.entity_type == "weekly_plan" and .entity_id == $week)]
    | (map(.action == "plan.ready") | index(true)) as $ready
    | if $ready == null then null
      else .[:$ready] | any(.action == "plan.update" and .details.before != .details.after)
      end'
```

Read `status` first, because a week that went back to draft also has a changed entry.

## Groceries

### `GET /api/bot/groceries`

Lists what the week's uncooked meals need and the pantry lacks. Takes an optional `week_start` query parameter.

```sh
curl -sS "https://meals.example.com/api/bot/groceries?week_start=2027-01-04" \
  -H "Authorization: Bearer $MEALS_TOKEN"
```

Answers 200, or 422 `bad_week`.

```json
{
  "week_start": "2027-01-04",
  "servings_per_meal": 2,
  "sections": [
    {
      "section": "Meat & Seafood",
      "items": [
        {
          "key": "ground beef",
          "name": "ground beef",
          "section": "Meat & Seafood",
          "grams": 227,
          "needed_grams": 227,
          "pantry_grams": 0,
          "estimated": false,
          "recipes": ["Taco night"],
          "on_hand": []
        }
      ]
    }
  ],
  "item_count": 1,
  "meals_planned": 1,
  "sent_to_cart": null
}
```

- `grams` is what to buy, which is `needed_grams` less `pantry_grams`. Each is rounded to a whole gram.
- `on_hand` lists pantry amounts that cannot be compared by weight, such as `2 jar`.
- `meals_planned` counts the meals in that week's plan, cooked ones included.
- `sent_to_cart` is the same value as in the plan.

### `POST /api/bot/groceries/sent-to-cart`

Records that the week's groceries went to a store's cart. A second call replaces the first record. It does not change the plan's `status`, and it sends no webhook.

| Field | Required | Value |
| --- | --- | --- |
| `store` | yes | Up to 60 characters. |
| `week_start` | no | The week. It is read from the body only, not the query. |
| `timestamp` | no | A time such as `2027-01-03T15:00:00Z`. Default is now. |
| `notes` | no | Up to 1000 characters. |

```sh
curl -sS -X POST "https://meals.example.com/api/bot/groceries/sent-to-cart" \
  -H "Authorization: Bearer $MEALS_TOKEN" \
  -H "Content-Type: application/json" \
  -H "X-Request-Id: 0b8f5a0e-5d0c-4a53-8a55-0c5b7f7d1a03" \
  -d '{ "store": "Costco", "week_start": "2027-01-04", "timestamp": "2027-01-03T15:00:00Z", "notes": "Beef was out" }'
```

Answers 200, or 422 `invalid` or `bad_week`.

```json
{
  "week_start": "2027-01-04",
  "sent_to_cart": {
    "store": "Costco",
    "timestamp": "2027-01-03T15:00:00.000Z",
    "actor": "shopping-bot",
    "notes": "Beef was out"
  }
}
```

## Pantry

### `GET /api/bot/pantry`

Lists every item, by category and then name. It takes no parameters.

```sh
curl -sS "https://meals.example.com/api/bot/pantry" \
  -H "Authorization: Bearer $MEALS_TOKEN"
```

Answers 200.

```json
{
  "items": [
    {
      "id": "ff8a00b0-e0f6-4305-a164-ceadf57ae5cb",
      "name": "Jasmine rice",
      "normalized_name": "jasmine rice",
      "quantity": 2,
      "unit": "lb",
      "grams": 907.2,
      "category": "Pantry",
      "is_staple": false,
      "updated_by": "shopping-bot",
      "updated_at": "2027-01-02T18:00:00.000Z"
    }
  ]
}
```

`grams` is null when the weight cannot be worked out. A staple with any amount left never goes on the grocery list.

### `POST /api/bot/pantry`

Sets an item by its name. Case, punctuation and plurals do not make a second item. When the item exists, its amount is replaced, unless `add` is true. Other fields you leave out stay as they are.

| Field | Required | Value |
| --- | --- | --- |
| `name` | yes | Up to 200 characters, with at least 1 letter or digit. |
| `quantity` | no | 0 to 1000000. Default 1 for a new item, or when `add` is true. |
| `add` | no | True puts the amount on top of what is there now. Default false. |
| `unit` | no | Up to 40 characters. Default `count` for a new item. |
| `grams` | no | 0 to 1000000. Worked out from the amount when left out, if it can be. On its own with `add`, it is the amount added. |
| `category` | no | Up to 60 characters. Guessed from the name for a new item. |
| `is_staple` | no | True or false. Default false for a new item. |

```sh
curl -sS -X POST "https://meals.example.com/api/bot/pantry" \
  -H "Authorization: Bearer $MEALS_TOKEN" \
  -H "Content-Type: application/json" \
  -H "X-Request-Id: 0b8f5a0e-5d0c-4a53-8a55-0c5b7f7d1a04" \
  -d '{ "name": "Jasmine rice", "quantity": 2, "unit": "lb" }'
```

Answers 200 for both a new and an existing item, with `{ "item": { ... }, "created": true }`. `created` is false when the item was already there. It answers 422 `invalid` for wrong fields, and 422 `unit_mismatch` when `add` is true and the 2 amounts cannot be added up, such as 340 g on top of 2 tubs.

### `PATCH /api/bot/pantry/:id`

Changes an item by its `id`. It takes the same fields as `POST` except `add`, all optional, and fields you leave out stay as they are.

```sh
curl -sS -X PATCH "https://meals.example.com/api/bot/pantry/$ITEM_ID" \
  -H "Authorization: Bearer $MEALS_TOKEN" \
  -H "Content-Type: application/json" \
  -H "X-Request-Id: 0b8f5a0e-5d0c-4a53-8a55-0c5b7f7d1a05" \
  -d '{ "quantity": 1 }'
```

Answers 200 with `{ "item": { ... } }`. It answers 404 `not_found` for an unknown id, 409 `taken` when another item has the new name, and 422 `invalid` for wrong fields.

### `DELETE /api/bot/pantry/:id`

Deletes an item. It needs no body.

```sh
curl -sS -X DELETE "https://meals.example.com/api/bot/pantry/$ITEM_ID" \
  -H "Authorization: Bearer $MEALS_TOKEN" \
  -H "X-Request-Id: 0b8f5a0e-5d0c-4a53-8a55-0c5b7f7d1a06"
```

Answers 200, or 404 `not_found` for an unknown id.

```json
{ "ok": true, "id": "ff8a00b0-e0f6-4305-a164-ceadf57ae5cb" }
```

## Pantry photos

A person adds photos of the shelves in the app. Each one waits until a bot sends a list of what it shows as a [photo import](#pantry-photo-imports). An upload never changes the pantry.

### `GET /api/bot/pantry/photos`

Lists the 100 newest photos. The optional `status` query parameter is `waiting` or `itemized`. Use `waiting` for the ones that still need a bot.

```sh
curl -sS "https://meals.example.com/api/bot/pantry/photos?status=waiting" \
  -H "Authorization: Bearer $MEALS_TOKEN"
```

Answers 200, or 422 `invalid` for a wrong `status`.

```json
{
  "photos": [
    {
      "id": "1f0c6f0a-3d0b-4c0f-8a5e-9f2f6a1b7c33",
      "photo_ref": "pantry-photo:1f0c6f0a-3d0b-4c0f-8a5e-9f2f6a1b7c33",
      "status": "waiting",
      "content_type": "image/jpeg",
      "bytes": 2481034,
      "import_id": null,
      "uploaded_by": "sam",
      "created_at": "2027-01-02T18:00:00.000Z"
    }
  ],
  "waiting_count": 1
}
```

`import_id` names the photo import once a list was sent. `waiting_count` counts every waiting photo, whatever the filter.

### `GET /api/bot/pantry/photos/:id`

Sends the photo itself, as JPEG, PNG, WebP or HEIC. `Content-Type` says which.

```sh
curl -sS "https://meals.example.com/api/bot/pantry/photos/$PHOTO_ID" \
  -H "Authorization: Bearer $MEALS_TOKEN" -o shelf.jpg
```

Answers 200 with the image, 304 with an empty body when `If-None-Match` holds its current `ETag`, or 404 `not_found`.

## Pantry photo imports

A bot that reads a photo of the pantry submits what it saw as an import. The pantry does not change until a person applies the import in the app. No bot route applies or dismisses one.

### `POST /api/bot/pantry/photo-imports`

| Field | Required | Value |
| --- | --- | --- |
| `items` | yes | 1 to 200 objects, described below. |
| `photo_ref` | no | The `photo_ref` of a stored [pantry photo](#pantry-photos), or any text that names a photo, up to 2000 characters. This route does not upload a photo. |
| `notes` | no | Up to 2000 characters. |

Each object in `items` takes these fields:

| Field | Required | Value |
| --- | --- | --- |
| `item` | yes | The food's name, up to 200 characters, with at least 1 letter or digit. |
| `quantity` | yes | 0 to 1000000. |
| `unit` | no | Up to 40 characters. Default `count`. |
| `photo_ref` | no | The same as above, for a list that covers several photos. |

```sh
curl -sS -X POST "https://meals.example.com/api/bot/pantry/photo-imports" \
  -H "Authorization: Bearer $MEALS_TOKEN" \
  -H "Content-Type: application/json" \
  -H "X-Request-Id: 0b8f5a0e-5d0c-4a53-8a55-0c5b7f7d1a07" \
  -d '{
    "photo_ref": "shelf.jpg",
    "notes": "Top shelf",
    "items": [
      { "item": "Jasmine rice", "quantity": 2, "unit": "lb" },
      { "item": "Black beans", "quantity": 3, "unit": "can" }
    ]
  }'
```

A `photo_ref` that starts with `pantry-photo:` names a stored photo. The import marks each stored photo it names as `itemized`, and the person reviewing it sees that photo.

Answers 201, or 422 `invalid` for wrong fields. It answers 404 `not_found` when a stored photo does not exist, and 409 `itemized` when a list was already sent for it. A refused import marks nothing.

```json
{
  "import": {
    "id": "a981afb9-2830-40ad-bcf6-40581766bfb1",
    "status": "pending",
    "submitted_by": "shopping-bot",
    "photo_ref": "shelf.jpg",
    "notes": "Top shelf",
    "items": [
      { "item": "Jasmine rice", "quantity": 2, "unit": "lb" },
      { "item": "Black beans", "quantity": 3, "unit": "can" }
    ],
    "created_at": "2027-01-02T18:00:00.000Z",
    "reviewed_by": null,
    "reviewed_at": null,
    "diff": [
      {
        "item": "Jasmine rice",
        "quantity": 2,
        "unit": "lb",
        "index": 0,
        "change": "update",
        "current": {
          "id": "ff8a00b0-e0f6-4305-a164-ceadf57ae5cb",
          "name": "Jasmine rice",
          "quantity": 1,
          "unit": "lb"
        }
      },
      { "item": "Black beans", "quantity": 3, "unit": "can", "index": 1, "change": "new", "current": null }
    ]
  }
}
```

`diff` compares each line with the pantry as it is at the time of the reply. `change` is `new`, `update` or `same`, and `current` is the pantry item it matches.

### `GET /api/bot/pantry/photo-imports`

Lists the 100 newest imports. The optional `status` query parameter is `pending`, `applied` or `dismissed`.

```sh
curl -sS "https://meals.example.com/api/bot/pantry/photo-imports?status=pending" \
  -H "Authorization: Bearer $MEALS_TOKEN"
```

Answers 200 with `{ "imports": [ ... ], "pending_count": 1 }`, or 422 `invalid` for a wrong `status`. Each import has the same fields as above. `pending_count` counts every pending import, whatever the filter.

## App routes

The app itself uses these routes. They take no token and rely on the home network's sign-in in front of the app, so a bot uses the routes above instead. `X-Meals-User` set to `alex` or `sam` signs a change, and anything else is logged as `pwa`. A change sent from another website answers 403 `cross_site`. `X-Request-Id` and the shared errors work as they do for bots.

| Route | Request | Reply |
| --- | --- | --- |
| `GET /api/link-imports` | None | 200 `{ "links": [ ... ], "recipes": [ ... ] }`, the pending links and the recipes to review |
| `POST /api/link-imports` | `{ "url": "https://..." }` | The same as `POST /api/bot/recipes/import` |
| `POST /api/link-imports/:id/dismiss` | `{}` | 200 `{ "import": { ... } }`, 404 `not_found` or 409 `finished` |
| `POST /api/recipes/:id/approve` | `{}`, or any recipe fields to correct | 200 `{ "recipe": { ... } }`, 404 `not_found`, 409 `reviewed` or 422 `invalid` |
| `POST /api/recipes/:id/discard` | `{}` | 200 `{ "ok": true, "id": "taco-night" }`, 404 `not_found` or 409 `reviewed` |
| `GET /api/pantry/photos` | None, or `?status=waiting` | The same as `GET /api/bot/pantry/photos` |
| `POST /api/pantry/photos` | A form, described below | 201 `{ "photos": [ ... ] }` |
| `GET /api/pantry/photos/:id` | None | The same as `GET /api/bot/pantry/photos/:id` |
| `DELETE /api/pantry/photos/:id` | None | 200 `{ "ok": true, "id": "..." }`, 404 `not_found`, or 409 `itemized` once a list was sent |

Approving puts an imported recipe in the book. Discarding deletes it with its photo, and works only before it is approved.

`POST /api/pantry/photos` takes `multipart/form-data` with 1 to 10 files in the field `photos`. Each can be up to 15,000,000 bytes, and the whole request up to 50,000,000. The bytes of a file decide what it is, and its name is never used. When 1 file is refused, none is kept.

| Status | `error` | When |
| --- | --- | --- |
| 400 | `bad_form` | The form is cut off or cannot be read. |
| 413 | `too_big` | A photo or the whole request is over its limit. |
| 415 | `not_a_form` | The request is not `multipart/form-data`. |
| 415 | `not_a_photo` | A file is not a JPEG, PNG, WebP or HEIC photo. |
| 422 | `invalid` | There is no file, or there are more than 10. |

These examples run against a local copy, which has no sign-in in front of it:

```sh
curl -sS "http://localhost:3220/api/link-imports"
curl -sS -X POST "http://localhost:3220/api/link-imports" -H "Content-Type: application/json" -d '{ "url": "https://www.example.com/tacos" }'
curl -sS -X POST "http://localhost:3220/api/link-imports/$IMPORT_ID/dismiss"
curl -sS -X POST "http://localhost:3220/api/recipes/taco-night/approve" -H "Content-Type: application/json" -d '{ "servings": 6 }'
curl -sS -X POST "http://localhost:3220/api/recipes/taco-night/discard"
curl -sS "http://localhost:3220/api/pantry/photos?status=waiting"
curl -sS -X POST "http://localhost:3220/api/pantry/photos" -F "photos=@shelf.jpg"
curl -sS "http://localhost:3220/api/pantry/photos/$PHOTO_ID" -o shelf.jpg
curl -sS -X DELETE "http://localhost:3220/api/pantry/photos/$PHOTO_ID"
```

## Audit log

### `GET /api/bot/audit`

Lists the latest changes, newest first. The optional `limit` query parameter is a whole number from 0 to 500, and 50 by default. There is no filter by week or action.

```sh
curl -sS "https://meals.example.com/api/bot/audit?limit=20" \
  -H "Authorization: Bearer $MEALS_TOKEN"
```

Answers 200, or 422 `invalid` when `limit` is out of range.

```json
{
  "entries": [
    {
      "id": 5,
      "actor": "shopping-bot",
      "action": "groceries.sent_to_cart",
      "entity_type": "weekly_plan",
      "entity_id": "2027-01-04",
      "details": {
        "store": "Costco",
        "timestamp": "2027-01-03T15:00:00.000Z",
        "actor": "shopping-bot",
        "notes": "Beef was out",
        "request_id": "0b8f5a0e-5d0c-4a53-8a55-0c5b7f7d1a03"
      },
      "created_at": "2027-01-03T15:00:05.000Z"
    }
  ]
}
```

`actor` is a bot's name, a person's key, or `pwa` for the app without a chosen person. The Mealie import writes `import`. `details` depends on the action, and `request_id` is there when the change came with an `X-Request-Id`.

| `entity_type` | `action` | `entity_id` |
| --- | --- | --- |
| `weekly_plan` | `plan.ready`, `plan.update`, `groceries.sent_to_cart` | The week's Monday. |
| `household_target` | `targets.update` | a person's key. |
| `recipe` | `recipe.create`, `recipe.approve`, `recipe.discard`, `recipe.cooked`, `recipes.hide_duplicate`, `recipes.import` | The recipe id, or null for `recipes.import`. |
| `pantry_item` | `pantry.upsert`, `pantry.update`, `pantry.delete`, `groceries.bought` | The item id. |
| `link_import` | `link_import.submit`, `link_import.complete`, `link_import.dismiss` | The link import id. |
| `pantry_photo` | `pantry_photo.upload`, `pantry_photo.delete` | The photo id. |
| `pantry_photo_import` | `pantry_import.submit`, `pantry_import.apply`, `pantry_import.dismiss` | The import id. |

These action names are not webhook events. A change to a ready week is `plan.update` in the audit log and `plan.changed` in the webhook.

## Webhook

The app sends a `POST` to `PLAN_WEBHOOK_URL` after a change is saved. Nothing is sent when that variable is not set. The app logs an error and sends nothing when `PLAN_WEBHOOK_SECRET` is not set, so an unsigned message is never genuine.

| `event` | When |
| --- | --- |
| `plan.ready` | A draft week is marked ready, including a week that went back to draft and is ready again. |
| `plan.changed` | A ready week gets different meals or cooking days, or 1 of its meals is marked cooked. |

Nothing is sent when a ready week goes back to draft, when a cart is recorded, when only `targets` change, or when a `PATCH` changes no value.

### Message

```http
POST /your/path HTTP/1.1
Content-Type: application/json
X-Meals-Signature: t=<unix seconds>,v1=<64 hex characters>

{"event":"plan.ready","plan_id":"2027-01-04","week_start":"2027-01-04"}
```

The body has exactly these 3 fields. A plan is identified by its week, so `plan_id` is always the same text as `week_start`. Read the plan itself with `GET /api/bot/plan?week_start=<plan_id>`.

### Check the signature

`t` is the time of sending in unix seconds. `v1` is the HMAC-SHA256 of `<t>.<raw body>`, in lowercase hex. The signed text is the digits of `t`, a period, and the body exactly as received. The key is the text of `PLAN_WEBHOOK_SECRET` without spaces around it. Use it as text, even when it looks like hex.

1. Keep the raw body, and check it before you parse it. JSON that was parsed and written again can differ.
2. Read `t` and `v1` from `X-Meals-Signature`. Refuse the message when either is missing.
3. Refuse the message when `t` is too far from your own clock. 5 minutes is a sensible limit, and it stops an old message from being replayed later.
4. Compute the HMAC and compare it with `v1` in constant time.

```js
import { createHmac, timingSafeEqual } from "node:crypto";

const MAX_AGE_SECONDS = 300;

export function isFromMeals(header, rawBody, secret) {
  const [, t, v1] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header ?? "") ?? [];
  if (!t || !v1) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > MAX_AGE_SECONDS) return false;
  const expected = createHmac("sha256", secret.trim()).update(`${t}.${rawBody}`).digest();
  return timingSafeEqual(expected, Buffer.from(v1, "hex"));
}
```

### Delivery

Answer with any 2xx status within 5 seconds. A refusal, a timeout or a failed connection is logged, and the message is not sent again. The change to the plan is kept either way.

Messages have no id and can arrive out of order. Treat each one as a prompt to read the plan again, and read the plan now and then to catch a message that was lost.
