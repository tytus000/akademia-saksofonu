/*
 * Camera "shots" for the scroll-driven cinematography.
 * focus: anchor on the instrument the camera frames (center, keys, mouthpiece, reed, neck, bell)
 * cam / look: offsets from the focus point in world space
 * film: horizontal film offset in mm (negative pushes the subject to the right)
 */
const base = {
  focus: 'center',
  rot: [0.04, 0.6, -0.16],
  pos: [0, 0, 0],
  cam: [0, 0.04, 1.62],
  look: [0, 0, 0],
  fov: 30,
  film: -3.5,
  explode: 0,
  spot: 1,
  haze: 1,
  floor: 1,
  word: 1,
  mono: 0,
  exposure: 1,
  auto: 1,
  dust: 1,
  rim: 1,
  // how much further back the camera stands on tall (phone) screens
  portraitDist: 1.75,
  interactive: true,
};

const shot = (o) => ({ ...base, ...o });

export const SHOTS = {
  gate: shot({ spot: 0, haze: 0, dust: 0, word: 0, rim: 0, exposure: 0.5, cam: [0, 0.1, 2.3], portraitDist: 1.3, interactive: false }),
  hero: shot({ portraitDist: 1.3 }),
  first: shot({
    focus: 'keys', rot: [0.02, 0.22, -0.04], cam: [0.0, 0.1, 0.52], look: [0, 0.085, 0], fov: 28, film: -7,
    haze: 0.35, floor: 0, word: 0, mono: 0.35, auto: 0.25, dust: 0.55, rim: 1.25,
  }),
  reed: shot({
    focus: 'mouthpiece', rot: [0.25, 1.15, -0.12], cam: [0.04, 0.035, 0.3], look: [0.01, 0, 0], fov: 26, film: -7,
    haze: 0.25, floor: 0, word: 0, mono: 0.5, auto: 0.15, dust: 0.45, rim: 1.4, interactive: false,
  }),
  lesson: shot({
    focus: 'keys', rot: [0.12, -0.55, -0.32], cam: [-0.04, 0.02, 0.46], look: [0, 0.02, 0], fov: 28, film: -7,
    haze: 0.3, floor: 0, word: 0, mono: 0.6, auto: 0.15, dust: 0.45, rim: 1.4, interactive: false,
  }),
  decision: shot({
    rot: [0.08, 2.55, -0.1], cam: [0, 0.02, 1.75], film: -6, haze: 0.9, floor: 0.7, word: 0, mono: 0.3, auto: 0.4, interactive: false,
  }),
  jazz: shot({
    focus: 'bell', rot: [-0.22, 0.95, -0.38], cam: [0.12, -0.1, 0.62], look: [-0.04, -0.04, 0], fov: 34, film: 7,
    haze: 1.25, floor: 0, word: 0, mono: 1, auto: 0.35, dust: 1.2, rim: 2.2, spot: 0.85, interactive: false,
  }),
  parts0: shot({ rot: [0.1, 0.55, -0.42], cam: [0, 0.03, 1.55], film: -4.5, haze: 0.35, floor: 0, word: 0, mono: 0.15, auto: 0.15, dust: 0.4, interactive: false }),
  parts1: shot({ explode: 1, rot: [0.12, -0.42, -0.08], pos: [0, -0.13, 0], cam: [-0.05, 0.03, 2.2], film: -5, haze: 0.35, floor: 0, word: 0, mono: 0.15, auto: 0.1, dust: 0.4, interactive: false }),
  parts2: shot({ explode: 1, focus: 'neck', rot: [0.1, 0.75, 0.06], cam: [0.02, 0.02, 1.0], film: 6, haze: 0.35, floor: 0, word: 0, mono: 0.15, auto: 0.1, dust: 0.4, interactive: false }),
  parts3: shot({ explode: 0, rot: [0.04, 0.6, -0.16], cam: [0, 0.04, 1.75], film: 0, haze: 0.6, floor: 0.4, word: 0, mono: 0.1, auto: 0.3, interactive: false }),
  plate_bell: shot({
    focus: 'bell', rot: [0.55, -0.35, -0.1], cam: [0.02, 0.06, 0.24], look: [0, -0.012, 0], fov: 30, film: 0,
    haze: 0.25, floor: 0, word: 0, mono: 1, auto: 0, dust: 0.3, rim: 1.6, spot: 1.15, interactive: false,
  }),
  dark: shot({ spot: 0.0, haze: 0, dust: 0, word: 0, floor: 0, rim: 0.2, exposure: 0.4, interactive: false }),
};
