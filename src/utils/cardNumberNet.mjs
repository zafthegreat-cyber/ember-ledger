// The card-number reader (Dec 13 2026, owner: "keep improving the scanner"). The text reader is
// made for pages of text and misses a card's small slanted number ("158/185" came out as "15")
// even when the cut holds nothing else. This is a very small neural network that knows only
// card numbers: 0-9 and "/". It was trained on the number strips of the owner's own scanned
// cards, roughened like phone pictures (blur, tilt, glare, shade, noise).
//
// It looks at the two bottom corners of the card at every height, and for each height says what
// number is printed there and how likely that is. What is known about real sets (there are sets
// of 088 and 108 cards, none of 080) then settles near misses.
//
// Pure: pixels in, numbers out. cardNumberNet.worker.js runs it beside the text reader.
// The numbers it was trained to, in src/data/generated/cardNumberNet.json, hold no pictures.

export const CARD_NUMBER_NET = Object.freeze({
  // The network was trained on cards drawn this many pixels tall.
  cardHeight: 1120,
  // Where numbers are printed, as fractions of the card picture: bottom left on current cards,
  // bottom right on older ones.
  corners: Object.freeze([[0.05, 0.37], [0.67, 0.98]]),
  rows: Object.freeze([0.865, 0.99]),
  // At least this sure, the number is taken as read. Below it, the likeliest are only clues.
  sure: 0.6,
  clue: 0.04,
});

const CHARACTERS = " 0123456789/"; // the first is "nothing here"
const CLASSES = CHARACTERS.length;
const LOW = -1e30;
const addLogs = (a, b) => { const [high, low] = a < b ? [b, a] : [a, b]; return low < -1e29 ? high : high + Math.log1p(Math.exp(low - high)); };

const bytesOf = (text) => Uint8Array.from(atob(text), (ch) => ch.charCodeAt(0));
const floatsOf = (text) => new Float32Array(bytesOf(text).buffer);

/** The network's layers, from its packed file: whole-number weights, one scale for each output. */
export function unpackNumberNet(packed) {
  const whole = new Int8Array(bytesOf(packed.weights).buffer);
  const scales = floatsOf(packed.scales);
  const biases = floatsOf(packed.biases);
  let at = 0, out = 0;
  const layers = packed.layers.map((layer) => {
    if (layer.t !== "conv" && layer.t !== "each") return layer;
    const perOutput = (layer.t === "conv" ? layer.i : 1) * layer.kh * layer.kw;
    const weights = new Float32Array(layer.o * perOutput);
    for (let o = 0; o < layer.o; o += 1) for (let k = 0; k < perOutput; k += 1) weights[o * perOutput + k] = whole[at + o * perOutput + k] * scales[out + o];
    const bias = biases.slice(out, out + layer.o);
    at += weights.length;
    out += layer.o;
    return { ...layer, weights, bias };
  });
  return { layers };
}

/** Each colour against its own surroundings, so shade, glare and foil colour matter less. Three planes in, three out. */
export function localContrast(planes, height, width, reachY = 14, reachX = 28) {
  const size = height * width, wide = width + 1;
  const out = new Float32Array(3 * size), spread = new Float32Array(size);
  const sums = new Float64Array((height + 1) * wide), squares = new Float64Array((height + 1) * wide);
  const integrate = (valueAt, withSquares) => {
    for (let y = 0; y < height; y += 1) {
      let sum = 0, square = 0;
      for (let x = 0; x < width; x += 1) {
        const value = valueAt(y * width + x), at = (y + 1) * wide + x + 1;
        sum += value;
        sums[at] = sums[at - wide] + sum;
        if (withSquares) { square += value * value; squares[at] = squares[at - wide] + square; }
      }
    }
  };
  const around = (then) => {
    for (let y = 0; y < height; y += 1) {
      const top = Math.max(0, y - reachY) * wide, bottom = Math.min(height, y + reachY + 1) * wide;
      for (let x = 0; x < width; x += 1) {
        const left = Math.max(0, x - reachX), right = Math.min(width, x + reachX + 1);
        then(y * width + x, top, bottom, left, right, ((bottom - top) / wide) * (right - left));
      }
    }
  };
  integrate((i) => 0.299 * planes[i] + 0.587 * planes[size + i] + 0.114 * planes[2 * size + i], true);
  around((i, top, bottom, left, right, count) => {
    const mean = (sums[bottom + right] - sums[top + right] - sums[bottom + left] + sums[top + left]) / count;
    const square = (squares[bottom + right] - squares[top + right] - squares[bottom + left] + squares[top + left]) / count;
    spread[i] = Math.sqrt(Math.max(0, square - mean * mean)) + 6;
  });
  for (let colour = 0; colour < 3; colour += 1) {
    const base = colour * size;
    integrate((i) => planes[base + i], false);
    around((i, top, bottom, left, right, count) => {
      const mean = (sums[bottom + right] - sums[top + right] - sums[bottom + left] + sums[top + left]) / count;
      out[base + i] = (planes[base + i] - mean) / spread[i];
    });
  }
  return out;
}

/** Runs the network. x is three planes; the answer is a score for every character at every row and column. */
export function runNumberNet(net, x, height, width) {
  let channels = 3, H = height, W = width, values = x;
  for (const layer of net.layers) {
    if (layer.t === "relu") { for (let i = 0; i < values.length; i += 1) if (values[i] < 0) values[i] = 0; continue; }
    if (layer.t === "pool") {
      const oh = Math.floor(H / 2), ow = Math.floor(W / layer.w), out = new Float32Array(channels * oh * ow);
      let q = 0;
      for (let c = 0; c < channels; c += 1) {
        for (let r = 0; r < oh; r += 1) {
          let a = (c * H + r * 2) * W, b = a + W;
          for (let k = 0; k < ow; k += 1, q += 1, a += layer.w, b += layer.w) {
            let best = values[a] > values[b] ? values[a] : values[b];
            if (layer.w === 2) { if (values[a + 1] > best) best = values[a + 1]; if (values[b + 1] > best) best = values[b + 1]; }
            out[q] = best;
          }
        }
      }
      values = out; H = oh; W = ow;
      continue;
    }
    const { kh, kw, ph = 0, pw = 0, weights: P, bias } = layer;
    const h = H + 2 * ph, w = W + 2 * pw;
    let X = values;
    if (ph || pw) {
      X = new Float32Array(channels * h * w);
      for (let c = 0; c < channels; c += 1) for (let r = 0; r < H; r += 1) X.set(values.subarray((c * H + r) * W, (c * H + r + 1) * W), (c * h + r + ph) * w + pw);
    }
    const oh = h - kh + 1, ow = w - kw + 1, n = oh * ow, Y = new Float32Array(layer.o * n);
    for (let o = 0; o < layer.o; o += 1) {
      const at = o * n;
      Y.fill(bias[o], at, at + n);
      if (layer.t === "each") { // one small filter for each channel
        for (let m = 0; m < kh; m += 1) {
          for (let q = 0; q < kw; q += 1) {
            const a = P[(o * kh + m) * kw + q];
            for (let r = 0; r < oh; r += 1) { const y0 = at + r * ow, x0 = (o * h + r + m) * w + q; for (let k = 0; k < ow; k += 1) Y[y0 + k] += a * X[x0 + k]; }
          }
        }
      } else if (kh === 1 && kw === 1) { // four inputs at a time
        for (let i = 0; i < layer.i; i += 4) {
          const p = o * layer.i + i, a = P[p], b = P[p + 1], c = P[p + 2], d = P[p + 3];
          const x0 = i * n, x1 = x0 + n, x2 = x1 + n, x3 = x2 + n;
          for (let k = 0; k < n; k += 1) Y[at + k] += a * X[x0 + k] + b * X[x1 + k] + c * X[x2 + k] + d * X[x3 + k];
        }
      } else { // 3 x 3
        for (let i = 0; i < layer.i; i += 1) {
          const p = (o * layer.i + i) * 9;
          const a = P[p], b = P[p + 1], c = P[p + 2], d = P[p + 3], e = P[p + 4], f = P[p + 5], g = P[p + 6], l = P[p + 7], m = P[p + 8];
          for (let r = 0; r < oh; r += 1) {
            const y0 = at + r * ow, r0 = (i * h + r) * w, r1 = r0 + w, r2 = r1 + w;
            for (let k = 0; k < ow; k += 1) Y[y0 + k] += a * X[r0 + k] + b * X[r0 + k + 1] + c * X[r0 + k + 2] + d * X[r1 + k] + e * X[r1 + k + 1] + f * X[r1 + k + 2] + g * X[r2 + k] + l * X[r2 + k + 1] + m * X[r2 + k + 2];
          }
        }
      }
    }
    values = Y; channels = layer.o; H = oh; W = ow;
  }
  return { scores: values, rows: H, columns: W };
}

// What a printed number looks like while it is being spelled out: 1-3 digits, "/", 2-3 digits.
const couldBeNumber = (text) => /^\d{1,3}(?:\/\d{0,3})?$/.test(text);
const isNumber = (text) => /^\d{1,3}\/\d{2,3}$/.test(text);

/**
 * The likeliest numbers along one row of the network's answer. chances holds the log chance of
 * each character at each column; a character may stretch over several columns, with "nothing"
 * between two of the same. Returns [{ number, score }], score being the log chance of the number.
 */
export function numbersInRow(chances, columns, width = 16) {
  let kept = new Map([["", [0, LOW]]]); // text so far -> [log chance ending in "nothing", ending in its last character]
  for (let t = 0; t < columns; t += 1) {
    const at = t * CLASSES, next = new Map();
    const put = (text, blank, char) => {
      const entry = next.get(text);
      if (!entry) { next.set(text, [blank, char]); return; }
      entry[0] = addLogs(entry[0], blank);
      entry[1] = addLogs(entry[1], char);
    };
    for (const [text, [blank, char]] of kept) {
      const either = addLogs(blank, char);
      const last = text ? CHARACTERS.indexOf(text[text.length - 1]) : 0;
      put(text, either + chances[at], last ? char + chances[at + last] : LOW);
      for (let c = 1; c < CLASSES; c += 1) {
        if (chances[at + c] < -9) continue;
        const longer = text + CHARACTERS[c];
        if (couldBeNumber(longer)) put(longer, LOW, (c === last ? blank : either) + chances[at + c]);
      }
    }
    kept = new Map([...next].map((entry) => [entry, addLogs(entry[1][0], entry[1][1])]).sort((a, b) => b[1] - a[1]).slice(0, width).map(([entry]) => entry));
  }
  return [...kept].filter(([text]) => isNumber(text)).map(([number, [blank, char]]) => ({ number, score: addLogs(blank, char) })).sort((a, b) => b.score - a.score);
}

/** Every number seen in one corner picture: { data (RGBA), width, height }. */
export function numbersInPixels(net, { data, width, height } = {}) {
  if (!data || width < 40 || height < 28) return [];
  const size = width * height, planes = new Float32Array(3 * size);
  for (let i = 0, p = 0; p < size; i += 4, p += 1) { planes[p] = data[i]; planes[size + p] = data[i + 1]; planes[2 * size + p] = data[i + 2]; }
  const { scores, rows, columns } = runNumberNet(net, localContrast(planes, height, width), height, width);
  const found = [];
  const chances = new Float64Array(columns * CLASSES);
  for (let r = 0; r < rows; r += 1) {
    let inked = 0;
    for (let t = 0; t < columns; t += 1) {
      let top = -Infinity, total = 0;
      for (let c = 0; c < CLASSES; c += 1) top = Math.max(top, scores[(c * rows + r) * columns + t]);
      for (let c = 0; c < CLASSES; c += 1) total += Math.exp(scores[(c * rows + r) * columns + t] - top);
      const all = top + Math.log(total);
      for (let c = 0; c < CLASSES; c += 1) chances[t * CLASSES + c] = scores[(c * rows + r) * columns + t] - all;
      if (chances[t * CLASSES] < -1.2) inked += 1;
    }
    // A printed number is at least four characters long.
    if (inked >= 4) for (const hit of numbersInRow(chances, columns).slice(0, 12)) found.push({ ...hit, row: r });
  }
  return found;
}

const totalsOf = (text = "") => new Map(String(text).split(" ").filter(Boolean).map((entry) => { const [total, top] = entry.split(":"); return [total, Number(top)]; }));

/**
 * How well a number fits what real sets print, as a log chance to add to what was seen.
 * totals lists each set size as printed with the highest number in it ("088:124"): English
 * sets, then the sizes only Japanese sets have. A size nobody knows may be a set newer than
 * this list: it costs a lot, and a clear read still gets through.
 */
export function printedNumberPrior(number = "", totals = { english: new Map(), japanese: new Map() }) {
  const [own = "", total = ""] = String(number).split("/");
  const value = Number(own);
  if (!value) return -8;
  // "033/102" and "61/088": zeros in front go with a total as long as the number.
  const uneven = (own[0] === "0" || total[0] === "0") && own.length !== total.length ? -3 : 0;
  const english = totals.english.get(total), japanese = totals.japanese.get(total);
  const fits = [-5];
  if (english) fits.push(value <= english ? 0 : -4);
  if (japanese) fits.push(value <= japanese ? -2.5 : -6);
  return Math.max(...fits) + uneven;
}

/**
 * Weighs every number seen against the others. Returns [{ number, sure, seen }], best first:
 * sure is the chance that it is the card's number, seen what the picture alone said.
 */
export function settleNumbers(found = [], totals) {
  const best = new Map();
  for (const { number, score } of found) {
    const weight = score + printedNumberPrior(number, totals);
    const known = best.get(number);
    if (!known || weight > known.weight) best.set(number, { number, weight, seen: Math.exp(score) });
  }
  const list = [...best.values()].sort((a, b) => b.weight - a.weight);
  const all = list.reduce((sum, entry) => sum + Math.exp(entry.weight), 0) + 0.02; // 0.02: none of them
  return list.slice(0, 8).map(({ number, weight, seen }) => ({ number, sure: Math.exp(weight) / all, seen }));
}

/** A reader over the packed network: pictures of a card's corners in, numbers out. */
export function createNumberReader(packed) {
  const net = unpackNumberNet(packed);
  const totals = { english: totalsOf(packed.totals?.english), japanese: totalsOf(packed.totals?.japanese) };
  return (pictures = []) => settleNumbers(pictures.flatMap((picture) => numbersInPixels(net, picture)), totals);
}
