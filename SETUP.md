# Set up Family Meals

These steps are for an agent setting the app up for someone, and they work by hand too. Use a computer that stays on and starts Docker by itself, because phones reach the app through it. It needs `git`, `openssl` and Docker with Compose, on macOS, Linux or WSL.

Check that Docker is there and running with `docker compose version` and `docker info`. If it is not, ask the person before you install or start it.

## Before you start

Ask the person these questions in 1 message. Use the default for anything they skip.

| Question | Default |
| --- | --- |
| Who will use the app? First names are enough. | Nobody, and changes are then not signed with a name |
| Which children need daily targets but will not use the app? | None |
| Which stores do you shop at? | Costco, Walmart, Target |
| How many servings is each planned meal? | 2 |
| Which time zone are you in? | The one this computer uses |
| How should phones reach it? By Tailscale, by a proxy you already have, or not at all? | Not at all |
| Do you have recipes in Mealie? At which address? | No |
| If not, do you want 12 example recipes to start with? | No |

Keep to these 3 rules.

- **Never print a secret.** They are all in `.env`. No step needs you to read that file. Do not run `docker compose config`, which prints them too.
- **Never open the app to other machines without a sign-in in front.** It has none of its own, so anyone who reaches it can change everything.
- **Never set it up twice.** If `.env` is there, or `docker volume ls` shows `family-meals_database`, the app was set up before. A new password would lock it out of its own database, so go to [Update](#update) or ask the person. When a first setup stopped halfway, keep its `.env` and go on from step 3.

## 1. Get the code

Pick a folder that will stay, such as the person's home folder.

```sh
git clone https://github.com/ZoneMix/family-meals.git
cd family-meals
```

## 2. Write the settings

Put the person's answers in place of the examples. Accents, spaces and apostrophes are fine, but leave out `#`. The last line makes a bot called `helper-bot`, which you act as in the later steps.

If port 3220 is taken, add a line such as `echo "MEALS_PORT=3221"` and use that number from here on.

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

The command stops with an error if `.env` is already there. The [README](README.md#settings) lists the other settings. After a change to `.env`, run the next step again.

## 3. Start it

The first build takes a few minutes.

```sh
docker compose up -d --build --wait
```

## 4. Check it

```sh
curl -fsS http://127.0.0.1:3220/healthz
docker compose exec -T app node scripts/bot.mjs helper-bot GET plan
docker compose logs app | grep settings: || true
```

The first answer has `"ok":true`. The second is this week's plan, with a target for each person. The third prints nothing, or names each setting to correct. If one fails, `docker compose logs --tail 50 app` says why.

## 5. Open it on a phone

The app now answers on this computer only, at `http://127.0.0.1:3220`.

- **By Tailscale.** Run `tailscale serve status` first, and ask before you replace anything it lists. Then `tailscale serve --bg 3220` prints an https address for the devices on their tailnet. It may first print a link the person has to open to allow that. Linux needs `sudo`. Being on the tailnet is then the only sign-in, so say that everyone they share it with can change everything. Never use `tailscale funnel`, which is open to the internet.
- **By a proxy with https and a sign-in.** Point it at `http://127.0.0.1:3220`. Let `/api/bot/` and `/healthz` through without the sign-in, because bots send their own token. Allow requests of 16 MB, for pantry photos.
- **Not at all.** Leave it as it is. Do not forward a port or change the `127.0.0.1` in `compose.yaml`.

On the phone, open the address, pick a name at the top and add the page to the home screen. The barcode scanner needs the https address.

## 6. Add recipes

From Mealie, this copies every recipe and changes nothing there. It needs no token, because it reads the recipes Mealie shows to guests in its `home` group. If those are private, it stops with an error, and the person has to open them to guests or send you links instead. The address has to work from inside a container.

```sh
docker compose exec -T -e MEALIE_BASE_URL=https://recipes.example.com app node scripts/import-mealie.mjs
```

From a website, send the link. The person then approves the recipe under "Add recipe".

```sh
docker compose exec -T app node scripts/bot.mjs helper-bot POST recipes/import '{"url":"https://www.example.com/a-recipe"}'
```

To start with 12 example recipes, run this while the book is still empty. The app has no button to delete a recipe, so add them only when the person said yes.

```sh
docker compose exec -T app node scripts/example.mjs recipes
```

## 7. Keep helping

`scripts/bot.mjs` takes a method, an address after `/api/bot/`, and a JSON body, all from [docs/API.md](docs/API.md). For a photo, end the command with `> photo.jpg`. After the body you can add an id of 16 or more letters and digits. A change sent again with the same id is made once.

Agents can plan the week, finish a link that had no recipe, and list what a pantry photo shows. An agent on another computer needs the token, which the person copies from `.env` for it. [docs/BOTS.md](docs/BOTS.md) has a setup with several bots to copy.

```sh
docker compose exec -T app node scripts/bot.mjs helper-bot GET 'plan?week_start=2027-01-04'
docker compose exec -T app node scripts/bot.mjs helper-bot PATCH plan '{"week_start":"2027-01-04","slots":{"monDinner":"taco-night"}}'
```

A week holds a lunch and a dinner from Monday to Friday. Ask about allergies, foods to avoid and daily targets before you plan one.

## When you are done

Tell the person the address to open and the folder the app is in. Show them how to update it and back it up. Say that `.env` in that folder holds the passwords.

## Update

```sh
git pull
docker compose up -d --build --wait
```

## Back up

This makes a folder next to the app. Copy it to another disk, and keep it private, because it holds the passwords too.

```sh
backup="../family-meals-$(date +%Y-%m-%d-%H%M)"
mkdir "$backup"
docker compose exec -T db pg_dump -U meals meals > "$backup/meals.sql"
docker compose cp app:/data/photos "$backup/photos"
cp .env "$backup/"
```

`docker compose down` stops the app and keeps its data. Adding `-v` deletes every recipe, plan and photo, so ask the person first.
