import assert from "node:assert/strict";
import test from "node:test";
import { hasDragged, mapPoint } from "./mapPointer.js";

test("drawing tracks map coordinates even when the map is zoomed and panned", () => {
  const point = { clientX: 190, clientY: 350 };
  assert.equal(mapPoint({ left: 90, top: 50, width: 400, height: 400 }, point), "25.000,75.000");
  assert.equal(mapPoint({ left: -10, top: -250, width: 800, height: 800 }, point), "25.000,75.000");
});

test("small pointer movements count as a click, not a pan", () => {
  const start = { clientX: 10, clientY: 10 };
  assert.equal(hasDragged(start, { clientX: 12, clientY: 12 }), false);
  assert.equal(hasDragged(start, { clientX: 14, clientY: 10 }), true);
  assert.equal(hasDragged(start, { clientX: 7, clientY: 7 }), true);
});
