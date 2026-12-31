import { AppError } from "./errors";

type Problem = { field: string; message: string };
type TextRule = { max?: number; fallback?: string };
type NumberRule = { min?: number; max?: number; fallback?: number };

/** Reads fields from a request and collects every problem, so one reply names them all. */
export class Fields {
  private readonly problems: Problem[] = [];

  constructor(private readonly source: Record<string, unknown>) {}

  has(field: string): boolean {
    return this.source[field] !== undefined;
  }

  raw(field: string): unknown {
    return this.source[field];
  }

  problem(field: string, message: string): void {
    this.problems.push({ field, message });
  }

  text(field: string, { max = 200, fallback }: TextRule = {}): string {
    const value = this.source[field];
    if ((value === undefined || value === null) && fallback !== undefined) return fallback;
    if (typeof value !== "string") this.problem(field, "has to be text");
    else if (value.trim() === "" && fallback === undefined) this.problem(field, "cannot be empty");
    else if (value.length > max) this.problem(field, `has to be ${max} characters or fewer`);
    else return value.trim();
    return "";
  }

  optionalText(field: string, max = 500): string | null {
    return this.text(field, { max, fallback: "" }) || null;
  }

  number(field: string, { min = 0, max = 1_000_000, fallback }: NumberRule = {}): number {
    const value = this.source[field];
    if ((value === undefined || value === null) && fallback !== undefined) return fallback;
    if (typeof value === "number" && Number.isFinite(value) && value >= min && value <= max) return value;
    this.problem(field, `has to be a number from ${min} to ${max}`);
    return min;
  }

  flag(field: string, fallback = false): boolean {
    const value = this.source[field];
    if (value === undefined || value === null) return fallback;
    if (typeof value !== "boolean") this.problem(field, "has to be true or false");
    return value === true;
  }

  oneOf<const T extends string>(field: string, choices: readonly [T, ...T[]], fallback?: T): T {
    const value = this.source[field];
    if ((value === undefined || value === null) && fallback !== undefined) return fallback;
    const found = choices.find((choice) => choice === value);
    if (found === undefined) this.problem(field, `has to be one of ${choices.join(", ")}`);
    return found ?? choices[0];
  }

  list(field: string, max: number): unknown[] {
    const value = this.source[field];
    if (Array.isArray(value) && value.length > 0 && value.length <= max) return value;
    this.problem(field, `has to be a list of 1 to ${max}`);
    return [];
  }

  object(field: string): Record<string, unknown> {
    const value = this.source[field];
    if (isObject(value)) return value;
    this.problem(field, "has to be an object");
    return {};
  }

  /** Reads one object inside a list or a field, with its problems named by their full path. */
  within<T>(path: string, value: unknown, read: (fields: Fields) => T): T {
    const inner = new Fields(isObject(value) ? value : {});
    if (!isObject(value)) this.problem(path, "has to be an object");
    const result = read(inner);
    if (isObject(value)) for (const { field, message } of inner.problems) this.problem(`${path}.${field}`, message);
    return result;
  }

  done(): void {
    if (this.problems.length === 0) return;
    const summary = this.problems.map(({ field, message }) => `${field} ${message}`).join("; ");
    throw new AppError(422, "invalid", `Fix these fields: ${summary}.`, { problems: this.problems });
  }
}

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function numberParam(url: URL, name: string, max = 100_000): number | null {
  const raw = url.searchParams.get(name);
  if (raw === null || raw === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > max) {
    throw new AppError(422, "invalid", `${name} has to be a number from 0 to ${max}.`);
  }
  return value;
}

export function choiceParam<const T extends string>(url: URL, name: string, choices: readonly T[]): T | null {
  const raw = url.searchParams.get(name);
  if (raw === null || raw === "") return null;
  const found = choices.find((choice) => choice === raw);
  if (found === undefined) throw new AppError(422, "invalid", `${name} has to be one of ${choices.join(", ")}.`);
  return found;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function requireUuid(id: string, what: string): string {
  if (!UUID.test(id)) throw new AppError(404, "not_found", `There is no ${what} with that id.`);
  return id;
}
