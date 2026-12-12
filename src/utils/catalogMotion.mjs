const ZERO = Object.freeze({ pitch: 0, yaw: 0, x: 0, y: 0 });
const wrapped = value => ((value + 180) % 360 + 360) % 360 - 180;
const finite = value => typeof value === "number" && Number.isFinite(value);
const round = value => Math.abs(value) < .0005 ? 0 : Math.round(value * 1000) / 1000;
// A card tilts up to 12 degrees; the light does most of the travel. The soft
// curve answers small wrist movements clearly and eases in near the edge.
export const CATALOG_TILT_DEGREES = 12;
const TILT_SCALE = 20;
// Turning further than this re-centres the baseline, so a new way of holding
// the phone becomes the new "flat" instead of pinning the light to one edge.
const BASELINE_REACH = 40;
// Sensor readings shake a little; this smooths them over about 80 ms.
const SMOOTHING_MS = 80;

// Phone angles are relative to the first valid sample, never the user's location.
// Screen rotation keeps left/right tilt consistent in both landscape orientations.
export function catalogTiltFromOrientation(sample, baseline, angle = 0) {
  if (![sample?.beta, sample?.gamma, baseline?.beta, baseline?.gamma, angle].every(finite)) return null;
  const radians = angle * Math.PI / 180;
  const horizontal = wrapped(sample.gamma - baseline.gamma);
  const vertical = wrapped(sample.beta - baseline.beta);
  const x = Math.tanh((horizontal * Math.cos(radians) + vertical * Math.sin(radians)) / TILT_SCALE);
  const y = Math.tanh((vertical * Math.cos(radians) - horizontal * Math.sin(radians)) / TILT_SCALE);
  return { pitch: round(-y * CATALOG_TILT_DEGREES), yaw: round(x * CATALOG_TILT_DEGREES), x: round(x), y: round(y) };
}

// Moves the baseline only as far as needed to keep the phone within reach of it.
export function followCatalogBaseline(sample, baseline, reach = BASELINE_REACH) {
  if (![sample?.beta, sample?.gamma, baseline?.beta, baseline?.gamma].every(finite)) return baseline;
  const pull = value => Math.sign(value) * Math.max(0, Math.abs(value) - reach);
  const beta = pull(wrapped(sample.beta - baseline.beta)), gamma = pull(wrapped(sample.gamma - baseline.gamma));
  return beta || gamma ? { ...baseline, beta: baseline.beta + beta, gamma: baseline.gamma + gamma } : baseline;
}

// How far phone tilt turns and slides an item on screen. A card follows the
// phone like one held in the hand: it turns well past the light's 12 degrees and
// slides a little toward whichever side is tipped down. Boxes and photos keep
// the gentle turn. The light keeps using the controller's own angles.
export const PHONE_CARD_MOTION = Object.freeze({ turn: 30, drift: 14 });
export const PHONE_TILE_MOTION = Object.freeze({ turn: 20, drift: 4 });
// On a computer a card tile leans toward the mouse instead: the side under the
// pointer dips away, up to 14 degrees at the card's edge, with no slide.
export const POINTER_TILE_MOTION = Object.freeze({ turn: 14, drift: 0 });
export function phoneItemMotion(tilt, { turn = CATALOG_TILT_DEGREES, drift = 0 } = {}) {
  const x = finite(tilt?.x) ? Math.max(-1, Math.min(1, tilt.x)) : 0;
  const y = finite(tilt?.y) ? Math.max(-1, Math.min(1, tilt.y)) : 0;
  return { yaw: round(x * turn), pitch: round(-y * turn), driftX: round(x * drift), driftY: round(y * drift * .6) };
}

// One smoothing step toward the latest reading. Without a frame time (timer
// fallback, tests) it lands on the reading at once.
export function smoothCatalogTilt(current, target, elapsed) {
  if (!target) return current;
  const amount = finite(elapsed) && elapsed >= 0 ? 1 - Math.exp(-Math.min(elapsed, 100) / SMOOTHING_MS) : 1;
  const step = key => round(current[key] + (target[key] - current[key]) * amount);
  const next = { x: step("x"), y: step("y") };
  const settled = Math.abs(target.x - next.x) < .004 && Math.abs(target.y - next.y) < .004;
  const pose = settled ? { x: target.x, y: target.y } : next;
  const angle = (key, value) => settled && finite(target[key]) ? target[key] : round(value * CATALOG_TILT_DEGREES);
  return { pitch: angle("pitch", -pose.y), yaw: angle("yaw", pose.x), ...pose, settled };
}

// One controller/listener/frame serves every visible catalog item. Exporting the
// factory allows deterministic sensor-event tests without touching device APIs.
export function createCatalogMotionController({ window: target, document: page = target?.document } = {}) {
  const tiltListeners = new Set(), stateListeners = new Set();
  const coarse = target?.matchMedia?.("(any-pointer: coarse)");
  const reduced = target?.matchMedia?.("(prefers-reduced-motion: reduce)");
  const needsPermission = typeof target?.DeviceOrientationEvent?.requestPermission === "function";
  let permission = needsPermission ? "prompt" : "granted";
  let enabled = true, requesting = false, listening = false, watching = false;
  let baseline = null, queued = null, frame = null, lastPose = ZERO, hasSample = false, lastFrame = null;
  let cachedState;
  const supported = () => Boolean(target && "DeviceOrientationEvent" in target && coarse?.matches);
  const screenAngle = () => {
    const value = target?.screen?.orientation?.angle ?? target?.orientation ?? 0;
    return finite(value) ? value : 0;
  };
  const schedule = callback => target.requestAnimationFrame ? target.requestAnimationFrame(callback) : target.setTimeout(callback, 16);
  const cancel = id => target.cancelAnimationFrame ? target.cancelAnimationFrame(id) : target.clearTimeout(id);
  function getState() {
    const available = supported(), reduce = Boolean(reduced?.matches), hidden = Boolean(page?.hidden);
    const status = !available ? "unsupported" : reduce ? "reduced-motion" : requesting ? "requesting"
      : permission === "denied" ? "denied" : permission !== "granted" ? "permission-required"
      : !enabled ? "off" : hidden ? "paused" : hasSample && listening ? "active" : "ready";
    const next = { status, enabled: enabled && permission === "granted" && available && !reduce, permission };
    if (!cachedState || Object.keys(next).some(key => next[key] !== cachedState[key])) cachedState = Object.freeze(next);
    return cachedState;
  }
  function notifyState() { const state = getState(); for (const callback of stateListeners) callback(state); }
  function emit(pose) {
    if (Object.keys(ZERO).every(key => pose[key] === lastPose[key])) return;
    lastPose = Object.freeze({ ...pose });
    for (const callback of tiltListeners) callback(lastPose);
  }
  function reset() {
    baseline = null; queued = null; hasSample = false; lastFrame = null;
    if (frame !== null) { cancel(frame); frame = null; }
    emit(ZERO);
  }
  function orientation(event) {
    if (!finite(event.beta) || !finite(event.gamma) || !listening) return;
    const angle = screenAngle();
    if (!baseline || baseline.angle !== angle) {
      baseline = { beta: event.beta, gamma: event.gamma, angle };
      emit(ZERO);
    }
    if (!hasSample) { hasSample = true; notifyState(); }
    baseline = followCatalogBaseline(event, baseline);
    queued = catalogTiltFromOrientation(event, baseline, angle);
    if (frame === null) frame = schedule(step);
  }
  // Frames run only while the light is still catching up with the phone, so a
  // phone held still costs nothing between sensor readings.
  function step(time) {
    frame = null;
    if (!queued || !listening) return;
    const timed = finite(time);
    const next = smoothCatalogTilt(lastPose, queued, timed ? lastFrame === null ? 16 : time - lastFrame : undefined);
    lastFrame = timed ? time : null;
    emit({ pitch: next.pitch, yaw: next.yaw, x: next.x, y: next.y });
    if (next.settled) { queued = null; lastFrame = null; } else frame = schedule(step);
  }
  function reconcile() {
    const shouldListen = tiltListeners.size > 0 && supported() && !reduced?.matches
      && !page?.hidden && enabled && permission === "granted" && !requesting;
    if (shouldListen && !listening) {
      listening = true; baseline = null;
      target.addEventListener("deviceorientation", orientation, { passive: true });
    } else if (!shouldListen && listening) {
      listening = false; target.removeEventListener("deviceorientation", orientation);
      reset();
    }
    notifyState();
  }
  function reorient() { reset(); reconcile(); }
  const mediaWatch = (query, callback, add) => {
    if (query?.addEventListener) query[add ? "addEventListener" : "removeEventListener"]("change", callback);
    else query?.[add ? "addListener" : "removeListener"]?.(callback);
  };
  function watch() {
    if (watching || !target) return;
    watching = true;
    page?.addEventListener("visibilitychange", reconcile);
    target.addEventListener("orientationchange", reorient);
    target.screen?.orientation?.addEventListener?.("change", reorient);
    mediaWatch(coarse, reconcile, true); mediaWatch(reduced, reconcile, true);
  }
  function unwatchIfUnused() {
    if (tiltListeners.size || stateListeners.size || !watching) return;
    watching = false;
    page?.removeEventListener("visibilitychange", reconcile);
    target.removeEventListener("orientationchange", reorient);
    target.screen?.orientation?.removeEventListener?.("change", reorient);
    mediaWatch(coarse, reconcile, false); mediaWatch(reduced, reconcile, false);
    reset();
  }
  return {
    getState,
    subscribeTilt(callback) {
      if (typeof callback !== "function") return () => {};
      tiltListeners.add(callback); watch(); reconcile(); callback(lastPose);
      return () => { tiltListeners.delete(callback); reconcile(); unwatchIfUnused(); };
    },
    subscribeState(callback) {
      if (typeof callback !== "function") return () => {};
      stateListeners.add(callback); watch(); callback(getState());
      return () => { stateListeners.delete(callback); unwatchIfUnused(); };
    },
    setEnabled(value) { enabled = Boolean(value); reconcile(); return getState(); },
    async requestPermission() {
      if (!supported() || reduced?.matches || requesting) return getState();
      enabled = true;
      if (needsPermission && permission !== "granted") {
        requesting = true; reconcile();
        try {
          // Called only by a user's button action; never from mounting/subscribing.
          const result = await target.DeviceOrientationEvent.requestPermission();
          permission = result === "granted" ? "granted" : "denied";
        } catch { permission = "denied"; }
        requesting = false;
      }
      reconcile(); return getState();
    },
    recalibrate() { reset(); reconcile(); },
  };
}

let shared = null, sharedWindow;
function controller() {
  const target = typeof window === "undefined" ? undefined : window;
  if (!shared || sharedWindow !== target) {
    sharedWindow = target;
    shared = createCatalogMotionController({ window: target });
  }
  return shared;
}
export const subscribeCatalogTilt = callback => controller().subscribeTilt(callback);
export const getCatalogMotionState = () => controller().getState();
export const subscribeCatalogMotionState = callback => controller().subscribeState(callback);
export const requestCatalogMotionPermission = () => controller().requestPermission();
export const setCatalogMotionEnabled = enabled => controller().setEnabled(enabled);
export const recalibrateCatalogMotion = () => controller().recalibrate();
