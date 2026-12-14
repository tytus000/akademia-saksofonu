import { $, $$, clamp, reducedMotion } from './dom.js';

/* A night map of Warsaw: the Vistula drawn in brass, two lit windows. */
const NS = 'http://www.w3.org/2000/svg';
const LAT0 = 52.36;
const LON0 = 20.8;
const PX_PER_KM = 17.5;
const project = (lat, lon) => [(lon - LON0) * 68.4 * PX_PER_KM + 40, (LAT0 - lat) * 111.2 * PX_PER_KM + 20];

const VISTULA = [
  [52.08, 21.135], [52.105, 21.118], [52.13, 21.102], [52.155, 21.09], [52.175, 21.078], [52.19, 21.068],
  [52.205, 21.057], [52.218, 21.047], [52.232, 21.04], [52.245, 21.033], [52.257, 21.022], [52.27, 21.008],
  [52.282, 20.992], [52.296, 20.975], [52.31, 20.962], [52.325, 20.952], [52.345, 20.944], [52.36, 20.938],
];
const PLACES = [
  { name: 'Bemowo', street: 'ul. Waldorffa 34', lat: 52.2365, lon: 20.9095, anchor: 'end' },
  { name: 'Ursynów', street: 'ul. Koński Jar 6', lat: 52.1445, lon: 21.0505, anchor: 'start' },
];

function el(tag, attrs = {}, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent?.appendChild(n);
  return n;
}

export function initMap() {
  const svg = $('[data-map]');
  if (!svg) return () => {};
  const grid = $('.map__grid', svg);
  for (let x = 0; x <= 600; x += 35) el('line', { x1: x, y1: 0, x2: x, y2: 600 }, grid);
  for (let y = 0; y <= 600; y += 35) el('line', { x1: 0, y1: y, x2: 600, y2: y }, grid);

  const pts = VISTULA.map(([la, lo]) => project(la, lo));
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i];
    const [nx, ny] = pts[i + 1];
    d += ` Q${x} ${y} ${(x + nx) / 2} ${(y + ny) / 2}`;
  }
  d += ` L${pts[pts.length - 1][0]} ${pts[pts.length - 1][1]}`;
  const river = $('[data-river]', svg);
  river.setAttribute('d', d);
  const len = river.getTotalLength();
  river.style.strokeDasharray = `${len}`;

  const [cx, cy] = project(52.2297, 21.0122);
  const centre = el('g', { class: 'map__centre' }, svg);
  el('line', { x1: cx - 6, y1: cy, x2: cx + 6, y2: cy, stroke: 'rgba(236,227,210,.5)' }, centre);
  el('line', { x1: cx, y1: cy - 6, x2: cx, y2: cy + 6, stroke: 'rgba(236,227,210,.5)' }, centre);
  el('text', { x: cx - 12, y: cy - 12, 'text-anchor': 'end' }, centre).textContent = 'Śródmieście';
  el('text', { x: pts[11][0] + 14, y: pts[11][1] + 30 }, centre).textContent = 'Wisła';

  const places = $('.map__places', svg);
  PLACES.forEach((p) => {
    const [x, y] = project(p.lat, p.lon);
    const g = el('g', { class: 'map__place' }, places);
    el('circle', { class: 'pulse', cx: x, cy: y, r: 9 }, g);
    el('circle', { class: 'dot', cx: x, cy: y, r: 5 }, g);
    const dx = p.anchor === 'end' ? -18 : 18;
    el('text', { x: x + dx, y: y - 4, 'text-anchor': p.anchor }, g).textContent = p.name;
    el('text', { class: 'sub', x: x + dx, y: y + 16, 'text-anchor': p.anchor }, g).textContent = p.street;
  });

  const still = reducedMotion();
  return () => {
    const r = svg.getBoundingClientRect();
    const p = still ? 1 : clamp((window.innerHeight - r.top) / (window.innerHeight * 0.9), 0, 1);
    river.style.strokeDashoffset = `${len * (1 - p)}`;
  };
}

/* ---------------- the ticket: a booking request by e-mail ---------------- */
export function initTicket() {
  const form = $('[data-ticket]');
  if (!form) return;
  const advice = $('[data-advice]', form);
  const note = $('[data-ticket-note]', form);
  const name = $('#f-name', form);
  const err = $('[data-err]', form);
  const defaultNote = note.textContent;

  function update() {
    const kto = form.kto.value;
    const poziom = form.poziom.value;
    const gdzie = form.gdzie.value;
    let a;
    if (poziom === 'już gram') a = 'Na lekcji ocenimy Twój poziom, porozmawiamy o oczekiwaniach i ułożymy plan dalszej nauki.';
    else if (kto === 'dziecko') a = 'Przed lekcją kupcie stroik Vandoren do altu: twardość 1 dla małego dziecka, 1,5 dla dziecka od 12 do 16 lat.';
    else a = 'Przed lekcją kup stroik Vandoren do saksofonu altowego, twardość 2.';
    if (gdzie === 'spoza Warszawy') a += ' Sprawdzimy, czy w Twojej okolicy uczy ktoś z nami, albo zaproponujemy naukę online.';
    advice.textContent = a;
  }
  form.addEventListener('change', update);
  update();

  name.addEventListener('input', () => {
    if (name.value.trim()) {
      err.hidden = true;
      name.removeAttribute('aria-invalid');
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!name.value.trim()) {
      err.hidden = false;
      name.setAttribute('aria-invalid', 'true');
      name.focus();
      return;
    }
    const lines = [
      'Dzień dobry,',
      '',
      'chcę umówić bezpłatną lekcję próbną.',
      '',
      `Kto będzie grać: ${form.kto.value === 'ja' ? 'ja' : 'moje dziecko'}`,
      `Doświadczenie: ${form.poziom.value}`,
      `Miejsce: ${form.gdzie.value}`,
      `Imię: ${name.value.trim()}`,
    ];
    const tel = form.telefon.value.trim();
    if (tel) lines.push(`Telefon: ${tel}`);
    lines.push('', 'Pozdrawiam');
    const href = `mailto:kontakt@akademiasaksofonu.pl?subject=${encodeURIComponent('Bezpłatna lekcja próbna')}&body=${encodeURIComponent(lines.join('\n'))}`;
    window.location.href = href;
    note.textContent = 'Gotowe. Twoja poczta powinna otworzyć wiadomość do Akademii. Jeśli nic się nie stało, zadzwoń: +48 793 230 220.';
    note.classList.add('is-success');
    setTimeout(() => {
      note.textContent = defaultNote;
      note.classList.remove('is-success');
    }, 15000);
  });

  // the spotlight on the curtain follows you
  const book = form.closest('.book');
  const light = $('.curtain__light', book);
  book.addEventListener('pointermove', (e) => {
    const r = book.getBoundingClientRect();
    light.style.setProperty('--lx', `${((e.clientX - r.left) / r.width) * 100}%`);
    light.style.setProperty('--ly', `${((e.clientY - r.top) / r.height) * 100}%`);
  });
}

export function initPhotos() {
  $$('[data-photo]').forEach((img) => {
    const fig = img.closest('figure');
    const name = img.alt.replace('Portret ', '');
    const initials = name
      .split(' ')
      .map((w) => w[0])
      .join('');
    fig.dataset.initials = initials;
    const fail = () => fig.classList.add('is-missing');
    img.addEventListener('error', fail);
    if (img.complete && img.naturalWidth === 0) fail();
  });
}
