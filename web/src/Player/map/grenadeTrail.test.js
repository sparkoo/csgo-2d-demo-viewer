import assert from "node:assert/strict";
import test from "node:test";
import { trailBands, trailImpactDots, trailOpacity } from "./grenadeTrail.js";

// Unequal segment lengths and a bounce back toward the left.
const trajectory = [0, 0, 2, 0, 2, 3, 0, 3];
const coordinates = (band) => band.points.split(" ").map(Number);

test("opacity increases along the path even when the grenade doubles back", () => {
  const bands = trailBands(trajectory, 1);
  assert.deepEqual(coordinates(bands[0]).slice(0, 2), [0, 0]);
  assert.deepEqual(coordinates(bands.at(-1)).slice(-2), [0, 3]);
  for (let i = 1; i < bands.length; i++) {
    assert.deepEqual(coordinates(bands[i - 1]).slice(-2), coordinates(bands[i]).slice(0, 2));
    assert.ok(bands[i].opacity > bands[i - 1].opacity);
  }
  assert.ok(bands.some(({ points }) => points.split(" ").length > 4), "bounce vertices stay in the path");
  assert.equal(bands.at(-1).opacity, 1);
});

test("the trail vanishes from the throw point first as it fades after landing", () => {
  const bands = trailBands(trajectory, 0.4);
  assert.ok(bands.length < trailBands(trajectory, 1).length);
  assert.equal(trailOpacity(0, 0.4), 0);
  assert.deepEqual(coordinates(bands.at(-1)).slice(-2), [0, 3]);
  assert.equal(bands.at(-1).opacity, 0.4);
  assert.deepEqual(trailBands(trajectory, 0), []);
});

test("only recorded impacts get dots, and they fade in path order", () => {
  const impact = trailImpactDots(trajectory, [2], 1);
  assert.equal(impact.length, 1);
  assert.deepEqual(impact[0], { x: 2, y: 3, opacity: trailOpacity(5 / 7, 1) });
  assert.deepEqual(trailImpactDots(trajectory, [1, 2], 0.4).map(({ x, y }) => [x, y]), [[2, 3]]);
  assert.deepEqual(trailImpactDots(trajectory, [], 1), []);
});

test("repeated positions do not create invalid or stationary trails", () => {
  assert.deepEqual(trailBands([0, 0, 0, 0], 1), []);
  assert.deepEqual(trailBands([0, 0, ...trajectory], 1), trailBands(trajectory, 1));
});
