import assert from "node:assert/strict";
import test from "node:test";
import { fireCoverage } from "./fireCoverage.js";

function isFilled(path, x, y) {
  return [...path.matchAll(/M([^ ]+) ([^H]+)H([^V]+)V([^H]+)H[^Z]+Z/g)]
    .some(([, left, top, right, bottom]) => x > Number(left) && x < Number(right) && y > Number(top) && y < Number(bottom));
}

test("fire coverage bridges small seams but leaves separated clusters alone", () => {
  const shape = fireCoverage([0, 0, 4.5, 0, 0, 4, 12.5, 0, 12.5, 4], 2);
  assert.equal(shape.bridges, "M0 0L4.5 0M0 0L0 4M12.5 0L12.5 4");
  assert.equal(isFilled(shape.fill, 8.5, 0), false);
});

test("isolated and duplicate centers need no connector or fill", () => {
  for (const centers of [[0, 0], [0, 0, 0, 0]]) {
    const shape = fireCoverage(centers, 2);
    assert.equal(shape.bridges, "");
    assert.equal(shape.fill, "");
  }
});

test("fills the middle of a closed fire footprint", () => {
  const shape = fireCoverage([0, 0, 4.5, 0, 4.5, 4.5, 0, 4.5], 2);
  assert.equal(isFilled(shape.fill, 2.25, 2.25), true);
});

test("closes a narrow notch open at both ends but leaves a wide one open", () => {
  const narrow = fireCoverage([0, 0, 0, 4, 4.75, 0, 4.75, 4], 2);
  const wide = fireCoverage([0, 0, 0, 4, 8.5, 0, 8.5, 4], 2);
  assert.equal(isFilled(narrow.fill, 2.375, 2), true);
  assert.equal(isFilled(wide.fill, 4.25, 2), false);
  assert.equal(isFilled(narrow.fill, 2.375, 7), false);
});

test("does not rasterize a footprint with an outlier far outside the grid", () => {
  const shape = fireCoverage([0, 0, 4, 0, 5000, 5000], 2);
  assert.equal(shape.bridges, "M0 0L4 0");
  assert.equal(shape.fill, "");
});
