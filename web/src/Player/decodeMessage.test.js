import assert from "node:assert/strict";
import test from "node:test";
import { decodeMessage } from "./decodeMessage.js";
import MessageBus from "./MessageBus.js";
import Player from "./Player.js";
import { CLOCK_PHASE_BOMB, CLOCK_PHASE_ROUND, MSG_PLAY_ROUND_UPDATE, MSG_PROGRESS_MOVE, MSG_TIME_UPDATE } from "./constants.js";

const { Message, Round, Init } = globalThis.proto;

function roundPayload(tickNumbers) {
  const round = new Round();
  round.setTicksList(tickNumbers.map((number) => {
    const tick = new Message();
    tick.setTick(number);
    tick.setMsgtype(0);
    return tick;
  }));
  const message = new Message();
  message.setMsgtype(6);
  message.setRound(round);
  return message.serializeBinary();
}

test("groups round messages in order and retains the final tick", () => {
  // Include an event-only tick and a final tick with multiple messages.
  const message = structuredClone(decodeMessage(roundPayload([0, 0, 4, 8, 8])));
  assert.equal(message.msgtype, 6);
  assert.deepEqual(
    message.round.ticksList.map((ticks) => ticks.map((tick) => tick.tick)),
    [[0, 0], [4], [8, 8]]
  );
});

test("handles empty rounds and rounds containing only one tick", () => {
  assert.deepEqual(decodeMessage(roundPayload([])).round.ticksList, []);
  assert.equal(decodeMessage(roundPayload([12])).round.ticksList[0][0].tick, 12);
});

test("preserves the clock at the plant and restores the active countdown across seeks", () => {
  const round = new Round();
  round.setRoundtimeatplant("1:04");
  const { RoundTime } = globalThis.proto;
  const frames = [
    [100, CLOCK_PHASE_ROUND, "1:34"],
    [101],
    [102],
    [102, CLOCK_PHASE_BOMB, "0:27"],
    [103],
    [104, CLOCK_PHASE_BOMB, "0:01.0 - Defused"],
  ];
  for (const [frame, phase, text] of frames) {
    const tick = new Message();
    tick.setTick(frame);
    if (text) {
      const time = new RoundTime();
      time.setPhase(phase);
      time.setRoundtime(text);
      tick.setMsgtype(MSG_TIME_UPDATE);
      tick.setRoundtime(time);
    }
    round.addTicks(tick);
  }
  const message = new Message();
  message.setMsgtype(Message.MessageType.ROUNDTYPE);
  message.setRound(round);
  const decoded = structuredClone(decodeMessage(message.serializeBinary())).round;
  assert.equal(decoded.bombPlantProgress, 2 / 5);
  assert.equal(decodeMessage(roundPayload([0, 1])).round.bombPlantProgress, undefined);

  const bus = new MessageBus();
  const player = new Player(bus, new MessageBus());
  player.rounds = [decoded, decodeMessage(roundPayload([0])).round];
  const frozen = [];
  bus.listen([MSG_PLAY_ROUND_UPDATE], ({ roundTimeAtPlant }) => frozen.push(roundTimeAtPlant));
  player.playRound(1);
  const displayed = [];
  bus.listen([MSG_TIME_UPDATE], ({ roundtime }) => displayed.push([roundtime.phase, roundtime.roundtime]));
  for (const progress of [1, 3 / 5, 1 / 5, 2 / 5]) {
    bus.emit({ msgtype: MSG_PROGRESS_MOVE, progress });
  }
  assert.deepEqual(displayed, [
    [CLOCK_PHASE_BOMB, "0:01.0 - Defused"], [CLOCK_PHASE_BOMB, "0:27"],
    [CLOCK_PHASE_ROUND, "1:34"], [CLOCK_PHASE_BOMB, "0:27"],
  ]);
  player.playRound(2);
  player.stop();
  assert.deepEqual(frozen, ["1:04", ""]);
});

test("marks deaths by victim side at the correct replay tick and clears them for the next round", () => {
  const { Frag } = globalThis.proto;
  const round = new Round();
  for (const [frame, killer, victim, killerName = "Killer"] of [
    [10, "T", "CT"],
    [11],
    [15, "CT", "CT"],            // Team kill.
    [15, "T", "T", "Victim"],    // Suicide.
    [16, "", "T", ""],           // Death without a credited killer.
    [16, "T", "CT"],             // Both sides can lose a player on one tick.
    [16, "CT", ""],              // Missing victim team.
    [20, "CT", "T"],
  ]) {
    const tick = new Message();
    tick.setTick(frame);
    if (killer !== undefined) {
      const frag = new Frag();
      frag.setKillerteam(killer);
      frag.setKillername(killerName);
      frag.setVictimteam(victim);
      frag.setVictimname("Victim");
      tick.setMsgtype(Message.MessageType.FRAGTYPE);
      tick.setFrag(frag);
    }
    round.addTicks(tick);
  }
  const payload = new Message();
  payload.setMsgtype(Message.MessageType.ROUNDTYPE);
  payload.setRound(round);
  const decoded = structuredClone(decodeMessage(payload.serializeBinary())).round;
  assert.deepEqual(decoded.deathMarkers, [
    { progress: 0, team: "CT" },
    { progress: 2 / 5, team: "CT" },
    { progress: 2 / 5, team: "T" },
    { progress: 3 / 5, team: "T" },
    { progress: 3 / 5, team: "CT" },
    { progress: 4 / 5, team: "T" },
  ]);

  const bus = new MessageBus();
  const player = new Player(bus, new MessageBus());
  player.rounds = [decoded, decodeMessage(roundPayload([0])).round];
  const markers = [];
  const frags = [];
  bus.listen([MSG_PLAY_ROUND_UPDATE], ({ deathMarkers }) => markers.push(deathMarkers));
  bus.listen([Message.MessageType.FRAGTYPE], ({ tick, frag }) => frags.push([tick, frag.victimteam]));
  player.playRound(1);
  player.seek(markers[0][1].progress);
  player.playRound(2);
  player.stop();
  assert.deepEqual(frags, [[15, "CT"], [15, "T"]]);
  assert.deepEqual(markers, [decoded.deathMarkers, []]);
});

test("preserves initialization and completion messages", () => {
  const init = new Init();
  init.setMapname("de_mirage");
  const message = new Message();
  message.setMsgtype(4);
  message.setInit(init);
  assert.deepEqual(decodeMessage(message.serializeBinary()), message.toObject());

  const end = new Message();
  end.setMsgtype(5);
  assert.deepEqual(decodeMessage(end.serializeBinary()), end.toObject());
});

test("exposes floor elevation only when the map metadata provides it", () => {
  const init = new Init();
  init.setMapname("de_nuke");
  const message = new Message();
  message.setMsgtype(Message.MessageType.INITTYPE);
  message.setInit(init);
  assert.equal(decodeMessage(message.serializeBinary()).init.lowerFloorMaxZ, undefined);
  init.setLowerfloormaxz(-495);
  assert.equal(decodeMessage(message.serializeBinary()).init.lowerFloorMaxZ, -495);
  init.setLowerfloormaxz(0);
  assert.equal(decodeMessage(message.serializeBinary()).init.lowerFloorMaxZ, 0);
});

test("preserves bomb events and round win cues on frames without a state snapshot", () => {
  const { Bomb } = globalThis.proto;
  const round = new Round();
  for (const [frame, state] of [[5, Bomb.BombState.PLANTED], [7, Bomb.BombState.DEFUSING], [9, Bomb.BombState.DEFUSED], [13, Bomb.BombState.EXPLODE]]) {
    const bomb = new Bomb();
    bomb.setState(state);
    const event = new Message();
    event.setMsgtype(Message.MessageType.BOMBEVENTTYPE);
    event.setTick(frame);
    event.setBombevent(bomb);
    round.addTicks(event);
  }
  const beep = new Message();
  beep.setMsgtype(Message.MessageType.BOMBTICKTYPE);
  beep.setTick(17);
  round.addTicks(beep);
  const won = new Message();
  const result = new Round();
  result.setWinner("CT");
  won.setMsgtype(Message.MessageType.ROUNDWONTYPE);
  won.setTick(21);
  won.setRound(result);
  round.addTicks(won);

  const message = new Message();
  message.setMsgtype(6);
  message.setRound(round);
  const decoded = decodeMessage(message.serializeBinary());
  assert.deepEqual(decoded.round.ticksList.map(([tick]) => [tick.msgtype, tick.tick, tick.bombevent?.state, tick.round?.winner]), [
    [16, 5, 5, undefined],
    [16, 7, 1, undefined],
    [16, 9, 2, undefined],
    [16, 13, 3, undefined],
    [17, 17, undefined, undefined],
    [18, 21, undefined, "CT"],
  ]);
});

test("preserves the confirmed knife kill flag in frag events", () => {
  const kill = new Message();
  const frag = new globalThis.proto.Frag();
  frag.setWeapon("knife");
  frag.setIsknifekill(true);
  kill.setMsgtype(Message.MessageType.FRAGTYPE);
  kill.setFrag(frag);
  assert.equal(decodeMessage(kill.serializeBinary()).frag.isknifekill, true);
  frag.setIsknifekill(false);
  assert.equal(decodeMessage(kill.serializeBinary()).frag.isknifekill, false);
});

function fireReplayRound(fireStates, radius = 0.75) {
  const { FireFootprint, TickState } = globalThis.proto;
  const round = new Round();
  fireStates.forEach((centers, i) => {
    const tick = new Message();
    tick.setMsgtype(Message.MessageType.TICKSTATEUPDATE);
    tick.setTick(i * 4);
    const state = new TickState();
    if (centers.length) {
      const fire = new FireFootprint();
      fire.setId(11);
      fire.setCentersList(centers);
      fire.setRadius(radius);
      state.addFirefootprints(fire);
    }
    tick.setTickstate(state);
    round.addTicks(tick);
    const empty = new Message();
    empty.setMsgtype(Message.MessageType.EMPTYTYPE);
    empty.setTick(i * 4 + 1);
    round.addTicks(empty);
  });
  const message = new Message();
  message.setMsgtype(Message.MessageType.ROUNDTYPE);
  message.setRound(round);
  return structuredClone(decodeMessage(message.serializeBinary())).round;
}

test("seeking before the first snapshot never emits a future state", () => {
  const bus = new MessageBus();
  const player = new Player(bus, new MessageBus());
  const round = fireReplayRound([[], [20, 30]]);
  round.ticksList.shift(); // Start on the empty frame before the fire ignites.
  player.rounds = [round];
  const emitted = [];
  bus.listen([Message.MessageType.EMPTYTYPE, Message.MessageType.TICKSTATEUPDATE],
    (msg) => emitted.push(msg.tick));
  player.seek(0);
  assert.deepEqual(emitted, [1]);
});

test("seek restores the recorded fire spread and extinguish on in-between frames", () => {
  const fireStates = [[20, 30], [20, 30, 24, 32], []];
  const bus = new MessageBus();
  const player = new Player(bus, new MessageBus());
  player.rounds = [fireReplayRound(fireStates)];
  const displayed = [];
  bus.listen([Message.MessageType.TICKSTATEUPDATE], ({ tickstate }) => {
    displayed.push(tickstate.firefootprintsList.map((fire) => fire.centersList));
  });
  for (const index of [3, 5, 1]) {
    bus.emit({ msgtype: MSG_PROGRESS_MOVE, progress: index / 6 });
  }
  assert.deepEqual(displayed, [[fireStates[1]], [], [fireStates[0]]]);
});

test("worker-prepared hole fills survive transfer and are shared by unchanged footprints", () => {
  const partial = [20, 30, 24.5, 30, 24.5, 34.5];
  const closed = [...partial, 20, 34.5];
  const { ticksList } = fireReplayRound([closed, closed, partial], 2);
  const [first, next, later] = ticksList.flatMap(([tick]) => tick.tickstate?.firefootprintsList ?? []);
  assert.match(first.coverage.fill, /^M/);
  assert.equal(first.coverage, next.coverage);
  assert.notEqual(later.coverage.fill, first.coverage.fill);
});

for (const withAssist of [false, true]) {
  test(`preserves kill assist data through round decoding (assist=${withAssist})`, () => {
    const frag = new globalThis.proto.Frag();
    frag.setKillername("Killer");
    frag.setVictimname("Victim");
    frag.setWeapon("ak47");
    frag.setAssistedflash(withAssist);
    if (withAssist) {
      frag.setAssistername("Assister");
      frag.setAssisterteam("CT");
    }
    const kill = new Message();
    kill.setMsgtype(11);
    kill.setTick(42);
    kill.setFrag(frag);
    const round = new Round();
    round.setTicksList([kill]);
    round.setEndreason(8);
    const message = new Message();
    message.setMsgtype(6);
    message.setRound(round);
    const decoded = structuredClone(decodeMessage(message.serializeBinary()));
    const actual = decoded.round.ticksList[0][0].frag;
    assert.equal(actual.assistername, withAssist ? "Assister" : "");
    assert.equal(actual.assisterteam, withAssist ? "CT" : "");
    assert.equal(actual.assistedflash, withAssist);
    assert.equal(actual.killername, "Killer");
    assert.equal(actual.victimname, "Victim");
    assert.equal(decoded.round.endreason, 8);
  });
}

function smokeReplayRound() {
  const { Grenade, SmokeCutout, TickState } = globalThis.proto;
  const mask = new Uint8Array(128);
  mask[64] = 3;
  const round = new Round();
  for (const frame of [4, 8, 12]) {
    const smoke = new Grenade();
    smoke.setKind("smoke");
    smoke.setAction("explode");
    smoke.setSmokemaskid(1);
    if (frame === 4) {
      smoke.setSmokemask(mask);
      smoke.setSmokecellsize(0.25);
    }
    if (frame === 8) {
      const cutout = new SmokeCutout();
      cutout.setX(4.5);
      cutout.setY(16.5);
      cutout.setRadius(12);
      smoke.addSmokecutouts(cutout);
    }
    const state = new TickState();
    state.addNades(smoke);
    const tick = new Message();
    tick.setMsgtype(Message.MessageType.TICKSTATEUPDATE);
    tick.setTick(frame);
    tick.setTickstate(state);
    round.addTicks(tick);
    const empty = new Message();
    empty.setMsgtype(Message.MessageType.EMPTYTYPE);
    empty.setTick(frame + 1);
    round.addTicks(empty);
  }
  const message = new Message();
  message.setMsgtype(6);
  message.setRound(round);
  return structuredClone(decodeMessage(message.serializeBinary())).round;
}

test("smoke snapshots share the worker's footprint but keep their own HE cutouts", () => {
  const [before, clearing, refilled] = smokeReplayRound().ticksList
    .flatMap(([tick]) => tick.tickstate?.nadesList ?? []);
  assert.equal(before.smokeFootprint, clearing.smokeFootprint);
  assert.equal(before.smokeFootprint, refilled.smokeFootprint);
  assert.match(before.smokeFootprint.path, /Q/);
  assert.equal(before.smokeFootprint.size, 8);
  assert.deepEqual(before.smokecutoutsList, []);
  assert.deepEqual(clearing.smokecutoutsList, [{ x: 4.5, y: 16.5, radius: 12 }]);
  assert.deepEqual(refilled.smokecutoutsList, []);
});

test("seeking to non-snapshot ticks restores clearing or refilled smoke", () => {
  const bus = new MessageBus();
  const player = new Player(bus, new MessageBus());
  const round = smokeReplayRound();
  player.rounds = [round];
  const displayed = [];
  bus.listen([Message.MessageType.TICKSTATEUPDATE], (msg) => {
    displayed.push([msg.tick, msg.tickstate.nadesList[0].smokecutoutsList.length]);
  });
  for (const index of [3, 5, 1]) {
    bus.emit({ msgtype: MSG_PROGRESS_MOVE, progress: index / round.ticksList.length });
  }
  assert.deepEqual(displayed, [[8, 1], [12, 0], [4, 0]]);
});

test("a sorted grenade can reference a mask defined later in the same tick", () => {
  const { Grenade, TickState } = globalThis.proto;
  const state = new TickState();
  for (const id of [1, 2]) {
    const smoke = new Grenade();
    smoke.setId(id);
    smoke.setSmokemaskid(1);
    if (id === 2) {
      smoke.setSmokemask(new Uint8Array(128).fill(255));
      smoke.setSmokecellsize(0.25);
    }
    state.addNades(smoke);
  }
  const tick = new Message();
  tick.setMsgtype(Message.MessageType.TICKSTATEUPDATE);
  tick.setTickstate(state);
  const round = new Round();
  round.addTicks(tick);
  const message = new Message();
  message.setMsgtype(6);
  message.setRound(round);
  const [[snapshot]] = decodeMessage(message.serializeBinary()).round.ticksList;
  const [first, second] = snapshot.tickstate.nadesList;
  assert.ok(first.smokeFootprint.path);
  assert.equal(first.smokeFootprint, second.smokeFootprint);
});

test("preserves team-colored smoke and fire timers in a map snapshot", () => {
  const { Grenade, GrenadeEffectTimer, TickState } = globalThis.proto;
  const state = new TickState();
  for (const [id, team, x, z, remaining] of [[1, "T", 25, -400, 0.75], [2, "CT", 50, -640, 0.25]]) {
    const timer = new GrenadeEffectTimer();
    timer.setId(id);
    timer.setTeam(team);
    timer.setX(x);
    timer.setY(40);
    timer.setZ(z);
    timer.setRemaining(remaining);
    state.addEffecttimers(timer);
  }
  const fadeRing = new GrenadeEffectTimer();
  fadeRing.setId(3);
  fadeRing.setZ(-640);
  fadeRing.setFadeprogress(0.5);
  state.addEffecttimers(fadeRing);
  const smoke = new Grenade();
  smoke.setId(3);
  smoke.setKind("smoke");
  smoke.setZ(-640);
  smoke.setFadeprogress(0.5);
  state.addNades(smoke);
  const tick = new Message();
  tick.setMsgtype(Message.MessageType.TICKSTATEUPDATE);
  tick.setTickstate(state);
  const round = new Round();
  round.addTicks(tick);
  const message = new Message();
  message.setMsgtype(Message.MessageType.ROUNDTYPE);
  message.setRound(round);

  const decoded = decodeMessage(message.serializeBinary());
  const snapshot = decoded.round.ticksList[0][0].tickstate;
  assert.deepEqual(snapshot.effecttimersList, [
    { id: 1, team: "T", x: 25, y: 40, z: -400, remaining: 0.75, fadeprogress: 0 },
    { id: 2, team: "CT", x: 50, y: 40, z: -640, remaining: 0.25, fadeprogress: 0 },
    { id: 3, team: "", x: 0, y: 0, z: -640, remaining: 0, fadeprogress: 0.5 },
  ]);
  assert.equal(snapshot.nadesList[0].fadeprogress, snapshot.effecttimersList[2].fadeprogress);
  assert.equal(snapshot.nadesList[0].z, snapshot.effecttimersList[2].z);
});

test("preserves team-colored grenade tracers on a grenade-only frame", () => {
  const { Grenade, GrenadeTracer, TickState } = globalThis.proto;
  const tracer = new GrenadeTracer();
  const points = [0, 10, 32.5, 90, 60, 75];
  tracer.setPointsList(points);
  tracer.setTeam("CT");
  tracer.setOpacity(0.5);
  const grenade = new Grenade();
  grenade.setKind("smoke");
  grenade.setTeam("CT");
  const snapshot = new TickState();
  snapshot.addTracers(tracer);
  snapshot.addNades(grenade);
  const tick = new Message();
  tick.setMsgtype(Message.MessageType.GRENADESTATEUPDATE);
  tick.setTick(5);
  tick.setTickstate(snapshot);
  const round = new Round();
  const fullTick = new Message();
  fullTick.setMsgtype(Message.MessageType.TICKSTATEUPDATE);
  fullTick.setTick(4);
  fullTick.setTickstate(new TickState());
  round.setTicksList([fullTick, tick]);
  const message = new Message();
  message.setMsgtype(6);
  message.setRound(round);

  const decoded = structuredClone(decodeMessage(message.serializeBinary()));
  const grenadeTick = decoded.round.ticksList[1][0];
  assert.equal(grenadeTick.msgtype, 15);
  assert.equal(grenadeTick.tick, 5);
  const state = grenadeTick.tickstate;
  assert.deepEqual(state.playersList, []);
  assert.deepEqual(state.tracersList, [
    { pointsList: points, team: "CT", opacity: 0.5, landedpathid: 0, impactsList: [], elevationsList: [] },
  ]);
  assert.equal(state.nadesList[0].team, "CT");
});

test("shares landed paths across fade frames for direct seeking", () => {
  const { GrenadeTracer, TickState } = globalThis.proto;
  const round = new Round();
  const firstPaths = [[0, 10, 25, 30], [40, 50, 60, 70]];
  for (const [frame, opacity] of [[4, 1], [5, 0.5], [8, 0.25]]) {
    const snapshot = new TickState();
    for (const [i, path] of firstPaths.entries()) {
      const tracer = new GrenadeTracer();
      tracer.setLandedpathid(i + 1);
      tracer.setOpacity(opacity);
      if (frame === 4) {
        tracer.setPointsList(path);
        if (i === 0) {
          tracer.setImpactsList([1]);
          tracer.setElevationsList([-400, -640]);
        }
      }
      snapshot.addTracers(tracer);
    }
    const tick = new Message();
    tick.setMsgtype(frame % 4 ? Message.MessageType.GRENADESTATEUPDATE : Message.MessageType.TICKSTATEUPDATE);
    tick.setTick(frame);
    tick.setTickstate(snapshot);
    round.addTicks(tick);
  }
  const message = new Message();
  message.setMsgtype(6);
  message.setRound(round);

  const decoded = structuredClone(decodeMessage(message.serializeBinary()));
  const first = decoded.round.ticksList[0][0].tickstate.tracersList;
  const last = decoded.round.ticksList[2][0].tickstate.tracersList;
  for (const [i, trace] of last.entries()) {
    assert.equal(trace.opacity, 0.25);
    assert.deepEqual(trace.pointsList, firstPaths[i]);
    assert.equal(trace.pointsList, first[i].pointsList, "fade frames share a single path array");
    assert.deepEqual(trace.impactsList, i === 0 ? [1] : []);
    assert.equal(trace.impactsList, first[i].impactsList, "seeking restores recorded impacts as well");
    assert.deepEqual(trace.elevationsList, i === 0 ? [-400, -640] : []);
    assert.equal(trace.elevationsList, first[i].elevationsList, "fade frames share elevations too");
  }
});

test("grenade-only frames keep fading smoke until the next full snapshot", () => {
  const { Grenade, TickState } = globalThis.proto;
  const smoke = new Grenade();
  smoke.setId(42);
  smoke.setKind("smoke");
  smoke.setAction("explode");
  smoke.setFadeprogress(0.5);
  smoke.setSmokemaskid(1);
  smoke.setSmokemask(new Uint8Array(128).fill(255));
  smoke.setSmokecellsize(0.25);

  const round = new Round();
  for (const frame of [4, 5, 8, 9]) {
    const tick = new Message();
    const state = new TickState();
    if (frame === 4) state.addNades(smoke);
    tick.setTick(frame);
    tick.setMsgtype(frame % 4 ? Message.MessageType.GRENADESTATEUPDATE : Message.MessageType.TICKSTATEUPDATE);
    tick.setTickstate(state);
    round.addTicks(tick);
  }
  const msg = new Message();
  msg.setMsgtype(Message.MessageType.ROUNDTYPE);
  msg.setRound(round);
  const frames = decodeMessage(msg.serializeBinary()).round.ticksList;
  const [full, partial, expired, later] = frames.map(([tick]) => tick.tickstate.nadesList);
  assert.equal(partial[0], full[0]);
  assert.ok(partial[0].smokeFootprint.path);
  assert.equal(partial[0].fadeprogress, 0.5);
  assert.deepEqual(expired, []);
  assert.deepEqual(later, []);
});
