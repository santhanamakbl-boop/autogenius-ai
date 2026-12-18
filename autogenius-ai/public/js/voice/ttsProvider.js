import { api } from '../api.js';

export class HybridTTSProvider {
  constructor({ win = typeof window !== 'undefined' ? window : undefined } = {}) {
    this.win = win;
    this.synth = win?.speechSynthesis || null;
    this.currentUtterance = null;
    this.currentAudio = null;
    this.muted = false;
    this.paused = false;
    this.serverTtsAvailable = false;
  }

  setServerTtsAvailable(flag) {
    this.serverTtsAvailable = Boolean(flag);
  }

  isSupported() {
    return Boolean(this.synth || this.serverTtsAvailable);
  }

  getVoices() {
    if (!this.synth) return [];
    const list = this.synth.getVoices() || [];
    return [...list].sort((a, b) => {
      const score = (v) => {
        let s = 0;
        if (/en-IN/i.test(v.lang)) s += 100;
        else if (/en-/i.test(v.lang)) s += 50;
        if (/natural|google|microsoft|neural/i.test(v.name)) s += 20;
        return s;
      };
      return score(b) - score(a);
    });
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted) {
      this.stop();
    }
  }

  async speak(text, { voiceName = '', rate = 1.0, lang = 'en-IN', onStart, onEnd, onError } = {}) {
    this.stop();

    if (this.muted || !text) {
      onEnd?.();
      return;
    }

    const cleanText = String(text).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!cleanText) {
      onEnd?.();
      return;
    }

    if (this.serverTtsAvailable) {
      try {
        const result = await api.synthesizeSpeech(cleanText, { voiceId: voiceName || undefined, rate });
        if (result instanceof Blob) {
          const url = URL.createObjectURL(result);
          const audio = new Audio(url);
          audio.playbackRate = Math.max(0.6, Math.min(1.8, Number(rate || 1.0)));
          this.currentAudio = audio;
          this.paused = false;
          audio.onplay = () => onStart?.();
          audio.onended = () => {
            URL.revokeObjectURL(url);
            this.currentAudio = null;
            this.paused = false;
            onEnd?.();
          };
          audio.onerror = () => {
            URL.revokeObjectURL(url);
            this.currentAudio = null;
            onError?.(new Error('Audio playback failed'));
          };
          await audio.play();
          return;
        }
      } catch {
        // Fall back to browser Web Speech synthesis if server TTS errors
      }
    }

    if (!this.synth || !this.win?.SpeechSynthesisUtterance) {
      onEnd?.();
      return;
    }

    const utterance = new this.win.SpeechSynthesisUtterance(cleanText);
    const voices = this.getVoices();
    const chosen =
      (voiceName && voices.find((v) => v.name === voiceName)) ||
      voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('en-in')) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
      null;

    if (chosen) utterance.voice = chosen;
    utterance.lang = chosen?.lang || lang;
    utterance.rate = Math.max(0.6, Math.min(1.8, Number(rate || 1.0)));
    utterance.pitch = 1.0;

    this.currentUtterance = utterance;
    this.paused = false;

    utterance.onstart = () => onStart?.();
    utterance.onend = () => {
      if (this.currentUtterance === utterance) {
        this.currentUtterance = null;
        this.paused = false;
      }
      onEnd?.();
    };
    utterance.onerror = (e) => {
      if (e?.error === 'interrupted' || e?.error === 'canceled') return;
      this.currentUtterance = null;
      this.paused = false;
      onError?.(e);
    };

    try {
      this.synth.speak(utterance);
    } catch (err) {
      this.currentUtterance = null;
      onError?.(err);
    }
  }

  pause() {
    if (this.currentAudio && !this.currentAudio.paused) {
      this.currentAudio.pause();
      this.paused = true;
      return true;
    }
    if (this.synth && this.synth.speaking && !this.synth.paused) {
      this.synth.pause();
      this.paused = true;
      return true;
    }
    return false;
  }

  resume() {
    if (this.currentAudio && this.currentAudio.paused) {
      this.currentAudio.play().catch(() => {});
      this.paused = false;
      return true;
    }
    if (this.synth && this.synth.paused) {
      this.synth.resume();
      this.paused = false;
      return true;
    }
    return false;
  }

  stop() {
    this.paused = false;
    if (this.currentAudio) {
      this.currentAudio.pause();
      this.currentAudio.currentTime = 0;
      this.currentAudio = null;
    }
    if (this.synth) {
      this.currentUtterance = null;
      try {
        this.synth.cancel();
      } catch {
        // ignore
      }
    }
  }
}
