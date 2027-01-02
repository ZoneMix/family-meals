# Run a kitchen with bots

This is how the household that wrote this app uses it, so you can copy it. People use the app on their phones. Bots, here on Grok, do the slow parts through the [bot API](API.md). Any agent that can send web requests and keep a secret can do the same jobs.

## Who does what

| Bot | Its job | What it needs |
| --- | --- | --- |
| Planner | Plans the week, turns links, pins and reels into recipes, and lists what pantry photos show | Its own token, and the message for a ready week |
| Kitchen helper | Answers "what's for dinner" and "what do we need", and adds food someone bought | Its own token |
| Operator | Runs the app on the home server: updates, backups and checks | Access to the server, and no token |

1 bot can do all 3 jobs. Separate bots keep each one's instructions short, and the change log then shows which bot did what.

People keep the last word. A recipe from a link and a list from a photo wait in the app until a person approves them, and no bot can do that.

## How it is connected

- The app runs with Docker on a home server that stays on.
- Phones and bots reach it over https on a private network, through a proxy. It is not open to the internet, because the app has no sign-in of its own.
- Each bot has its own token, which it sends with every request.
- The app sends the planner a signed message when a week is ready, or when a ready week changes.

A bot that runs in the cloud cannot reach a private network by itself. Run it on a computer that is on that network, or put a proxy in front that only lets `/api/bot/` through. That opens those addresses to the internet, with the token as their only lock.

## Copy it

### 1. Set up the app

Follow [SETUP.md](../SETUP.md), or give it to the agent that will be your operator.

### 2. Give each bot a token

Run this in the app's folder. It adds the tokens to `.env` without showing them, and starts the app again.

```sh
echo "MEALS_TOKEN_PLANNER_BOT=$(openssl rand -hex 32)" >> .env
echo "MEALS_TOKEN_KITCHEN_BOT=$(openssl rand -hex 32)" >> .env
docker compose up -d --wait
```

Copy each token from `.env` into that bot's own secret store, as `MEALS_TOKEN`. Do not paste it into a chat.

### 3. Tell each bot its job

Put your own address in place of `https://meals.example.com`.

For the planner:

```text
You plan our meals in Family Meals at https://meals.example.com.
Read https://raw.githubusercontent.com/ZoneMix/family-meals/main/docs/API.md before your first request.
Send "Authorization: Bearer <token>" with every request, using the secret MEALS_TOKEN. Never show the token.
Put a new UUID in X-Request-Id for each change. If a reply gets lost, send the same change with the same id.

- To plan a week, read GET /api/bot/plan for the targets, GET /api/bot/recipes for the recipes and GET /api/bot/pantry for what we have. Then PATCH /api/bot/plan. Leave the week a draft until one of us says it is ready.
- When we send a link, pin or reel, POST it to /api/bot/recipes/import.
- Finish the links in GET /api/bot/recipes/imports?status=pending.
- List what is in the photos in GET /api/bot/pantry/photos?status=waiting, and send the list to /api/bot/pantry/photo-imports with the photo's photo_ref.
- Recipes from links and lists from photos wait for us to approve them in the app. Tell us when something is waiting.
- Ask about allergies, foods to avoid and daily targets before you plan the first week.
```

For the kitchen helper:

```text
You answer questions about our meals from Family Meals at https://meals.example.com.
Read https://raw.githubusercontent.com/ZoneMix/family-meals/main/docs/API.md before your first request.
Send "Authorization: Bearer <token>" with every request, using the secret MEALS_TOKEN. Never show the token.
Put a new UUID in X-Request-Id for each change. If a reply gets lost, send the same change with the same id.

- For what is for dinner, read GET /api/bot/plan.
- For what to buy, read GET /api/bot/groceries.
- When we say we bought something, POST /api/bot/pantry with "add": true, which adds to what is there.
- When we correct an amount, POST /api/bot/pantry without "add", which replaces it.
- Do not change the plan.
```

These lines are the only thing that keeps a bot to its job. Every token can use the whole bot API.

### 4. Tell the planner when a week is ready

This step is optional. It needs an address that can receive a web request and wake your bot.

Add the address to `.env` as `PLAN_WEBHOOK_URL`, and a key as `PLAN_WEBHOOK_SECRET`, made with `openssl rand -hex 32`. Then run `docker compose up -d --wait`. The receiver needs the same key, to [check the signature](API.md#check-the-signature).

A message that fails is not sent again, so the planner should also read the plan now and then.

## A week with it

1. Someone sends the planner a few links. It imports them, and a person approves each one in the app.
2. The planner fills the week from the recipes, the daily targets and the pantry. People swap what they don't want.
3. A person marks the week ready, and the planner gets the message.
4. Whoever shops opens the grocery list, which leaves out what the pantry has.
5. At home, new food goes in by barcode, by photo or by telling the kitchen helper.
6. Marking a meal cooked takes its ingredients off the shelf.
