import test from "node:test";
import assert from "node:assert/strict";
import { CATALOG_TILT_DEGREES, PHONE_CARD_MOTION, PHONE_TILE_MOTION, POINTER_TILE_MOTION, catalogTiltFromOrientation, createCatalogMotionController, followCatalogBaseline, phoneItemMotion, smoothCatalogTilt } from "../src/utils/catalogMotion.mjs";

function fixture({ coarse = true, reduced = false, permission, supported = true } = {}) {
  class TrackedTarget extends EventTarget {
    listeners = new Map();
    addEventListener(type, callback, options) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(callback); super.addEventListener(type, callback, options); }
    removeEventListener(type, callback, options) { this.listeners.get(type)?.delete(callback); super.removeEventListener(type, callback, options); }
    count(type) { return this.listeners.get(type)?.size || 0; }
  }
  const target = new TrackedTarget(), page = new TrackedTarget(), frames = new Map(); let sequence = 0, permissionCalls = 0;
  const media = Object.fromEntries([["(any-pointer: coarse)", coarse], ["(prefers-reduced-motion: reduce)", reduced]].map(([query, matches]) => { const eventTarget = new TrackedTarget(); eventTarget.matches = matches; return [query, eventTarget]; }));
  target.document = page; page.hidden = false; target.matchMedia = query => media[query];
  target.screen = { orientation: new TrackedTarget() }; target.screen.orientation.angle = 0;
  target.requestAnimationFrame = callback => { frames.set(++sequence, callback); return sequence; }; target.cancelAnimationFrame = id => frames.delete(id);
  if (supported) target.DeviceOrientationEvent = function DeviceOrientationEvent() {};
  if (permission) target.DeviceOrientationEvent.requestPermission = () => { permissionCalls++; return permission(); };
  const emit = (beta, gamma) => { const event = new Event("deviceorientation"); Object.assign(event, { beta, gamma }); target.dispatchEvent(event); };
  const flush = time => { const pending = [...frames.values()]; frames.clear(); pending.forEach(fn => fn(time)); };
  const changeMedia = (query, value) => { media[query].matches = value; media[query].dispatchEvent(new Event("change")); };
  return { target, page, frames, media, emit, flush, changeMedia, permissionCalls: () => permissionCalls, controller: createCatalogMotionController({ window: target, document: page }) };
}

test("phone tilt calibrates relative angles, follows a soft curve up to 12 degrees and maps both landscape orientations", () => {
  const base = { beta: 45, gamma: 5 };
  assert.deepEqual(catalogTiltFromOrientation(base, base), { pitch: 0, yaw: 0, x: 0, y: 0 });
  assert.deepEqual(catalogTiltFromOrientation({ beta: 73, gamma: 33 }, base), { pitch: -10.624, yaw: 10.624, x: .885, y: .885 });
  assert.deepEqual(catalogTiltFromOrientation({ beta: 73, gamma: 5 }, base, 90), { pitch: 0, yaw: 10.624, x: .885, y: 0 });
  assert.deepEqual(catalogTiltFromOrientation({ beta: 73, gamma: 5 }, base, 270), { pitch: 0, yaw: -10.624, x: -.885, y: 0 });
  assert.equal(catalogTiltFromOrientation({ beta: -179, gamma: 0 }, { beta: 179, gamma: 0 }).pitch, -1.196);
  assert.equal(CATALOG_TILT_DEGREES, 12);
  assert.equal(catalogTiltFromOrientation({ beta: 45, gamma: 15 }, base).x, .462, "a gentle 10 degree wrist turn already moves the light almost halfway");
  assert.ok(Math.abs(catalogTiltFromOrientation({ beta: 45, gamma: 185 }, base).yaw) <= 12);
  for (const bad of [null, undefined, NaN, Infinity, "5"]) assert.equal(catalogTiltFromOrientation({ beta: bad, gamma: 0 }, base), null);
});

test("many item consumers share one sensor listener and one queued frame, delivering the latest valid sample", () => {
  const f = fixture(), poses = [], cleanups = [];
  for (let i = 0; i < 150; i++) cleanups.push(f.controller.subscribeTilt(pose => { if (i === 0) poses.push(pose); }));
  assert.equal(f.target.count("deviceorientation"), 1);
  f.emit(40, 0); f.flush(); assert.deepEqual(poses.at(-1), { pitch: 0, yaw: 0, x: 0, y: 0 });
  f.emit(40, 14); f.emit(68, 28); f.emit(null, null);
  assert.equal(f.frames.size, 1); f.flush();
  assert.deepEqual(poses.at(-1), { pitch: -10.624, yaw: 10.624, x: .885, y: .885 });
  cleanups.slice(0, 149).forEach(fn => fn()); assert.equal(f.target.count("deviceorientation"), 1);
  f.emit(50, 20); cleanups[149]();
  assert.equal(f.target.count("deviceorientation"), 0); assert.equal(f.frames.size, 0);
  assert.equal(f.target.count("orientationchange"), 0); assert.equal(f.page.count("visibilitychange"), 0);
});

test("hidden pages and screen orientation changes reset the baseline and do not jump on return", () => {
  const f = fixture(), poses = []; const cleanup = f.controller.subscribeTilt(pose => poses.push(pose));
  f.emit(40, 0); f.flush(); f.emit(40, 28); f.flush(); assert.equal(poses.at(-1).yaw, 10.624);
  f.page.hidden = true; f.page.dispatchEvent(new Event("visibilitychange"));
  assert.equal(f.target.count("deviceorientation"), 0); assert.equal(f.controller.getState().status, "paused"); assert.equal(poses.at(-1).yaw, 0);
  f.page.hidden = false; f.page.dispatchEvent(new Event("visibilitychange"));
  f.emit(95, -20); f.flush(); assert.equal(poses.at(-1).yaw, 0);
  f.target.screen.orientation.angle = 90; f.target.screen.orientation.dispatchEvent(new Event("change"));
  f.emit(70, 0); f.flush(); f.emit(98, 0); f.flush(); assert.equal(poses.at(-1).yaw, 10.624);
  cleanup();
});

test("reduced motion and the shared off switch cancel motion immediately, with no storage writes", () => {
  const f = fixture(), poses = [], states = [];
  Object.defineProperty(f.target, "localStorage", { get() { throw new Error("Motion must never persist"); } });
  const stopState = f.controller.subscribeState(state => states.push(state));
  assert.equal(f.target.count("deviceorientation"), 0, "mounting only the control does not start sensors");
  const cleanup = f.controller.subscribeTilt(pose => poses.push(pose));
  f.emit(30, 0); f.flush(); f.emit(30, 28); f.flush();
  f.changeMedia("(prefers-reduced-motion: reduce)", true);
  assert.equal(f.controller.getState().status, "reduced-motion"); assert.equal(f.target.count("deviceorientation"), 0); assert.equal(poses.at(-1).yaw, 0);
  f.changeMedia("(prefers-reduced-motion: reduce)", false); assert.equal(f.target.count("deviceorientation"), 1);
  f.controller.setEnabled(false); assert.equal(states.at(-1).status, "off"); assert.equal(f.target.count("deviceorientation"), 0);
  cleanup(); stopState();
  assert.equal(f.media["(prefers-reduced-motion: reduce)"].count("change"), 0);
});

test("iOS permission is requested only by an explicit action, denied access is graceful, and retry attaches one listener", async () => {
  let result = "denied"; const f = fixture({ permission: async () => result }); const cleanup = f.controller.subscribeTilt(() => {});
  assert.equal(f.permissionCalls(), 0); assert.equal(f.target.count("deviceorientation"), 0);
  assert.equal(f.controller.getState().status, "permission-required");
  await f.controller.requestPermission(); assert.equal(f.permissionCalls(), 1); assert.equal(f.controller.getState().status, "denied"); assert.equal(f.target.count("deviceorientation"), 0);
  result = "granted"; await f.controller.requestPermission();
  assert.equal(f.target.count("deviceorientation"), 1); assert.equal(f.controller.getState().status, "ready");
  await f.controller.requestPermission(); assert.equal(f.permissionCalls(), 2, "already granted permission is not requested again");
  cleanup();
});

test("pending permission cannot attach a listener after its last consumer unmounts", async () => {
  let resolve; const f = fixture({ permission: () => new Promise(done => { resolve = done; }) });
  const cleanup = f.controller.subscribeTilt(() => {}), pending = f.controller.requestPermission();
  assert.equal(f.controller.getState().status, "requesting");
  cleanup(); resolve("granted"); await pending;
  assert.equal(f.target.count("deviceorientation"), 0); assert.equal(f.frames.size, 0);
});

test("unsupported desktops, absent sensor APIs, reduced-motion preference and rejected permission never activate sensors", async () => {
  for (const options of [{ coarse: false }, { supported: false }, { reduced: true }]) {
    const f = fixture(options); const cleanup = f.controller.subscribeTilt(() => {}); await f.controller.requestPermission();
    assert.equal(f.target.count("deviceorientation"), 0); cleanup();
  }
  const f = fixture({ permission: async () => { throw new Error("Denied"); } });
  const cleanup = f.controller.subscribeTilt(() => {}); await f.controller.requestPermission();
  assert.equal(f.controller.getState().status, "denied"); assert.equal(f.target.count("deviceorientation"), 0); cleanup();
});

test("turning far past the comfortable range re-centres instead of pinning the light to one edge", () => {
  const base = { beta: 45, gamma: 5 };
  assert.equal(followCatalogBaseline({ beta: 60, gamma: 30 }, base), base, "within 40 degrees the baseline stays put");
  assert.deepEqual(followCatalogBaseline({ beta: 45, gamma: 65 }, base), { beta: 45, gamma: 25 });
  assert.deepEqual(followCatalogBaseline({ beta: -10, gamma: 5 }, base), { beta: 30, gamma: 5 });
  const f = fixture(), poses = []; const cleanup = f.controller.subscribeTilt(pose => poses.push(pose));
  f.emit(45, 5); f.flush(); f.emit(45, 65); f.flush(); assert.equal(poses.at(-1).x, .964);
  f.emit(45, 25); f.flush(); assert.equal(poses.at(-1).x, 0, "coming back part way is the new centre");
  cleanup();
});

test("sensor readings are smoothed over a few frames, then frames stop while the phone is still", () => {
  const step = smoothCatalogTilt({ x: 0, y: 0 }, { x: .8, y: -.4 }, 16);
  assert.ok(step.x > 0 && step.x < .3 && step.y < 0 && step.y > -.15 && !step.settled);
  assert.deepEqual(smoothCatalogTilt({ x: 0, y: 0 }, { x: .8, y: -.4 }), { pitch: 4.8, yaw: 9.6, x: .8, y: -.4, settled: true }, "without frame times it lands at once");
  assert.ok(smoothCatalogTilt({ x: 0, y: 0 }, { x: .8, y: 0 }, 5000).x <= .8, "a long pause never overshoots");
  const f = fixture(), poses = []; const cleanup = f.controller.subscribeTilt(pose => poses.push(pose));
  f.emit(45, 5); f.flush(0); f.emit(45, 33);
  let time = 1000, previous = 0, frames = 0;
  while (f.frames.size && frames < 200) { f.flush(time += 16); frames++; const x = poses.at(-1).x; assert.ok(x >= previous, "the light only moves toward the reading"); previous = x; }
  assert.equal(poses.at(-1).x, .885); assert.ok(frames > 3 && frames < 60, `settles in a fraction of a second (${frames} frames)`);
  assert.equal(f.frames.size, 0, "no frames run once the light has caught up");
  f.emit(45, 33); assert.equal(f.frames.size, 1); f.flush(time += 16); assert.equal(f.frames.size, 0, "an unchanged reading settles in one frame");
  cleanup();
});

test("a card turns and slides with the phone well past the light's angle", () => {
  const flat = phoneItemMotion({ x: 0, y: 0 }, PHONE_CARD_MOTION);
  assert.deepEqual(flat, { yaw: 0, pitch: 0, driftX: 0, driftY: 0 });
  // A 20 degree roll to the right: the light sees about 9 degrees, the card turns over 20.
  const tilt = catalogTiltFromOrientation({ beta: 45, gamma: 20 }, { beta: 45, gamma: 0 });
  const card = phoneItemMotion(tilt, PHONE_CARD_MOTION), tile = phoneItemMotion(tilt, PHONE_TILE_MOTION);
  assert.ok(tilt.yaw > 8 && tilt.yaw < 10, `light angle ${tilt.yaw}`);
  assert.ok(card.yaw > 20 && card.yaw <= PHONE_CARD_MOTION.turn, `card turn ${card.yaw}`);
  assert.ok(tile.yaw > 14 && tile.yaw < card.yaw, `tile turn ${tile.yaw}`);
  assert.ok(card.driftX > 8 && card.driftX <= PHONE_CARD_MOTION.drift, "the card slides toward the side tipped down");
  assert.equal(card.pitch, 0); assert.equal(card.driftY, 0);
  // Tipping the top toward you turns it the other way and slides it down the screen.
  const upright = phoneItemMotion(catalogTiltFromOrientation({ beta: 65, gamma: 0 }, { beta: 45, gamma: 0 }), PHONE_CARD_MOTION);
  assert.ok(upright.pitch < -20 && upright.driftY > 4, JSON.stringify(upright));
  // Never past the limits, and missing readings rest flat.
  assert.deepEqual(phoneItemMotion({ x: 3, y: -3 }, PHONE_CARD_MOTION), { yaw: 30, pitch: 30, driftX: 14, driftY: -8.4 });
  assert.deepEqual(phoneItemMotion({ pitch: 0, yaw: 0 }, PHONE_TILE_MOTION), { yaw: 0, pitch: 0, driftX: 0, driftY: 0 });
  assert.deepEqual(phoneItemMotion(null), { yaw: 0, pitch: 0, driftX: 0, driftY: 0 });
});

test("on a computer a card tile leans toward the mouse without sliding", () => {
  // The mouse on the right edge pushes that edge away; on the top edge, the top tips away.
  assert.deepEqual(phoneItemMotion({ x: 1, y: 0 }, POINTER_TILE_MOTION), { yaw: 14, pitch: 0, driftX: 0, driftY: 0 });
  const top = phoneItemMotion({ x: 0, y: -1 }, POINTER_TILE_MOTION);
  assert.equal(top.pitch, 14); assert.equal(top.driftY, 0);
  // Past the card's edge it stops at the limit, and it never turns as far as a phone tilt does.
  assert.equal(phoneItemMotion({ x: -4, y: 0 }, POINTER_TILE_MOTION).yaw, -14);
  assert.ok(POINTER_TILE_MOTION.turn < PHONE_TILE_MOTION.turn && POINTER_TILE_MOTION.drift === 0);
});
