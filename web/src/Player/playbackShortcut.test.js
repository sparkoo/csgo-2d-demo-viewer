import assert from "node:assert/strict";
import test from "node:test";
import { listenForPlaybackShortcut } from "./playbackShortcut.js";

function press(target, properties = {}) {
  const event = Object.assign(new Event("keydown", { cancelable: true }), { key: " ", ...properties });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

test("Space toggles playback once per press and prevents page scrolling", () => {
  const target = new EventTarget();
  let toggles = 0;
  const unlisten = listenForPlaybackShortcut(target, () => toggles++);

  assert.equal(press(target), true);
  assert.equal(press(target, { repeat: true }), true);
  assert.equal(toggles, 1);
  assert.equal(press(target), true);
  assert.equal(toggles, 2);

  unlisten();
  assert.equal(press(target), false);
  assert.equal(toggles, 2);
});

test("leaves modified, handled, and interactive Space presses alone", () => {
  const target = new EventTarget();
  const unlisten = listenForPlaybackShortcut(target, () => assert.fail("unexpected toggle"));
  for (const properties of [{ key: "Enter" }, { ctrlKey: true }, { shiftKey: true }, { isComposing: true }]) {
    assert.equal(press(target, properties), false);
  }

  const handled = Object.assign(new Event("keydown", { cancelable: true }), { key: " " });
  handled.preventDefault();
  target.dispatchEvent(handled);

  target.isContentEditable = true;
  assert.equal(press(target), false);
  target.isContentEditable = false;
  target.closest = (selector) => selector.includes("button") ? target : null;
  assert.equal(press(target), false);
  unlisten();
});
