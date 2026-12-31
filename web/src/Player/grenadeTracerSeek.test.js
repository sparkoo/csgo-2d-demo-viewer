import assert from "node:assert/strict";
import test from "node:test";
import { MSG_GRENADE_STATE_UPDATE, MSG_PLAY_CHANGE, MSG_PLAY_ROUND_PROGRESS } from "./constants.js";
import MessageBus from "./MessageBus.js";
import Player from "./Player.js";

test("seeking pauses playback and restores the latest grenade-only snapshot", () => {
  const bus = new MessageBus();
  const player = new Player(bus, new MessageBus());
  const full = { msgtype: 1 };
  const grenades = { msgtype: MSG_GRENADE_STATE_UPDATE };
  const empty = { msgtype: 0 };
  const paused = { msgtype: MSG_PLAY_CHANGE, playing: false, finished: false };
  player.rounds = [{ ticksList: [[full], [grenades], [empty]] }];
  player.playing = true;
  const emitted = [];
  bus.listen([], (msg) => emitted.push(msg));

  player.seek(1);
  assert.equal(player.playing, false);
  assert.deepEqual(emitted, [paused, full, grenades, empty, { msgtype: MSG_PLAY_ROUND_PROGRESS, progress: 2 / 3 }]);
  emitted.length = 0;
  player.seek(-1);
  assert.deepEqual(emitted, [paused, full, { msgtype: MSG_PLAY_ROUND_PROGRESS, progress: 0 }]);
});
