# Set up Family Meals

These steps are for an agent setting the app up for someone, and they work by hand too. You need `git`, `openssl` and Docker with Compose, on macOS, Linux or WSL. Pick a computer that stays on, because phones reach the app through it.

If Docker is missing, ask the person before you install it.

## Before you start

Ask the person these questions in 1 message. Use the default for anything they skip.

| Question | Default |
| --- | --- |
| Who will use the app? First names are enough. | Nobody, and changes are then not signed with a name |
| Which children only need daily targets? | None |
| Which stores do you shop at? | Costco, Walmart, Target |
| How many servings is each planned meal? | 2 |
| Which time zone are you in? | The one this computer uses |

Keep to these 3 rules.

- **Never print a secret.** They are all in `.env`. Do not show that file, and do not run `docker compose config`, which prints them too.
- **Never open the app to other machines without a sign-in in front.** It has none of its own, so anyone who reaches it can change everything.
- **Never replace a `.env` that is already there.** The app has then been set up before, and a new password would lock it out of its own database. Go to [Update](#update) instead.

## 1. Get the code

```sh
git clone https://github.com/ZoneMix/family-meals.git
cd family-meals
```

## 2. Write the settings

Put the person's answers in place of the examples. `HELPER_BOT` is the name your own changes are signed with. An agent can put its own there, such as `CLAUDE_BOT`, and has to use it in the later steps too. The command stops with an error if `.env` is already there.

```sh
(
  set -C
  umask 077
  {
    echo "MEALS_PEOPLE=Alex, Sam"
    echo "MEALS_KIDS="
    echo "MEALS_STORES=Costco, Walmart, Target"
    echo "MEALS_SERVINGS=2"
    echo "MEALS_TIMEZONE=America/Chicago"
    echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)"
    echo "MEALS_TOKEN_HELPER_BOT=$(openssl rand -hex 32)"
  } > .env
)
```

The [README](README.md#settings) lists the other settings. After a change to `.env`, run the next step again.

## 3. Start it

The first build takes a few minutes.

```sh
docker compose up -d --build --wait
```

## 4. Check it

```sh
curl -fsS http://127.0.0.1:3220/healthz
token=$(sed -n 's/^MEALS_TOKEN_HELPER_BOT=//p' .env)
curl -fsS -o /dev/null -w '%{http_code}\n' -H "Authorization: Bearer $token" http://127.0.0.1:3220/api/bot/plan
```

The first answer has `"ok":true`, and the second is `200`. If not, `docker compose logs --tail 50 app` says why. When port 3220 is taken, change the first `3220` under `ports` in `compose.yaml`, and use the new number from here on.

## 5. Open it on a phone

The app now answers on this computer only. Ask the person which of these they want.

- **They use Tailscale.** `tailscale serve --bg 3220` prints an https address that only devices on their tailnet can open. Linux needs `sudo` for it. Do not use `tailscale funnel`, which is open to the internet.
- **They have a proxy with https and a sign-in.** Point it at `http://127.0.0.1:3220`. Let `/api/bot/` and `/healthz` through without the sign-in, because bots send their own token. Allow requests of 16 MB, for pantry photos.
- **Neither.** Leave it on this computer, at `http://127.0.0.1:3220`. Do not forward a port or change the `127.0.0.1` in `compose.yaml`.

On the phone, open the address, pick a name at the top and add the page to the home screen. The barcode scanner needs the https address.

## 6. Add recipes

For recipes in Mealie, this copies them all and only reads from Mealie:

```sh
docker compose exec -e MEALIE_BASE_URL=https://recipes.example.com app node scripts/import-mealie.mjs
```

For recipes on websites, send each link to the bot API. The person then approves each one under "Add recipe".

```sh
token=$(sed -n 's/^MEALS_TOKEN_HELPER_BOT=//p' .env)
curl -fsS -X POST http://127.0.0.1:3220/api/bot/recipes/import \
  -H "Authorization: Bearer $token" -H "Content-Type: application/json" \
  -d '{"url":"https://www.example.com/a-recipe"}'
```

[docs/API.md](docs/API.md) covers what else an agent can do. It can plan the week, finish a link that had no recipe, and list what a pantry photo shows.

## When you are done

Tell the person the address to open and the folder the app is in. Show them how to update it and back it up. Say that `.env` in that folder holds the passwords, and whether you kept a copy of the bot's token.

## Update

```sh
git pull
docker compose up -d --build --wait
```

## Back up

```sh
docker compose exec -T db pg_dump -U meals meals > meals-backup.sql
docker compose cp app:/data/photos meals-photos
```

`docker compose down` stops the app and keeps its data. Adding `-v` deletes every recipe, plan and photo, so ask the person first.
