import type { ReaderOptions } from "zxing-wasm/reader";
import { readBarcode } from "@/lib/food/barcode";

const OPTIONS: ReaderOptions = { formats: ["EAN13", "EAN8", "UPCA", "UPCE"], maxNumberOfSymbols: 1 };
const PAUSE_MS = 120;
/** Wide enough for the thin bars of a small pack, and small enough to read several times a second. */
const READ_WIDTH = 1280;

/** Safari has no barcode reader of its own, so the app brings one. It comes from this server, not from a public one. */
async function loadReader() {
  const { prepareZXingModule, readBarcodes } = await import("zxing-wasm/reader");
  const file = new URL("zxing-wasm/reader/zxing_reader.wasm", import.meta.url).href;
  await prepareZXingModule({ overrides: { locateFile: () => file }, fireImmediately: true });
  return readBarcodes;
}

function refusal(error: unknown): Error {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError") return new Error("The camera is not allowed here. Allow it for this site in your phone's settings, or type the number.");
  if (name === "NotFoundError" || name === "OverconstrainedError") return new Error("No camera was found. Type the number instead.");
  if (name === "NotReadableError") return new Error("Another app is using the camera. Close it and try again, or type the number.");
  return new Error("The camera did not start. Try again, or type the number.");
}

function frameOf(video: HTMLVideoElement, context: CanvasRenderingContext2D): ImageData | null {
  const { videoWidth, videoHeight } = video;
  if (videoWidth === 0) return null;
  const scale = Math.min(1, READ_WIDTH / videoWidth);
  const width = Math.round(videoWidth * scale);
  const height = Math.round(videoHeight * scale);
  if (context.canvas.width !== width || context.canvas.height !== height) Object.assign(context.canvas, { width, height });
  context.drawImage(video, 0, 0, width, height);
  return context.getImageData(0, 0, width, height);
}

/** Shows the back camera in `video` until a barcode is read twice in a row or `signal` ends it. */
export async function scan(video: HTMLVideoElement, signal: AbortSignal): Promise<string | null> {
  // Browsers leave the camera out entirely on a page that did not come over https.
  if (!navigator.mediaDevices) throw new Error("The camera needs a secure address (https). Type the number instead.");
  const reader = loadReader();
  // Handled below. Without this, a refused camera would leave a failed download unheard.
  reader.catch(() => undefined);
  let stream: MediaStream | null = null;
  // iPhones pause the picture when the app is left and do not start it again.
  const resume = () => {
    if (document.visibilityState === "visible") void video.play().catch(() => undefined);
  };
  const release = () => stream?.getTracks().forEach((track) => track.stop());
  document.addEventListener("visibilitychange", resume);
  signal.addEventListener("abort", release);
  try {
    stream = await navigator.mediaDevices
      .getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } } })
      .catch((error: unknown) => { throw refusal(error); });
    if (signal.aborted) return null;
    video.srcObject = stream;
    await video.play().catch(() => undefined);
    const read = await reader.catch(() => { throw new Error("The barcode reader did not load. Try again, or type the number."); });
    const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    if (!context) throw refusal(null);
    for (let last: string | null = null; !signal.aborted; ) {
      // A phone can take the camera away while the app is left, and the picture then stands still.
      if (stream.getVideoTracks().every((track) => track.readyState === "ended")) throw new Error("The camera stopped. Try again, or type the number.");
      const frame = frameOf(video, context);
      const [found] = frame ? await read(frame, OPTIONS) : [];
      const code = found?.isValid ? readBarcode(found.text) : null;
      if (code !== null && code === last) return signal.aborted ? null : code;
      last = code ?? last;
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    }
    return null;
  } finally {
    document.removeEventListener("visibilitychange", resume);
    signal.removeEventListener("abort", release);
    release();
    if (video.srcObject === stream) video.srcObject = null;
  }
}
