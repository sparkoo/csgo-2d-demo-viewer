import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "vite";
import { MSG_PLAY_CHANGE, MSG_PLAY_SPEED } from "../constants.js";
import MessageBus from "../MessageBus.js";
import Player from "../Player.js";

test("the speed button cycles both directions without toggling play or pause", async (t) => {
  const server = await createServer({ server: { middlewareMode: true, hmr: false } });
  t.after(() => server.close());
  const { default: Controls } = await server.ssrLoadModule("/src/Player/panel/Controls.jsx");
  const bus = new MessageBus();
  const player = new Player(bus, new MessageBus());
  const controls = new Controls({ messageBus: bus });
  controls.setState = (update) => Object.assign(controls.state, update);
  const button = () => controls.render().props.children.props.children[2];
  const rates = [];
  const playChanges = [];
  bus.listen([MSG_PLAY_SPEED], ({ speed }) => rates.push(speed));
  bus.listen([MSG_PLAY_CHANGE], ({ playing }) => playChanges.push(playing));
  for (const speed of [1, 2, 4, 0.5]) {
    assert.equal(button().props.children, `${speed}x`);
    assert.equal(player.interval, 16 / speed);
    button().props.onClick();
  }
  for (const speed of [0.5, 4, 2, 1]) {
    let defaultPrevented = false;
    button().props.onContextMenu({ preventDefault: () => { defaultPrevented = true; } });
    assert.equal(defaultPrevented, true, "the browser context menu is suppressed");
    assert.equal(button().props.children, `${speed}x`);
    assert.equal(player.interval, 16 / speed);
  }
  assert.deepEqual(rates, [2, 4, 0.5, 1, 0.5, 4, 2, 1]);
  assert.deepEqual(playChanges, [], "choosing a rate did not resume playback");

  t.mock.timers.enable({ apis: ["setInterval"] });
  player.rounds = [{ ticksList: Array.from({ length: 10 }, () => []) }];
  player.play();
  t.mock.timers.tick(16);
  assert.equal(player.currentTickI, 1);
  button().props.onClick();
  t.mock.timers.tick(7);
  assert.equal(player.currentTickI, 1);
  t.mock.timers.tick(1);
  assert.equal(player.currentTickI, 2);
  assert.deepEqual(playChanges, [true], "changing the rate did not restart the play state");
  player.stop();
});
