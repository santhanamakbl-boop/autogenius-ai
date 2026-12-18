export class CircularAudioVisualizer {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.rafId = null;
    this.state = 'IDLE';
    this.audioCtx = null;
    this.analyser = null;
    this.source = null;
    this.freqData = null;
    this.phase = 0;
  }

  attachCanvas(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    if (this.canvas && !this.rafId) {
      this.startLoop();
    }
  }

  setState(state) {
    this.state = state;
  }

  async attachMicStream(stream) {
    this.detachMicStream();
    if (!stream || typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.audioCtx = new AudioCtx();
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 64;
      this.source = this.audioCtx.createMediaStreamSource(stream);
      this.source.connect(this.analyser);
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
    } catch {
      this.detachMicStream();
    }
  }

  detachMicStream() {
    if (this.source) {
      try {
        this.source.disconnect();
      } catch {}
      this.source = null;
    }
    if (this.audioCtx) {
      try {
        this.audioCtx.close();
      } catch {}
      this.audioCtx = null;
    }
    this.analyser = null;
    this.freqData = null;
  }

  startLoop() {
    const draw = () => {
      this.renderFrame();
      this.rafId = requestAnimationFrame(draw);
    };
    this.rafId = requestAnimationFrame(draw);
  }

  destroy() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.detachMicStream();
    this.canvas = null;
    this.ctx = null;
  }

  renderFrame() {
    if (!this.canvas || !this.ctx) return;
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const baseRadius = 46;
    const bars = 36;

    ctx.clearRect(0, 0, w, h);
    this.phase += this.state === 'PROCESSING' ? 0.1 : 0.055;

    let color = 'rgba(61, 139, 255, 0.55)';
    if (this.state === 'LISTENING') color = 'rgba(62, 207, 142, 0.85)';
    else if (this.state === 'SPEAKING') color = 'rgba(255, 138, 61, 0.85)';
    else if (this.state === 'PROCESSING') color = 'rgba(165, 180, 252, 0.85)';
    else if (this.state === 'ERROR') color = 'rgba(255, 93, 93, 0.8)';

    if (this.analyser && this.freqData && this.state === 'LISTENING') {
      this.analyser.getByteFrequencyData(this.freqData);
    }

    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';

    for (let i = 0; i < bars; i++) {
      const angle = (i / bars) * Math.PI * 2 - Math.PI / 2;
      let amp = 3;

      if (this.state === 'LISTENING') {
        if (this.freqData) {
          const bin = this.freqData[i % this.freqData.length] || 0;
          amp = 4 + (bin / 255) * 24;
        } else {
          amp = 5 + Math.abs(Math.sin(this.phase * 2 + i * 0.45)) * 12;
        }
      } else if (this.state === 'SPEAKING') {
        amp = 5 + Math.abs(Math.sin(this.phase * 2.4 + i * 0.5)) * 18;
      } else if (this.state === 'PROCESSING') {
        const wave = Math.sin(this.phase * 3 - i * 0.35);
        amp = 4 + Math.max(0, wave) * 14;
      } else if (this.state === 'IDLE') {
        amp = 2.5 + Math.sin(this.phase + i * 0.25) * 1.5;
      }

      const x1 = cx + Math.cos(angle) * baseRadius;
      const y1 = cy + Math.sin(angle) * baseRadius;
      const x2 = cx + Math.cos(angle) * (baseRadius + amp);
      const y2 = cy + Math.sin(angle) * (baseRadius + amp);

      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  }
}
