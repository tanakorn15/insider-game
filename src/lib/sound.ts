export type SoundType =
  | "stamp"
  | "flip"
  | "ping"
  | "peek"
  | "card"
  | "rustle"
  | "shuffle"
  | "chime"
  | "fanfare"
  | "buzzer"
  | "dramatic"
  | "lock"
  | "scratch"
  | "pin"
  | "reveal"
  | "error"
  | "warning"
  | "tick"
  | "alarm";

let audioCtx: AudioContext | null = null;
let wakeLockSentinel: WakeLockSentinel | null = null;
let cachedThaiVoice: SpeechSynthesisVoice | null = null;
let voicesListenerBound = false;
let speechUnlocked = false;
let activeUtteranceRef: SpeechSynthesisUtterance | null = null;
let pendingSpeakTimer: ReturnType<typeof setTimeout> | null = null;
const voiceSubscribers = new Set<() => void>();

export interface ThaiVoiceStatus {
  supported: boolean;
  available: boolean;
  voiceName: string | null;
}

function pickThaiVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!voices || voices.length === 0) return null;
  const thaiVoices = voices.filter(
    (v) =>
      v.lang.toLowerCase().startsWith("th") ||
      /thai|ไทย|premwadee|niwat|pattara|kanya|narisa/i.test(v.name)
  );
  if (thaiVoices.length === 0) return null;
  return (
    thaiVoices.find((v) => /natural|online|google|premwadee|kanya/i.test(v.name)) ??
    thaiVoices.find((v) => v.lang.toLowerCase() === "th-th") ??
    thaiVoices[0]
  );
}

export function warmUpThaiVoices(): SpeechSynthesisVoice | null {
  if (typeof window === "undefined") return null;
  try {
    const synth = window.speechSynthesis;
    if (!synth) return null;
    const refresh = () => {
      try {
        const list = synth.getVoices ? synth.getVoices() : [];
        const picked = pickThaiVoice(list);
        if (picked !== cachedThaiVoice) {
          cachedThaiVoice = picked;
          voiceSubscribers.forEach((cb) => cb());
        }
      } catch {
        // Ignore voice lookup errors
      }
    };
    refresh();
    if (!voicesListenerBound && typeof synth.addEventListener === "function") {
      voicesListenerBound = true;
      synth.addEventListener("voiceschanged", refresh);
    }
    return cachedThaiVoice;
  } catch {
    return null;
  }
}

export function getThaiVoiceStatus(): ThaiVoiceStatus {
  if (typeof window === "undefined") {
    return { supported: false, available: false, voiceName: null };
  }
  const synth = window.speechSynthesis;
  const supported = Boolean(
    synth && typeof SpeechSynthesisUtterance !== "undefined"
  );
  if (!supported) {
    return { supported: false, available: false, voiceName: null };
  }
  const voice = warmUpThaiVoices();
  return {
    supported: true,
    available: Boolean(voice),
    voiceName: voice?.name ?? null,
  };
}

export function subscribeThaiVoices(cb: () => void): () => void {
  voiceSubscribers.add(cb);
  warmUpThaiVoices();
  return () => {
    voiceSubscribers.delete(cb);
  };
}

export function unlockAudio(): void {
  if (typeof window === "undefined") return;
  try {
    if (!audioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (Ctx) {
        audioCtx = new Ctx();
      }
    }
    if (audioCtx && audioCtx.state === "suspended") {
      void audioCtx.resume().catch(() => {});
    }
    const thaiVoice = warmUpThaiVoices();

    // Unlock iOS/Mobile Web Speech inside direct user gesture
    const synth = window.speechSynthesis;
    if (
      !speechUnlocked &&
      synth &&
      typeof SpeechSynthesisUtterance !== "undefined"
    ) {
      speechUnlocked = true;
      if (!synth.speaking && !synth.pending) {
        const silent = new SpeechSynthesisUtterance(" ");
        silent.volume = 0;
        silent.rate = 10;
        silent.lang = thaiVoice?.lang || "th-TH";
        if (thaiVoice) silent.voice = thaiVoice;
        synth.speak(silent);
      }
    }
  } catch {
    // Ignore audio context unlock errors
  }
}

export function vibrate(
  pattern: number | number[],
  enabled = true
): void {
  if (!enabled || typeof navigator === "undefined") return;
  try {
    if (navigator.vibrate) {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore vibration errors
  }
}

export async function syncWakeLock(shouldLock: boolean): Promise<void> {
  if (typeof navigator === "undefined") return;
  try {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinel> };
    };
    if (!nav.wakeLock) return;
    if (shouldLock && !wakeLockSentinel) {
      wakeLockSentinel = await nav.wakeLock.request("screen");
      wakeLockSentinel.addEventListener("release", () => {
        wakeLockSentinel = null;
      });
    } else if (!shouldLock && wakeLockSentinel) {
      await wakeLockSentinel.release();
      wakeLockSentinel = null;
    }
  } catch {
    // Ignore wake lock permission/browser errors
  }
}

export function playTactileSound(type: SoundType, enabled: boolean): void {
  if (!enabled || typeof window === "undefined") return;
  try {
    unlockAudio();
    if (!audioCtx) return;
    const now = audioCtx.currentTime;

    if (type === "shuffle") {
      for (let i = 0; i < 4; i++) {
        const sOsc = audioCtx.createOscillator();
        const sGain = audioCtx.createGain();
        const t = now + i * 0.045;
        sOsc.type = "triangle";
        sOsc.frequency.setValueAtTime(260 - i * 25, t);
        sOsc.frequency.exponentialRampToValueAtTime(95, t + 0.04);
        sGain.gain.setValueAtTime(0.07, t);
        sGain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
        sOsc.connect(sGain);
        sGain.connect(audioCtx.destination);
        sOsc.start(t);
        sOsc.stop(t + 0.05);
      }
      return;
    }

    if (type === "chime") {
      [523.25, 659.25, 783.99].forEach((freq, idx) => {
        const o = audioCtx!.createOscillator();
        const g = audioCtx!.createGain();
        const t = now + idx * 0.08;
        o.type = "sine";
        o.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.09, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
        o.connect(g);
        g.connect(audioCtx!.destination);
        o.start(t);
        o.stop(t + 0.36);
      });
      return;
    }

    if (type === "fanfare") {
      // Bright 4-note game-show fanfare for "Word Guessed!" / "Citizens Win!"
      const notes = [
        { freq: 523.25, delay: 0, dur: 0.16, gain: 0.14 },
        { freq: 659.25, delay: 0.1, dur: 0.16, gain: 0.15 },
        { freq: 783.99, delay: 0.2, dur: 0.18, gain: 0.16 },
        { freq: 1046.5, delay: 0.32, dur: 0.65, gain: 0.18 },
        { freq: 523.25, delay: 0.32, dur: 0.65, gain: 0.08 },
      ];
      notes.forEach(({ freq, delay, dur, gain: peak }) => {
        const o = audioCtx!.createOscillator();
        const g = audioCtx!.createGain();
        const t = now + delay;
        o.type = "triangle";
        o.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(peak, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        o.connect(g);
        g.connect(audioCtx!.destination);
        o.start(t);
        o.stop(t + dur + 0.02);
      });
      return;
    }

    if (type === "buzzer") {
      // Clear 2-pulse low buzzer for wrong accusation / tie
      [0, 0.22].forEach((delay) => {
        const o = audioCtx!.createOscillator();
        const g = audioCtx!.createGain();
        const t = now + delay;
        o.type = "sawtooth";
        o.frequency.setValueAtTime(165, t);
        o.frequency.linearRampToValueAtTime(112, t + 0.17);
        g.gain.setValueAtTime(0.11, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
        o.connect(g);
        g.connect(audioCtx!.destination);
        o.start(t);
        o.stop(t + 0.19);
      });
      return;
    }

    if (type === "dramatic") {
      // Dramatic chord drop when unveiling the hidden Insider
      const hits = [
        { freq: 196.0, delay: 0, dur: 0.28, gain: 0.13 },
        { freq: 233.08, delay: 0.12, dur: 0.28, gain: 0.13 },
        { freq: 293.66, delay: 0.24, dur: 0.65, gain: 0.16 },
        { freq: 146.83, delay: 0.24, dur: 0.65, gain: 0.12 },
      ];
      hits.forEach(({ freq, delay, dur, gain: peak }) => {
        const o = audioCtx!.createOscillator();
        const g = audioCtx!.createGain();
        const t = now + delay;
        o.type = "triangle";
        o.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(peak, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        o.connect(g);
        g.connect(audioCtx!.destination);
        o.start(t);
        o.stop(t + dur + 0.02);
      });
      return;
    }

    if (type === "reveal") {
      [329.63, 392.0, 523.25, 659.25].forEach((freq, i) => {
        const o = audioCtx!.createOscillator();
        const g = audioCtx!.createGain();
        const t = now + i * 0.08;
        o.type = "triangle";
        o.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.11, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
        o.connect(g);
        g.connect(audioCtx!.destination);
        o.start(t);
        o.stop(t + 0.4);
      });
      return;
    }

    if (type === "warning") {
      [620, 620].forEach((freq, i) => {
        const o = audioCtx!.createOscillator();
        const g = audioCtx!.createGain();
        const t = now + i * 0.14;
        o.type = "triangle";
        o.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.11, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
        o.connect(g);
        g.connect(audioCtx!.destination);
        o.start(t);
        o.stop(t + 0.12);
      });
      return;
    }

    if (type === "alarm") {
      [440, 349.23, 440, 349.23].forEach((freq, i) => {
        const o = audioCtx!.createOscillator();
        const g = audioCtx!.createGain();
        const t = now + i * 0.14;
        o.type = "sawtooth";
        o.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.09, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        o.connect(g);
        g.connect(audioCtx!.destination);
        o.start(t);
        o.stop(t + 0.13);
      });
      return;
    }

    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    if (type === "stamp") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(165, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.085);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.1);
    } else if (type === "card") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(210, now);
      osc.frequency.exponentialRampToValueAtTime(80, now + 0.055);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.065);
    } else if (type === "error") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(135, now);
      osc.frequency.linearRampToValueAtTime(92, now + 0.12);
      gain.gain.setValueAtTime(0.055, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.14);
    } else if (type === "flip") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(590, now + 0.18);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.25);
    } else if (type === "ping") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.09);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.17);
    } else if (type === "peek") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(240, now);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.05);
    } else if (type === "rustle") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.045);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.055);
    } else if (type === "lock") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.linearRampToValueAtTime(95, now + 0.1);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    } else if (type === "scratch") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(190, now + 0.06);
      gain.gain.setValueAtTime(0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.07);
    } else if (type === "pin") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(175, now);
      osc.frequency.exponentialRampToValueAtTime(60, now + 0.09);
      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.11);
    } else if (type === "tick") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, now);
      gain.gain.setValueAtTime(0.07, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.065);
    }
  } catch {
    // Ignore audio context errors when blocked
  }
}

/**
 * Speaks a pure-Thai narration cue via Web Speech API (if supported & enabled).
 * Warms up & selects a Thai voice (`th-TH`), avoids Chrome's synchronous
 * cancel()+speak() drop bug, and keeps a ref so utterances aren't GC'd mid-speech.
 */
export function speakThaiAnnouncement(
  text: string,
  enabled: boolean,
  delayMs = 0
): void {
  if (!enabled || typeof window === "undefined" || !text.trim()) return;
  try {
    const synth = window.speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance === "undefined") return;

    const thaiVoice = warmUpThaiVoices();
    if (pendingSpeakTimer) {
      clearTimeout(pendingSpeakTimer);
      pendingSpeakTimer = null;
    }

    const wasBusy = Boolean(synth.speaking || synth.pending);
    if (wasBusy) {
      synth.cancel();
    }

    const waitMs = Math.max(delayMs, wasBusy ? 45 : 0);
    const runSpeak = () => {
      try {
        if (synth.paused) {
          synth.resume();
        }
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = thaiVoice?.lang || "th-TH";
        utter.rate = 1.02;
        utter.pitch = 1.0;
        utter.volume = 1;
        if (thaiVoice) utter.voice = thaiVoice;
        activeUtteranceRef = utter;
        utter.onend = () => {
          if (activeUtteranceRef === utter) activeUtteranceRef = null;
        };
        utter.onerror = () => {
          if (activeUtteranceRef === utter) activeUtteranceRef = null;
        };
        synth.speak(utter);
      } catch {
        // Ignore browser speech synthesis errors
      }
    };

    if (waitMs > 0) {
      pendingSpeakTimer = setTimeout(() => {
        pendingSpeakTimer = null;
        runSpeak();
      }, waitMs);
    } else {
      runSpeak();
    }
  } catch {
    // Ignore browser speech synthesis errors
  }
}
