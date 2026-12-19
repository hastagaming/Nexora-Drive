import type { EngineSoundProfile } from "../vehicle/VehicleDatabase";

export interface AudioFrame {
  driving: boolean;
  rpm01: number;
  throttle: number;
  speed: number;
  maxSpeed: number;
  slip: number;
  nitro: boolean;
  engine: EngineSoundProfile | null;
  walkSpeed: number;
  sirenLevel: number;
  sirenPan: number;
  traffic: number;
  night: number;
  horn: boolean;
  paused: boolean;
}

interface NoiseVoice {
  filter: BiquadFilterNode;
  gain: GainNode;
}

const PROGRESSION = [
  { root: 110.0, minor: true },
  { root: 87.31, minor: false },
  { root: 130.81, minor: false },
  { root: 98.0, minor: false },
] as const;
const ARP_PATTERN = [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 2, 1, 3, 2] as const;
const BPM = 104;

export class AudioManager {
  musicEnabled = true;

  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfx: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private engineOsc: OscillatorNode[] = [];
  private engineMix: GainNode[] = [];
  private engineFilter: BiquadFilterNode | null = null;
  private engineOut: GainNode | null = null;
  private screech: NoiseVoice | null = null;
  private wind: NoiseVoice | null = null;
  private nitroVoice: NoiseVoice | null = null;
  private ambient: NoiseVoice | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private sirenPan: StereoPannerNode | null = null;
  private hornGain: GainNode | null = null;
  private stepAccum = 0;
  private musicTimer: number | null = null;
  private nextNoteTime = 0;
  private musicStep = 0;

  /** Must be called from a user gesture (click / key press). Safe to call repeatedly. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const Ctor =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;

    const ctx = new Ctor();
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = 0.85;
    master.connect(ctx.destination);
    this.master = master;
    const sfx = ctx.createGain();
    sfx.connect(master);
    this.sfx = sfx;
    const musicBus = ctx.createGain();
    musicBus.gain.value = this.musicEnabled ? 0.55 : 0;
    musicBus.connect(master);
    this.musicBus = musicBus;

    const length = ctx.sampleRate * 2;
    const noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    this.noise = noise;

    this.buildEngine(ctx, sfx);
    this.screech = this.noiseVoice(ctx, sfx, "bandpass", 1900, 5);
    this.wind = this.noiseVoice(ctx, sfx, "lowpass", 600, 0.7);
    this.nitroVoice = this.noiseVoice(ctx, sfx, "highpass", 1400, 0.7);
    this.ambient = this.noiseVoice(ctx, sfx, "lowpass", 380, 0.7);
    this.buildSiren(ctx, sfx);
    this.buildHorn(ctx, sfx);
    if (this.musicEnabled) this.startMusic();
    void ctx.resume();
  }

  setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    if (!this.ctx || !this.musicBus) return;
    this.musicBus.gain.setTargetAtTime(enabled ? 0.55 : 0, this.ctx.currentTime, 0.1);
    if (enabled) this.startMusic();
    else this.stopMusic();
  }

  update(dt: number, f: AudioFrame): void {
    const ctx = this.ctx;
    const master = this.master;
    const filter = this.engineFilter;
    const engineOut = this.engineOut;
    if (!ctx || !master || !filter || !engineOut) return;
    if (!this.screech || !this.wind || !this.nitroVoice || !this.ambient) return;
    if (!this.sirenOsc || !this.sirenGain || !this.sirenPan || !this.hornGain) return;

    const t = ctx.currentTime;
    master.gain.setTargetAtTime(f.paused ? 0 : 0.85, t, 0.05);
    if (f.paused) return;

    if (f.driving && f.engine) {
      const e = f.engine;
      const base = e.baseFrequency * (0.9 + f.rpm01 * 3.6);
      this.engineOsc[0].frequency.setTargetAtTime(base, t, 0.04);
      this.engineOsc[1].frequency.setTargetAtTime(base * 2.005, t, 0.04);
      this.engineOsc[2].frequency.setTargetAtTime(base * 0.5, t, 0.04);
      this.engineMix[1].gain.setTargetAtTime(0.1 + e.harmonics * 0.03, t, 0.1);
      filter.frequency.setTargetAtTime(400 + f.rpm01 * 2400 + f.throttle * 900, t, 0.05);
      engineOut.gain.setTargetAtTime(0.05 + f.throttle * 0.07 + f.rpm01 * 0.03, t, 0.06);
    } else {
      engineOut.gain.setTargetAtTime(0, t, 0.08);
    }

    const speed01 = f.maxSpeed > 0 ? Math.min(1.2, f.speed / f.maxSpeed) : 0;
    this.screech.gain.gain.setTargetAtTime(f.driving ? Math.min(1, f.slip) * 0.16 : 0, t, 0.05);
    this.wind.gain.gain.setTargetAtTime(f.driving ? Math.pow(speed01, 1.5) * 0.14 : 0, t, 0.1);
    this.wind.filter.frequency.setTargetAtTime(300 + speed01 * 1200, t, 0.1);
    this.nitroVoice.gain.gain.setTargetAtTime(f.nitro ? 0.15 : 0, t, 0.05);
    this.ambient.gain.gain.setTargetAtTime((0.035 + f.traffic * 0.04) * (1 - f.night * 0.4), t, 0.3);

    const sweep = 650 + 350 * (0.5 + 0.5 * Math.sin(t * 4.2));
    this.sirenOsc.frequency.setTargetAtTime(sweep, t, 0.03);
    this.sirenGain.gain.setTargetAtTime(f.sirenLevel * 0.06, t, 0.1);
    this.sirenPan.pan.setTargetAtTime(Math.max(-1, Math.min(1, f.sirenPan)), t, 0.1);

    this.hornGain.gain.setTargetAtTime(f.horn ? 0.09 : 0, t, 0.015);

    if (!f.driving && Math.abs(f.walkSpeed) > 0.5) {
      this.stepAccum += Math.abs(f.walkSpeed) * dt;
      if (this.stepAccum >= 1.2) {
        this.stepAccum -= 1.2;
        this.burst(0.07, "lowpass", 420, 0.8, 0.12);
      }
    }
  }

  uiClick(): void {
    this.tone(880, 0.06, "square", 0.05);
  }

  door(): void {
    this.burst(0.12, "lowpass", 900, 0.8, 0.25);
    this.tone(140, 0.12, "sine", 0.2, 0.02, 70);
  }

  impact(strength: number): void {
    const s = Math.max(0.1, Math.min(1, strength));
    this.burst(0.35, "lowpass", 600 + s * 900, 0.8, 0.35 * s);
    this.tone(110, 0.25, "sine", 0.3 * s, 0, 40);
  }

  thud(): void {
    this.tone(120, 0.18, "sine", 0.3, 0, 45);
    this.burst(0.12, "lowpass", 500, 0.8, 0.18);
  }

  wanted(): void {
    this.tone(880, 0.12, "square", 0.07);
    this.tone(660, 0.12, "square", 0.07, 0.14);
    this.tone(880, 0.12, "square", 0.07, 0.28);
  }

  missionStart(): void {
    this.tone(440, 0.12, "triangle", 0.1);
    this.tone(554, 0.12, "triangle", 0.1, 0.12);
    this.tone(660, 0.2, "triangle", 0.1, 0.24);
  }

  checkpoint(): void {
    this.tone(990, 0.1, "sine", 0.12);
    this.tone(1320, 0.14, "sine", 0.12, 0.09);
  }

  missionComplete(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => this.tone(freq, 0.25, "triangle", 0.13, i * 0.11));
    this.cash(0.5);
  }

  missionFail(): void {
    this.tone(330, 0.25, "sawtooth", 0.08, 0, 220);
    this.tone(220, 0.35, "sawtooth", 0.08, 0.24, 110);
  }

  cash(delay = 0): void {
    this.tone(1568, 0.08, "square", 0.05, delay);
    this.tone(2093, 0.16, "square", 0.05, delay + 0.07);
  }

  gunshot(): void {
    this.burst(0.09, "highpass", 1800, 0.8, 0.25);
    this.tone(180, 0.08, "square", 0.08, 0, 60);
  }

  explosion(): void {
    this.burst(1.1, "lowpass", 380, 0.8, 0.6);
    this.tone(70, 0.9, "sawtooth", 0.35, 0, 24);
    this.burst(0.5, "lowpass", 1400, 0.8, 0.3);
  }

  hurt(): void {
    this.tone(260, 0.14, "sawtooth", 0.12, 0, 140);
    this.burst(0.08, "lowpass", 500, 0.8, 0.12);
  }

  private ramp(): void {
    // Reserved for symmetry with other helpers; parameter ramps are applied inline.
  }

  private buildEngine(ctx: AudioContext, dest: AudioNode): void {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 600;
    filter.Q.value = 1.2;
    const out = ctx.createGain();
    out.gain.value = 0;
    filter.connect(out);
    out.connect(dest);
    this.engineFilter = filter;
    this.engineOut = out;

    const kinds: OscillatorType[] = ["sawtooth", "sawtooth", "square"];
    const levels = [0.5, 0.25, 0.4];
    kinds.forEach((type, i) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = 60;
      const mix = ctx.createGain();
      mix.gain.value = levels[i];
      osc.connect(mix);
      mix.connect(filter);
      osc.start();
      this.engineOsc.push(osc);
      this.engineMix.push(mix);
    });
    this.ramp();
  }

  private noiseVoice(ctx: AudioContext, dest: AudioNode, type: BiquadFilterType, freq: number, q: number): NoiseVoice {
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    source.start(0, Math.random() * 1.5);
    return { filter, gain };
  }

  private buildSiren(ctx: AudioContext, dest: AudioNode): void {
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = 800;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const pan = ctx.createStereoPanner();
    osc.connect(gain);
    gain.connect(pan);
    pan.connect(dest);
    osc.start();
    this.sirenOsc = osc;
    this.sirenGain = gain;
    this.sirenPan = pan;
  }

  private buildHorn(ctx: AudioContext, dest: AudioNode): void {
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(dest);
    for (const freq of [440, 554.4]) {
      const osc = ctx.createOscillator();
      osc.type = "square";
      osc.frequency.value = freq;
      osc.connect(gain);
      osc.start();
    }
    this.hornGain = gain;
  }

  private tone(freq: number, dur: number, type: OscillatorType, peak: number, delay = 0, endFreq?: number): void {
    const ctx = this.ctx;
    const bus = this.sfx;
    if (!ctx || !bus) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), t + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(bus);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private burst(dur: number, type: BiquadFilterType, freq: number, q: number, peak: number, delay = 0): void {
    const ctx = this.ctx;
    const bus = this.sfx;
    if (!ctx || !bus || !this.noise) return;
    const t = ctx.currentTime + delay;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(bus);
    source.start(t, Math.random() * 1.5);
    source.stop(t + dur + 0.05);
  }

  private startMusic(): void {
    const ctx = this.ctx;
    if (!ctx || this.musicTimer !== null) return;
    this.nextNoteTime = ctx.currentTime + 0.1;
    this.musicTimer = window.setInterval(() => this.scheduleMusic(), 120);
  }

  private stopMusic(): void {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private scheduleMusic(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const stepTime = 60 / BPM / 4;
    while (this.nextNoteTime < ctx.currentTime + 0.5) {
      this.playMusicStep(this.musicStep, this.nextNoteTime);
      this.nextNoteTime += stepTime;
      this.musicStep++;
    }
  }

  private playMusicStep(step: number, when: number): void {
    const chord = PROGRESSION[Math.floor(step / 16) % PROGRESSION.length];
    const inBar = step % 16;
    const tones = chord.minor ? [0, 7, 12, 15] : [0, 7, 12, 16];
    const semis = tones[ARP_PATTERN[inBar]];
    const arpFreq = chord.root * 2 * Math.pow(2, semis / 12);
    this.note(arpFreq, when, 0.16, "sawtooth", 0.05, 1800);

    if (inBar === 0 || inBar === 3 || inBar === 6 || inBar === 10) {
      this.note(chord.root, when, 0.3, "sawtooth", 0.1, 420);
    }
    if (inBar % 4 === 0) {
      this.note(110, when, 0.14, "sine", 0.14, 400, 42);
    }
    if (inBar % 2 === 1) {
      this.musicNoise(when, 0.04, 0.02);
    }
  }

  private note(freq: number, when: number, dur: number, type: OscillatorType, peak: number, cutoff: number, endFreq?: number): void {
    const ctx = this.ctx;
    const bus = this.musicBus;
    if (!ctx || !bus) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, when);
    if (endFreq !== undefined) osc.frequency.exponentialRampToValueAtTime(endFreq, when + dur);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = cutoff;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(peak, when + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(bus);
    osc.start(when);
    osc.stop(when + dur + 0.05);
  }

  private musicNoise(when: number, dur: number, peak: number): void {
    const ctx = this.ctx;
    const bus = this.musicBus;
    if (!ctx || !bus || !this.noise) return;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.value = 6000;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(peak, when);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(bus);
    source.start(when, Math.random() * 1.5);
    source.stop(when + dur + 0.02);
  }
}