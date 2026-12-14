# Akademia Saksofonu — "After Hours" design system

Base reference: **Ysl — Style Reference** from styles.refero.design
("black-and-white cinema still — a single model under a single wordmark").
Taken from it: zero border radius, zero box shadows, no cards or badges,
full-bleed imagery, chrome reduced to text, inversion (dark ↔ light) as the
only elevation, sparse density (one idea per screen), a condensed Didone
wordmark.

The client brief overrides the reference wherever they disagree: the brief
asks for aged brass, deep burgundy and warm ivory on top of black and white,
and for an audiovisual, interactive experience. Brass is the only warm metal
in a black-and-white world; burgundy is velvet, used for whole rooms, never
for small accents.

## Colour

| Token | Hex | Role |
|---|---|---|
| `--noc` (night) | `#000000` | Stage. Default canvas. |
| `--grafit` | `#1a1714` | Raised dark surface inside the night (inputs, rules). |
| `--kosc` (ivory) | `#ece3d2` | Text on night; paper for the liner-notes room. |
| `--dym` (smoke) | `#9b9287` | Secondary text on night (passes 4.5:1 on black). |
| `--mosiadz` (aged brass) | `#b8904f` | Interactive highlights, the instrument, focus rings. |
| `--mosiadz-jasny` | `#dcb878` | Brass highlight, hover. |
| `--bordo` (burgundy) | `#5a0e1a` | Velvet rooms: vinyl, booking. |
| `--bordo-gleboki` | `#2c060c` | Velvet shadow. |
| `--atrament` (ink) | `#16110d` | Text on ivory. |

## Type

- **Bodoni Moda** (variable, optical size) — display, headlines, quotes,
  numerals. Large sizes use the high optical size; set tight (−0.02em).
- **Archivo** (variable width 62–125, weight 100–900) — body, UI and kinetic
  typography. The width axis is the instrument: it breathes with the sound.
- Sentence case everywhere. No tracked all-caps labels, no eyebrows above
  headings, no monospace data labels.

Scale (fluid): body 1.0625rem/1.6 · lead 1.375rem · h3 2rem · h2 clamp(3rem, 8vw, 8.5rem) · display clamp(4.5rem, 15vw, 16rem).

## Shape and space

Radius 0 everywhere except things that are round in reality (record, key
cups, the sound toggle dot). No shadows; light comes from the 3D spotlight.
Spacing: 4px base; tight 12, standard 24, section 160 (desktop) / 96 (mobile).

## Motion

- One orchestrated moment: the gate → spotlight → count-in of the hero title.
- Everything else moves because the person did something (scroll, play, drag)
  or because sound is playing.
- Springs from Kinetics (kinetics.colorion.co): magnetic CTA (pull 0.35,
  `transform .15s ease-out`), accordion spring.
- `prefers-reduced-motion`: no smooth scroll, no camera flights (cuts
  instead), no kinetic letter jitter.

## Sound

Off until the visitor opts in. All sound is synthesised live (Web Audio). Every
sound-driven visual also works silently.
