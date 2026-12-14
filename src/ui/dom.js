export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* Split text into word and letter spans; the parent keeps an aria-label
 * so screen readers read the words, not the letters. */
export function splitLetters(el) {
  const text = el.textContent.trim().replace(/\s+/g, ' ');
  el.setAttribute('aria-label', text);
  el.textContent = '';
  const letters = [];
  text.split(' ').forEach((w, wi, arr) => {
    const word = document.createElement('span');
    word.className = 'word';
    word.setAttribute('aria-hidden', 'true');
    [...w].forEach((c) => {
      const s = document.createElement('span');
      s.className = 'ch';
      s.textContent = c;
      word.appendChild(s);
      letters.push(s);
    });
    el.appendChild(word);
    if (wi < arr.length - 1) el.appendChild(document.createTextNode(' '));
  });
  return letters;
}

/* track whether elements are on screen */
export function visibility(el, cb, opts = { rootMargin: '10% 0px' }) {
  const io = new IntersectionObserver((entries) => entries.forEach((e) => cb(e.isIntersecting, e)), opts);
  io.observe(el);
  return io;
}

export function isTyping(target) {
  return target && (target.closest('input, textarea, select, [contenteditable="true"]') != null);
}

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
