// Module worker: runs the card-number reader (cardNumberNet.mjs) beside the text reader, so the
// camera and the rest of the screen keep moving. Loaded on the first card scan, never before.
import { createNumberReader } from "./cardNumberNet.mjs";
import packed from "../data/generated/cardNumberNet.json";

let read = null;

self.onmessage = (event) => {
  const { id, type, pictures } = event.data || {};
  try {
    read ||= createNumberReader(packed);
    if (type === "read") self.postMessage({ id, numbers: read(Array.isArray(pictures) ? pictures : []) });
  } catch (error) {
    if (type === "read") self.postMessage({ id, numbers: [], error: String(error?.message || error) });
  }
};
