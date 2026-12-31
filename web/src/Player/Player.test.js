import assert from "node:assert/strict";
import test from "node:test";
import { MSG_PLAY_CHANGE, MSG_PLAY_ROUND_PROGRESS } from "./constants.js";
import MessageBus from "./MessageBus.js";
import Player from "./Player.js";

test("seeking restores the nearest earlier map snapshot, without showing future timers", () => {
  const bus = new MessageBus();
  const player = new Player(bus, new MessageBus());
  const empty = { msgtype: 0 };
  const first = { msgtype: 1, tickstate: { effecttimersList: [] } };
  const later = { msgtype: 1, tickstate: { effecttimersList: [{ id: 1 }] } };
  player.rounds = [{ ticksList: [[empty], [first], [empty], [later], [empty]] }];
  const emitted = [];
  bus.listen([], (msg) => emitted.push(msg));

  player.seek(0);
  player.seek(1);
  assert.deepEqual(emitted, [
    { msgtype: MSG_PLAY_CHANGE, playing: false, finished: false }, empty,
    { msgtype: MSG_PLAY_ROUND_PROGRESS, progress: 0 },
    { msgtype: MSG_PLAY_CHANGE, playing: false, finished: false }, later, empty,
    { msgtype: MSG_PLAY_ROUND_PROGRESS, progress: 4 / 5 },
  ]);
});
