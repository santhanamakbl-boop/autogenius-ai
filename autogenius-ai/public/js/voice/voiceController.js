import { api } from '../api.js';
import { CircularAudioVisualizer } from './audioVisualizer.js';
import {
  ServerMediaRecorderSTTProvider,
  WebSpeechSTTProvider,
  classifyMicrophoneError,
} from './sttProvider.js';
import { HybridTTSProvider } from './ttsProvider.js';

export const VOICE_STATES = Object.freeze({
  IDLE: 'IDLE',
  LISTENING: 'LISTENING',
  PROCESSING: 'PROCESSING',
  SPEAKING: 'SPEAKING',
  ERROR: 'ERROR',
});

export class VoiceController {
  constructor({ getPageContext, onDirective, onToast, win = typeof window !== 'undefined' ? window : undefined } = {}) {
    this.win = win;
    this.getPageContext = getPageContext || (() => ({}));
    this.onDirective = onDirective || (() => {});
    this.onToast = onToast || (() => {});

    this.webSpeech = new WebSpeechSTTProvider({ win });
    this.serverStt = new ServerMediaRecorderSTTProvider({ win });
    this.tts = new HybridTTSProvider({ win });
    this.visualizer = new CircularAudioVisualizer();

    this.state = VOICE_STATES.IDLE;
    this.mode = 'voice'; // 'voice' | 'text'
    this.handsFree = false;
    this.language = 'en-IN';
    this.voiceName = '';
    this.speechRate = 1.0;
    this.muted = false;
    this.paused = false;
    this.interimTranscript = '';
    this.errorMessage = '';
    this.micStream = null;
    this.serverSttAvailable = false;
    this.aiProviderLabel = 'local-grounded';
    this.supportedLanguages = [];
    this.messages = [
      {
        role: 'assistant',
        content:
          "Hi, I'm AutoGenius Voice Assistant. Tell me your budget, city or highway needs, or ask me to compare models, open interior photos, or calculate EMI.",
        actions: [],
      },
    ];

    this.listeners = new Set();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  getSnapshot() {
    return {
      state: this.state,
      mode: this.mode,
      handsFree: this.handsFree,
      language: this.language,
      voiceName: this.voiceName,
      speechRate: this.speechRate,
      muted: this.muted,
      paused: this.paused,
      interimTranscript: this.interimTranscript,
      errorMessage: this.errorMessage,
      messages: this.messages,
      sttSupported: this.webSpeech.isSupported() || (this.serverSttAvailable && this.serverStt.isSupported()),
      continuousSupported: this.webSpeech.isSupported(),
      ttsSupported: this.tts.isSupported(),
      voices: this.tts.getVoices(),
      aiProviderLabel: this.aiProviderLabel,
      supportedLanguages: this.supportedLanguages,
    };
  }

  setState(nextState, errorMessage = '') {
    this.state = nextState;
    this.errorMessage = errorMessage;
    this.visualizer.setState(nextState);
    this.emit();
  }

  async init() {
    try {
      const [cfg, hist, prefRes] = await Promise.all([
        api.getVoiceConfig(),
        api.getAssistantHistory(),
        api.getPreferences(),
      ]);

      this.serverSttAvailable = Boolean(cfg.serverSttAvailable);
      this.tts.setServerTtsAvailable(cfg.serverTtsAvailable);
      this.aiProviderLabel = cfg.aiProvider || 'local-grounded';
      this.supportedLanguages = cfg.supportedLanguages || [];

      if (prefRes?.preferences) {
        this.language = prefRes.preferences.language || 'en-IN';
        this.voiceName = prefRes.preferences.preferred_voice || '';
        this.speechRate = prefRes.preferences.speech_rate || 1.0;
        this.handsFree =
          prefRes.preferences.voice_mode === 'hands-free' && this.webSpeech.isSupported();
      }

      if (Array.isArray(hist?.messages) && hist.messages.length > 0) {
        this.messages = hist.messages;
      }
    } catch {
      // Keep safe defaults if server isn't reachable during unit tests
    }
    this.emit();
  }

  setMode(mode) {
    this.mode = mode === 'text' ? 'text' : 'voice';
    if (this.mode === 'text' && this.state === VOICE_STATES.LISTENING) {
      this.stopListening();
    }
    this.emit();
  }

  setHandsFree(enabled) {
    if (enabled && !this.webSpeech.isSupported()) {
      this.handsFree = false;
      this.onToast('Continuous hands-free listening is unavailable in this browser; using push-to-talk.');
      this.emit();
      return false;
    }
    this.handsFree = Boolean(enabled);
    api.updatePreferences({ voice_mode: this.handsFree ? 'hands-free' : 'push-to-talk' }).catch(() => {});
    this.emit();
    return true;
  }

  setLanguage(lang) {
    this.language = lang;
    api.updatePreferences({ language: lang }).catch(() => {});
    this.emit();
  }

  setVoiceName(name) {
    this.voiceName = name;
    api.updatePreferences({ preferred_voice: name }).catch(() => {});
    this.emit();
  }

  setSpeechRate(rate) {
    this.speechRate = Math.max(0.7, Math.min(1.5, Number(rate || 1.0)));
    api.updatePreferences({ speech_rate: this.speechRate }).catch(() => {});
    this.emit();
  }

  toggleMute() {
    this.muted = !this.muted;
    this.tts.setMuted(this.muted);
    if (this.muted && this.state === VOICE_STATES.SPEAKING) {
      this.setState(VOICE_STATES.IDLE);
    } else {
      this.emit();
    }
  }

  interruptSpeech() {
    if (this.state === VOICE_STATES.SPEAKING) {
      this.tts.stop();
      this.paused = false;
      this.setState(VOICE_STATES.IDLE);
      return true;
    }
    return false;
  }

  togglePauseSpeech() {
    if (this.state !== VOICE_STATES.SPEAKING) return false;
    if (this.paused) {
      this.tts.resume();
      this.paused = false;
    } else {
      this.tts.pause();
      this.paused = true;
    }
    this.emit();
    return true;
  }

  releaseMicStream() {
    this.visualizer.detachMicStream();
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
  }

  async startListening() {
    // Interrupt active speech immediately (barge-in)
    if (this.state === VOICE_STATES.SPEAKING) {
      this.tts.stop();
      this.paused = false;
    }

    if (this.state === VOICE_STATES.LISTENING) {
      this.stopListening();
      return;
    }

    this.interimTranscript = '';
    this.errorMessage = '';

    if (!this.webSpeech.isSupported() && !(this.serverSttAvailable && this.serverStt.isSupported())) {
      const err = classifyMicrophoneError({ name: 'NotSupportedError' });
      this.setState(VOICE_STATES.ERROR, err.message);
      return;
    }

    // Request mic permission & attach live audio stream to circular visualizer
    if (this.webSpeech.isSupported()) {
      const perm = await this.webSpeech.requestMicPermission();
      if (!perm.ok) {
        this.setState(VOICE_STATES.ERROR, perm.error.message);
        return;
      }
      if (perm.stream) {
        this.micStream = perm.stream;
        await this.visualizer.attachMicStream(perm.stream);
      }

      this.setState(VOICE_STATES.LISTENING);
      let receivedFinal = false;

      const started = this.webSpeech.start({
        lang: this.language,
        continuous: false, // Clean turn-taking; hands-free automatically re-arms after TTS ends
        onInterim: (text) => {
          this.interimTranscript = text;
          this.emit();
        },
        onFinal: (finalText) => {
          receivedFinal = true;
          this.interimTranscript = '';
          this.webSpeech.stop();
          this.releaseMicStream();
          this.handleUserUtterance(finalText, true);
        },
        onError: (err) => {
          this.releaseMicStream();
          this.interimTranscript = '';
          this.setState(VOICE_STATES.ERROR, err.message);
        },
        onEnd: () => {
          this.releaseMicStream();
          if (!receivedFinal && this.state === VOICE_STATES.LISTENING) {
            this.interimTranscript = '';
            this.setState(VOICE_STATES.IDLE);
          }
        },
      });

      if (!started) {
        this.releaseMicStream();
      }
      return;
    }

    // Fallback: Server Whisper STT via MediaRecorder
    this.setState(VOICE_STATES.LISTENING);
    await this.serverStt.start({
      lang: this.language,
      onInterim: (text) => {
        this.interimTranscript = text;
        this.emit();
      },
      onFinal: (finalText) => {
        this.interimTranscript = '';
        this.handleUserUtterance(finalText, true);
      },
      onError: (err) => {
        this.interimTranscript = '';
        this.setState(VOICE_STATES.ERROR, err.message);
      },
      onEnd: () => {
        if (this.state === VOICE_STATES.LISTENING) {
          this.setState(VOICE_STATES.IDLE);
        }
      },
    });
  }

  stopListening() {
    this.webSpeech.stop();
    this.serverStt.stop();
    this.releaseMicStream();
    this.interimTranscript = '';
    if (this.state === VOICE_STATES.LISTENING) {
      this.setState(VOICE_STATES.IDLE);
    }
  }

  async submitText(text) {
    const clean = String(text || '').trim();
    if (!clean) return;
    this.interruptSpeech();
    await this.handleUserUtterance(clean, this.mode === 'voice' && !this.muted);
  }

  async handleUserUtterance(text, speakReply = true) {
    this.messages.push({ role: 'user', content: text, actions: [] });
    this.setState(VOICE_STATES.PROCESSING);

    try {
      const pageContext = this.getPageContext();
      const response = await api.chatAssistant(text, pageContext);

      if (response.provider) {
        this.aiProviderLabel = response.provider;
      }

      this.messages.push({
        role: 'assistant',
        content: response.reply,
        actions: response.actions || [],
        provider: response.provider,
      });

      if (Array.isArray(response.uiDirectives)) {
        for (const directive of response.uiDirectives) {
          if (directive) this.onDirective(directive);
        }
      }

      if (speakReply && !this.muted && this.tts.isSupported()) {
        this.setState(VOICE_STATES.SPEAKING);
        await this.tts.speak(response.reply, {
          voiceName: this.voiceName,
          rate: this.speechRate,
          lang: this.language,
          onStart: () => {
            if (this.state !== VOICE_STATES.SPEAKING) {
              this.setState(VOICE_STATES.SPEAKING);
            }
          },
          onEnd: () => {
            this.paused = false;
            this.setState(VOICE_STATES.IDLE);
            if (this.handsFree && this.mode === 'voice' && this.webSpeech.isSupported()) {
              setTimeout(() => {
                if (this.state === VOICE_STATES.IDLE && this.handsFree) {
                  this.startListening();
                }
              }, 280);
            }
          },
          onError: () => {
            this.paused = false;
            this.setState(VOICE_STATES.IDLE);
          },
        });
      } else {
        this.setState(VOICE_STATES.IDLE);
      }
    } catch (err) {
      const msg = err?.message || 'Assistant request failed. Please try again.';
      this.messages.push({
        role: 'assistant',
        content: `I hit an issue reaching the consultant service (${msg}). Please try again.`,
        actions: [],
      });
      this.setState(VOICE_STATES.ERROR, msg);
    }
  }

  async clearConversation() {
    this.interruptSpeech();
    this.stopListening();
    try {
      await api.clearAssistantHistory();
    } catch {
      // ignore
    }
    this.messages = [
      {
        role: 'assistant',
        content: 'Conversation cleared. How can I help you find or compare your next car?',
        actions: [],
      },
    ];
    this.setState(VOICE_STATES.IDLE);
  }
}
