/*
 * Everything you hear is synthesised live with the Web Audio API:
 * an alto saxophone voice, a walking bass, ride cymbal and brushes,
 * and vinyl surface noise. Sound stays silent until the visitor opts in,
 * but the analyser keeps running so visuals can still react.
 */

export const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);
export const freqToMidi = (f) => 69 + 12 * Math.log2(f / 440);

const TEMPO = 96;
const SWING = 0.64;
// jazz blues in F, one chord per bar: [root midi (bass register), quality]
const CHANGES = [
  [41, '7'], [46, '7'], [41, '7'], [41, '7'],
  [46, '7'], [46, '7'], [41, '7'], [38, '7'],
  [43, 'm7'], [36, '7'], [41, '7'], [36, '7'],
];
const CHORD_TONES = { '7': [0, 4, 7, 10], m7: [0, 3, 7, 10] };
// F blues scale (concert), alto-friendly register
export const BLUES = [53, 56, 58, 59, 60, 63, 65, 68, 70, 71, 72, 75, 77];

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.muted = true;
    this.listeners = {};
    this.level = 0;
    this.bedOn = false;
    this.voices = new Set();
    this.crackleTarget = 0;
    this.startPerf = performance.now();
  }

  on(evt, fn) {
    (this.listeners[evt] ||= []).push(fn);
    return () => (this.listeners[evt] = this.listeners[evt].filter((f) => f !== fn));
  }
  emit(evt, d) {
    (this.listeners[evt] || []).forEach((f) => f(d));
  }

  get running() {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /* must be called from a user gesture */
  async ensure() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return false;
      this.ctx = new Ctx({ latencyHint: 'interactive' });
      this.build();
    }
    if (this.ctx.state !== 'running') {
      try {
        await this.ctx.resume();
      } catch {
        return false;
      }
    }
    return true;
  }

  build() {
    const ctx = this.ctx;
    this.out = ctx.createGain();
    this.out.gain.value = this.muted ? 0 : 1;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.6;
    this.wave = new Float32Array(this.analyser.fftSize);
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    this.master.connect(comp).connect(this.analyser).connect(this.out).connect(ctx.destination);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(2.6, 2.4);
    this.reverbReturn = ctx.createGain();
    this.reverbReturn.gain.value = 0.32;
    this.reverb.connect(this.reverbReturn).connect(this.master);

    this.voiceBus = ctx.createGain();
    this.voiceBus.gain.value = 0.9;
    this.voiceBus.connect(this.master);
    const send = ctx.createGain();
    send.gain.value = 0.55;
    this.voiceBus.connect(send).connect(this.reverb);

    this.bedBus = ctx.createGain();
    this.bedBus.gain.value = 0;
    this.bedBus.connect(this.master);
    const bedSend = ctx.createGain();
    bedSend.gain.value = 0.25;
    this.bedBus.connect(bedSend).connect(this.reverb);

    this.noiseBuf = this.noiseBuffer(2);
    this.saxWave = this.saxPeriodicWave();
    this.shaperCurve = this.tanhCurve(2.2);

    // vinyl surface noise
    this.crackleGain = ctx.createGain();
    this.crackleGain.gain.value = 0;
    const cr = ctx.createBufferSource();
    cr.buffer = this.crackleBuffer(6);
    cr.loop = true;
    const crf = ctx.createBiquadFilter();
    crf.type = 'bandpass';
    crf.frequency.value = 2400;
    crf.Q.value = 0.4;
    cr.connect(crf).connect(this.crackleGain).connect(this.master);
    cr.start();
  }

  setMuted(m) {
    this.muted = m;
    this.emit('mute', m);
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setTargetAtTime(m ? 0 : 1, t, 0.08);
    if (m) this.stopBed();
  }

  setCrackle(v) {
    if (!this.ctx) return;
    this.crackleGain.gain.setTargetAtTime(v * 0.5, this.ctx.currentTime, 0.3);
  }

  /* ---------- buffers & curves ---------- */
  noiseBuffer(sec) {
    const b = this.ctx.createBuffer(1, this.ctx.sampleRate * sec, this.ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  crackleBuffer(sec) {
    const sr = this.ctx.sampleRate;
    const b = this.ctx.createBuffer(1, sr * sec, sr);
    const d = b.getChannelData(0);
    let hiss = 0;
    for (let i = 0; i < d.length; i++) {
      hiss = hiss * 0.97 + (Math.random() * 2 - 1) * 0.03;
      d[i] = hiss * 0.35;
      if (Math.random() < 0.00055) {
        const amp = 0.25 + Math.random() * 0.75;
        const len = 8 + Math.floor(Math.random() * 40);
        for (let k = 0; k < len && i + k < d.length; k++) d[i + k] += (Math.random() * 2 - 1) * amp * (1 - k / len);
      }
    }
    return b;
  }
  impulse(sec, decay) {
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * sec);
    const b = this.ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const n = Math.random() * 2 - 1;
        lp = lp + (n - lp) * (0.25 + 0.6 * Math.exp(-t * 3));
        d[i] = lp * Math.pow(1 - i / len, decay) * (t < 0.012 ? 0 : 1);
      }
      // a few early reflections off the club's brick walls
      for (const [ms, g] of [[17, 0.5], [29, 0.35], [41, 0.28], [63, 0.2]]) {
        const idx = Math.floor((ms / 1000) * sr) + ch * 37;
        if (idx < len) d[idx] += g * (ch ? -1 : 1);
      }
    }
    return b;
  }
  saxPeriodicWave() {
    const n = 40;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);
    for (let h = 1; h < n; h++) {
      // conical bore: every harmonic present, rolling off; a gentle bump around the 3rd–5th
      const bump = 1 + 0.35 * Math.exp(-Math.pow((h - 4) / 1.6, 2));
      imag[h] = (bump / Math.pow(h, 0.95)) * (h % 2 ? 1 : 0.82);
    }
    return this.ctx.createPeriodicWave(real, imag);
  }
  tanhCurve(k) {
    const c = new Float32Array(2048);
    for (let i = 0; i < c.length; i++) {
      const x = (i / (c.length - 1)) * 2 - 1;
      c[i] = Math.tanh(k * x) / Math.tanh(k);
    }
    return c;
  }

  /* ---------- the saxophone voice ---------- */
  note(freq, { vel = 0.8, at = null, dur = null, scoop = 0.7, vibrato = 1, bright = 1, tag = null } = {}) {
    if (!this.ctx) return { stop() {}, freq };
    const ctx = this.ctx;
    const t = at ?? ctx.currentTime + 0.005;
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(this.saxWave);
    const osc2 = ctx.createOscillator();
    osc2.type = 'sawtooth';
    osc2.detune.value = 6;
    const startF = freq * Math.pow(2, -scoop / 12);
    for (const o of [osc, osc2]) {
      o.frequency.setValueAtTime(startF, t);
      o.frequency.exponentialRampToValueAtTime(freq, t + 0.05 + scoop * 0.04);
    }
    // vibrato that blooms after the attack
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.1 + Math.random() * 0.5;
    const lfoAmt = ctx.createGain();
    lfoAmt.gain.setValueAtTime(0, t);
    lfoAmt.gain.setTargetAtTime(freq * 0.0052 * vibrato, t + 0.3, 0.25);
    lfo.connect(lfoAmt);
    lfoAmt.connect(osc.frequency);
    lfoAmt.connect(osc2.frequency);

    const mix = ctx.createGain();
    mix.gain.value = 0.55;
    const mix2 = ctx.createGain();
    mix2.gain.value = 0.12;
    osc.connect(mix);
    osc2.connect(mix2);

    const drive = ctx.createGain();
    drive.gain.value = 0.6 + vel * 0.9;
    mix.connect(drive);
    mix2.connect(drive);
    const shaper = ctx.createWaveShaper();
    shaper.curve = this.shaperCurve;
    shaper.oversample = '2x';
    drive.connect(shaper);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.7;
    lp.frequency.setValueAtTime(freq * 1.6, t);
    lp.frequency.setTargetAtTime(Math.min(freq * (3.2 + 4.5 * vel * bright), 9000), t + 0.02, 0.06);
    shaper.connect(lp);

    let node = lp;
    for (const [f, g, q] of [[620, 6, 1.3], [1480, 5, 1.6], [2650, 3.5, 2.2], [3900, -4, 1]]) {
      const pk = ctx.createBiquadFilter();
      pk.type = 'peaking';
      pk.frequency.value = f;
      pk.gain.value = g;
      pk.Q.value = q;
      node.connect(pk);
      node = pk;
    }
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(0.42 * vel + 0.04, t + 0.03);
    amp.gain.setTargetAtTime(0.3 * vel + 0.03, t + 0.05, 0.12);
    node.connect(amp);

    // breath
    const nz = ctx.createBufferSource();
    nz.buffer = this.noiseBuf;
    nz.loop = true;
    nz.loopStart = Math.random();
    const nbp = ctx.createBiquadFilter();
    nbp.type = 'bandpass';
    nbp.frequency.value = Math.min(freq * 4, 3200);
    nbp.Q.value = 0.8;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.06 + vel * 0.05, t + 0.02);
    ng.gain.setTargetAtTime(0.012 + vel * 0.01, t + 0.05, 0.08);
    nz.connect(nbp).connect(ng).connect(amp);

    amp.connect(this.voiceBus);
    [osc, osc2, lfo, nz].forEach((s) => s.start(t));

    const voice = {
      freq,
      stopped: false,
      stop: (when = null) => {
        if (voice.stopped) return;
        voice.stopped = true;
        const tt = Math.max(when ?? ctx.currentTime, t + 0.06);
        amp.gain.cancelScheduledValues(tt);
        amp.gain.setTargetAtTime(0.0001, tt, 0.06);
        ng.gain.setTargetAtTime(0.0001, tt, 0.04);
        lp.frequency.setTargetAtTime(freq * 1.2, tt, 0.05);
        // a tiny downward fall at release, as players do
        for (const o of [osc, osc2]) o.frequency.setTargetAtTime(freq * 0.985, tt + 0.02, 0.08);
        [osc, osc2, lfo, nz].forEach((s) => s.stop(tt + 0.6));
        setTimeout(() => this.voices.delete(voice), (tt - ctx.currentTime + 0.7) * 1000);
      },
      swell: (to, time = 0.8) => {
        const now = ctx.currentTime;
        amp.gain.setTargetAtTime(0.3 * to + 0.03, now, time / 3);
        lp.frequency.setTargetAtTime(Math.min(freq * (3 + 5 * to), 9000), now, time / 3);
        drive.gain.setTargetAtTime(0.6 + to * 1.1, now, time / 3);
      },
    };
    this.voices.add(voice);
    if (dur != null) voice.stop(t + dur);
    // tell the visuals at the moment the note actually sounds
    const delay = Math.max(0, (t - ctx.currentTime) * 1000);
    setTimeout(() => this.emit('note', { freq, vel, dur, tag, on: true }), delay);
    if (dur != null) setTimeout(() => this.emit('note', { freq, vel, tag, on: false }), delay + dur * 1000);
    this.duckBed(t, dur ?? 1.5);
    return voice;
  }

  /* play a list of [midi | null, beats, vel?] at the given tempo; returns total seconds */
  phrase(notes, { tempo = TEMPO, swing = true, at = null, tag = 'phrase', vibrato = 1 } = {}) {
    if (!this.ctx) return 0;
    const spb = 60 / tempo;
    let t = at ?? this.ctx.currentTime + 0.05;
    const t0 = t;
    let pos = 0; // in beats, for swing placement
    for (const [m, beats, vel = 0.75] of notes) {
      let start = t;
      // swing: an off-beat eighth lands late
      if (swing && Math.abs((pos % 1) - 0.5) < 0.01) start += spb * (SWING - 0.5);
      if (m != null) {
        const len = beats * spb * 0.92 - (swing && beats === 0.5 ? spb * (SWING - 0.5) * (Math.abs((pos % 1) - 0.5) < 0.01 ? 1 : -1) : 0);
        this.note(midiToFreq(m), { vel, at: start, dur: Math.max(0.06, len), scoop: beats >= 1 ? 0.8 : 0.3, vibrato: beats >= 1 ? vibrato : 0.2, tag });
      }
      t += beats * spb;
      pos += beats;
    }
    return t - t0;
  }

  /* an improvised line over the blues */
  improvise(bars = 2, { tag = 'solo', at = null } = {}) {
    const rhythmBank = [
      [0.5, 0.5, 0.5, 0.5, 1, 1],
      [1, 0.5, 0.5, 1, 1],
      [0.5, 0.5, 1, 0.5, 0.5, 1],
      [1.5, 0.5, 1, 1],
      [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1],
      [2, 1, 1],
    ];
    const notes = [];
    let idx = 4 + Math.floor(Math.random() * 4);
    for (let b = 0; b < bars; b++) {
      const r = rhythmBank[Math.floor(Math.random() * rhythmBank.length)];
      r.forEach((beats, i) => {
        if (Math.random() < 0.1 && i > 0) {
          notes.push([null, beats]);
          return;
        }
        const step = Math.random() < 0.7 ? (Math.random() < 0.5 ? -1 : 1) : Math.random() < 0.5 ? -2 : 2;
        idx = Math.max(0, Math.min(BLUES.length - 1, idx + step));
        notes.push([BLUES[idx], beats, 0.55 + Math.random() * 0.35]);
      });
    }
    // land on a chord tone
    notes.push([[65, 69, 72, 60][Math.floor(Math.random() * 4)], 2, 0.7]);
    return this.phrase(notes, { tag, at: at ?? this.nextBeatTime() });
  }

  /* ---------- rhythm section ---------- */
  beatNow() {
    if (this.bedOn && this.ctx) return (this.ctx.currentTime - this.bedStart) / (60 / TEMPO);
    return ((performance.now() - this.startPerf) / 1000) / (60 / TEMPO);
  }
  nextBeatTime() {
    if (!this.ctx) return 0;
    if (!this.bedOn) return this.ctx.currentTime + 0.05;
    const spb = 60 / TEMPO;
    const b = Math.ceil((this.ctx.currentTime - this.bedStart) / spb + 0.05);
    return this.bedStart + b * spb;
  }

  startBed() {
    if (!this.ctx || this.bedOn || this.muted) return;
    this.bedOn = true;
    this.bedStart = this.ctx.currentTime + 0.1;
    this.nextBeat = 0;
    this.bedBus.gain.cancelScheduledValues(this.ctx.currentTime);
    this.bedBus.gain.setTargetAtTime(0.5, this.ctx.currentTime, 1.2);
    this.lastBass = 41;
    this.sched = setInterval(() => this.schedule(), 25);
  }
  stopBed() {
    if (!this.bedOn) return;
    this.bedOn = false;
    clearInterval(this.sched);
    if (this.ctx) this.bedBus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.4);
  }
  duckBed(t, dur) {
    if (!this.bedOn) return;
    const g = this.bedBus.gain;
    g.setTargetAtTime(0.32, t, 0.05);
    g.setTargetAtTime(0.5, t + dur, 0.6);
  }
  schedule() {
    const spb = 60 / TEMPO;
    const ahead = this.ctx.currentTime + 0.15;
    while (this.bedStart + this.nextBeat * spb < ahead) {
      const b = this.nextBeat;
      const t = this.bedStart + b * spb;
      const bar = Math.floor(b / 4) % 12;
      const beat = b % 4;
      this.walk(t, bar, beat, spb);
      this.ride(t, beat, spb);
      if (beat === 1 || beat === 3) this.chick(t);
      this.brush(t, spb);
      this.emit('beat', { beat: b, bar, at: t });
      this.nextBeat++;
    }
  }
  walk(t, bar, beat, spb) {
    const [root, q] = CHANGES[bar];
    const next = CHANGES[(bar + 1) % 12][0];
    const tones = CHORD_TONES[q];
    let m;
    if (beat === 0) m = root;
    else if (beat === 3) m = next + (Math.random() < 0.5 ? 1 : -1);
    else m = root + tones[1 + Math.floor(Math.random() * 3)] - (Math.random() < 0.3 ? 12 : 0);
    while (m < 31) m += 12;
    while (m > 46) m -= 12;
    // prefer small leaps
    if (Math.abs(m - this.lastBass) > 7) m += m > this.lastBass ? -12 : 12;
    if (m < 29) m += 12;
    this.lastBass = m;
    this.bass(t, midiToFreq(m), spb * 0.92);
  }
  bass(t, f, len) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(f * 1.01, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.03);
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = f / 2 > 30 ? f : f;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1400, t);
    lp.frequency.exponentialRampToValueAtTime(380, t + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.14);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.1);
    o.connect(lp);
    o2.connect(lp);
    lp.connect(g).connect(this.bedBus);
    o.start(t);
    o2.start(t);
    o.stop(t + len + 0.15);
    o2.stop(t + len + 0.15);
  }
  ride(t, beat, spb) {
    this.cymbal(t, beat === 0 || beat === 2 ? 0.05 : 0.065, 0.9);
    if (beat === 1 || beat === 3) this.cymbal(t + spb * SWING, 0.032, 0.5);
  }
  cymbal(t, vol, decay) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loopStart = Math.random();
    const bp = ctx.createBiquadFilter();
    bp.type = 'highpass';
    bp.frequency.value = 6500;
    const bp2 = ctx.createBiquadFilter();
    bp2.type = 'peaking';
    bp2.frequency.value = 9500;
    bp2.gain.value = 6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    src.connect(bp).connect(bp2).connect(g).connect(this.bedBus);
    src.start(t, Math.random());
    src.stop(t + decay + 0.05);
    // metallic partials
    for (const f of [3150, 4370, 5230]) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = f * (0.99 + Math.random() * 0.02);
      const og = ctx.createGain();
      og.gain.setValueAtTime(vol * 0.06, t);
      og.gain.exponentialRampToValueAtTime(0.0001, t + decay * 0.6);
      o.connect(og).connect(bp);
      o.start(t);
      o.stop(t + decay);
    }
  }
  chick(t) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 7800;
    hp.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.09, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    src.connect(hp).connect(g).connect(this.bedBus);
    src.start(t, Math.random());
    src.stop(t + 0.08);
  }
  brush(t, spb) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'bandpass';
    lp.frequency.value = 2600;
    lp.Q.value = 0.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.03, t + spb * 0.45);
    g.gain.linearRampToValueAtTime(0.0001, t + spb * 0.95);
    src.connect(lp).connect(g).connect(this.bedBus);
    src.start(t, Math.random());
    src.stop(t + spb);
  }

  /* ---------- small effects ---------- */
  tick(freq = 2200, vol = 0.05) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.5, t + 0.05);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.1);
  }
  scratch(speed) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.4 + Math.min(Math.abs(speed), 3) * 0.6;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 600 + Math.min(Math.abs(speed), 3) * 900;
    bp.Q.value = 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05 + Math.min(Math.abs(speed), 3) * 0.04, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + 0.12);
  }

  /* ---------- analysis for the visuals ---------- */
  sample() {
    if (!this.analyser) return 0;
    this.analyser.getFloatTimeDomainData(this.wave);
    let s = 0;
    for (let i = 0; i < this.wave.length; i += 2) s += this.wave[i] * this.wave[i];
    const rms = Math.sqrt(s / (this.wave.length / 2));
    const target = Math.min(1, rms * 4.2);
    this.level += (target - this.level) * (target > this.level ? 0.5 : 0.08);
    return this.level;
  }
}
