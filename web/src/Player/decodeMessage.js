import { CLOCK_PHASE_BOMB, MSG_GRENADE_STATE_UPDATE } from "./constants.js";
import "./protos/Message_pb.js";
import { smokeGridWidth, smokeMaskPath } from "./map/smokeMask.js";
import { fireCoverage } from "./map/fireCoverage.js";

const { Bomb, Message } = globalThis.proto;

// Decode and prepare playback data off the UI thread, once per parser message.
export function decodeMessage(data) {
  const wire = Message.deserializeBinary(data);
  const msg = wire.toObject();
  if (wire.getInit()?.hasLowerfloormaxz()) msg.init.lowerFloorMaxZ = msg.init.lowerfloormaxz;
  if (msg.msgtype === 6) {
    const ticks = [];
    const landedPaths = new Map();
    const smokeFootprints = new Map();
    let activeSmokes = [];
    const fireShapes = new Map();
    let currentTick;
    let messages;
    let plantIndex;
    let explosionIndex;
    for (const tick of msg.round.ticksList) {
      if (!messages || tick.tick !== currentTick) {
        messages = [];
        ticks.push(messages);
        currentTick = tick.tick;
      }
      const bombState = tick.msgtype === Message.MessageType.BOMBEVENTTYPE ? tick.bombevent?.state : undefined;
      if (plantIndex === undefined && (bombState === Bomb.BombState.PLANTED || tick.roundtime?.phase === CLOCK_PHASE_BOMB)) {
        plantIndex = ticks.length - 1;
      }
      if (explosionIndex === undefined && bombState === Bomb.BombState.EXPLODE) {
        explosionIndex = ticks.length - 1;
      }
      for (const tracer of tick.tickstate?.tracersList ?? []) {
        const id = tracer.landedpathid;
        if (!id) continue;
        if (tracer.pointsList.length) {
          landedPaths.set(id, [tracer.pointsList, tracer.impactsList, tracer.elevationsList]);
        } else {
          const path = landedPaths.get(id);
          if (path) [tracer.pointsList, tracer.impactsList, tracer.elevationsList] = path;
        }
      }
      // Grenades are sorted by ID after mask assignment, so a reference can precede its definition.
      for (const nade of tick.tickstate?.nadesList ?? []) {
        const id = nade.smokemaskid;
        if (!id) continue;
        if (nade.smokemask) {
          smokeFootprints.set(id, {
            path: smokeMaskPath(nade.smokemask),
            size: smokeGridWidth * nade.smokecellsize,
          });
        }
      }
      for (const nade of tick.tickstate?.nadesList ?? []) {
        if (nade.smokemaskid) nade.smokeFootprint = smokeFootprints.get(nade.smokemaskid);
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
      // Partial updates replace moving grenades only. Keep the last full
      // snapshot's smoke shapes and fades in sync with its countdowns.
      if (tick.msgtype === 1 && tick.tickstate) {
        activeSmokes = tick.tickstate.nadesList.filter((n) => n.kind === "smoke" && n.action === "explode");
      } else if (tick.msgtype === MSG_GRENADE_STATE_UPDATE && tick.tickstate) {
        const moving = tick.tickstate.nadesList;
        for (const smoke of activeSmokes) {
          if (!moving.some((n) => n.id === smoke.id)) moving.push(smoke);
        }
      }
      messages.push(tick);
    }
    msg.round.ticksList = ticks;
    if (plantIndex !== undefined) msg.round.bombPlantProgress = plantIndex / ticks.length;
    if (plantIndex !== undefined && explosionIndex !== undefined && explosionIndex >= plantIndex) {
      msg.round.bombExplosionProgress = explosionIndex / ticks.length;
    }
  }
  return msg;
}
