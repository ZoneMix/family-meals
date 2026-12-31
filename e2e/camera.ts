import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LEFT = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
/** Which of the 6 left digits are mirrored spells out the first digit. */
const PARITY = ["000000", "001011", "001101", "001110", "010011", "011001", "011100", "010101", "010110", "011010"];
const flip = (bars: string) => [...bars].map((bar) => (bar === "1" ? "0" : "1")).join("");
const bars = (digit: string | undefined) => LEFT[Number(digit)] ?? "";

/** The 95 stripes of an EAN-13 barcode, 1 for black. */
function stripes(code: string): string {
  const parity = PARITY[Number(code[0])] ?? "";
  const left = [...code.slice(1, 7)].map((digit, index) => (parity[index] === "1" ? [...flip(bars(digit))].reverse().join("") : bars(digit)));
  const right = [...code.slice(7)].map((digit) => flip(bars(digit)));
  return `101${left.join("")}01010${right.join("")}101`;
}

/** A short film of a barcode, for Chrome to play as its camera. */
export function filmOf(code: string): string {
  const [width, height, bar] = [640, 480, 4];
  const black = stripes(code);
  const start = Math.round((width - black.length * bar) / 2);
  const row = Buffer.from(Array.from({ length: width }, (_, x) => (black[Math.floor((x - start) / bar)] === "1" ? 16 : 235)));
  const blank = Buffer.alloc(width, 235);
  const picture = Buffer.concat(Array.from({ length: height }, (_, y) => (y > 120 && y < 360 ? row : blank)));
  const frame = Buffer.concat([Buffer.from("FRAME\n"), picture, Buffer.alloc((width * height) / 2, 128)]);
  const file = join(mkdtempSync(join(tmpdir(), "meals-film-")), "barcode.y4m");
  writeFileSync(file, Buffer.concat([Buffer.from(`YUV4MPEG2 W${width} H${height} F10:1 Ip A1:1 C420\n`), ...Array<Buffer>(5).fill(frame)]));
  return file;
}
