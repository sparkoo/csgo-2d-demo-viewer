import assert from "node:assert/strict";
import test from "node:test";
import { decodeMessage } from "./decodeMessage.js";
import MessageBus from "./MessageBus.js";
import Player from "./Player.js";
import { MSG_PROGRESS_MOVE } from "./constants.js";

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
