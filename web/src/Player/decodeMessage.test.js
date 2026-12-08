import assert from "node:assert/strict";
import test from "node:test";
import { decodeMessage } from "./decodeMessage.js";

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
    { pointsList: points, team: "CT", opacity: 0.5, landedpathid: 0, impactsList: [] },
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
        if (i === 0) tracer.setImpactsList([1]);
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
  }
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
