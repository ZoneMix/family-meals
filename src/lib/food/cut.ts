/** The first `max` characters. Half of an emoji, from the cut or from the sender, is dropped because Postgres refuses it. */
export const cutText = (text: string, max: number): string => text.slice(0, max).replace(/\p{Surrogate}/gu, "");
