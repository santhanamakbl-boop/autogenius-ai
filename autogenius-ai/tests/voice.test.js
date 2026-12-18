import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyMicrophoneError, getSpeechRecognitionCtor } from '../public/js/voice/sttProvider.js';
import { HybridTTSProvider } from '../public/js/voice/ttsProvider.js';
import { VOICE_STATES, VoiceController } from '../public/js/voice/voiceController.js';

function createMockWindow({ speechSupported = true, micPermissionDenied = false } = {}) {
  const utterances = [];
  let cancelled = 0;

  class MockUtterance {
    constructor(text) {
      this.text = text;
      this.lang = 'en-IN';
      this.rate = 1;
      this.onstart = null;
      this.onend = null;
      this.onerror = null;
    }
  }

  class MockSpeechRecognition {
    constructor() {
      this.lang = 'en-IN';
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
      MockSpeechRecognition.lastInstance = this;
    }
    start() {}
    abort() {
      this.onend?.();
    }
  }

  const win = {
    SpeechRecognition: speechSupported ? MockSpeechRecognition : undefined,
    SpeechSynthesisUtterance: MockUtterance,
    speechSynthesis: {
      speaking: false,
      paused: false,
      getVoices: () => [
        { name: 'Google US English', lang: 'en-US' },
        { name: 'Microsoft Heera - English (India)', lang: 'en-IN' },
      ],
      speak(utt) {
        this.speaking = true;
        utterances.push(utt);
        utt.onstart?.();
      },
      pause() {
        this.paused = true;
      },
      resume() {
        this.paused = false;
      },
      cancel() {
        cancelled++;
        this.speaking = false;
        this.paused = false;
      },
    },
    navigator: {
      mediaDevices: {
        getUserMedia: async () => {
          if (micPermissionDenied) {
            const e = new Error('Permission denied');
            e.name = 'NotAllowedError';
            throw e;
          }
          return { getTracks: () => [{ stop() {} }] };
        },
      },
    },
  };

  return { win, utterances, getCancelledCount: () => cancelled, MockSpeechRecognition };
}

test('classifies microphone permission errors and browser compatibility correctly', () => {
  const denied = classifyMicrophoneError({ name: 'NotAllowedError' });
  assert.equal(denied.code, 'permission-denied');
  assert.match(denied.message, /permission was denied/i);

  const missing = classifyMicrophoneError({ name: 'NotFoundError' });
  assert.equal(missing.code, 'no-microphone');

  assert.equal(getSpeechRecognitionCtor({}), null);
});

test('HybridTTSProvider sorts Indian/natural voices first and supports pause, resume, and interrupt', async () => {
  const { win, utterances, getCancelledCount } = createMockWindow();
  const tts = new HybridTTSProvider({ win });

  const voices = tts.getVoices();
  assert.equal(voices[0].lang, 'en-IN');

  const speakPromise = tts.speak('Hyundai Creta is a strong match.');
  assert.equal(utterances.length, 1);

  assert.equal(tts.pause(), true);
  assert.equal(tts.paused, true);
  assert.equal(tts.resume(), true);
  assert.equal(tts.paused, false);

  tts.stop();
  assert.ok(getCancelledCount() >= 1);
  utterances[0].onend?.();
  await speakPromise;
});

test('VoiceController transitions cleanly through LISTENING, ERROR on mic denial, and interrupt from SPEAKING', async () => {
  // Mic permission denied path
  const deniedEnv = createMockWindow({ micPermissionDenied: true });
  const ctrlDenied = new VoiceController({ win: deniedEnv.win });
  await ctrlDenied.startListening();
  assert.equal(ctrlDenied.state, VOICE_STATES.ERROR);
  assert.match(ctrlDenied.errorMessage, /permission was denied/i);

  // Unsupported continuous speech falls back cleanly
  const noSpeechEnv = createMockWindow({ speechSupported: false });
  const toasts = [];
  const ctrlNoSpeech = new VoiceController({
    win: noSpeechEnv.win,
    onToast: (m) => toasts.push(m),
  });
  assert.equal(ctrlNoSpeech.setHandsFree(true), false);
  assert.ok(toasts.length === 1);

  // Interrupt active AI speech transitions back to IDLE
  const okEnv = createMockWindow();
  const ctrl = new VoiceController({ win: okEnv.win });
  ctrl.setState(VOICE_STATES.SPEAKING);
  assert.equal(ctrl.interruptSpeech(), true);
  assert.equal(ctrl.state, VOICE_STATES.IDLE);
});
