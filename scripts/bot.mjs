// Calls the bot API from inside the container, so an agent on this computer never has to read a token.
const [bot = "", method = "GET", path = "plan", body, id] = process.argv.slice(2);
const variable = `MEALS_TOKEN_${bot.toUpperCase().replaceAll("-", "_")}`;
const token = process.env[variable]?.trim();
if (!token) {
  console.error(`bot: ${variable} is not set. An example is: node scripts/bot.mjs helper-bot GET plan`);
  process.exit(1);
}

if (id && !/^[A-Za-z0-9-]{16,64}$/.test(id)) {
  console.error("bot: the id at the end has to be 16 to 64 letters, digits or hyphens. Nothing was sent.");
  process.exit(1);
}

const address = `/api/bot/${path}`;
const response = await fetch(`http://127.0.0.1:${process.env.PORT || 3220}${address}`, {
  method,
  headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(id && { "x-request-id": id }) },
  body,
});
if (response.headers.get("content-type")?.startsWith("text/html")) {
  console.error(`bot: there is nothing at ${address}. docs/API.md lists the addresses.`);
} else {
  process.stdout.write(Buffer.from(await response.arrayBuffer()));
}
process.exitCode = response.ok ? 0 : 1;
