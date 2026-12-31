export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { settingProblems } = await import("./lib/settings");
  for (const problem of settingProblems()) console.error(`settings: ${problem}`);
}
