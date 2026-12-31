import { AppError } from "./errors";

const DAY = 86_400_000;
const iso = (date: Date) => date.toISOString().slice(0, 10);

function mondayOf(date: Date): string {
  const back = (date.getUTCDay() + 6) % 7;
  return iso(new Date(date.getTime() - back * DAY));
}

/** The household's time zone, or the server's own when none is set or nobody knows the one that is. */
export function readZone(): { timeZone: string | undefined; problems: string[] } {
  const timeZone = process.env.MEALS_TIMEZONE?.trim() || undefined;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone });
    return { timeZone, problems: [] };
  } catch {
    return { timeZone: undefined, problems: ["MEALS_TIMEZONE is not a time zone such as America/Chicago, so the server's own is used."] };
  }
}

/** The Monday of the week it is at home, which late on a Sunday is not the week it is in UTC. */
export function currentWeek(now = new Date()): string {
  const { timeZone } = readZone();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return mondayOf(new Date(`${today}T00:00:00Z`));
}

export function readWeek(value: unknown, now = new Date()): string {
  if (value === undefined || value === null || value === "") return currentWeek(now);
  const date = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null;
  if (!date || Number.isNaN(date.getTime()) || iso(date) !== value) {
    throw new AppError(422, "bad_week", "week_start has to be a date such as 2027-01-04.");
  }
  const monday = mondayOf(date);
  if (monday !== value) throw new AppError(422, "bad_week", `week_start has to be a Monday. That week starts ${monday}.`);
  return monday;
}
