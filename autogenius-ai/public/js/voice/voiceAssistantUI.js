import { escapeHtml } from '../components/imageGallery.js';
import { VOICE_LANGUAGES } from './sttProvider.js';
import { VOICE_STATES } from './voiceController.js';

const STATE_LABELS = {
  IDLE: 'IDLE — Ready',
  LISTENING: 'LISTENING — Speak now',
  PROCESSING: 'PROCESSING — Thinking...',
  SPEAKING: 'SPEAKING — Consultant replying',
  ERROR: 'ERROR — Check mic or retry',
};

const MIC_SVG = `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>`;

function renderActionChips(actions = []) {
  if (!Array.isArray(actions) || !actions.length) return '';
  return `<div class="row" style="margin-top:6px;gap:4px">${actions
    .map((a) => `<span class="chip ac">${escapeHtml(a.action || 'action')}</span>`)
    .join('')}</div>`;
}

function renderPanelHtml(snap, { prefix, pageContext, showClose = false, showSettings = false }) {
  const isListening = snap.state === VOICE_STATES.LISTENING;
  const isSpeaking = snap.state === VOICE_STATES.SPEAKING;
  const ctxLabel = pageContext?.currentVehicle
    ? `Context: ${pageContext.currentVehicle}`
    : `Page: ${pageContext?.currentPage || 'home'}`;

  const transcriptText =
    snap.state === VOICE_STATES.ERROR
      ? snap.errorMessage
      : snap.interimTranscript
      ? `Hearing: "${snap.interimTranscript}"`
      : isListening
      ? 'Listening... speak naturally (e.g. "SUV under 15 lakhs" or "Compare Creta and Seltos")'
      : isSpeaking
      ? 'Speaking response — tap the orb or Stop to interrupt anytime.'
      : 'Tap the orb to speak, or type a question below.';

  const langOptions = VOICE_LANGUAGES.map(
    (l) =>
      `<option value="${escapeHtml(l.code)}" ${snap.language === l.code ? 'selected' : ''} ${l.supported ? '' : 'disabled'}>${escapeHtml(l.label)}</option>`
  ).join('');

  const voiceOptions = [
    `<option value="">Auto (Indian/Natural English)</option>`,
    ...snap.voices
      .slice(0, 25)
      .map(
        (v) =>
          `<option value="${escapeHtml(v.name)}" ${snap.voiceName === v.name ? 'selected' : ''}>${escapeHtml(v.name)} (${escapeHtml(v.lang)})</option>`
      ),
  ].join('');

  return `
    <div class="voice-panel" data-prefix="${prefix}">
      <div class="voice-header">
        <div>
          <strong>AutoGenius Voice Assistant</strong>
          <div class="mut">${escapeHtml(ctxLabel)} · AI: ${escapeHtml(snap.aiProviderLabel)}</div>
        </div>
        <div class="row" style="gap:6px">
          <button class="btn alt sm" data-role="toggle-mode">${snap.mode === 'voice' ? 'Text mode' : 'Voice mode'}</button>
          <button class="btn alt sm" data-role="toggle-settings" aria-expanded="${showSettings}">Settings</button>
          ${showClose ? '<button class="btn alt sm" data-role="close-drawer" aria-label="Minimize assistant">✕</button>' : ''}
        </div>
      </div>

      <div class="voice-orb-stage">
        <div class="voice-orb-wrap">
          <canvas class="voice-canvas" width="164" height="164" data-role="orb-canvas"></canvas>
          <button
            class="voice-mic-btn"
            data-role="mic-btn"
            data-state="${snap.state}"
            aria-label="${isListening ? 'Stop listening' : isSpeaking ? 'Interrupt and speak' : 'Start voice input'}"
          >
            ${MIC_SVG}
          </button>
        </div>

        <div class="row" style="justify-content:center;gap:6px">
          <span class="state-pill" data-state="${snap.state}">${escapeHtml(STATE_LABELS[snap.state] || snap.state)}</span>
          ${
            snap.continuousSupported
              ? `<button class="opt ${snap.handsFree ? 'on' : ''}" style="padding:4px 10px;font-size:12px" data-role="toggle-handsfree">Hands-free: ${snap.handsFree ? 'ON' : 'OFF'}</button>`
              : `<span class="chip warn">Push-to-talk (continuous STT unsupported)</span>`
          }
        </div>

        <div class="transcript-box ${snap.interimTranscript ? 'live' : ''}">${escapeHtml(transcriptText)}</div>
      </div>

      <div class="row" style="padding:0 16px;justify-content:space-between">
        <div class="row" style="gap:6px">
          <button class="btn alt sm" data-role="pause-btn" ${isSpeaking ? '' : 'disabled'}>${snap.paused ? 'Resume' : 'Pause'}</button>
          <button class="btn alt sm" data-role="stop-btn" ${isSpeaking || isListening ? '' : 'disabled'}>Interrupt / Stop</button>
          <button class="btn alt sm" data-role="mute-btn">${snap.muted ? 'Unmute TTS' : 'Mute TTS'}</button>
        </div>
        <button class="btn alt sm" data-role="clear-btn">Clear</button>
      </div>

      ${
        showSettings
          ? `<div class="voice-settings">
              <div class="row">
                <label style="flex:1">Language
                  <select data-role="lang-select">${langOptions}</select>
                </label>
                <label style="flex:1">Speed (${snap.speechRate.toFixed(2)}x)
                  <input type="range" min="0.7" max="1.5" step="0.05" value="${snap.speechRate}" data-role="rate-range" />
                </label>
              </div>
              <label>Voice
                <select data-role="voice-select">${voiceOptions}</select>
              </label>
            </div>`
          : ''
      }

      <div class="chat-scroll" data-role="chat-log">
        ${snap.messages
          .map(
            (m) => `
          <div class="m ${m.role === 'user' ? 'u' : ''}">
            <div>${escapeHtml(m.content)}</div>
            ${m.role === 'assistant' ? renderActionChips(m.actions) : ''}
          </div>`
          )
          .join('')}
      </div>

      <div class="voice-controls">
        <div class="row" style="gap:6px">
          <input
            data-role="text-input"
            style="flex:1"
            placeholder="Ask: SUV under 15 lakhs, Compare Creta and Seltos, What is the EMI?"
            aria-label="Message AutoGenius Voice Assistant"
          />
          <button class="btn sm" data-role="send-btn">Send</button>
        </div>
      </div>
    </div>
  `;
}

export class VoiceAssistantUI {
  constructor({ controller, getPageContext }) {
    this.controller = controller;
    this.getPageContext = getPageContext;
    this.drawerOpen = false;
    this.showSettings = false;
    this.inlineContainer = null;

    this.floatingRoot = document.getElementById('voice-root');
    this.controller.subscribe(() => this.render());
  }

  openDrawer() {
    this.drawerOpen = true;
    this.render();
  }

  closeDrawer() {
    this.drawerOpen = false;
    this.render();
  }

  mountInline(container) {
    this.inlineContainer = container;
    this.render();
  }

  unmountInline() {
    this.inlineContainer = null;
  }

  bindPanelEvents(root, prefix) {
    if (!root) return;
    const byRole = (role) => root.querySelector(`[data-role="${role}"]`);

    const canvas = byRole('orb-canvas');
    if (canvas) {
      this.controller.visualizer.attachCanvas(canvas);
    }

    const chatLog = byRole('chat-log');
    if (chatLog) {
      chatLog.scrollTop = chatLog.scrollHeight;
    }

    byRole('mic-btn').onclick = () => this.controller.startListening();
    byRole('toggle-mode').onclick = () =>
      this.controller.setMode(this.controller.mode === 'voice' ? 'text' : 'voice');
    byRole('toggle-settings').onclick = () => {
      this.showSettings = !this.showSettings;
      this.render();
    };
    const closeBtn = byRole('close-drawer');
    if (closeBtn) closeBtn.onclick = () => this.closeDrawer();

    const hfBtn = byRole('toggle-handsfree');
    if (hfBtn) hfBtn.onclick = () => this.controller.setHandsFree(!this.controller.handsFree);

    byRole('pause-btn').onclick = () => this.controller.togglePauseSpeech();
    byRole('stop-btn').onclick = () => {
      this.controller.interruptSpeech();
      this.controller.stopListening();
    };
    byRole('mute-btn').onclick = () => this.controller.toggleMute();
    byRole('clear-btn').onclick = () => this.controller.clearConversation();

    const langSelect = byRole('lang-select');
    if (langSelect) langSelect.onchange = (e) => this.controller.setLanguage(e.target.value);

    const voiceSelect = byRole('voice-select');
    if (voiceSelect) voiceSelect.onchange = (e) => this.controller.setVoiceName(e.target.value);

    const rateRange = byRole('rate-range');
    if (rateRange) rateRange.onchange = (e) => this.controller.setSpeechRate(e.target.value);

    const input = byRole('text-input');
    const sendBtn = byRole('send-btn');
    const submit = () => {
      const val = input.value.trim();
      if (!val) return;
      input.value = '';
      this.controller.submitText(val);
    };
    sendBtn.onclick = submit;
    input.onkeydown = (e) => {
      if (e.key === 'Enter') submit();
    };
    input.dataset.prefix = prefix;
  }

  render() {
    const snap = this.controller.getSnapshot();
    const pageContext = this.getPageContext();

    // Preserve active input text if user is typing during a state update
    const activeInput = document.activeElement?.dataset?.role === 'text-input' ? document.activeElement : null;
    const savedDraft = activeInput ? activeInput.value : '';
    const savedPrefix = activeInput ? activeInput.dataset.prefix : null;

    if (this.inlineContainer && document.body.contains(this.inlineContainer)) {
      this.inlineContainer.innerHTML = `<div class="card" style="padding:0;overflow:hidden">${renderPanelHtml(snap, {
        prefix: 'inline',
        pageContext,
        showClose: false,
        showSettings: this.showSettings,
      })}</div>`;
      this.bindPanelEvents(this.inlineContainer, 'inline');
    }

    if (this.floatingRoot) {
      this.floatingRoot.innerHTML = `
        ${
          this.drawerOpen
            ? `<div class="voice-drawer" role="dialog" aria-label="AutoGenius Voice Assistant">${renderPanelHtml(snap, {
                prefix: 'drawer',
                pageContext,
                showClose: true,
                showSettings: this.showSettings,
              })}</div>`
            : ''
        }
        <button class="voice-fab" id="ag-voice-fab" data-state="${snap.state}" aria-label="Open AutoGenius Voice Assistant">
          <span class="voice-fab-dot">${MIC_SVG.replace('width="28" height="28"', 'width="18" height="18"')}</span>
          <span>${snap.state === 'IDLE' ? 'Ask Voice AI' : snap.state}</span>
        </button>
      `;

      const fab = this.floatingRoot.querySelector('#ag-voice-fab');
      fab.onclick = () => {
        this.drawerOpen = !this.drawerOpen;
        this.render();
      };

      const drawer = this.floatingRoot.querySelector('.voice-drawer');
      if (drawer) {
        this.bindPanelEvents(drawer, 'drawer');
      }
    }

    if (savedPrefix) {
      const target = document.querySelector(`.voice-panel[data-prefix="${savedPrefix}"] [data-role="text-input"]`);
      if (target) {
        target.value = savedDraft;
        target.focus();
      }
    }
  }
}
