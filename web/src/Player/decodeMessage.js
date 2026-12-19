import "./protos/Message_pb.js";
import { fireCoverage } from "./map/fireCoverage.js";

// Decode and prepare playback data off the UI thread, once per parser message.
export function decodeMessage(data) {
  const msg = globalThis.proto.Message.deserializeBinary(data).toObject();
  if (msg.msgtype === 6) {
    const ticks = [];
    const fireShapes = new Map();
    let currentTick;
    let messages;
    for (const tick of msg.round.ticksList) {
      if (!messages || tick.tick !== currentTick) {
        messages = [];
        ticks.push(messages);
        currentTick = tick.tick;
      }
      for (const fire of tick.tickstate?.firefootprintsList ?? []) {
        const key = `${fire.radius}:${fire.centersList.join(",")}`;
        let coverage = fireShapes.get(key);
        if (!coverage) {
          coverage = fireCoverage(fire.centersList, fire.radius);
          fireShapes.set(key, coverage);
        }
        fire.coverage = coverage;
      }
      messages.push(tick);
    }
    msg.round.ticksList = ticks;
  }
  return msg;
}
