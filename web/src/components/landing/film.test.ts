import assert from "node:assert/strict";
import { test } from "node:test";
import { DESKTOP, MOBILE, OPENING, REST, along, filmProgress, frameAt, loadOrder, nearest, place, pointAt, srcOf, windowed } from "./film";

test("film: scroll plays the whole film, the opening in the first quarter of it", () => {
  assert.equal(DESKTOP.frames, 151);
  assert.equal(MOBILE.frames, 76);
  assert.equal(frameAt(DESKTOP, REST), 54);
  assert.equal(frameAt(MOBILE, REST), 27);
  assert.equal(filmProgress(0), 0);
  assert.equal(filmProgress(-1), 0);
  assert.equal(filmProgress(OPENING), REST);
  assert.equal(filmProgress(1), 1);
  assert.equal(filmProgress(2), 1);
  // it never runs backwards, and the opening goes by faster than what follows
  let prev = -1;
  for (let k = 0; k <= 100; k += 1) {
    const s = filmProgress(k / 100);
    assert.ok(s >= prev);
    prev = s;
  }
  assert.ok(REST / OPENING > (1 - REST) / (1 - OPENING));
  assert.equal(frameAt(DESKTOP, filmProgress(1)), 150);
  assert.equal(srcOf(DESKTOP, 7), "/hero/film/d/007.webp");
  assert.equal(srcOf(MOBILE, 27), "/hero/film/m/027.webp");
});

test("film: first paint needs the first frame; then every 4th of the whole film; then the rest in order", () => {
  const o = loadOrder(DESKTOP);
  assert.equal(o[0], 0);
  assert.deepEqual(o.slice(1, 5), [4, 8, 12, 16]);
  assert.equal(new Set(o).size, 151, "every frame once");
  assert.equal(o.length, 151);
  // the coarse pass (38 frames: 0, 4, ... 148) and the last come before any in-between frame
  const coarse = o.slice(0, 39);
  assert.ok(coarse.every((i) => i === 150 || i % 4 === 0));
  assert.equal(o[39], 1);
  assert.equal(loadOrder(MOBILE)[0], 0);
  assert.equal(new Set(loadOrder(MOBILE)).size, 76);
});

test("film: a frame not fetched yet shows its nearest neighbour", () => {
  const loaded: (true | undefined)[] = [];
  loaded[54] = true;
  loaded[62] = true;
  assert.equal(nearest(loaded, 54), 54);
  assert.equal(nearest(loaded, 57), 54);
  assert.equal(nearest(loaded, 59), 62);
  assert.equal(nearest([], 10), null);
});

test("film: on a desktop stage the frame fills the height, starts right of centre and ends centred", () => {
  const a = place(DESKTOP, 1440, 900, REST);
  assert.equal(a.scale, 0.9);
  assert.equal(a.y, 0);
  assert.equal(a.x, 0.24 * 1440);
  const z = place(DESKTOP, 1440, 900, 1);
  assert.equal(z.x, 0);
  // a narrow, tall window: the whole object still fits across at the end
  const n = place(DESKTOP, 900, 1000, 1);
  assert.ok(n.scale < 1000 / DESKTOP.h);
  assert.ok(0.62 * DESKTOP.w * n.scale <= 900);
});

test("film: on a phone the frame fills the width and sits low", () => {
  const p = place(MOBILE, 390, 844, REST);
  assert.equal(p.x, 0);
  assert.ok(Math.abs(p.scale - 390 / 720) < 1e-9);
  assert.ok(p.y > 844 * 0.25, "the top is left for the words");
  assert.ok(p.y + MOBILE.h * p.scale <= 844);
});

test("film: the labels follow the object, and the low is not labelled before it is there", () => {
  const p = place(DESKTOP, 1600, 1000, 1);
  assert.equal(pointAt(DESKTOP, "low", 54, p), null);
  const low = pointAt(DESKTOP, "low", 150, p)!;
  const steel = pointAt(DESKTOP, "steel", 150, p)!;
  const glass = pointAt(DESKTOP, "glass", 150, p)!;
  assert.ok(steel.y > low.y, "the steel is under the low: the gap is on screen");
  assert.ok(glass.y < low.y, "the glass is above it");
  assert.ok(Math.abs(steel.x - low.x) < 8, "straight under it");
});

test("film: easing between keys and fade windows", () => {
  assert.equal(along([[0, 1], [1, 3]], -1), 1);
  assert.equal(along([[0, 1], [1, 3]], 0.5), 2);
  assert.equal(along([[0, 1], [1, 3]], 2), 3);
  assert.equal(windowed(0.5, 0.4, 0.6), 1);
  assert.equal(windowed(0.3, 0.4, 0.6), 0);
  assert.equal(windowed(0.7, 0.4, 0.6), 0);
});
