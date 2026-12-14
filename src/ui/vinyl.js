import { $, $$, visibility, reducedMotion } from './dom.js';

/*
 * Twelve reasons pressed onto a 12-inch record.
 * The grooves, the label and the light on the vinyl are drawn on a canvas.
 * The highlight stays still while the record turns, like a real lamp.
 */
const RPM = 33.333;

export function initVinyl(audio, ensureSound) {
  const root = $('[data-turntable]');
  if (!root) return;
  const canvas = $('[data-record]', root);
  const arm = $('[data-arm]');
  const buttons = $$('[data-track]');
  const noEl = $('[data-why-no]');
  const textEl = $('[data-why-text]');
  const g = canvas.getContext('2d');
  const label = document.createElement('canvas');
  const lg = label.getContext('2d');
  const grooves = document.createElement('canvas');
  const gg = grooves.getContext('2d');

  let size = 0;
  let angle = 0;
  let speed = (RPM / 60) * Math.PI * 2;
  let side = 'A';
  let current = 0;
  let visible = false;
  let dragging = false;
  let lastA = 0;
  let lastT = 0;
  let flip = 1;
  let flipping = 0;
  const still = reducedMotion();

  function drawLabel() {
    const s = label.width;
    lg.clearRect(0, 0, s, s);
    const c = s / 2;
    const grad = lg.createRadialGradient(c * 0.8, c * 0.7, 0, c, c, c);
    grad.addColorStop(0, '#f2eadb');
    grad.addColorStop(1, '#ddd0b8');
    lg.fillStyle = grad;
    lg.beginPath();
    lg.arc(c, c, c, 0, Math.PI * 2);
    lg.fill();
    lg.strokeStyle = 'rgba(90,14,26,.55)';
    lg.lineWidth = s * 0.004;
    lg.beginPath();
    lg.arc(c, c, c * 0.93, 0, Math.PI * 2);
    lg.stroke();
    lg.fillStyle = '#5a0e1a';
    lg.textAlign = 'center';
    lg.font = `italic 400 ${s * 0.085}px "Bodoni Moda Variable", Didot, serif`;
    lg.fillText('Akademia Saksofonu', c, c - s * 0.2);
    lg.font = `600 ${s * 0.045}px "Archivo Variable", Arial, sans-serif`;
    lg.fillText('Tomka Grabskiego', c, c - s * 0.12);
    lg.font = `400 ${s * 0.16}px "Bodoni Moda Variable", Didot, serif`;
    lg.fillText(side, c - s * 0.24, c + s * 0.08);
    lg.font = `400 ${s * 0.05}px "Archivo Variable", Arial, sans-serif`;
    lg.fillText('Strona', c - s * 0.24, c + s * 0.15);
    lg.font = `italic 400 ${s * 0.06}px "Bodoni Moda Variable", Didot, serif`;
    lg.fillText('33⅓', c + s * 0.24, c + s * 0.08);
    lg.font = `400 ${s * 0.04}px "Archivo Variable", Arial, sans-serif`;
    lg.fillText('obr./min', c + s * 0.24, c + s * 0.14);
    lg.fillText(side === 'A' ? 'Dlaczego my? 00–05' : 'Dlaczego my? 06–11', c, c + s * 0.3);
    // spindle hole
    lg.fillStyle = '#000';
    lg.beginPath();
    lg.arc(c, c, s * 0.035, 0, Math.PI * 2);
    lg.fill();
  }

  function drawGrooves() {
    const s = grooves.width;
    const c = s / 2;
    const R = c * 0.985;
    gg.clearRect(0, 0, s, s);
    const base = gg.createRadialGradient(c, c, 0, c, c, R);
    base.addColorStop(0, '#0d0d0d');
    base.addColorStop(1, '#050505');
    gg.fillStyle = base;
    gg.beginPath();
    gg.arc(c, c, R, 0, Math.PI * 2);
    gg.fill();
    // micro grooves
    const inner = R * 0.36;
    const outer = R * 0.955;
    const bands = 6;
    const gap = (outer - inner) / bands;
    for (let r = inner; r < outer; r += s * 0.0016) {
      const k = (r - inner) / gap;
      const inGap = k % 1 > 0.94; // silent gap between tracks
      gg.strokeStyle = inGap ? 'rgba(0,0,0,0.9)' : `rgba(255,255,255,${0.018 + Math.random() * 0.03})`;
      gg.lineWidth = s * 0.0008;
      gg.beginPath();
      gg.arc(c, c, r, 0, Math.PI * 2);
      gg.stroke();
    }
    // rim
    gg.strokeStyle = 'rgba(255,255,255,0.08)';
    gg.lineWidth = s * 0.004;
    gg.beginPath();
    gg.arc(c, c, R - s * 0.002, 0, Math.PI * 2);
    gg.stroke();
  }

  function resize() {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    size = Math.round(r.width * dpr);
    if (!size) return;
    canvas.width = canvas.height = size;
    grooves.width = grooves.height = size;
    label.width = label.height = Math.round(size * 0.34);
    drawGrooves();
    drawLabel();
  }

  function draw() {
    const s = size;
    if (!s) return;
    const c = s / 2;
    g.clearRect(0, 0, s, s);
    g.save();
    g.translate(c, c);
    g.scale(flip, 1);
    g.rotate(angle);
    g.drawImage(grooves, -c, -c);
    g.drawImage(label, -label.width / 2, -label.height / 2);
    g.restore();
    // fixed reflections: two soft wedges of light from the lamp
    g.save();
    g.translate(c, c);
    g.beginPath();
    g.arc(0, 0, c * 0.985, 0, Math.PI * 2);
    g.arc(0, 0, c * 0.36, 0, Math.PI * 2, true);
    g.clip();
    for (const [a0, w, alpha] of [
      [-0.95, 0.42, 0.16],
      [Math.PI - 0.95, 0.3, 0.09],
    ]) {
      const grd = g.createConicGradient(a0, 0, 0);
      grd.addColorStop(0, 'rgba(255,240,220,0)');
      grd.addColorStop(w / (Math.PI * 2) / 2, `rgba(255,240,220,${alpha})`);
      grd.addColorStop(w / (Math.PI * 2), 'rgba(255,240,220,0)');
      grd.addColorStop(1, 'rgba(255,240,220,0)');
      g.fillStyle = grd;
      g.fillRect(-c, -c, s, s);
    }
    g.restore();
  }

  function armFor(index) {
    const t = index % 6; // 0 = outermost groove
    // rest −22°, outer groove 4°, inner groove 25°
    return 4 + t * 4.2;
  }

  function select(index, { sound = true, focus = false } = {}) {
    const newSide = index < 6 ? 'A' : 'B';
    current = index;
    buttons.forEach((b) => b.setAttribute('aria-current', String(Number(b.dataset.track) === index)));
    const btn = buttons[index];
    noEl.textContent = String(index).padStart(2, '0');
    textEl.textContent = btn.dataset.text;
    textEl.classList.remove('is-swap');
    void textEl.offsetWidth;
    textEl.classList.add('is-swap');
    root.style.setProperty('--arm', '-22deg');
    if (newSide !== side) {
      side = newSide;
      flipping = 1;
    }
    clearTimeout(select.t);
    select.t = setTimeout(() => root.style.setProperty('--arm', `${armFor(index)}deg`), newSide !== side || flipping ? 650 : 220);
    if (sound && audio.ctx && !audio.muted) {
      // a short motif, different for each track
      const motifs = [
        [[65, 0.5], [68, 0.5], [70, 1]],
        [[72, 0.5], [70, 0.5], [68, 0.5], [65, 1]],
        [[60, 0.5], [63, 0.5], [65, 1.5]],
        [[77, 1], [75, 0.5], [72, 1]],
        [[68, 0.5], [70, 0.5], [71, 0.5], [72, 1]],
        [[65, 2]],
      ];
      const m = motifs[index % 6].map(([n, b]) => [n - (newSide === 'B' ? 2 : 0), b, 0.6]);
      setTimeout(() => audio.phrase(m, { tag: 'vinyl' }), 900);
    }
    if (focus) btn.focus();
  }

  buttons.forEach((b, i) => {
    b.addEventListener('click', () => select(i));
    b.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = (i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
        buttons[n].focus();
      }
    });
  });

  // drag to spin / scratch
  const centre = () => {
    const r = canvas.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  };
  canvas.parentElement.addEventListener('pointerdown', (e) => {
    dragging = true;
    root.classList.add('is-dragging');
    const [cx, cy] = centre();
    lastA = Math.atan2(e.clientY - cy, e.clientX - cx);
    lastT = performance.now();
    canvas.parentElement.setPointerCapture(e.pointerId);
    ensureSound?.(false);
  });
  canvas.parentElement.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const [cx, cy] = centre();
    const a = Math.atan2(e.clientY - cy, e.clientX - cx);
    let d = a - lastA;
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    const now = performance.now();
    const dt = Math.max(1, now - lastT) / 1000;
    angle += d * flip;
    speed = (d / dt) * flip;
    if (Math.abs(d) > 0.02) audio.scratch(d / dt / 6);
    lastA = a;
    lastT = now;
  });
  const end = () => {
    if (!dragging) return;
    dragging = false;
    root.classList.remove('is-dragging');
    // pick the reason whose groove matches how far you spun
    const turns = Math.round(Math.abs(speed) / 6) % 12;
    if (Math.abs(speed) > 9) select((current + 1 + turns) % 12);
  };
  canvas.parentElement.addEventListener('pointerup', end);
  canvas.parentElement.addEventListener('pointercancel', end);

  visibility(root.closest('section'), (v) => {
    visible = v;
    if (audio.ctx) audio.setCrackle(v && !audio.muted ? 1 : 0);
  });
  audio.on('mute', (m) => audio.setCrackle(visible && !m ? 1 : 0));

  window.addEventListener('resize', resize);
  resize();
  select(0, { sound: false });

  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (visible) {
      const nominal = still ? 0 : (RPM / 60) * Math.PI * 2;
      if (!dragging) {
        speed += (nominal - speed) * (1 - Math.exp(-dt * 2.2));
        angle += speed * dt;
      }
      if (flipping > 0) {
        flipping = Math.max(0, flipping - dt * 2.2);
        flip = Math.max(0.02, Math.abs(Math.cos((1 - flipping) * Math.PI)));
        if (flipping < 0.5 && flipping + dt * 2.2 >= 0.5) drawLabel();
        if (flipping === 0) flip = 1;
      }
      draw();
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}
