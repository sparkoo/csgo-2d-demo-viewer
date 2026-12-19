import assert from "node:assert/strict";
import test from "node:test";
import { MSG_PLAY_CHANGE, MSG_PLAY_ROUND_UPDATE, MSG_PLAY_TOGGLE, MSG_PROGRESS_MOVE } from "./constants.js";
import Player from "./Player.js";
import MessageBus from "./MessageBus.js";
import ReplayAudio, { soundForMessage, soundMessageTypes } from "./ReplayAudio.js";

const grenade = (kind, action) => ({ msgtype: 14, grenadeevent: { kind, action } });

test("maps replay events to distinct cues without sounding ongoing effects", () => {
  assert.equal(soundForMessage({ msgtype: 9 }), "shot");
  assert.equal(soundForMessage({ msgtype: 11 }), "death");
  assert.equal(soundForMessage({ msgtype: 11, frag: { victimteam: "T", killerteam: "CT" } }), "deathT");
  assert.equal(soundForMessage({ msgtype: 11, frag: { victimteam: "CT", killerteam: "T" } }), "deathCT");
  assert.equal(soundForMessage({ msgtype: MSG_PLAY_ROUND_UPDATE }), "round");
  for (const kind of ["he", "flash"]) assert.equal(soundForMessage(grenade(kind, "explode")), kind);
  for (const kind of ["smoke", "fire", "decoy"]) assert.equal(soundForMessage(grenade(kind, "start")), kind);
  assert.equal(soundForMessage(grenade("smoke", "expire")), null);
  assert.equal(soundForMessage(grenade("decoy", "expire")), null);
  assert.equal(soundForMessage({ msgtype: 1, tickstate: { nadesList: [{ kind: "decoy" }] } }), null);
  assert.equal(soundForMessage({ msgtype: 1 }), null);
});

test("bomb cues only play for explicit events, not snapshots", () => {
  assert.equal(soundForMessage({ msgtype: 16, bombevent: { state: 1 } }), "defuseStart");
  assert.equal(soundForMessage({ msgtype: 16, bombevent: { state: 2 } }), "bombDefused");
  assert.equal(soundForMessage({ msgtype: 16, bombevent: { state: 3 } }), "bombExploded");
  assert.equal(soundForMessage({ msgtype: 16, bombevent: { state: 5 } }), "bombPlanted");
  assert.equal(soundForMessage({ msgtype: 17 }), "bombTick");
  assert.equal(soundForMessage({ msgtype: 16, bombevent: { state: 4 } }), null);
  assert.equal(soundForMessage({ msgtype: 1, tickstate: { bomb: { state: 1 } } }), null);
  assert.equal(soundForMessage({ msgtype: 1, tickstate: { bomb: { state: 3 } } }), null);
});

test("fast repeated defuse attempts each play a start cue", () => {
  const audio = new ReplayAudio(null);
  audio.context = { state: "running", currentTime: 1 };
  audio.enabled = true;
  audio.playing = true;
  let voices = 0;
  audio.playVoice = () => { voices++; };
  const tap = { msgtype: 16, bombevent: { state: 1 } };
  audio.handleMessage(tap);
  audio.context.currentTime += 0.03;
  audio.handleMessage(tap);
  assert.equal(voices, 4, "two voices per tap, including the second attempt");
});

test("round wins have distinct team jingles", () => {
  assert.equal(soundForMessage({ msgtype: 18, round: { winner: "CT" } }), "roundWonCT");
  assert.equal(soundForMessage({ msgtype: 18, round: { winner: "T" } }), "roundWonT");
  assert.equal(soundForMessage({ msgtype: 18, round: { winner: "" } }), null);
});

test("headshots and confirmed knife kills add cues without replacing the team death sound", () => {
  const audio = new ReplayAudio(null);
  audio.context = { state: "running", currentTime: 1 };
  audio.enabled = true;
  audio.playing = true;
  const played = [];
  audio.playCue = (cue) => played.push(cue);
  audio.handleMessage({ msgtype: 11, frag: { victimteam: "T", isheadshot: true } });
  audio.handleMessage({ msgtype: 11, frag: { victimteam: "CT", weapon: "knife", isknifekill: true } });
  // Unknown weapons can have the knife as their display icon, but are not confirmed kills.
  audio.handleMessage({ msgtype: 11, frag: { victimteam: "T", weapon: "knife", isknifekill: false } });
  assert.deepEqual(played, ["deathT", "headshot", "deathCT", "knifeKill", "deathT"]);
});

test("audio is opt-in, suppressed when paused, and limits bursts of shots", async () => {
  class FakeContext {
    state = "suspended";
    currentTime = 0;
    createGain() { return { gain: { value: 0 }, connect() {} }; }
    async resume() { this.state = "running"; }
    async close() { this.state = "closed"; }
  }
  const audio = new ReplayAudio(FakeContext);
  let voices = 0;
  audio.playVoice = () => { voices++; };
  const shot = { msgtype: 9 };
  audio.handleMessage({ msgtype: MSG_PLAY_CHANGE, playing: true });
  audio.handleMessage(shot);
  assert.equal(audio.context, null, "autoplay never creates an audio context");
  assert.equal(await audio.setEnabled(true), true);
  audio.handleMessage(shot);
  audio.handleMessage(shot);
  assert.equal(voices, 2, "only the first shot's two voices were scheduled");
  audio.context.currentTime = 0.05;
  audio.handleMessage(shot);
  assert.equal(voices, 4);
  audio.handleMessage({ msgtype: MSG_PLAY_CHANGE, playing: false });
  audio.handleMessage(grenade("he", "explode"));
  assert.equal(voices, 4, "previewing a paused tick is silent");
  await audio.setEnabled(false);
  assert.equal(audio.output.gain.value, 0);
  const context = audio.context;
  audio.dispose();
  assert.equal(context.state, "closed");
});

test("pausing cancels active and queued notes, but natural completion lets them finish", async () => {
  const param = { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} };
  class FakeContext {
    state = "running";
    currentTime = 0;
    sources = [];
    createGain() { return { gain: { ...param }, connect() {} }; }
    createOscillator() {
      const source = {
        frequency: param,
        connect() {},
        start(time) { this.startAt = time; },
        stop(time) { this.stopAt = time; },
      };
      this.sources.push(source);
      return source;
    }
  }

  for (const finished of [false, true]) {
    const audio = new ReplayAudio(FakeContext);
    assert.ok(await audio.setEnabled(true));
    audio.handleMessage({ msgtype: MSG_PLAY_CHANGE, playing: true });
    audio.handleMessage({ msgtype: 18, round: { winner: "T" } });
    const { sources } = audio.context;
    assert.equal(sources.length, 3);
    assert.ok(sources[0].startAt < 0.05 && sources[1].startAt > 0.05);
    const scheduledStops = sources.map((source) => source.stopAt);
    audio.context.currentTime = 0.05;
    audio.handleMessage({ msgtype: MSG_PLAY_CHANGE, playing: false, finished });
    assert.deepEqual(sources.map((source) => source.stopAt), finished ? scheduledStops : [0.05, 0.05, 0.05]);
  }
});

test("muting while the browser is starting audio cancels the pending enable", async () => {
  let finishResume;
  class FakeContext {
    state = "suspended";
    createGain() { return { gain: { value: 0 }, connect() {} }; }
    resume() {
      return new Promise((resolve) => {
        finishResume = () => {
          this.state = "running";
          resolve();
        };
      });
    }
  }
  const audio = new ReplayAudio(FakeContext);
  const pending = audio.setEnabled(true);
  assert.equal(audio.requestedEnabled, true);
  assert.equal(await audio.setEnabled(false), false);
  finishResume();
  assert.equal(await pending, false);
  assert.equal(audio.output.gain.value, 0);
  assert.equal(audio.requestedEnabled, false);
});

test("a browser without Web Audio can keep playing silently", async () => {
  const audio = new ReplayAudio(null);
  assert.equal(audio.available, false);
  assert.equal(await audio.setEnabled(true), false);
});

test("scrubbing previews a shot silently and resuming plays it once", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const bus = new MessageBus();
  const loader = new MessageBus();
  new Player(bus, loader);
  const audio = new ReplayAudio(null);
  audio.context = { state: "running", currentTime: 1 };
  audio.enabled = true;
  const cues = [];
  audio.playCue = (cue) => cues.push(cue);
  bus.listen([MSG_PLAY_CHANGE, ...soundMessageTypes], (msg) => audio.handleMessage(msg));
  const shots = [];
  bus.listen([9], (msg) => shots.push(msg.tick));

  loader.emit({ msgtype: 6, round: { ticksList: [[{ msgtype: 1 }], [{ msgtype: 9, tick: 1 }]] } });
  assert.deepEqual(cues, ["round"]);
  bus.emit({ msgtype: MSG_PROGRESS_MOVE, progress: 0.5 });
  t.mock.timers.tick(32);
  assert.deepEqual(shots, [1]);
  assert.deepEqual(cues, ["round"]);

  bus.emit({ msgtype: MSG_PLAY_TOGGLE });
  t.mock.timers.tick(32);
  assert.deepEqual(shots, [1, 1]);
  assert.deepEqual(cues, ["round", "shot"]);
});
