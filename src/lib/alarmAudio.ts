class AlarmAudioEngine {
  private ctx: AudioContext | null = null;
  private oscA: OscillatorNode | null = null;
  private oscB: OscillatorNode | null = null;
  private gain: GainNode | null = null;
  private timer: number | null = null;
  private playing = false;

  public start(): void {
    if (this.playing) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.gain = this.ctx.createGain();
      this.gain.gain.value = 0.0001;
      this.gain.connect(this.ctx.destination);

      this.oscA = this.ctx.createOscillator();
      this.oscB = this.ctx.createOscillator();
      this.oscA.type = 'sawtooth';
      this.oscB.type = 'square';
      this.oscA.frequency.value = 880;
      this.oscB.frequency.value = 1174;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 2600;

      this.oscA.connect(filter);
      this.oscB.connect(filter);
      filter.connect(this.gain);

      this.oscA.start();
      this.oscB.start();
      this.playing = true;

      let high = false;
      const tick = () => {
        if (!this.ctx || !this.oscA || !this.oscB || !this.gain) return;
        const now = this.ctx.currentTime;
        high = !high;
        this.oscA.frequency.setTargetAtTime(high ? 960 : 680, now, 0.03);
        this.oscB.frequency.setTargetAtTime(high ? 1280 : 880, now, 0.03);
        this.gain.gain.setTargetAtTime(0.22, now, 0.02);
        this.gain.gain.setTargetAtTime(0.05, now + 0.36, 0.04);
      };

      tick();
      this.timer = window.setInterval(tick, 460);

      if (navigator.vibrate) {
        navigator.vibrate([400, 150, 400, 150, 400]);
      }
    } catch {
      this.playing = false;
    }
  }

  public stop(): void {
    this.playing = false;
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    try {
      this.oscA?.stop();
      this.oscB?.stop();
      this.ctx?.close();
    } catch {
      // Ignore audio teardown errors on locked contexts
    }
    this.oscA = null;
    this.oscB = null;
    this.gain = null;
    this.ctx = null;
    if (navigator.vibrate) {
      navigator.vibrate(0);
    }
  }

  public playShortBeep(): void {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = 880;
      gain.gain.value = 0.14;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.28);
      osc.stop(ctx.currentTime + 0.3);
      window.setTimeout(() => {
        ctx.close().catch(() => {});
      }, 360);
    } catch {
      // Ignore autoplay blocks
    }
  }

  public isPlaying(): boolean {
    return this.playing;
  }
}

export const alarmAudio = new AlarmAudioEngine();
