import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": new URL("./src", import.meta.url).pathname } },
  test: {
    include: ["tests/**/*.test.ts"],
    testTimeout: 20_000,
    // Each file starts its own database, which takes over 10 seconds on a busy machine.
    hookTimeout: 60_000,
    env: { MEALS_PEOPLE: "Alex, Sam", MEALS_KIDS: "Robin", MEALS_TIMEZONE: "America/Chicago" },
    fileParallelism: !process.env.DATABASE_URL,
  },
});
