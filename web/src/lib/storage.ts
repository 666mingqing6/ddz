export interface AudioPrefs {
  sfx: boolean;
  bgm: boolean;
  voice: boolean;
}

const AUDIO_KEY = "ddz.audio";
const defaults: AudioPrefs = { sfx: true, bgm: true, voice: true };

export function getAudioPrefs(): AudioPrefs {
  try {
    const raw = typeof window !== "undefined" && window.localStorage.getItem(AUDIO_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      return {
        sfx: typeof saved?.sfx === "boolean" ? saved.sfx : defaults.sfx,
        bgm: typeof saved?.bgm === "boolean" ? saved.bgm : defaults.bgm,
        voice: typeof saved?.voice === "boolean" ? saved.voice : defaults.voice
      };
    }
  } catch {
    // Storage can be disabled, or contain older, unreadable preferences.
  }
  return { ...defaults };
}

export function setAudioPrefs(patch: Partial<AudioPrefs>): AudioPrefs {
  const prefs = { ...getAudioPrefs(), ...patch };
  try {
    if (typeof window !== "undefined") window.localStorage.setItem(AUDIO_KEY, JSON.stringify(prefs));
  } catch {
    // Keep the controls usable for this visit even when persistence is unavailable.
  }
  return prefs;
}
