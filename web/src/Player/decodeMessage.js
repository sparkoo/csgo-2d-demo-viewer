import "./protos/Message_pb.js";
import { smokeGridWidth, smokeMaskPath } from "./map/smokeMask.js";

// Decode and prepare playback data off the UI thread, once per parser message.
export function decodeMessage(data) {
  const msg = globalThis.proto.Message.deserializeBinary(data).toObject();
  if (msg.msgtype === 6) {
    const ticks = [];
    const smokeFootprints = new Map();
    let currentTick;
    let messages;
    for (const tick of msg.round.ticksList) {
      if (!messages || tick.tick !== currentTick) {
        messages = [];
        ticks.push(messages);
        currentTick = tick.tick;
      }
      for (const nade of tick.tickstate?.nadesList ?? []) {
        const id = nade.smokemaskid;
        if (!id) continue;
        if (nade.smokemask) {
          smokeFootprints.set(id, {
            path: smokeMaskPath(nade.smokemask),
            size: smokeGridWidth * nade.smokecellsize,
          });
        }
        nade.smokeFootprint = smokeFootprints.get(id);
      }
      messages.push(tick);
    }
    msg.round.ticksList = ticks;
  }
  return msg;
}
