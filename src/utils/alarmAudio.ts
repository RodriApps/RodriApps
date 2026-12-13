export type AlarmType = 'fire' | 'assault' | 'earthquake' | 'motion';

class AlarmAudioEngine {
  private ctx: AudioContext | null = null;
  private activeType: AlarmType | null = null;
  private intervalId: number | null = null;
  private activeNodes: AudioNode[] = [];
  private activeSources: OscillatorNode[] = [];
  private masterGain: GainNode | null = null;
  private volume = 0.75;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public unlock(): void {
    try {
      this.ensureContext();
    } catch {
      // Ignore if audio context cannot initialize yet
    }
  }

  public setVolume(value: number): void {
    this.volume = Math.min(1, Math.max(0.05, value));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume * 1.35, this.ctx.currentTime, 0.04);
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  public stop(): void {
    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
      this.intervalId = null;
    }

    for (const osc of this.activeSources) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // Already stopped
      }
    }
    this.activeSources = [];

    for (const node of this.activeNodes) {
      try {
        node.disconnect();
      } catch {
        // Already disconnected
      }
    }
    this.activeNodes = [];
    this.masterGain = null;
    this.activeType = null;
  }

  public start(type: AlarmType): void {
    if (this.activeType === type) return;
    this.stop();

    const ctx = this.ensureContext();
    this.activeType = type;

    const master = ctx.createGain();
    master.gain.value = this.volume * 1.35;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -10;
    compressor.knee.value = 6;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.12;

    master.connect(compressor);
    compressor.connect(ctx.destination);
    this.masterGain = master;
    this.activeNodes.push(master, compressor);

    if (type === 'fire') {
      this.startFireHorn(ctx, master);
    } else if (type === 'assault') {
      this.startAssaultSiren(ctx, master);
    } else if (type === 'motion') {
      this.startMotionAlarm(ctx, master);
    } else {
      this.startEarthquakeAlarm(ctx, master);
    }
  }

  public playArmingBeep(finalBeep = false): void {
    try {
      const ctx = this.ensureContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = finalBeep ? 1040 : 720;
      const now = ctx.currentTime;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.22 * this.volume, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + (finalBeep ? 0.25 : 0.09));
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // Ignore already disconnected
        }
      };
      osc.start(now);
      osc.stop(now + (finalBeep ? 0.26 : 0.1));
    } catch {
      // Ignore if audio context unavailable
    }
  }

  /**
   * Alarma de Fuego: Bocina industrial grave y potente en patrón Temporal-3 (185Hz + 370Hz + 555Hz).
   */
  private startFireHorn(ctx: AudioContext, master: GainNode): void {
    const triggerTemporalThreeCycle = () => {
      if (this.activeType !== 'fire') return;

      const subBass = ctx.createOscillator();
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const subGain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      const env = ctx.createGain();

      subBass.type = 'sawtooth';
      subBass.frequency.value = 185;
      subGain.gain.value = 0.75;

      osc1.type = 'sawtooth';
      osc1.frequency.value = 370;

      osc2.type = 'square';
      osc2.frequency.value = 555;

      filter.type = 'lowpass';
      filter.frequency.value = 1800;
      filter.Q.value = 1.5;

      const now = ctx.currentTime;
      env.gain.setValueAtTime(0.0001, now);

      // 3 distinct heavy fire-horn pulses (Temporal-3 standard)
      const pulses = [0, 0.55, 1.1];
      for (const offset of pulses) {
        const start = now + offset;
        env.gain.setValueAtTime(0.0001, start);
        env.gain.linearRampToValueAtTime(0.92, start + 0.025);
        env.gain.setValueAtTime(0.92, start + 0.36);
        env.gain.exponentialRampToValueAtTime(0.0001, start + 0.42);
      }

      subBass.connect(subGain);
      subGain.connect(filter);
      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(env);
      env.connect(master);

      subBass.start(now);
      osc1.start(now);
      osc2.start(now);
      subBass.stop(now + 1.65);
      osc1.stop(now + 1.65);
      osc2.stop(now + 1.65);

      this.activeSources.push(subBass, osc1, osc2);
      this.activeNodes.push(subGain, filter, env);

      osc2.onended = () => {
        for (const n of [subBass, osc1, osc2, subGain, filter, env]) {
          try {
            n.disconnect();
          } catch {
            // Ignore
          }
        }
        this.activeSources = this.activeSources.filter(
          (s) => s !== subBass && s !== osc1 && s !== osc2
        );
        this.activeNodes = this.activeNodes.filter(
          (n) => n !== subGain && n !== filter && n !== env
        );
      };
    };

    triggerTemporalThreeCycle();
    this.intervalId = window.setInterval(triggerTemporalThreeCycle, 2200);
  }

  /**
   * Alarma de Asalto: Sirena táctica grave y potente con barrido continuo (280Hz ↔ 800Hz + pulso grave 195Hz).
   */
  private startAssaultSiren(ctx: AudioContext, master: GainNode): void {
    const carrier = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const mixGain = ctx.createGain();

    carrier.type = 'sawtooth';
    carrier.frequency.value = 540;

    // Rapid heavy yelp sweep modulation (280Hz - 800Hz)
    lfo.type = 'triangle';
    lfo.frequency.value = 2.6;
    lfoGain.gain.value = 260;
    lfo.connect(lfoGain);
    lfoGain.connect(carrier.frequency);

    // Deep urgent low-frequency pulse layer
    subOsc.type = 'square';
    subOsc.frequency.value = 195;
    subGain.gain.value = 0.42;

    filter.type = 'lowpass';
    filter.frequency.value = 2200;
    filter.Q.value = 2.0;

    mixGain.gain.value = 0.92;

    carrier.connect(filter);
    subOsc.connect(subGain);
    subGain.connect(filter);
    filter.connect(mixGain);
    mixGain.connect(master);

    const now = ctx.currentTime;
    carrier.start(now);
    lfo.start(now);
    subOsc.start(now);

    this.activeSources.push(carrier, lfo, subOsc);
    this.activeNodes.push(lfoGain, subGain, filter, mixGain);

    // Alternating heavy accent pulse on deep sub-oscillator
    let toggle = false;
    this.intervalId = window.setInterval(() => {
      if (this.activeType !== 'assault') return;
      toggle = !toggle;
      subOsc.frequency.setTargetAtTime(toggle ? 260 : 195, ctx.currentTime, 0.02);
      subGain.gain.setTargetAtTime(toggle ? 0.52 : 0.25, ctx.currentTime, 0.02);
    }, 190);
  }

  /**
   * Alarma de Sismo: Alerta sísmica resonante grave-media alternante (330Hz / 495Hz + pulso 660Hz).
   */
  private startEarthquakeAlarm(ctx: AudioContext, master: GainNode): void {
    const triggerSeismicWave = () => {
      if (this.activeType !== 'earthquake') return;

      const bass = ctx.createOscillator();
      const chime = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const env = ctx.createGain();

      bass.type = 'triangle';
      chime.type = 'sine';

      const now = ctx.currentTime;
      // Alternating resonant seismic warning tones (distinct from fire horn & assault siren)
      bass.frequency.setValueAtTime(240, now);
      bass.frequency.setValueAtTime(320, now + 0.35);
      bass.frequency.setValueAtTime(240, now + 0.7);

      chime.frequency.setValueAtTime(480, now);
      chime.frequency.linearRampToValueAtTime(640, now + 0.32);
      chime.frequency.setValueAtTime(480, now + 0.35);
      chime.frequency.linearRampToValueAtTime(640, now + 0.68);
      chime.frequency.setValueAtTime(380, now + 0.7);

      filter.type = 'lowpass';
      filter.frequency.value = 1400;

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.65, now + 0.05);
      env.gain.setValueAtTime(0.6, now + 0.85);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 1.05);

      bass.connect(filter);
      chime.connect(filter);
      filter.connect(env);
      env.connect(master);

      bass.start(now);
      chime.start(now);
      bass.stop(now + 1.08);
      chime.stop(now + 1.08);

      this.activeSources.push(bass, chime);
      this.activeNodes.push(filter, env);

      chime.onended = () => {
        for (const n of [bass, chime, filter, env]) {
          try {
            n.disconnect();
          } catch {
            // Ignore
          }
        }
        this.activeSources = this.activeSources.filter((s) => s !== bass && s !== chime);
        this.activeNodes = this.activeNodes.filter((n) => n !== filter && n !== env);
      };
    };

    triggerSeismicWave();
    this.intervalId = window.setInterval(triggerSeismicWave, 1200);
  }

  /**
   * Alarma de Movimiento (Armado): Sirena de intrusión distinta que suena como la de asalto,
   * con barrido rápido doble (320Hz ↔ 920Hz) y pulso hi-lo grave (230Hz / 345Hz).
   */
  private startMotionAlarm(ctx: AudioContext, master: GainNode): void {
    const carrier = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const hiLoOsc = ctx.createOscillator();
    const hiLoGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const mixGain = ctx.createGain();

    carrier.type = 'sawtooth';
    carrier.frequency.value = 620;

    // Faster tactical intrusion sweep (320Hz - 920Hz) distinct from Assault's 2.6Hz sweep
    lfo.type = 'sawtooth';
    lfo.frequency.value = 3.6;
    lfoGain.gain.value = 300;
    lfo.connect(lfoGain);
    lfoGain.connect(carrier.frequency);

    // Distinct alternating hi-lo heavy intrusion tone
    hiLoOsc.type = 'square';
    hiLoOsc.frequency.value = 230;
    hiLoGain.gain.value = 0.45;

    filter.type = 'lowpass';
    filter.frequency.value = 2300;
    filter.Q.value = 2.1;

    mixGain.gain.value = 0.92;

    carrier.connect(filter);
    hiLoOsc.connect(hiLoGain);
    hiLoGain.connect(filter);
    filter.connect(mixGain);
    mixGain.connect(master);

    const now = ctx.currentTime;
    carrier.start(now);
    lfo.start(now);
    hiLoOsc.start(now);

    this.activeSources.push(carrier, lfo, hiLoOsc);
    this.activeNodes.push(lfoGain, hiLoGain, filter, mixGain);

    let step = false;
    this.intervalId = window.setInterval(() => {
      if (this.activeType !== 'motion') return;
      step = !step;
      hiLoOsc.frequency.setTargetAtTime(step ? 345 : 230, ctx.currentTime, 0.015);
      hiLoGain.gain.setTargetAtTime(step ? 0.52 : 0.34, ctx.currentTime, 0.015);
    }, 240);
  }
}

export const alarmAudio = new AlarmAudioEngine();
