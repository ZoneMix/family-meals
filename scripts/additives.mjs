// Writes src/lib/additives.json from the open list of food additives, with the European food
// safety agency's finding on how likely people are to get more than the safe daily amount.
import { writeFile } from "node:fs/promises";

const SOURCE = "https://static.openfoodfacts.org/data/taxonomies/additives.json";
const response = await fetch(SOURCE, { headers: { "user-agent": "FamilyMeals/0.1" } });
if (!response.ok) throw new Error(`${SOURCE} answered ${response.status}`);

const entries = Object.entries(await response.json()).flatMap(([id, entry]) => {
  const name = entry.name?.en?.replace(/^E\d+\w* - /, "");
  if (!/^en:e\d+[a-z]*$/.test(id) || !name || /^E\d/.test(name)) return [];
  const overexposure = entry.efsa_evaluation_overexposure_risk?.en?.replace("en:", "") ?? null;
  return [[id.slice(3), { name: name.charAt(0).toUpperCase() + name.slice(1), overexposure }]];
});
entries.sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }));
const lines = entries.map(([code, entry]) => `  ${JSON.stringify(code)}: ${JSON.stringify(entry)}`);
await writeFile(new URL("../src/lib/additives.json", import.meta.url), `{\n${lines.join(",\n")}\n}\n`);
console.log(`${entries.length} additives written`);
