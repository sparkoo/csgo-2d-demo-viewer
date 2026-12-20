import assert from "node:assert/strict";
import test from "node:test";
import { radarLayer, updateDepartingPlayers } from "./radarLayer.js";

test("use the upper radar at and above its minimum and the lower radar below it", () => {
  for (const [upperMin, lower, upper] of [[-495, -640, -400], [-50, -64, 0], [11700, 11600, 11800]]) {
    assert.equal(radarLayer(lower, upperMin), "_lower");
    assert.equal(radarLayer(upperMin, upperMin), "");
    assert.equal(radarLayer(upper, upperMin), "");
  }
});

test("single-floor maps and missing heights use the primary radar", () => {
  assert.equal(radarLayer(-640), "");
  assert.equal(radarLayer(undefined, -495), "");
});

test("hold a departing marker at its last position until its fade is removed", () => {
  const upper = { playerid: 1, z: -400, x: 10, y: 20 };
  const lower = { playerid: 1, z: -600, x: 14, y: 24 };
  const other = { playerid: 2, z: -400 };
  const leaving = updateDepartingPlayers([upper, other], [lower, other], [], -495);
  assert.deepEqual(leaving, [upper]);
  assert.equal(leaving[0], upper);
  assert.deepEqual(updateDepartingPlayers([lower], [{ ...lower, x: 18 }], leaving, -495), [upper]);
});

test("a quick return replaces the old departure and missing players leave no ghost", () => {
  const upper = { playerid: 1, z: -400 };
  const lower = { playerid: 1, z: -600 };
  assert.deepEqual(updateDepartingPlayers([lower], [upper], [upper], -495), [lower]);
  assert.deepEqual(updateDepartingPlayers([lower], [], [upper], -495), []);
  assert.deepEqual(updateDepartingPlayers([upper], [lower], [], undefined), []);
});
