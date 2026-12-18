import { api } from '../api.js';

export const VOICE_LANGUAGES = [
  { code: 'en-IN', label: 'English (India)', supported: true },
  { code: 'en-US', label: 'English (Global)', supported: true },
  { code: 'hi-IN', label: 'Hindi (हिन्दी) — Planned', supported: false },
  { code: 'te-IN', label: 'Telugu (తెలుగు) — Planned', supported: false },
  { code: 'kn-IN', label: 'Kannada (ಕನ್ನಡ) — Planned', supported: false },
];

export function getSpeechRecognitionCtor(win = typeof window !== 'undefined' ? window : undefined) {
  if (!win) return null;
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function classifyMicrophoneError(err) {
  const name = err?.name || err?.error || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'not-allowed' || name === 'service-not-allowed') {
    return {
      code: 'permission-denied',
      message: 'Microphone permission was denied. Allow microphone access in your browser site settings, or switch to Text Mode below.',
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'audio-capture') {
    return {
      code: 'no-microphone',
      message: 'No microphone was detected on this device. Connect a microphone or use Text Mode.',
    };
  }
  if (name === 'NotSupportedError' || name === 'not-supported') {
    return {
      code: 'unsupported',
      message: 'Speech recognition is not supported in this browser. Use Chrome/Edge/Safari or switch to Text Mode.',
    };
  }
  if (name === 'network') {
    return {
      code: 'network',
      message: 'Browser speech recognition service encountered a network error. Please try again or use Text Mode.',
    };
  }
  if (name === 'no-speech') {
    return {
      code: 'no-speech',
      message: 'No speech detected. Tap the microphone and speak clearly.',
    };
  }
  return {
    code: 'unknown',
    message: err?.message || 'Unable to start voice recognition. You can continue using Text Mode.',
  };
}

export class WebSpeechSTTProvider {
  constructor({ win = typeof window !== 'undefined' ? window : undefined } = {}) {
    this.win = win;
    this.Ctor = getSpeechRecognitionCtor(win);
    this.recognition = null;
    this.active = false;
  }

  isSupported() {
    return Boolean(this.Ctor);
  }

  async requestMicPermission() {
    if (!this.win?.navigator?.mediaDevices?.getUserMedia) {
      return { ok: true, stream: null }; // Web Speech may still work if mediaDevices isn't exposed
    }
    try {
      const stream = await this.win.navigator.mediaDevices.getUserMedia({ audio: true });
      return { ok: true, stream };
    } catch (err) {
      return { ok: false, error: classifyMicrophoneError(err) };
    }
  }

  start({ lang = 'en-IN', continuous = false, onInterim, onFinal, onError, onEnd }) {
    if (!this.Ctor) {
      onError?.(classifyMicrophoneError({ name: 'NotSupportedError' }));
      return false;
    }

    this.stop();
    const rec = new this.Ctor();
    rec.lang = lang;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.continuous = Boolean(continuous);

    let finalBuffer = '';

    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result[0]?.transcript || '';
        if (result.isFinal) {
          finalBuffer += (finalBuffer ? ' ' : '') + transcript.trim();
        } else {
          interim += transcript;
        }
      }
      if (interim) onInterim?.(interim.trim());
      if (finalBuffer) {
        const out = finalBuffer.trim();
        finalBuffer = '';
        onFinal?.(out);
      }
    };

    rec.onerror = (event) => {
      if (event.error === 'aborted') return;
      this.active = false;
      onError?.(classifyMicrophoneError(event));
    };

    rec.onend = () => {
      this.active = false;
      onEnd?.();
    };

    this.recognition = rec;
    this.active = true;
    try {
      rec.start();
      return true;
    } catch (err) {
      this.active = false;
      onError?.(classifyMicrophoneError(err));
      return false;
    }
  }

  stop() {
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        // ignore abort errors when already stopped
      }
      this.recognition = null;
    }
    this.active = false;
  }
}

export class ServerMediaRecorderSTTProvider {
  constructor({ win = typeof window !== 'undefined' ? window : undefined } = {}) {
    this.win = win;
    this.recorder = null;
    this.chunks = [];
  }

  isSupported() {
    return Boolean(this.win?.MediaRecorder && this.win?.navigator?.mediaDevices?.getUserMedia);
  }

  async start({ lang = 'en-IN', onInterim, onFinal, onError, onEnd }) {
    try {
      const stream = await this.win.navigator.mediaDevices.getUserMedia({ audio: true });
      this.chunks = [];
      const recorder = new this.win.MediaRecorder(stream);
      this.recorder = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) this.chunks.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        try {
          onInterim?.('Transcribing audio via server provider...');
          const blob = new Blob(this.chunks, { type: recorder.mimeType || 'audio/webm' });
          const buffer = await blob.arrayBuffer();
          const bytes = new Uint8Array(buffer);
          let binary = '';
          for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
          const base64 = btoa(binary);
          const result = await api.transcribeAudio(base64, blob.type, lang);
          if (result.transcript) {
            onFinal?.(result.transcript);
          } else {
            onError?.(classifyMicrophoneError({ name: 'no-speech' }));
          }
        } catch (err) {
          onError?.(classifyMicrophoneError(err));
        } finally {
          onEnd?.();
        }
      };

      recorder.start();
      return true;
    } catch (err) {
      onError?.(classifyMicrophoneError(err));
      return false;
    }
  }

  stop() {
    if (this.recorder && this.recorder.state !== 'inactive') {
      this.recorder.stop();
    }
  }
}
