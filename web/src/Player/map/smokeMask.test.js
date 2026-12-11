import assert from "node:assert/strict";
import test from "node:test";
import { smokeMaskPath } from "./smokeMask.js";

const outline = (mask) => smokeMaskPath(mask.toString("base64"));

test("traces separate smoke outlines without mirroring the grid", () => {
  const mask = Buffer.alloc(128);
  mask.writeUInt32LE(0x80000003, 0);
  mask.writeUInt32LE(0x10, 31 * 4);
  const path = outline(mask);
  assert.equal((path.match(/Z/g) ?? []).length, 3);
  assert.match(path, /Q31\.5 0 /, "top-right component");
  assert.match(path, /Q4\.5 32 /, "bottom-left component");
  assert.equal(outline(Buffer.alloc(128)), "");
});

test("chamfers and curves the outline rather than tracing square voxel corners", () => {
  const mask = Buffer.alloc(128);
  mask.writeUInt32LE(1, 0);
  const path = outline(mask);
  assert.equal((path.match(/Q/g) ?? []).length, 4);
  assert.match(path, /Q0\.5 0 0\.(?:25|75) 0\.25/);
  assert.doesNotMatch(path, /Q0 0 /);
});

test("rounds broad corners several cells in while keeping the cloud's extent", () => {
  const mask = Buffer.alloc(128);
  for (let y = 4; y < 24; y++) mask.writeUInt32LE(((1 << 20) - 1) << 4, y * 4);
  const path = outline(mask);
  assert.match(path, /Q8\.5 4 /, "the flat top starts well after the corner");
  assert.match(path, /Q4 8\.5 /, "the left edge also pulls in from the corner");
  assert.match(path, /Q24 19\.5 /, "the outline still reaches its original right edge");
});

test("fills enclosed holes but leaves exterior notches open", () => {
  const mask = Buffer.alloc(128);
  mask.writeUInt32LE(0b11111, 0);
  mask.writeUInt32LE(0b10101, 4);
  mask.writeUInt32LE(0b10111, 8);
  const withHole = outline(mask);
  mask.writeUInt32LE(0b10111, 4); // fill the hole at x=1, y=1
  assert.equal(outline(mask), withHole);
  mask.writeUInt32LE(0b11111, 4);
  mask.writeUInt32LE(0b11111, 8);
  assert.notEqual(outline(mask), withHole, "the exterior notch should remain visible");
});

test("diagonally touching cells still make two closed outlines", () => {
  const mask = Buffer.alloc(128);
  mask.writeUInt32LE(1, 0);
  mask.writeUInt32LE(2, 4);
  assert.equal((outline(mask).match(/Z/g) ?? []).length, 2);
});
