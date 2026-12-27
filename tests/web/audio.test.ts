import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComboType } from "@shared/types";
import type { SfxName } from "../../web/src/lib/audio";
import { BombFlash, Confetti } from "../../web/src/components/effects";
import { setAudioPrefs } from "../../web/src/lib/storage";

let audio: typeof import("../../web/src/lib/audio");
let speech: typeof import("../../web/src/lib/speech");
const enabled = { sfx: true, bgm: true, voice: true };

function storage() {
  const entries = new Map<string, string>();
  const store = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value)
  };
  vi.stubGlobal("localStorage", store);
  return store;
}

beforeEach(async () => {
  vi.resetModules();
  // Load before adding any DOM or storage globals.
  audio = await import("../../web/src/lib/audio");
  speech = await import("../../web/src/lib/speech");
});

afterEach(() => {
  audio.stopAll();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("audio preferences and unsupported hosts", () => {
  it("imports and accepts calls in Node with no window", () => {
    expect(audio.getAudioSettings()).toEqual(enabled);
    expect(speech.isSpeechSupported()).toBe(false);
    audio.unlockAudio();
    audio.setBgmMode("game");
    audio.playSfx("play");
    audio.bindVisibility()();
    speech.speak("顺子");
    speech.cancelSpeech();
  });

  it("persists partial changes to ddz.audio with only a Storage global", () => {
    const store = storage();
    const prefs = { ...enabled, sfx: false };
    expect(audio.setAudioSettings({ sfx: false })).toEqual(prefs);
    expect(JSON.parse(store.getItem("ddz.audio")!)).toEqual(prefs);
    expect(audio.getAudioSettings()).toEqual(prefs);
    expect(() => audio.playSfx("click")).not.toThrow();
  });

  it("shares the lobby switches and recovers from malformed settings", () => {
    const store = storage();
    vi.stubGlobal("window", { localStorage: store });
    store.setItem("ddz.audio", "{");
    expect(audio.getAudioSettings()).toEqual(enabled);
    store.setItem("ddz.audio", '{"sfx":"yes","voice":false}');
    expect(audio.getAudioSettings()).toEqual({ ...enabled, voice: false });
    audio.setSfxEnabled(false);
    expect(JSON.parse(store.getItem("ddz.audio")!)).toEqual({ sfx: false, bgm: true, voice: false });
    setAudioPrefs({ bgm: false });
    expect(audio.getAudioSettings()).toEqual({ sfx: false, bgm: false, voice: false });
    audio.unlockAudio();
    audio.playSfx("deal");
  });

  it("keeps mute controls usable when browser storage is blocked", () => {
    vi.stubGlobal("window", { get localStorage() { throw new Error("unavailable"); } });
    audio.setBgmEnabled(false);
    audio.setAudioSettings({ voice: false });
    expect(audio.getAudioSettings()).toEqual({ ...enabled, bgm: false, voice: false });
  });
});

function fakeAudio() {
  vi.useFakeTimers();
  const origin = Date.now();
  const param = () => ({
    setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn()
  });
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
  const source = () => ({
    ...node(), type: "noise", frequency: param(), start: vi.fn(), stop: vi.fn(),
    onended: null as (() => void) | null
  });
  const sources: ReturnType<typeof source>[] = [];
  const createSource = () => {
    const s = source();
    sources.push(s);
    return s;
  };
  class Context {
    state = "running";
    sampleRate = 8000;
    get currentTime() { return (Date.now() - origin) / 1000; }
    destination = { context: this };
    createOscillator = createSource;
    createBufferSource = createSource;
    createBuffer = vi.fn(() => ({ sampleRate: this.sampleRate, getChannelData: () => new Float32Array(this.sampleRate) }));
    createBiquadFilter = () => ({ ...node(), frequency: param() });
    createGain = () => ({ ...node(), gain: param(), context: this });
    resume = vi.fn(async () => { this.state = "running"; });
  }
  const ctx = new Context();
  const AudioContext = vi.fn(function () { return ctx; });
  vi.stubGlobal("window", { AudioContext, localStorage: storage() });
  return { ctx, sources, AudioContext };
}

describe("Web Audio", () => {
  it("defers initialization, resumes once and honors a mode requested before unlock", async () => {
    const { ctx, sources, AudioContext } = fakeAudio();
    ctx.state = "suspended";
    audio.playSfx("turn");
    audio.setBgmMode("game");
    expect(AudioContext).not.toHaveBeenCalled();
    expect(sources).toHaveLength(0);
    audio.unlockAudio();
    await Promise.resolve();
    audio.unlockAudio();
    expect(ctx.resume).toHaveBeenCalledOnce();
    expect(AudioContext).toHaveBeenCalledOnce();
    expect(sources.length).toBeGreaterThan(0);
    expect(vi.getTimerCount()).toBe(1);
  });

  it("drops cues on a blocked audio clock, then retries on the next gesture", async () => {
    const { ctx, sources } = fakeAudio();
    ctx.state = "suspended";
    ctx.resume.mockRejectedValueOnce(new Error("playback blocked"));
    audio.unlockAudio();
    await Promise.resolve();
    audio.playSfx("kingbomb");
    expect(sources).toHaveLength(0);
    audio.unlockAudio();
    await Promise.resolve();
    audio.playSfx("click");
    expect(sources).toHaveLength(1);
    expect(ctx.resume).toHaveBeenCalledTimes(2);
  });

  it("schedules all cues, sweeps six cards, scales bids, and releases voices on end or mute", () => {
    const { ctx, sources } = fakeAudio();
    audio.unlockAudio();
    audio.playSfx("click", { volume: 0 });
    expect(sources).toHaveLength(0);
    audio.playSfx("deal");
    expect(sources).toHaveLength(6);
    expect(sources[5].start.mock.calls[0][0]).toBeGreaterThan(sources[0].start.mock.calls[0][0]);
    expect(ctx.createBuffer).toHaveBeenCalledOnce();
    sources[0].onended?.();
    expect(sources[0].disconnect).toHaveBeenCalledOnce();
    const steps = [0, 1, 2, 3].map(score => {
      const start = sources.length;
      audio.playSfx("bid", { score });
      return new Set(sources.slice(start).map(s => s.start.mock.calls[0][0])).size;
    });
    expect(steps).toEqual([1, 2, 3, 4]);
    const other: SfxName[] = ["click", "select", "play", "pass", "turn", "bomb", "rocket", "kingbomb", "win", "lose"];
    for (const name of other) {
      const start = sources.length;
      audio.playSfx(name);
      expect(sources.length).toBeGreaterThan(start);
    }
    const count = sources.length;
    audio.setSfxEnabled(false);
    audio.playSfx("bomb");
    expect(sources).toHaveLength(count);
    for (const s of sources) {
      expect(s.stop).toHaveBeenCalled();
      expect(s.disconnect).toHaveBeenCalledOnce();
    }
    audio.setSfxEnabled(true);
    audio.playSfx("click");
    expect(sources.length).toBeGreaterThan(count);
  });

  it("crossfades only on changes or forced restarts and clears all scheduled work", () => {
    const { sources } = fakeAudio();
    audio.unlockAudio();
    audio.setBgmMode("lobby");
    const count = sources.length;
    audio.setBgmMode("lobby");
    expect(sources).toHaveLength(count);
    audio.setBgmMode("game");
    expect(vi.getTimerCount()).toBe(2);
    expect(sources[0].disconnect).not.toHaveBeenCalled();
    vi.advanceTimersByTime(240);
    expect(sources[0].disconnect).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(1);
    audio.setBgmMode("game", true);
    expect(vi.getTimerCount()).toBe(2);
    audio.setBgmMode("tense");
    audio.setBgmEnabled(false);
    expect(vi.getTimerCount()).toBe(0);
    audio.setBgmEnabled(true);
    expect(vi.getTimerCount()).toBe(1);
    audio.setBgmMode("win");
    audio.playSfx("rocket");
    audio.stopAll();
    expect(vi.getTimerCount()).toBe(0);
    for (const s of sources) expect(s.disconnect).toHaveBeenCalledOnce();
  });

  it.each(["win", "lose"] as const)("plays %s once and returns to silence", mode => {
    const { sources } = fakeAudio();
    audio.unlockAudio();
    audio.setBgmMode(mode);
    vi.advanceTimersByTime(6000);
    expect(sources.length).toBeGreaterThan(0);
    expect(vi.getTimerCount()).toBe(0);
    audio.unlockAudio();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["lobby", "game", "tense"] as const)("continues %s past a complete phrase", mode => {
    const { sources } = fakeAudio();
    audio.unlockAudio();
    audio.setBgmMode(mode);
    vi.advanceTimersByTime(14000);
    const count = sources.length;
    vi.advanceTimersByTime(1800);
    expect(sources.length).toBeGreaterThan(count);
    expect(vi.getTimerCount()).toBe(1);
    setAudioPrefs({ bgm: false });
    vi.advanceTimersByTime(500);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("pauses while hidden, resumes the requested mode and removes the listener", () => {
    const { sources } = fakeAudio();
    const doc = Object.assign(new EventTarget(), { hidden: false });
    vi.stubGlobal("document", doc);
    const unbind = audio.bindVisibility();
    const unbindSecond = audio.bindVisibility();
    audio.unlockAudio();
    audio.setBgmMode("game");
    doc.hidden = true;
    doc.dispatchEvent(new Event("visibilitychange"));
    unbindSecond();
    unbindSecond();
    const count = sources.length;
    audio.playSfx("deal");
    audio.setBgmMode("tense");
    expect(sources).toHaveLength(count);
    expect(vi.getTimerCount()).toBe(0);
    doc.hidden = false;
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(vi.getTimerCount()).toBe(1);
    unbind();
    doc.hidden = true;
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(vi.getTimerCount()).toBe(1);
    audio.setBgmMode("off");
    expect(vi.getTimerCount()).toBe(0);
  });
});

function fakeSpeech() {
  const voices = [{ lang: "en-US" }, { lang: "zh-TW" }, { lang: "zh-CN" }];
  const synth = { speak: vi.fn(), cancel: vi.fn(), getVoices: () => voices };
  class Utterance {
    constructor(public text: string) {}
  }
  vi.stubGlobal("window", {
    speechSynthesis: synth, SpeechSynthesisUtterance: Utterance, localStorage: storage()
  });
  return synth;
}

describe("Chinese speech", () => {
  it("announces every shared combo type with the spoken label", () => {
    const synth = fakeSpeech();
    const labels: Record<ComboType, string> = {
      single: "单张", pair: "对子", trio: "三张", trio1: "三带一", trio2: "三带二",
      straight: "顺子", pairStraight: "连对", plane: "飞机", plane1: "飞机带单", plane2: "飞机带对",
      four2: "四带二", four2pair: "四带两对", bomb: "炸弹", rocket: "王炸", kingbomb: "天王炸"
    };
    expect(speech.isSpeechSupported()).toBe(true);
    for (const type of Object.keys(labels) as ComboType[]) {
      speech.announceCombo({ type, rank: 9, size: 1, len: 1 });
    }
    expect(synth.speak.mock.calls.map(([line]) => line.text)).toEqual(Object.values(labels));
    expect(synth.speak.mock.calls[0][0]).toMatchObject({ lang: "zh-CN", voice: { lang: "zh-CN" } });
  });

  it("speaks game events and chat, honors options and follows the lobby voice switch", () => {
    const synth = fakeSpeech();
    speech.announcePass();
    for (const score of [0, 1, 2, 3]) speech.announceBid(score);
    speech.announceLandlord();
    speech.announceResult(true, true);
    speech.announceResult(false, false);
    speech.announceChat("快点呀");
    expect(synth.speak.mock.calls.map(([line]) => line.text)).toEqual([
      "不出", "不叫", "一分", "两分", "三分", "地主确定", "春天，你赢了", "你输了", "快点呀"
    ]);
    speech.speak("出牌", { rate: 1.2, pitch: 0.9, volume: 0.6 });
    expect(synth.speak.mock.calls[9][0]).toMatchObject({ rate: 1.2, pitch: 0.9, volume: 0.6 });
    speech.cancelSpeech();
    expect(synth.cancel).toHaveBeenCalledOnce();
    speech.speak("   ");
    setAudioPrefs({ voice: false });
    speech.announcePass();
    expect(synth.speak).toHaveBeenCalledTimes(10);
  });

  it("tolerates an unavailable synthesis service", () => {
    const synth = fakeSpeech();
    synth.speak.mockImplementation(() => { throw new Error("disabled"); });
    synth.cancel.mockImplementation(() => { throw new Error("disabled"); });
    expect(() => speech.announceChat("好牌")).not.toThrow();
    expect(() => speech.cancelSpeech()).not.toThrow();
  });
});

describe("decorative layers in SSR", () => {
  it("supports a zero key and renders all three seals deterministically", () => {
    expect(renderToStaticMarkup(createElement(BombFlash, { kind: "bomb", showKey: null }))).toBe("");
    for (const [kind, label] of [["bomb", "炸弹"], ["rocket", "王炸"], ["kingbomb", "天王炸"]] as const) {
      const flash = createElement(BombFlash, { kind, showKey: 0 });
      const html = renderToStaticMarkup(flash);
      expect(html).toBe(renderToStaticMarkup(flash));
      expect(html).toContain('aria-hidden="true"');
      expect(html).toContain(label);
      expect(html.match(/bomb-flash__spark/g)).toHaveLength(18);
    }
  });

  it("omits inactive confetti and uses a lighter layer for a loss", () => {
    expect(renderToStaticMarkup(createElement(Confetti, { active: false }))).toBe("");
    for (const [tone, count] of [["win", 36], ["lose", 9]] as const) {
      const html = renderToStaticMarkup(createElement(Confetti, { active: true, tone }));
      expect(html).toContain('aria-hidden="true"');
      expect(html.match(/confetti__piece/g)).toHaveLength(count);
    }
  });
});
