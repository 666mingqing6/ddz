import type { Combo } from "@shared/types";
import { getAudioSettings } from "./audio";
import { comboLabel } from "./format";

export function isSpeechSupported(): boolean {
  try {
    return typeof window !== "undefined" && typeof window.speechSynthesis?.speak === "function"
      && typeof (window.SpeechSynthesisUtterance ?? globalThis.SpeechSynthesisUtterance) === "function";
  } catch {
    return false;
  }
}

export function cancelSpeech(): void {
  try {
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  } catch { /* Some browsers expose the API while speech services are disabled. */ }
}

type SpeechOptions = { rate?: number; pitch?: number; volume?: number };

export function speak(text: string, opts: SpeechOptions = {}): void {
  try {
    if (!isSpeechSupported() || !getAudioSettings().voice || !text.trim()) return;
    const synth = window.speechSynthesis;
    const Utterance = window.SpeechSynthesisUtterance ?? globalThis.SpeechSynthesisUtterance;
    const line = new Utterance(text.trim());
    line.lang = "zh-CN";
    const voices = synth.getVoices?.() ?? [];
    const mandarin = voices.find(v => /^zh[-_](Hans[-_])?CN$/i.test(v.lang))
      ?? voices.find(v => /^zh\b/i.test(v.lang));
    if (mandarin) line.voice = mandarin;
    line.rate = Math.max(0.1, Math.min(10, opts.rate ?? 1));
    line.pitch = Math.max(0, Math.min(2, opts.pitch ?? 1));
    line.volume = Math.max(0, Math.min(1, opts.volume ?? 1));
    // Keep fast turns from leaving a queue of stale announcements.
    if (synth.pending) synth.cancel();
    synth.speak(line);
  } catch { /* Voice availability and permissions can change during a game. */ }
}

export function announceCombo(combo: Combo): void {
  const name = combo.type === "single" ? "单张" : combo.type === "trio" ? "三张" : comboLabel(combo);
  speak(name);
}

export function announcePass(): void {
  speak("不出");
}

export function announceBid(score: number): void {
  speak(["不叫", "一分", "两分", "三分"][score] ?? "不叫");
}

export function announceLandlord(): void {
  speak("地主确定");
}

export function announceResult(win: boolean, spring: boolean): void {
  speak((spring ? "春天，" : "") + (win ? "你赢了" : "你输了"));
}

export function announceChat(text: string): void {
  speak(text);
}
