// The page's side of the card-number reader (see cardNumberNet.mjs): keeps one worker, hands it
// the two bottom corners of a card, and gives back the numbers it saw, surest first.
// It is a second opinion beside the text reader: if it cannot run, is slow or breaks, the answer
// is an empty list and the card is read as it was before. Pictures never leave the device.

const IDLE_MS = 120_000; // as long as the text reader stays loaded
const LONGEST_MS = 6_000;

let worker = null, idleTimer = 0, sequence = 0;
const waiting = new Map();

function close() {
  clearTimeout(idleTimer);
  worker?.terminate();
  worker = null;
  for (const finish of waiting.values()) finish([]);
  waiting.clear();
}

function open() {
  if (worker) return worker;
  worker = new Worker(new URL("./cardNumberNet.worker.js", import.meta.url), { type: "module", name: "Code 3 card numbers" });
  worker.onerror = (event) => { event.preventDefault?.(); close(); };
  worker.onmessageerror = close;
  worker.onmessage = ({ data }) => waiting.get(data?.id)?.(Array.isArray(data?.numbers) ? data.numbers : []);
  return worker;
}

function closeWhenIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (!waiting.size) close(); }, IDLE_MS);
}

const supported = () => typeof window !== "undefined" && typeof Worker === "function";

/** Load the number reader before the first card. Safe to call often. */
export function warmNumberReader() {
  if (!supported()) return;
  try { open().postMessage({ type: "warm" }); closeWhenIdle(); } catch { /* only a head start */ }
}

/** pictures: [{ data, width, height }] (RGBA). Answers [{ number, sure, seen }] and never fails. */
export function readCardNumbers(pictures = []) {
  const usable = pictures.filter((picture) => picture?.data?.length && picture.width && picture.height);
  if (!supported() || !usable.length) return Promise.resolve([]);
  return new Promise((resolve) => {
    const id = `numbers-${++sequence}`;
    let timer = 0;
    const finish = (numbers) => { clearTimeout(timer); waiting.delete(id); resolve(numbers); if (worker) closeWhenIdle(); };
    try {
      const reader = open();
      waiting.set(id, finish);
      // Too slow to be of use on this phone: end it, so the next card does not queue behind this one.
      timer = setTimeout(close, LONGEST_MS);
      reader.postMessage({ type: "read", id, pictures: usable }, usable.map((picture) => picture.data.buffer));
    } catch { finish([]); }
  });
}
