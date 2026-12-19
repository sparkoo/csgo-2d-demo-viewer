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
