const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", deg: "°", frac12: "½", frac14: "¼", frac34: "¾", frasl: "/",
  ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", hellip: "…", times: "×", eacute: "é", egrave: "è",
  ntilde: "ñ", ccedil: "ç", uuml: "ü", ouml: "ö", auml: "ä", aacute: "á", iacute: "í", oacute: "ó", uacute: "ú",
};

function character(code: number): string {
  const isText = code > 31 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
  return isText ? String.fromCodePoint(code) : " ";
}

const decoded = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,8}\d{0,2}));/gi, (whole, decimal?: string, hex?: string, name?: string) =>
    name !== undefined ? (NAMED[name] ?? whole) : character(decimal !== undefined ? Number(decimal) : Number.parseInt(hex ?? "", 16)),
  );

/** Control characters, and the marks that make the letters after them read in another direction. */
const UNSEEN = /[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;

/** The words in a piece of HTML. Sites often encode it twice, as in &amp;frac12;. */
export const plainText = (html: string): string =>
  decoded(decoded(html)).replace(/<\/?[a-z][^<>]*>/gi, " ").replace(UNSEEN, " ").replace(/\s+/g, " ").trim();
