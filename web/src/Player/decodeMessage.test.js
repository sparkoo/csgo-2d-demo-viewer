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
