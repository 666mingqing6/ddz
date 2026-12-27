import { getAudioPrefs, setAudioPrefs, type AudioPrefs } from "./storage";

export type SfxName = "click" | "select" | "deal" | "play" | "pass" | "bid" | "turn"
  | "bomb" | "rocket" | "kingbomb" | "win" | "lose";
export type BgmMode = "off" | "lobby" | "game" | "tense" | "win" | "lose";

let memorySettings: AudioPrefs | undefined;

function mergeSettings(base: AudioPrefs, patch: Partial<AudioPrefs>): AudioPrefs {
  const result = { ...base };
  for (const key of ["sfx", "bgm", "voice"] as const) {
    if (typeof patch?.[key] === "boolean") result[key] = patch[key];
  }
  return result;
}

export function getAudioSettings(): AudioPrefs {
  if (memorySettings) return { ...memorySettings };
  const prefs = getAudioPrefs();
  // A non-DOM host can provide Storage directly on globalThis.
  if (typeof window !== "undefined") return prefs;
  try {
    const raw = globalThis.localStorage?.getItem("ddz.audio");
    if (raw) return mergeSettings(prefs, JSON.parse(raw));
  } catch { /* Use the same defaults as the lobby. */ }
  return prefs;
}

export function setAudioSettings(patch: Partial<AudioPrefs>): AudioPrefs {
  const next = mergeSettings(getAudioSettings(), patch);
  if (typeof window !== "undefined") {
    setAudioPrefs(next);
    // The storage helper tolerates blocked writes. Keep the user's switches live.
    const saved = getAudioPrefs();
    memorySettings = saved.sfx === next.sfx && saved.bgm === next.bgm && saved.voice === next.voice
      ? undefined : { ...next };
  } else {
    try {
      globalThis.localStorage?.setItem("ddz.audio", JSON.stringify(next));
    } catch { /* No persistent storage in this host. */ }
  }
  if (!next.sfx && context) stopVoices(context.destination);
  if (next.bgm) startMusic();
  else stopMusic();
  return next;
}

export function setBgmEnabled(enabled: boolean): void {
  setAudioSettings({ bgm: enabled });
}

export function setSfxEnabled(enabled: boolean): void {
  setAudioSettings({ sfx: enabled });
}

let context: AudioContext | undefined;
let noise: AudioBuffer | undefined;
let hidden = false;

/** Call inside a user gesture. A mode requested before that gesture is retained. */
export function unlockAudio(): void {
  if (typeof window === "undefined") return;
  try {
    if (context?.state === "closed") {
      stopMusic();
      stopVoices();
      context = undefined;
    }
    if (!context) {
      const Audio = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Audio) return;
      context = new Audio();
    }
    if (context.state === "running") startMusic();
    else void context.resume().then(startMusic).catch(() => {});
  } catch { /* Unsupported or blocked by browser policy. Retry on the next gesture. */ }
}

// A voice owns its envelope and optional filter, including while scheduled in the future.
const voices = new Map<AudioScheduledSourceNode, { output: AudioNode; gain: GainNode; filter?: BiquadFilterNode }>();

function release(source: AudioScheduledSourceNode): void {
  const voice = voices.get(source);
  if (!voice) return;
  voices.delete(source);
  source.onended = null;
  source.disconnect();
  voice.filter?.disconnect();
  voice.gain.disconnect();
}

function stopVoices(output?: AudioNode): void {
  for (const [source, voice] of voices) {
    if (output && voice.output !== output) continue;
    source.stop();
    release(source);
  }
}

function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  if (!noise || noise.sampleRate !== ctx.sampleRate) {
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  return noise;
}

/** Oscillator pitch or the center frequency of a swept band of noise, in Hz. */
function sound(output: AudioNode, type: OscillatorType | "noise", at: number, duration: number,
  level: number, from: number, to = from, attack = 0.004): void {
  const ctx = output.context;
  const gain = ctx.createGain();
  const end = at + duration;
  let source: AudioScheduledSourceNode;
  let filter: BiquadFilterNode | undefined;
  let frequency: AudioParam;
  if (type === "noise") {
    const buffer = ctx.createBufferSource();
    buffer.buffer = noiseBuffer(ctx);
    filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    frequency = filter.frequency;
    buffer.connect(filter);
    filter.connect(gain);
    source = buffer;
  } else {
    const oscillator = ctx.createOscillator();
    oscillator.type = type;
    frequency = oscillator.frequency;
    oscillator.connect(gain);
    source = oscillator;
  }
  frequency.setValueAtTime(from, at);
  if (from !== to) frequency.exponentialRampToValueAtTime(to, end);
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(level, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, end - 0.003);
  gain.gain.linearRampToValueAtTime(0, end);
  gain.connect(output);
  voices.set(source, { output, gain, filter });
  source.onended = () => release(source);
  source.start(at);
  source.stop(end);
}

function pitch(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

function pluck(output: AudioNode, at: number, note: number, level: number, duration: number): void {
  const hz = pitch(note);
  sound(output, "triangle", at, duration, level, hz);
  sound(output, "sine", at, duration * 0.42, level * 0.32, hz * 2.01);
}

export function playSfx(name: SfxName, opts: { volume?: number; score?: number } = {}): void {
  const ctx = context;
  // A rejected resume must not queue old game events on a frozen audio clock.
  if (!ctx || hidden || ctx.state !== "running" || !getAudioSettings().sfx) return;
  const volume = Math.min(1, opts.volume ?? 1);
  if (!(volume > 0)) return;
  const out = ctx.destination;
  const now = ctx.currentTime;
  const boom = (delay: number, power: number) => {
    const at = now + delay;
    sound(out, "sine", at, 0.58, volume * power * 0.38, 138, 32);
    sound(out, "noise", at, 0.76, volume * power * 0.48, 2400, 90);
    sound(out, "triangle", at + 0.03, 0.32, volume * power * 0.13, 260, 52);
  };
  switch (name) {
    case "click":
      sound(out, "sine", now, 0.065, volume * 0.13, 1020, 670);
      break;
    case "select":
      sound(out, "noise", now, 0.085, volume * 0.18, 3400, 7800);
      sound(out, "triangle", now, 0.08, volume * 0.07, 1280, 1660);
      break;
    case "deal":
      for (let i = 0; i < 6; i++) {
        sound(out, "noise", now + i * 0.075, 0.105, volume * 0.24, 5300 + i * 260, 720);
      }
      break;
    case "play":
      sound(out, "noise", now, 0.135, volume * 0.38, 3800, 410);
      sound(out, "triangle", now, 0.11, volume * 0.19, 310, 92);
      break;
    case "pass":
      sound(out, "sine", now, 0.29, volume * 0.14, 294, 147, 0.025);
      break;
    case "bid": {
      const score = Math.max(0, Math.min(3, Math.trunc(opts.score ?? 1)));
      [62, 66, 69, 74].slice(0, score + 1).forEach((note, i) =>
        pluck(out, now + i * 0.085, note, volume * 0.13, 0.36));
      break;
    }
    case "turn":
      pluck(out, now, 76, volume * 0.13, 0.32);
      pluck(out, now + 0.135, 81, volume * 0.14, 0.46);
      break;
    case "bomb":
      boom(0, 0.86);
      break;
    case "rocket":
      sound(out, "sine", now, 0.35, volume * 0.12, 310, 2080, 0.27);
      sound(out, "noise", now, 0.34, volume * 0.21, 820, 6200, 0.24);
      boom(0.31, 1);
      break;
    case "kingbomb":
      boom(0, 0.65);
      boom(0.24, 0.82);
      boom(0.53, 1);
      break;
    case "win":
      [62, 64, 66, 69, 71, 74].forEach((note, i) => pluck(out, now + i * 0.08, note, volume * 0.12, 0.69));
      pluck(out, now + 0.4, 57, volume * 0.1, 0.86);
      break;
    case "lose":
      [69, 65, 64, 62, 57].forEach((note, i) => pluck(out, now + i * 0.15, note, volume * 0.105, 0.72));
      break;
  }
}

type Score = {
  bpm: number;
  melody: number[];
  bass: number[];
};

// Original phrases in eighth notes. Zero leaves space between the plucks.
const scores: Record<Exclude<BgmMode, "off">, Score> = {
  lobby: {
    bpm: 76,
    melody: [66, 0, 69, 71, 0, 69, 64, 0, 62, 0, 0, 66, 64, 0, 0, 0,
      71, 0, 74, 0, 69, 66, 0, 64, 69, 0, 64, 66, 62, 0, 0, 0],
    bass: [38, 45, 47, 40, 43, 38, 45, 38]
  },
  game: {
    bpm: 104,
    melody: [62, 69, 0, 66, 71, 0, 69, 64, 66, 0, 62, 64, 59, 0, 64, 0,
      66, 69, 74, 0, 71, 69, 0, 66, 64, 0, 69, 64, 62, 0, 0, 69],
    bass: [38, 47, 42, 40, 43, 47, 45, 38]
  },
  tense: {
    bpm: 132,
    melody: [0, 57, 0, 62, 0, 0, 65, 64, 0, 57, 0, 62, 0, 65, 0, 69],
    bass: [38, 38, 41, 40, 38, 38, 36, 33]
  },
  win: {
    bpm: 126,
    melody: [69, 66, 71, 74, 0, 76, 81, 0, 78, 0, 74, 0],
    bass: [38, 45, 38]
  },
  lose: {
    bpm: 82,
    melody: [65, 0, 64, 60, 0, 57, 50, 0],
    bass: [41, 38]
  }
};

let mode: BgmMode = "off";
let step = 0;
let music: { output: GainNode; timer: ReturnType<typeof setInterval> } | undefined;
let fading: { output: GainNode; timer: ReturnType<typeof setTimeout> } | undefined;

function disposeTrack(output: GainNode): void {
  stopVoices(output);
  output.disconnect();
}

function finishFade(): void {
  if (!fading) return;
  clearTimeout(fading.timer);
  disposeTrack(fading.output);
  fading = undefined;
}

function stopMusic(fade = false): void {
  finishFade();
  if (!music) return;
  const { output, timer } = music;
  music = undefined;
  clearInterval(timer);
  if (fade) {
    output.gain.setTargetAtTime(0, output.context.currentTime, 0.04);
    fading = { output, timer: setTimeout(finishFade, 200) };
  } else {
    disposeTrack(output);
  }
}

function startMusic(): void {
  const ctx = context;
  if (music || !ctx || ctx.state !== "running" || hidden || mode === "off" || !getAudioSettings().bgm) return;
  const score = scores[mode];
  const pulse = mode === "tense";
  const once = mode === "win" || mode === "lose";
  const seconds = 30 / score.bpm;
  const output = ctx.createGain();
  output.connect(ctx.destination);
  output.gain.setValueAtTime(0, ctx.currentTime);
  output.gain.setTargetAtTime(1, ctx.currentTime, 0.09);
  let next = ctx.currentTime + 0.025;

  // The interval only fills a short lookahead. AudioContext timestamps keep the beat.
  function schedule(): void {
    const now = output.context.currentTime;
    if (once && step >= score.melody.length) {
      if (now >= next + 1) setBgmMode("off");
      return;
    }
    if (next > now + 0.12) return;
    if (!getAudioSettings().bgm) {
      stopMusic();
      return;
    }
    next = Math.max(now, next); // Never replay a backlog after a stalled frame.
    const note = score.melody[step];
    if (note) pluck(output, next, note, pulse ? 0.043 : 0.06, seconds * 2.9);
    const stride = pulse ? 2 : 4;
    if (step % stride === 0) {
      const hz = pitch(score.bass[step / stride]);
      if (pulse) {
        sound(output, "triangle", next, seconds * 1.6, 0.087, hz * 1.08, hz);
        sound(output, "sine", next + seconds, seconds * 0.8, 0.055, hz);
      } else {
        sound(output, "sine", next, seconds * 4.6, 0.09, hz, hz, 0.075);
      }
    }
    next += seconds;
    step++;
    if (!once && step === score.melody.length) step = 0;
  }

  music = { output, timer: setInterval(schedule, 60) };
  schedule();
}

export function setBgmMode(next: BgmMode, force = false): void {
  if (mode !== next || force) {
    stopMusic(next !== "off" && getAudioSettings().bgm);
    mode = next;
    step = 0;
  }
  startMusic();
}

export function stopAll(): void {
  setBgmMode("off", true);
  stopVoices();
  noise = undefined;
}

let visibilityBindings = 0;

function syncVisibility(): void {
  hidden = document.hidden || document.visibilityState === "hidden";
  if (hidden) {
    stopMusic();
    stopVoices();
  } else if (context) {
    unlockAudio();
  }
}

export function bindVisibility(): () => void {
  if (typeof document === "undefined") return () => {};
  if (++visibilityBindings === 1) {
    document.addEventListener("visibilitychange", syncVisibility);
    syncVisibility();
  }
  let bound = true;
  return () => {
    if (!bound) return;
    bound = false;
    if (--visibilityBindings === 0) {
      document.removeEventListener("visibilitychange", syncVisibility);
      hidden = false;
    }
  };
}
