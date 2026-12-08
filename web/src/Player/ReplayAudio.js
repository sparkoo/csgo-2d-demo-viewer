import { MSG_PLAY_CHANGE, MSG_PLAY_ROUND_UPDATE } from "./constants.js";

const SHOT = 9;
const FRAG = 11;
const GRENADE_EVENT = 14;
const BOMB_EVENT = 16;
const BOMB_TICK = 17;
const ROUND_WON = 18;
const BOMB_DEFUSING = 1;
const BOMB_DEFUSED = 2;
const BOMB_EXPLODED = 3;
const BOMB_PLANTED = 5;
export const soundMessageTypes = [SHOT, FRAG, GRENADE_EVENT, BOMB_EVENT, BOMB_TICK, ROUND_WON, MSG_PLAY_ROUND_UPDATE];

const tone = (delay, duration, pitch, endPitch, volume, wave = "square") =>
  ({ delay, duration, pitch, endPitch, volume, wave });
const noise = (delay, duration, cutoff, volume, filter = "lowpass", envelope = {}) =>
  ({ delay, duration, cutoff, volume, filter, ...envelope });
const deathCue = (pitch) => [
  tone(0, 0.07, 352 * pitch, 352 * pitch, 0.14),
  tone(0.065, 0.07, 235 * pitch, 235 * pitch, 0.14),
  tone(0.13, 0.12, 148 * pitch, 92 * pitch, 0.14),
];

const cues = {
  shot: [noise(0, 0.045, 3100, 0.22), tone(0, 0.045, 150, 65, 0.09)],
  he: [noise(0, 0.23, 840, 0.37), tone(0, 0.16, 110, 36, 0.26, "triangle")],
  death: deathCue(1),
  deathT: deathCue(0.88),
  deathCT: deathCue(1.18),
  headshot: [noise(0, 0.028, 3600, 0.26, "highpass"), tone(0, 0.027, 1450, 870, 0.095, "triangle")],
  knifeKill: [noise(0, 0.07, 2400, 0.25, "bandpass"), tone(0.007, 0.05, 1600, 460, 0.12, "triangle"), tone(0.04, 0.06, 240, 95, 0.13)],
  bombPlanted: [tone(0, 0.067, 294, 294, 0.16), tone(0.075, 0.11, 740, 740, 0.15)],
  bombTick: [tone(0, 0.053, 1350, 1350, 0.1, "triangle")],
  bombExploded: [noise(0, 0.4, 520, 0.42), noise(0, 0.11, 1350, 0.26), tone(0, 0.35, 105, 31, 0.32, "triangle")],
  defuseStart: [noise(0, 0.03, 2300, 0.22, "bandpass"), tone(0.012, 0.065, 920, 670, 0.14)],
  bombDefused: [tone(0, 0.065, 659, 659, 0.13), tone(0.08, 0.18, 988, 988, 0.14), tone(0.08, 0.18, 784, 784, 0.11, "triangle")],
  round: [tone(0, 0.075, 392, 392, 0.13), tone(0.08, 0.075, 523, 523, 0.13), tone(0.16, 0.12, 784, 784, 0.13)],
  roundWonT: [tone(0, 0.09, 294, 294, 0.15), tone(0.11, 0.09, 349, 349, 0.15), tone(0.21, 0.18, 440, 440, 0.15)],
  roundWonCT: [tone(0, 0.09, 523, 523, 0.14), tone(0.11, 0.18, 784, 784, 0.14), tone(0.11, 0.18, 1047, 1047, 0.11, "triangle")],
  fire: [noise(0, 0.13, 1250, 0.28, "bandpass"), noise(0.055, 0.08, 2800, 0.19), tone(0, 0.09, 185, 410, 0.09, "triangle")],
  smoke: [
    noise(0, 0.16, 600, 0.15, "lowpass", { attack: 0.018 }),
    noise(0.012, 0.29, 1250, 0.24, "bandpass", { attack: 0.028, hold: 0.035 }),
  ],
  flash: [noise(0, 0.04, 2800, 0.17, "highpass"), tone(0.008, 0.11, 1620, 1120, 0.075, "triangle")],
  decoy: [tone(0, 0.09, 560, 925, 0.15)],
};

export function soundForMessage(msg) {
  switch (msg.msgtype) {
    case SHOT: return "shot";
    case FRAG:
      if (msg.frag?.victimteam === "T") return "deathT";
      if (msg.frag?.victimteam === "CT") return "deathCT";
      return "death";
    case MSG_PLAY_ROUND_UPDATE: return "round";
    case ROUND_WON:
      if (msg.round?.winner === "T") return "roundWonT";
      if (msg.round?.winner === "CT") return "roundWonCT";
      break;
    case BOMB_TICK: return "bombTick";
    case BOMB_EVENT:
      if (msg.bombevent?.state === BOMB_DEFUSING) return "defuseStart";
      if (msg.bombevent?.state === BOMB_DEFUSED) return "bombDefused";
      if (msg.bombevent?.state === BOMB_EXPLODED) return "bombExploded";
      if (msg.bombevent?.state === BOMB_PLANTED) return "bombPlanted";
      break;
    case GRENADE_EVENT: {
      const { kind, action } = msg.grenadeevent ?? {};
      if (action === "explode" && (kind === "he" || kind === "flash")) return kind;
      if (action === "start" && (kind === "fire" || kind === "smoke" || kind === "decoy")) return kind;
      break;
    }
  }
  return null;
}

export default class ReplayAudio {
  constructor(AudioContext = globalThis.AudioContext ?? globalThis.webkitAudioContext) {
    this.AudioContext = AudioContext;
    this.context = null;
    this.enabled = false;
    this.requestedEnabled = false;
    this.enableRequest = 0;
    this.playing = false;
    this.lastCue = new Map();
    this.activeSources = new Set();
  }

  get available() {
    return typeof this.AudioContext === "function";
  }

  // Call from a user gesture: browsers may block audio started by autoplay.
  async setEnabled(enabled) {
    const request = ++this.enableRequest;
    this.requestedEnabled = enabled && this.available;
    if (!this.requestedEnabled) {
      this.enabled = false;
      if (this.output) this.output.gain.value = 0;
      this.stopVoices();
      return false;
    }
    let running;
    try {
      if (!this.context) {
        this.context = new this.AudioContext();
        this.output = this.context.createGain();
        this.output.gain.value = 0;
        this.output.connect(this.context.destination);
      }
      const context = this.context;
      if (context.state !== "running") await context.resume();
      running = context.state === "running";
    } catch {
      running = false;
    }
    if (request !== this.enableRequest) return this.enabled;
    this.enabled = this.requestedEnabled = running;
    if (running) this.output.gain.value = 0.3;
    return running;
  }

  handleMessage(msg) {
    if (msg.msgtype === MSG_PLAY_CHANGE) {
      this.playing = msg.playing;
      if (!this.playing && !msg.finished) this.stopVoices();
      return;
    }
    if (!this.playing || !this.enabled || this.context?.state !== "running") return;
    const cue = soundForMessage(msg);
    if (!cue) return;

    const now = this.context.currentTime;
    this.playCue(cue, now);
    if (msg.msgtype === FRAG) {
      if (msg.frag?.isknifekill) this.playCue("knifeKill", now);
      else if (msg.frag?.isheadshot) this.playCue("headshot", now);
    }
  }

  playCue(cue, now) {
    if (cue !== "defuseStart" && now - (this.lastCue.get(cue) ?? -Infinity) < 0.045) return;
    this.lastCue.set(cue, now);
    for (const voice of cues[cue]) this.playVoice(voice, now);
  }

  playVoice(voice, now) {
    const context = this.context;
    const start = now + voice.delay;
    const end = start + voice.duration;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, start);
    const attackEnd = start + (voice.attack ?? 0.003);
    gain.gain.linearRampToValueAtTime(voice.volume, attackEnd);
    if (voice.hold) gain.gain.setValueAtTime(voice.volume, attackEnd + voice.hold);
    gain.gain.exponentialRampToValueAtTime(0.001, end);
    gain.connect(this.output);

    let source;
    let filter;
    if (voice.wave) {
      source = context.createOscillator();
      source.type = voice.wave;
      source.frequency.setValueAtTime(voice.pitch, start);
      source.frequency.exponentialRampToValueAtTime(voice.endPitch, end);
      source.connect(gain);
    } else {
      source = context.createBufferSource();
      source.buffer = this.noiseBuffer ??= this.makeNoiseBuffer();
      filter = context.createBiquadFilter();
      filter.type = voice.filter;
      filter.frequency.value = voice.cutoff;
      source.connect(filter);
      filter.connect(gain);
    }
    source.onended = () => {
      this.activeSources.delete(source);
      source.disconnect();
      filter?.disconnect();
      gain.disconnect();
    };
    source.start(start);
    source.stop(end);
    this.activeSources.add(source);
  }

  stopVoices() {
    for (const source of this.activeSources) source.stop(this.context.currentTime);
    this.activeSources.clear();
    this.lastCue.clear();
  }

  makeNoiseBuffer() {
    const { sampleRate } = this.context;
    const buffer = this.context.createBuffer(1, Math.ceil(sampleRate * 0.4), sampleRate);
    const samples = buffer.getChannelData(0);
    const step = Math.max(1, Math.round(sampleRate / 8000));
    let sample = 0;
    for (let i = 0; i < samples.length; i++) {
      if (i % step === 0) sample = Math.floor(Math.random() * 8) / 4 - 1;
      samples[i] = sample;
    }
    return buffer;
  }

  dispose() {
    this.enableRequest++;
    this.enabled = this.requestedEnabled = false;
    this.stopVoices();
    this.context?.close().catch(() => {});
    this.context = null;
    this.output = null;
    this.noiseBuffer = null;
  }
}
