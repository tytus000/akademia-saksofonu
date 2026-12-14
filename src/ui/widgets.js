import { $, $$, visibility, reducedMotion, clamp, splitLetters, isTyping } from './dom.js';
import { midiToFreq, freqToMidi } from '../audio/engine.js';

/* ---------------- film grain texture ---------------- */
export function initGrain() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const img = g.createImageData(256, 256);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  $('.grain').style.backgroundImage = `url(${c.toDataURL()})`;
}

/* ---------------- magnetic buttons (Kinetics: magnet 0.35) ---------------- */
export function initMagnetic() {
  if (reducedMotion() || window.matchMedia('(pointer: coarse)').matches) return;
  const els = $$('[data-magnetic]');
  window.addEventListener('pointermove', (e) => {
    for (const el of els) {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const near = Math.abs(dx) < r.width / 2 + 40 && Math.abs(dy) < r.height / 2 + 40;
      el.style.setProperty('--mx', near ? `${clamp(dx * 0.35, -18, 18)}px` : '0px');
      el.style.setProperty('--my', near ? `${clamp(dy * 0.35, -12, 12)}px` : '0px');
    }
  }, { passive: true });
}

/* ---------------- FAQ / details with a spring ---------------- */
export function initDisclosures() {
  for (const d of $$('details.qa, details.fold')) {
    const summary = $('summary', d);
    const body = summary.nextElementSibling;
    summary.addEventListener('click', (e) => {
      if (reducedMotion() || !body) return;
      e.preventDefault();
      if (d.open) {
        const h = body.offsetHeight;
        const a = body.animate([{ height: `${h}px`, opacity: 1 }, { height: '0px', opacity: 0 }], { duration: 320, easing: 'cubic-bezier(.22,1,.36,1)' });
        a.onfinish = () => (d.open = false);
      } else {
        d.open = true;
        const h = body.offsetHeight;
        body.animate([{ height: '0px', opacity: 0 }, { height: `${h}px`, opacity: 1 }], { duration: 520, easing: 'cubic-bezier(.34,1.3,.64,1)' });
      }
    });
  }
}

/* ---------------- the night's clock ---------------- */
export function initClock() {
  const el = $('[data-clock]');
  let last = '';
  return () => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const p = max > 0 ? clamp(window.scrollY / max, 0, 1) : 0;
    const mins = Math.round((20 * 60 + p * 6 * 60) / 5) * 5;
    const h = Math.floor(mins / 60) % 24;
    const m = mins % 60;
    const s = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    if (s !== last) {
      el.textContent = s;
      last = s;
    }
  };
}

/* ---------------- setlist menu ---------------- */
export function initMenu(scrollTo) {
  const open = $('[data-menu-open]');
  const panel = $('[data-setlist]');
  const close = $('[data-menu-close]');
  const others = [$('main'), $('.foot'), $('[data-bar]')];
  function show() {
    panel.hidden = false;
    open.setAttribute('aria-expanded', 'true');
    others.forEach((o) => o && (o.inert = true));
    document.body.classList.add('is-locked');
    $('a', panel).focus();
    panel.animate([{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 0% 0)' }], { duration: reducedMotion() ? 0 : 650, easing: 'cubic-bezier(.22,1,.36,1)' });
  }
  function hide(returnFocus = true) {
    panel.hidden = true;
    open.setAttribute('aria-expanded', 'false');
    others.forEach((o) => o && (o.inert = false));
    document.body.classList.remove('is-locked');
    if (returnFocus) open.focus();
  }
  open.addEventListener('click', show);
  close.addEventListener('click', () => hide());
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide();
    if (e.key === 'Tab') {
      const f = $$('a, button', panel);
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });
  $$('a', panel).forEach((a) =>
    a.addEventListener('click', (e) => {
      e.preventDefault();
      hide(false);
      const target = $(a.getAttribute('href'));
      scrollTo(target);
      target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    }),
  );
}

/* ---------------- reed hardness ---------------- */
export function initReedPicker(audio) {
  const root = $('[data-reed-picker]');
  if (!root) return;
  const out = $('[data-reed-out]', root);
  const svg = $('[data-reed-svg]', root);
  const vamp = $('[data-vamp]', root);
  const apply = (v) => {
    out.textContent = v;
    const n = parseFloat(v.replace(',', '.'));
    // harder reed: thicker heel, shorter, darker vamp
    svg.style.transform = `scale(${0.88 + (n - 1) * 0.12}, ${1.04 - (n - 1) * 0.06})`;
    vamp.style.opacity = String(1.05 - (n - 1) * 0.45);
  };
  root.addEventListener('change', (e) => {
    apply(e.target.value);
    audio.tick(1800 + parseFloat(e.target.value.replace(',', '.')) * 400, 0.04);
  });
  apply($('input:checked', root).value);
}

/* ---------------- fingering chart + live waveform for H, A, G ---------------- */
const FINGERS = { B: [1], A: [1, 2], G: [1, 2, 3] };
const NAMES = { B: 'H', A: 'A', G: 'G' };
const CAPTIONS = {
  B: 'H: zamknij pierwszą klapę palcem wskazującym lewej ręki.',
  A: 'A: dołóż palec środkowy. Dwie klapy zamknięte.',
  G: 'G: dołóż palec serdeczny. Trzy klapy lewej ręki zamknięte.',
};
export function initFirstNotes({ audio, getStage, ensureSound, live }) {
  const keys = $$('[data-note-key]');
  const cap = $('[data-fing-cap]');
  const circles = $$('[data-finger]');
  const active = new Map();
  const defaultCap = cap.textContent;

  function showFingering(name) {
    circles.forEach((c) => c.classList.toggle('is-closed', name ? FINGERS[name].includes(Number(c.dataset.finger)) : false));
    cap.textContent = name ? CAPTIONS[name] : defaultCap;
  }

  async function down(btn, src) {
    const name = btn.dataset.noteKey;
    if (active.has(src)) return;
    await ensureSound(true);
    const v = audio.note(midiToFreq(Number(btn.dataset.midi)), { vel: 0.78, scoop: 0.5, tag: 'first' });
    active.set(src, { v, btn, name });
    btn.classList.add('is-down');
    getStage()?.pressKey(name, true);
    // the keys above the played one close too
    (FINGERS[name] || []).forEach((f) => getStage()?.pressKey(['B', 'A', 'G'][f - 1], true));
    showFingering(name);
    live(NAMES[name]);
  }
  function up(src) {
    const a = active.get(src);
    if (!a) return;
    active.delete(src);
    a.v.stop();
    a.btn.classList.remove('is-down');
    ['B', 'A', 'G'].forEach((n) => getStage()?.pressKey(n, false));
  }

  keys.forEach((btn) => {
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      btn.setPointerCapture(e.pointerId);
      down(btn, `p${e.pointerId}`);
    });
    btn.addEventListener('pointerup', (e) => up(`p${e.pointerId}`));
    btn.addEventListener('pointercancel', (e) => up(`p${e.pointerId}`));
    btn.addEventListener('lostpointercapture', (e) => up(`p${e.pointerId}`));
    btn.addEventListener('keydown', (e) => {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
        e.preventDefault();
        down(btn, 'kb-btn');
      }
    });
    btn.addEventListener('keyup', (e) => {
      if (e.key === ' ' || e.key === 'Enter') up('kb-btn');
    });
  });

  // letter keys while the section is on screen
  const section = $('#pierwsze-dzwieki');
  let inView = false;
  visibility(section, (v) => (inView = v), { threshold: 0.35 });
  window.addEventListener('keydown', (e) => {
    if (!inView || e.repeat || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
    const btn = keys.find((k) => k.dataset.letter === e.key.toLowerCase());
    if (btn) down(btn, `k${e.key.toLowerCase()}`);
  });
  window.addEventListener('keyup', (e) => up(`k${e.key.toLowerCase()}`));

  // oscilloscope
  const canvas = $('[data-scope]');
  const g = canvas.getContext('2d');
  let visible = false;
  visibility(section, (v) => (visible = v));
  let w = 0;
  let h = 0;
  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth * dpr;
    h = canvas.clientHeight * dpr;
    canvas.width = w;
    canvas.height = h;
  };
  window.addEventListener('resize', resize);
  resize();
  let t = 0;
  return function drawScope(level) {
    if (!visible || !w) return;
    t += 0.016;
    g.clearRect(0, 0, w, h);
    const wave = audio.wave;
    const n = 600;
    const mid = h / 2;
    for (const [alpha, width, blur] of [
      [0.18, 6, 18],
      [0.95, 1.4, 0],
    ]) {
      g.beginPath();
      for (let i = 0; i <= n; i++) {
        const x = (i / n) * w;
        let y;
        // find a stable window: start near a rising zero crossing
        if (wave && level > 0.01) {
          const idx = Math.floor((i / n) * (wave.length * 0.5));
          y = mid + wave[Math.min(idx + (wave.zc || 0), wave.length - 1)] * h * 1.6;
        } else {
          y = mid + Math.sin(i * 0.035 + t * 1.4) * h * 0.012 * (1 + Math.sin(t * 0.5));
        }
        const fade = Math.sin((i / n) * Math.PI);
        y = mid + (y - mid) * fade;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.strokeStyle = `rgba(220,184,120,${alpha})`;
      g.lineWidth = width;
      g.shadowColor = 'rgba(220,184,120,.6)';
      g.shadowBlur = blur;
      g.stroke();
    }
    g.shadowBlur = 0;
  };
}

/* ---------------- lesson movements: hear the three parts ---------------- */
export function initMovements(audio, ensureSound) {
  const paths = {
    emisja: () => {
      // a long tone: crescendo and diminuendo
      let d = 'M0 30';
      for (let x = 0; x <= 300; x += 3) {
        const env = Math.sin((x / 300) * Math.PI);
        d += ` L${x} ${30 - Math.sin(x * 0.42) * 22 * env}`;
      }
      return d;
    },
    technika: () => {
      let d = 'M0 52';
      for (let i = 0; i <= 32; i++) {
        const x = (i / 32) * 300;
        const y = i <= 16 ? 52 - (i / 16) * 44 : 8 + ((i - 16) / 16) * 44;
        d += ` L${x} ${y} L${x + 4} ${y}`;
      }
      return d;
    },
    interpretacja: () => {
      let d = 'M0 40';
      const pts = [40, 28, 34, 16, 22, 12, 30, 38, 24, 18, 26, 44, 36];
      pts.forEach((y, i) => {
        const x = (i / (pts.length - 1)) * 300;
        const px = ((i - 0.5) / (pts.length - 1)) * 300;
        d += ` Q${px} ${y - 10} ${x} ${y}`;
      });
      return d;
    },
  };
  $$('[data-wave]').forEach((p) => {
    p.setAttribute('d', paths[p.dataset.wave]());
    const len = p.getTotalLength();
    p.style.strokeDasharray = `${len}`;
    p.style.strokeDashoffset = '0';
    p.dataset.len = len;
  });

  const demos = {
    emisja: () => {
      const v = audio.note(midiToFreq(65), { vel: 0.25, scoop: 0.2, vibrato: 0, tag: 'demo' });
      setTimeout(() => v.swell(0.95, 1.4), 300);
      setTimeout(() => v.swell(0.2, 1.4), 1900);
      setTimeout(() => v.stop(), 3400);
      return 3.5;
    },
    technika: () => {
      const up = [65, 67, 69, 70, 72, 74, 76, 77];
      const notes = [...up, ...up.slice(0, -1).reverse()].map((m) => [m, 0.25, 0.6]);
      notes.push([65, 1, 0.7]);
      return audio.phrase(notes, { swing: false, tempo: 108, tag: 'demo' });
    },
    interpretacja: () =>
      audio.phrase(
        [[72, 1.5, 0.5], [70, 0.5, 0.55], [68, 0.5, 0.6], [65, 0.5, 0.55], [67, 1, 0.7], [72, 0.5, 0.6], [75, 1.5, 0.85], [72, 1, 0.6], [70, 0.5, 0.5], [68, 2.5, 0.45]],
        { tempo: 72, tag: 'demo', vibrato: 1.4 },
      ),
  };

  let playing = null;
  $$('[data-demo]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await ensureSound(true);
      $$('.movement').forEach((b) => b.classList.remove('is-playing'));
      btn.classList.add('is-playing');
      const sec = demos[btn.dataset.demo]();
      const p = $('path', btn);
      const len = Number(p.dataset.len);
      p.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: sec * 1000, easing: 'linear' });
      clearTimeout(playing);
      playing = setTimeout(() => btn.classList.remove('is-playing'), sec * 1000);
    });
  });
}

/* ---------------- lineage line draws as it enters ---------------- */
export function initLineage() {
  const el = $('[data-lineage]');
  if (!el) return;
  el.style.setProperty('--line', reducedMotion() ? 1 : 0);
  return () => {
    const r = el.getBoundingClientRect();
    const p = clamp((window.innerHeight - r.top) / (window.innerHeight * 0.7), 0, 1);
    el.style.setProperty('--line', reducedMotion() ? 1 : p);
  };
}

/* ---------------- improvisation: kinetic letters + generative solo ---------------- */
export function initImprov({ audio, ensureSound }) {
  const title = $('[data-improv]');
  const letters = splitLetters(title);
  const state = letters.map(() => ({ y: 0, vy: 0, w: 70, vw: 0, r: 0 }));
  const still = reducedMotion();
  let visible = false;
  visibility(title.closest('section'), (v) => {
    visible = v;
    if (!v && soloOn) stopSolo();
  });

  audio.on('note', ({ freq, vel, on }) => {
    if (!visible || !on) return;
    const m = freqToMidi(freq);
    const i = clamp(Math.round(((m - 53) / 24) * (letters.length - 1)), 0, letters.length - 1);
    const s = state[i];
    s.vy -= 26 + vel * 30;
    s.vw += 30 + vel * 30;
    s.r = (Math.random() - 0.5) * 8;
    if (state[i + 1]) state[i + 1].vw += 12;
    if (state[i - 1]) state[i - 1].vw += 12;
  });
  audio.on('beat', ({ beat }) => {
    if (!visible) return;
    const k = beat % 4 === 1 || beat % 4 === 3 ? 1 : 0.5;
    setTimeout(() => state.forEach((s, i) => (s.vy += (i % 2 ? 4 : -4) * k)), 0);
  });

  let soloOn = false;
  let soloTimer = 0;
  const btn = $('[data-solo]');
  function loopSolo() {
    if (!soloOn) return;
    const sec = audio.improvise(2);
    const rest = (60 / 96) * (Math.random() < 0.5 ? 2 : 4);
    soloTimer = setTimeout(loopSolo, (sec + rest) * 1000 - 120);
  }
  async function startSolo() {
    await ensureSound(true);
    soloOn = true;
    audio.startBed();
    btn.setAttribute('aria-pressed', 'true');
    btn.textContent = 'Zatrzymaj improwizację';
    soloTimer = setTimeout(loopSolo, 700);
  }
  function stopSolo() {
    soloOn = false;
    clearTimeout(soloTimer);
    btn.setAttribute('aria-pressed', 'false');
    btn.textContent = 'Posłuchaj improwizacji';
  }
  btn.addEventListener('click', () => (soloOn ? stopSolo() : startSolo()));

  let t = 0;
  return function animate(level, dt) {
    if (!visible || still) return;
    t += dt;
    letters.forEach((el, i) => {
      const s = state[i];
      // idle breathing so the word never quite sits still
      const idleW = 70 + Math.sin(t * 0.9 + i * 0.7) * 6 + level * 18 * Math.sin(t * 7 + i);
      s.vw += (idleW - s.w) * 0.08;
      s.vw *= 0.82;
      s.w = clamp(s.w + s.vw * dt * 6, 62, 125);
      s.vy += -s.y * 0.12;
      s.vy *= 0.84;
      s.y += s.vy * dt * 6;
      s.r *= 0.94;
      el.style.setProperty('--w', `${s.w.toFixed(1)}%`);
      el.style.setProperty('--y', `${(s.y * 0.01).toFixed(3)}em`);
      el.style.setProperty('--r', `${s.r.toFixed(2)}deg`);
    });
  };
}

/* ---------------- count-in of the hero title, on swung eighths ---------------- */
export function prepareCountIn() {
  const el = $('[data-count-in]');
  const letters = splitLetters(el);
  const eighth = 0.04;
  letters.forEach((l, i) => {
    const swing = i % 2 ? eighth * 0.28 : 0;
    l.style.setProperty('--d', `${(i * eighth + swing).toFixed(3)}s`);
  });
  return () => el.classList.add('is-in');
}
