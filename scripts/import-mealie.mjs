// Copies recipes and photos from Mealie into the book. It only ever reads from Mealie.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { photosFolder } from "../src/lib/images.ts";
import { importMealie } from "./mealie/import.ts";

const setting = (name) => process.env[name]?.trim() ?? "";
if (setting("DATABASE_URL") === "" && setting("MEALS_DATA_DIR") === "") {
  console.error("import: set DATABASE_URL, or MEALS_DATA_DIR for a database in a local folder");
  process.exit(1);
}

if (setting("MEALIE_BASE_URL") === "") {
  console.error("import: set MEALIE_BASE_URL to the address of your Mealie, such as https://recipes.example.com");
  process.exit(1);
}

if (setting("PHOTOS_DIR") === "") console.error(`import: photos go into ${photosFolder()}. Set PHOTOS_DIR if the app keeps them elsewhere.`);

try {
  const canvasFile = setting("CANVAS_FILE");
  const hasCanvas = canvasFile !== "" && existsSync(canvasFile);
  if (canvasFile !== "" && !hasCanvas) console.error(`import: ${canvasFile} is not there, so only Mealie is read`);
  const summary = await importMealie({
    baseUrl: setting("MEALIE_BASE_URL"),
    photosDir: photosFolder(),
    canvas: hasCanvas ? await readFile(canvasFile, "utf8") : null,
  });
  console.log(JSON.stringify(summary));
  process.exit(0);
} catch (error) {
  console.error("import failed, and no recipe was changed:", error instanceof Error ? error.message : "unknown error");
  process.exit(1);
}
