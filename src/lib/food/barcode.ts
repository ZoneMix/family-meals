/** The last digit follows from the others, counted from the right with weights 3 and 1. */
function isComplete(code: string): boolean {
  const sum = [...code].reverse().reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
  return sum % 10 === 0;
}

/** Small packs carry a UPC with its zeros left out. The seventh digit says where they go. */
function withZeros(short: string): string {
  const digits = short.slice(1, 7);
  const rule = Number(digits[5]);
  const middle =
    rule <= 2 ? `${digits.slice(0, 2)}${rule}0000${digits.slice(2, 5)}`
    : rule === 3 ? `${digits.slice(0, 3)}00000${digits.slice(3, 5)}`
    : rule === 4 ? `${digits.slice(0, 4)}00000${digits[4]}`
    : `${digits.slice(0, 5)}0000${rule}`;
  return `${short[0]}${middle}${short[7]}`;
}

/**
 * The numbers of 13 or 8 digits a product can be filed under, the likelier first. There are 2 when 8 digits
 * pass both as a code of their own and as a short UPC, and none when this is not a whole product barcode.
 */
export function filedUnder(text: string): string[] {
  const code = text.replace(/[\s-]/g, "");
  if (/^\d{12,13}$/.test(code)) return isComplete(code) ? [code.padStart(13, "0")] : [];
  if (!/^\d{8}$/.test(code)) return [];
  const long = /^[01]/.test(code) ? withZeros(code) : null;
  return [...(isComplete(code) ? [code] : []), ...(long !== null && isComplete(long) ? [`0${long}`] : [])];
}

export const readBarcode = (text: string): string | null => filedUnder(text)[0] ?? null;
