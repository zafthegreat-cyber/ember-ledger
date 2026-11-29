// Browser-only: decodes a card photo on this device and returns its picture print
// (cardPicturePrint.mjs) as "print|turned print", so a card shown upside down still
// matches. The photo itself never leaves this function.
import { cardPicturePrint } from "./cardPicturePrint.mjs";

const SAMPLE_WIDTH = 240;

export async function fingerprintCardFile(file) {
  if (!file || typeof document === "undefined") return "";
  let bitmap = null;
  let url = "";
  try {
    let source;
    if (typeof createImageBitmap === "function") {
      bitmap = await createImageBitmap(file);
      source = bitmap;
    } else {
      url = URL.createObjectURL(file);
      source = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = url;
      });
    }
    const width = source.width;
    const height = source.height;
    if (!width || !height) return "";
    // Cards are portrait; turn a landscape photo upright before sampling.
    const rotate = width > height * 1.15;
    const outW = SAMPLE_WIDTH;
    const outH = Math.round(SAMPLE_WIDTH * (rotate ? width / height : height / width));
    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (rotate) {
      context.translate(outW, 0);
      context.rotate(Math.PI / 2);
      context.drawImage(source, 0, 0, outH, outW);
    } else {
      context.drawImage(source, 0, 0, outW, outH);
    }
    const { data } = context.getImageData(0, 0, outW, outH);
    const upright = cardPicturePrint(data, outW, outH);
    const turned = cardPicturePrint(data, outW, outH, { turned: true });
    return upright ? [upright, turned].filter(Boolean).join("|") : "";
  } catch {
    return "";
  } finally {
    bitmap?.close?.();
    if (url) URL.revokeObjectURL(url);
  }
}
