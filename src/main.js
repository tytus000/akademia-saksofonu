import './styles/main.css';
import Lenis from 'lenis';
import { createElement, AudioLines, VolumeX, X } from 'lucide';
import { AudioEngine, freqToMidi } from './audio/engine.js';
import { SHOTS } from './three/shots.js';
import { $, $$, reducedMotion, smooth, clamp } from './ui/dom.js';
import {
  initGrain, initMagnetic, initDisclosures, initClock, initMenu, initReedPicker,
  initFirstNotes, initMovements, initLineage, initImprov, prepareCountIn,
} from './ui/widgets.js';
import { initVinyl } from './ui/vinyl.js';
import { initMap, initTicket, initPhotos } from './ui/places.js';

const RM = reducedMotion();
const audio = new AudioEngine();
let stage = null;
let blendShots = null;
let entered = false;

/* ---------------- accessibility helpers ---------------- */
const liveEl = $('[data-live]');
const live = (t) => {
  liveEl.textContent = '';
  requestAnimationFrame(() => (liveEl.textContent = t));
};

/* ---------------- icons (Lucide) ---------------- */
const icon = (I) => createElement(I, { 'aria-hidden': 'true', 'stroke-width': 1.6 });
$$('[data-icon="x"]').forEach((n) => n.replaceWith(icon(X)));

/* ---------------- sound ---------------- */
const soundBtn = $('[data-sound]');
const soundIcon = $('[data-sound-icon]');
const soundLabel = $('[data-sound-label]');
function renderSound() {
  const on = !audio.muted;
  soundBtn.setAttribute('aria-pressed', String(on));
  soundLabel.textContent = on ? 'Dźwięk włączony' : 'Dźwięk wyłączony';
  soundIcon.replaceChildren(icon(on ? AudioLines : VolumeX));
}
renderSound();
/* explicit "listen" actions turn the sound on; the rhythm section only starts from the toggle or the door */
async function ensureSound(wantSound) {
  const ok = await audio.ensure();
  if (ok && wantSound && audio.muted) {
    audio.setMuted(false);
    renderSound();
  }
  return ok;
}
soundBtn.addEventListener('click', async () => {
  await audio.ensure();
  const turnOn = audio.muted;
  audio.setMuted(!turnOn);
  if (turnOn) audio.startBed();
  renderSound();
  live(turnOn ? 'Dźwięk włączony' : 'Dźwięk wyłączony');
});
document.addEventListener('visibilitychange', () => {
  if (!audio.ctx) return;
  if (document.hidden) audio.ctx.suspend();
  else if (entered) audio.ctx.resume();
});

/* ---------------- smooth scroll ---------------- */
let lenis = null;
if (!RM) {
  lenis = new Lenis({ lerp: 0.085, smoothWheel: true, wheelMultiplier: 0.9 });
}
const scrollY = () => (lenis ? lenis.scroll : window.scrollY);
function scrollTo(target) {
  if (!target) return;
  if (lenis) lenis.scrollTo(target, { duration: 1.8, easing: (t) => 1 - Math.pow(1 - t, 4) });
  else target.scrollIntoView({ behavior: 'auto' });
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a || a.closest('[data-setlist]')) return;
  const id = a.getAttribute('href');
  if (id === '#' || id === '#main') return;
  const t = $(id);
  if (!t) return;
  e.preventDefault();
  scrollTo(t);
});

/* ---------------- loading bar ---------------- */
const loadBar = $('[data-load-bar]');
const setLoad = (p) => (loadBar.style.width = `${Math.round(p * 100)}%`);
setLoad(0.15);

/* ---------------- the 3D stage ---------------- */
async function initStage() {
  try {
    await Promise.race([
      Promise.all([
        document.fonts.load('400 120px "Bodoni Moda Variable"'),
        document.fonts.load('italic 400 120px "Bodoni Moda Variable"'),
        document.fonts.load('600 40px "Archivo Variable"'),
      ]),
      new Promise((r) => setTimeout(r, 2500)),
    ]);
    setLoad(0.35);
    const mod = await import('./three/stage.js');
    blendShots = mod.blendShots;
    setLoad(0.55);
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const lowPower = (coarse && window.innerWidth < 900) || (navigator.hardwareConcurrency || 8) <= 4;
    stage = new mod.Stage($('[data-stage]'), { lowPower, reducedMotion: RM });
    if (import.meta.env.DEV) window.__stage = stage;
    setLoad(0.75);
    stage.renderer.compile(stage.scene, stage.camera);
    await new Promise((r) => setTimeout(r, 30));
    renderPlates();
    stage.setTarget(entered ? SHOTS.hero : SHOTS.gate);
    measure();
    setLoad(1);
  } catch (err) {
    console.warn('3D stage unavailable', err);
    document.documentElement.classList.add('no-webgl');
    setLoad(1);
  }
}

function renderPlates() {
  $$('[data-plate]').forEach((img) => {
    const shot = SHOTS[`plate_${img.dataset.plate}`];
    if (!shot) return;
    try {
      img.src = stage.renderStill(shot, 900, 1125);
    } catch (e) {
      console.warn(e);
    }
  });
}

/* scroll → camera keyframes */
let frames = [];
function measure() {
  const vh = window.innerHeight;
  const y = scrollY();
  frames = $$('[data-shot]')
    .map((el) => {
      const r = el.getBoundingClientRect();
      const top = r.top + y;
      let anchor = top + r.height / 2 - vh / 2;
      if (el.id === 'scena') anchor = 0;
      return { anchor, shot: SHOTS[el.dataset.shot] };
    })
    .filter((f) => f.shot)
    .sort((a, b) => a.anchor - b.anchor);
}
function shotAt(y) {
  if (!frames.length) return SHOTS.hero;
  if (y <= frames[0].anchor) return frames[0].shot;
  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i];
    const b = frames[i + 1];
    if (y < b.anchor) {
      const t = smooth(0.12, 0.88, (y - a.anchor) / Math.max(1, b.anchor - a.anchor));
      return blendShots(a.shot, b.shot, t);
    }
  }
  return frames[frames.length - 1].shot;
}
const opaque = $$('[data-opaque]');
function canvasCovered() {
  const vh = window.innerHeight;
  return opaque.some((el) => {
    const r = el.getBoundingClientRect();
    return r.top <= 0 && r.bottom >= vh;
  });
}

/* exploded-view captions */
const labels = $$('[data-anchor]');
function updateLabels() {
  const e = stage.cur.explode;
  const show = e > 0.2 && !stage.paused;
  for (const l of labels) {
    if (!show) {
      if (l.style.opacity !== '0') l.style.opacity = '0';
      continue;
    }
    const p = stage.sax.anchors[l.dataset.anchor]();
    stage.saxPivot.localToWorld(p);
    p.project(stage.camera);
    const x = (p.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-p.y * 0.5 + 0.5) * window.innerHeight;
    l.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translateY(-50%)`;
    l.style.opacity = String(clamp((e - 0.2) / 0.5, 0, 1));
  }
}

/* ---------------- playing the 3D saxophone ---------------- */
const nonStage = 'a, button, input, label, summary, select, textarea, [data-turntable], .ticket';
let held = null;
let hintGone = false;
window.addEventListener(
  'pointermove',
  (e) => {
    if (!stage) return;
    stage.setPointer((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
    if (!stage.interactive || e.pointerType === 'touch' || e.target.closest(nonStage)) {
      if (stage.hovered) stage.hover(null);
      document.body.style.cursor = '';
      return;
    }
    const k = stage.pick(e.clientX, e.clientY);
    stage.hover(k);
    document.body.style.cursor = k ? 'pointer' : '';
  },
  { passive: true },
);
window.addEventListener('pointerdown', async (e) => {
  if (!stage || !stage.interactive || e.button !== 0 || e.target.closest(nonStage)) return;
  const k = stage.pick(e.clientX, e.clientY);
  if (!k) return;
  e.preventDefault();
  await ensureSound(true);
  release();
  held = { v: audio.note(k.note, { vel: 0.75, tag: 'hero' }), k };
  stage.pressKey(k, true);
  if (!hintGone) {
    hintGone = true;
    $('[data-hero-hint]').style.opacity = '0';
  }
});
function release() {
  if (!held) return;
  held.v.stop();
  stage.pressKey(held.k, false);
  held = null;
}
window.addEventListener('pointerup', release);
window.addEventListener('pointercancel', release);

/* notes from phrases move the keys on the instrument */
const pressedByPhrase = new Map();
audio.on('note', ({ freq, on, tag }) => {
  if (!stage || tag === 'first' || tag === 'hero') return;
  const m = Math.round(freqToMidi(freq));
  if (on) {
    let best = null;
    let bd = Infinity;
    for (const k of stage.sax.keys) {
      if (!k.note) continue;
      const d = Math.abs(freqToMidi(k.note) - m);
      if (d < bd) {
        bd = d;
        best = k;
      }
    }
    if (best) {
      stage.pressKey(best, true);
      pressedByPhrase.set(m, best);
    }
  } else {
    const k = pressedByPhrase.get(m);
    if (k) stage.pressKey(k, false);
    pressedByPhrase.delete(m);
  }
});

$('[data-play-lick]').addEventListener('click', async () => {
  await ensureSound(true);
  audio.phrase(
    [[65, 0.5, 0.6], [68, 0.5, 0.65], [70, 0.5, 0.7], [71, 0.5, 0.75], [72, 1, 0.85], [75, 0.5, 0.8], [72, 0.5, 0.7], [70, 1.5, 0.75], [null, 0.5], [68, 0.5, 0.6], [65, 2.5, 0.7]],
    { tag: 'lick' },
  );
});

/* ---------------- the door ---------------- */
const gate = $('[data-gate]');
const shut = [$('main'), $('.foot'), $('[data-bar]')];
const countIn = prepareCountIn();
shut.forEach((n) => (n.inert = true));
document.body.classList.add('is-locked');
lenis?.stop();
$('[data-enter="sound"]').focus();

async function enter(withSound) {
  if (entered) return;
  entered = true;
  gate.classList.add('is-gone');
  shut.forEach((n) => (n.inert = false));
  document.body.classList.remove('is-locked');
  lenis?.start();
  stage?.setTarget(SHOTS.hero);
  setTimeout(countIn, RM ? 0 : 450);
  const h1 = $('#hero-title');
  h1.setAttribute('tabindex', '-1');
  h1.focus({ preventScroll: true });
  const ok = await audio.ensure();
  if (ok) {
    audio.setMuted(!withSound);
    if (withSound) audio.startBed();
  }
  renderSound();
  setTimeout(() => (gate.hidden = true), 1300);
}
$$('[data-enter]').forEach((b) => b.addEventListener('click', () => enter(b.dataset.enter === 'sound')));
gate.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') enter(false);
  if (e.key === 'Tab') {
    const f = $$('button', gate);
    if (e.shiftKey && document.activeElement === f[0]) {
      e.preventDefault();
      f[f.length - 1].focus();
    } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) {
      e.preventDefault();
      f[0].focus();
    }
  }
});

/* ---------------- widgets ---------------- */
initGrain();
initMagnetic();
initDisclosures();
initMenu(scrollTo);
initReedPicker(audio);
initMovements(audio, ensureSound);
initVinyl(audio, ensureSound);
initTicket();
initPhotos();
const tickClock = initClock();
const tickLineage = initLineage();
const tickMap = initMap();
const drawScope = initFirstNotes({ audio, getStage: () => stage, ensureSound, live });
const tickImprov = initImprov({ audio, ensureSound });

window.addEventListener('resize', () => {
  stage?.resize();
  measure();
});
window.addEventListener('load', measure);
new ResizeObserver(() => measure()).observe(document.body);

/* ---------------- header steps aside while reading downwards ---------------- */
const bar = document.querySelector('[data-bar]');
const lightSections = [...document.querySelectorAll('[data-light]')];
let barY = 0;
let barTravel = 0;
function tickBar() {
  const y = scrollY();
  const d = y - barY;
  barY = y;
  barTravel = Math.sign(d) === Math.sign(barTravel) ? barTravel + d : d;
  const keep = y < 120 || bar.contains(document.activeElement);
  if (keep || barTravel < -40) bar.classList.remove('is-hidden');
  else if (barTravel > 60) bar.classList.add('is-hidden');
  const onLight = lightSections.some((el) => {
    const r = el.getBoundingClientRect();
    return r.top < 40 && r.bottom > 40;
  });
  bar.classList.toggle('is-on-light', onLight);
}

/* ---------------- one loop to rule them all ---------------- */
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  lenis?.raf(now);
  const level = audio.sample();
  if (stage) {
    if (entered) {
      const shot = shotAt(scrollY());
      stage.setTarget(shot);
      stage.interactive = !!shot.interactive;
    }
    stage.setLevel(level);
    stage.paused = canvasCovered();
    stage.frame();
    updateLabels();
  }
  drawScope(level);
  tickImprov(level, dt);
  tickClock();
  tickBar();
  tickLineage?.();
  tickMap();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

initStage();
