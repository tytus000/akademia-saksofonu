import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { buildSaxophone } from './saxophone.js';
import { SHOTS } from './shots.js';

const NUM_KEYS = ['fov', 'film', 'explode', 'spot', 'haze', 'floor', 'word', 'mono', 'exposure', 'auto', 'dust', 'rim', 'portraitDist'];
const VEC_KEYS = ['rot', 'pos', 'cam', 'look'];

/* ---------- studio environment: black room with strip softboxes ---------- */
function studioEnvironment(renderer) {
  const scene = new THREE.Scene();
  // a dark studio whose walls fall off from warm grey to black, so brass always has something to mirror
  const wallMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {},
    vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec3 vP; void main(){
      float up = vP.y * 0.5 + 0.5;
      vec3 c = mix(vec3(0.09,0.02,0.025), vec3(0.32,0.22,0.13), smoothstep(0.15, 0.5, up));
      c = mix(c, vec3(0.03,0.025,0.02), smoothstep(0.6, 1.0, up) * 0.8);
      gl_FragColor = vec4(c, 1.0); }`,
  });
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), wallMat));
  const panel = (w, h, color, intensity, pos, look) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.lookAt(...look);
    scene.add(m);
  };
  // big overhead softbox
  panel(6, 3.2, '#ffe2b8', 1.5, [0, 5.5, 1.0], [0, 0, 0]);
  // long vertical strips left and right: the elegant streaks on brass
  panel(1.1, 9, '#ffd9a0', 2.6, [-4.5, 0.5, 1.8], [0, 0, 0]);
  panel(0.7, 9, '#ffe6c2', 1.8, [4.8, 0.3, 1.2], [0, 0, 0]);
  // soft front fill behind the camera
  panel(7, 4, '#f0d2a4', 0.9, [0.8, 0.6, 6], [0, 0, 0]);
  // warm kicker behind
  panel(2.4, 5, '#ffb35c', 2.2, [3.2, 1.2, -5], [0, 0, 0]);
  // burgundy bounce from the floor
  panel(8, 8, '#6a1020', 0.5, [0, -6, 0], [0, 0, 0]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0.03);
  pmrem.dispose();
  return rt.texture;
}

/* ---------- radial falloff so the stage floor dissolves into the dark ---------- */
function floorFade() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  r.addColorStop(0, '#fff');
  r.addColorStop(0.18, '#fff');
  r.addColorStop(0.42, '#555');
  r.addColorStop(0.7, '#000');
  g.fillStyle = r;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  return t;
}

/* ---------- typographic backdrop rendered to a texture ---------- */
function wordTexture(word) {
  const c = document.createElement('canvas');
  c.width = 4096;
  c.height = 1100;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.font = `400 900px "Bodoni Moda Variable", "Bodoni Moda", Didot, serif`;
  // tighten tracking by drawing letter by letter
  const letters = [...word];
  const tracking = -0.035 * 900;
  const widths = letters.map((l) => g.measureText(l).width);
  const total = widths.reduce((a, b) => a + b, 0) + tracking * (letters.length - 1);
  const scale = Math.min(1, (c.width * 0.96) / total);
  g.save();
  g.translate(c.width / 2, c.height * 0.8);
  g.scale(scale, 1);
  let x = -total / 2;
  g.textAlign = 'left';
  letters.forEach((l, i) => {
    g.fillText(l, x, 0);
    x += widths[i] + tracking;
  });
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

/* ---------- film grade: grain, vignette, aberration, monochrome-but-brass ---------- */
const FinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uMono: { value: 0 },
    uGrain: { value: 0.075 },
    uVignette: { value: 1.0 },
    uAberr: { value: 0.012 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uFade: { value: 0 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime, uMono, uGrain, uVignette, uAberr, uFade; uniform vec2 uRes;
    varying vec2 vUv;
    float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
    void main(){
      vec2 d = vUv - 0.5;
      float ca = uAberr * dot(d,d);
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + d*ca).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - d*ca).b;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float warm = smoothstep(0.015, 0.16, col.r - col.b);
      vec3 graded = mix(vec3(l), col, warm * 0.92);
      col = mix(col, graded, uMono);
      // gentle film toe
      col = col * (1.0 - 0.06) + 0.012 * (1.0 - col);
      float asp = uRes.x / uRes.y;
      float v = 1.0 - smoothstep(0.25, 1.05, length(d * vec2(asp, 1.0)) * uVignette);
      col *= mix(0.28, 1.0, v);
      float g = hash(vUv * uRes + fract(uTime * 7.13) * 91.7) - 0.5;
      col += g * uGrain * (0.55 + 0.45 * (1.0 - l));
      col *= 1.0 - uFade;
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`,
};

/* ---------- volumetric-looking light cone ---------- */
function makeCone(length, radius) {
  const geo = new THREE.ConeGeometry(radius, length, 64, 24, true);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uIntensity: { value: 1 }, uColor: { value: new THREE.Color('#ffe7c4') }, uLen: { value: length } },
    vertexShader: /* glsl */ `
      varying float vH; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      uniform float uLen;
      void main(){
        vH = 0.5 - position.y / uLen;
        vec4 wp = modelMatrix * vec4(position,1.0);
        vP = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      varying float vH; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      uniform float uTime, uIntensity; uniform vec3 uColor;
      float n3(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
      float noise(vec3 p){ vec3 i=floor(p); vec3 f=fract(p); f=f*f*(3.0-2.0*f);
        float a=mix(mix(n3(i),n3(i+vec3(1,0,0)),f.x),mix(n3(i+vec3(0,1,0)),n3(i+vec3(1,1,0)),f.x),f.y);
        float b=mix(mix(n3(i+vec3(0,0,1)),n3(i+vec3(1,0,1)),f.x),mix(n3(i+vec3(0,1,1)),n3(i+vec3(1,1,1)),f.x),f.y);
        return mix(a,b,f.z); }
      void main(){
        float h = clamp(vH, 0.0, 1.0);
        float facing = pow(clamp(abs(dot(normalize(vN), normalize(vV))), 0.0, 1.0), 2.2);
        float along = pow(max(1.0 - h, 0.0), 0.9) * smoothstep(0.0, 0.1, h);
        float smoke = 0.55 + 0.45 * noise(vP * 3.2 + vec3(0.0, -uTime * 0.12, uTime * 0.05));
        float a = facing * along * smoke * uIntensity * 0.16;
        gl_FragColor = vec4(uColor * a, a);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  return new THREE.Mesh(geo, mat);
}

function makeDust(count, radius, height) {
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const h = Math.random();
    const r = Math.sqrt(Math.random()) * radius * (0.35 + 0.65 * h);
    const a = Math.random() * Math.PI * 2;
    pos[i * 3] = Math.cos(a) * r;
    pos[i * 3 + 1] = -h * height;
    pos[i * 3 + 2] = Math.sin(a) * r;
    seed[i] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uLevel: { value: 0 }, uOpacity: { value: 1 }, uPx: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float seed; uniform float uTime, uLevel, uPx; varying float vA;
      void main(){
        vec3 p = position;
        float t = uTime * (0.05 + seed * 0.08);
        p.x += sin(t * 6.2831 + seed * 40.0) * 0.06 + sin(uTime*0.7+seed*9.0)*uLevel*0.02;
        p.z += cos(t * 6.2831 + seed * 17.0) * 0.06;
        p.y += sin(t * 3.0 + seed * 11.0) * 0.08;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float tw = 0.5 + 0.5 * sin(uTime * (0.8 + seed * 2.0) + seed * 50.0);
        vA = tw * (0.35 + 0.65 * seed) * (0.6 + uLevel * 1.6);
        gl_PointSize = (1.2 + seed * 2.6) * uPx * (1.0 + uLevel * 0.8) * (1.6 / -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vA; uniform float uOpacity;
      void main(){ float d = length(gl_PointCoord - 0.5); float a = (1.0 - smoothstep(0.0, 0.5, d)) * vA * uOpacity; gl_FragColor = vec4(vec3(1.0,0.93,0.82) * a, a); }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  return new THREE.Points(g, m);
}

export class Stage {
  constructor(canvas, { lowPower = false, reducedMotion = false } = {}) {
    this.canvas = canvas;
    this.lowPower = lowPower;
    this.reducedMotion = reducedMotion;
    this.level = 0;
    this.time = 0;
    this.paused = false;
    this.pointer = new THREE.Vector2(0, 0);
    this.pointerSmoothed = new THREE.Vector2(0, 0);
    this.hovered = null;
    this.interactive = false;
    this.listeners = {};

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false });
    renderer.setClearColor(0x000000, 1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = !lowPower;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x000000);
    scene.environment = studioEnvironment(renderer);
    scene.environmentIntensity = 0.85;
    this.scene = scene;

    const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 30);
    camera.filmGauge = 35;
    this.camera = camera;
    this.lookAt = new THREE.Vector3();

    // instrument
    const sax = buildSaxophone();
    this.sax = sax;
    this.saxPivot = new THREE.Group();
    this.saxPivot.add(sax.root);
    scene.add(this.saxPivot);
    this.hitMeshes = sax.keys.filter((k) => k.playable).flatMap((k) => [k.hit, k.cup]);

    // key light: a theatre spot from above
    const spot = new THREE.SpotLight('#fff1dc', 46, 0, 0.32, 0.75, 1.6);
    spot.position.set(0.32, 2.3, 0.95);
    spot.target.position.set(0, -0.05, 0);
    spot.castShadow = !lowPower;
    spot.shadow.mapSize.set(1024, 1024);
    spot.shadow.bias = -0.0004;
    spot.shadow.radius = 6;
    spot.shadow.camera.near = 0.5;
    spot.shadow.camera.far = 5;
    scene.add(spot, spot.target);
    this.spot = spot;
    // wall wash: throws the instrument's shadow onto the giant type
    const wash = new THREE.SpotLight('#ffdcb0', 5, 0, 0.55, 1, 1.2);
    wash.position.set(-0.9, 1.1, 2.4);
    wash.target.position.set(0.15, -0.05, -0.9);
    wash.castShadow = !lowPower;
    wash.shadow.mapSize.set(1024, 1024);
    wash.shadow.bias = -0.0005;
    wash.shadow.radius = 8;
    scene.add(wash, wash.target);
    this.wash = wash;
    // warm rim from behind-right
    const rim = new THREE.DirectionalLight('#ffbf73', 1.6);
    rim.position.set(1.4, 0.8, -1.6);
    scene.add(rim);
    this.rim = rim;
    // a whisper of cool fill so the shadow side is not dead
    const fill = new THREE.DirectionalLight('#c9d2ff', 0.12);
    fill.position.set(-2, 0.2, 1.5);
    scene.add(fill);

    // stage floor
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(4, 96),
      new THREE.MeshStandardMaterial({ color: '#0d0b0a', roughness: 0.62, metalness: 0.0, transparent: true, alphaMap: floorFade() }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.44;
    floor.receiveShadow = true;
    scene.add(floor);
    this.floor = floor;

    // typographic backdrop, lit by the spot
    const wordTex = wordTexture('Saksofon');
    const word = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 3.4 * (1100 / 4096)),
      new THREE.MeshStandardMaterial({ color: '#d9ccb4', roughness: 0.92, metalness: 0, alphaMap: wordTex, transparent: true, depthWrite: false }),
    );
    word.position.set(0.0, -0.06, -0.9);
    word.receiveShadow = true;
    scene.add(word);
    this.word = word;
    this.wordTex = wordTex;

    // haze
    const coneLen = 3.4;
    const cone = makeCone(coneLen, Math.tan(0.34) * coneLen);
    this.cone = cone;
    this.coneLen = coneLen;
    scene.add(cone);
    const dust = makeDust(lowPower ? 500 : 1300, Math.tan(0.3) * coneLen, coneLen * 0.95);
    this.dust = dust;
    scene.add(dust);
    this.orientBeam();

    // post
    const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: lowPower ? 0 : 4 }));
    composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.2, 0.6, 1.35);
    composer.addPass(this.bloom);
    composer.addPass(new OutputPass());
    this.final = new ShaderPass(FinalShader);
    composer.addPass(this.final);
    this.composer = composer;

    // state
    this.cur = cloneShot(SHOTS.gate);
    this.target = cloneShot(SHOTS.gate);
    this.raycaster = new THREE.Raycaster();

    this.resize();
    this.timer = new THREE.Timer();
  }

  on(evt, fn) {
    (this.listeners[evt] ||= []).push(fn);
  }
  emit(evt, data) {
    (this.listeners[evt] || []).forEach((f) => f(data));
  }

  orientBeam() {
    const dir = this.spot.target.position.clone().sub(this.spot.position).normalize();
    // cone apex (+y) at the light, opening towards the target
    this.cone.position.copy(this.spot.position).addScaledVector(dir, this.coneLen / 2);
    this.cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    this.dust.position.copy(this.spot.position).addScaledVector(dir, 0.15);
    this.dust.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, this.lowPower ? 1 : 1.6) * (this.dprScale ?? 1));
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.final.uniforms.uRes.value.set(w * dpr, h * dpr);
    this.dust.material.uniforms.uPx.value = dpr * (h / 900);
    this.portrait = w / h < 0.8;
  }

  setTarget(shot) {
    this.target = shot;
  }

  setLevel(level) {
    this.level = level;
  }

  setPointer(x, y) {
    this.pointer.set(x, y);
  }

  /* world position of a named anchor for a hypothetical pose */
  resolveFocus(shot) {
    const name = shot.focus || 'center';
    if (name === 'center') return new THREE.Vector3(...shot.pos);
    const local = this.sax.anchors[name]();
    const e = new THREE.Euler(...shot.rot);
    return local.applyEuler(e).add(new THREE.Vector3(...shot.pos));
  }

  /* render a still photograph of the instrument (used for the printed plates) */
  renderStill(shot, w, h) {
    const keep = { cur: this.cur, target: this.target, cam: this._cam, look: this._look, grain: this.final.uniforms.uGrain.value, ps: this.pointerSmoothed.clone(), time: this.time };
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(1);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.portrait = false;
    this.final.uniforms.uRes.value.set(w, h);
    this.final.uniforms.uGrain.value = 0.05;
    this.pointerSmoothed.set(0, 0);
    this.cur = cloneShot(shot);
    this.target = shot;
    this.instant = true;
    const wasPaused = this.paused;
    this.paused = false;
    this.frame();
    const url = this.canvas.toDataURL('image/jpeg', 0.9);
    this.instant = false;
    this.paused = wasPaused;
    this.cur = keep.cur;
    this.target = keep.target;
    this._cam = keep.cam;
    this._look = keep.look;
    this.time = keep.time;
    this.pointerSmoothed.copy(keep.ps);
    this.final.uniforms.uGrain.value = keep.grain;
    this.resize();
    return url;
  }

  pick(clientX, clientY) {
    if (!this.interactive) return null;
    const ndc = new THREE.Vector2((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObjects(this.hitMeshes, false)[0];
    return hit ? hit.object.userData.key : null;
  }

  hover(key) {
    if (this.hovered && this.hovered !== key) this.hovered.glowTarget = 0;
    this.hovered = key;
    if (key) key.glowTarget = 1;
  }

  pressKey(name, down) {
    const k = typeof name === 'string' ? this.sax.keys.find((kk) => kk.name === name) : name;
    if (!k) return;
    k.pressTarget = down ? 1 : 0;
    if (down) k.glowTarget = 1;
    else if (k !== this.hovered) k.glowTarget = 0;
  }

  // if frames stay slow while the page is in view, render fewer pixels (never below 1x)
  govern(raw) {
    if (document.hidden || raw > 0.25) return;
    this._ft = this._ft == null ? raw : this._ft * 0.95 + raw * 0.05;
    this._slow = this._ft > 1 / 42 ? (this._slow || 0) + raw : 0;
    if (this._slow > 2 && (this.dprScale ?? 1) > 0.65) {
      this.dprScale = (this.dprScale ?? 1) * 0.82;
      this._slow = 0;
      this._ft = 1 / 60;
      this.resize();
    }
  }

  frame() {
    this.timer.update();
    const raw = this.timer.getDelta();
    const dt = Math.min(raw, 1 / 20);
    this.time += dt;
    if (this.paused) return;
    this.govern(raw);
    const k = this.instant || this.reducedMotion ? 1 : 1 - Math.exp(-dt * 3.2);
    const c = this.cur;
    const t = this.target;
    // blend focus-resolved camera positions so that switching anchors stays smooth
    for (const key of NUM_KEYS) c[key] += ((t[key] ?? 0) - c[key]) * k;
    for (const key of ['rot', 'pos']) for (let i = 0; i < 3; i++) c[key][i] += (t[key][i] - c[key][i]) * k;
    const camLook = (s) => {
      const f = this.resolveFocus(s);
      return [f.clone().add(new THREE.Vector3(...s.cam)), f.clone().add(new THREE.Vector3(...s.look))];
    };
    let tCam;
    let tLook;
    if (t._a) {
      const [ca, la] = camLook(t._a);
      const [cb, lb] = camLook(t._b);
      tCam = ca.lerp(cb, t._t);
      tLook = la.lerp(lb, t._t);
    } else {
      [tCam, tLook] = camLook(t);
    }
    if (!this._cam || this.instant) {
      this._cam = tCam.clone();
      this._look = tLook.clone();
    }
    this._cam.lerp(tCam, k);
    this._look.lerp(tLook, k);

    // pointer parallax + idle sway
    const ps = this.pointerSmoothed;
    ps.lerp(this.pointer, 1 - Math.exp(-dt * 2.5));
    const sway = this.reducedMotion ? 0 : c.auto;
    const swayY = Math.sin(this.time * 0.23) * 0.22 * sway + ps.x * 0.35 * sway;
    const swayX = Math.sin(this.time * 0.31) * 0.03 * sway - ps.y * 0.08 * sway;
    this.saxPivot.position.set(c.pos[0], c.pos[1] + Math.sin(this.time * 0.6) * 0.006 * sway, c.pos[2]);
    this.saxPivot.rotation.set(c.rot[0] + swayX, c.rot[1] + swayY, c.rot[2]);

    this.camera.position.copy(this._cam);
    if (this.portrait) {
      // tall screens: step back and lift the instrument above the copy
      this.camera.position.sub(this._look).multiplyScalar(c.portraitDist ?? 1.3).add(this._look);
    }
    this.camera.position.x += ps.x * 0.03 * sway;
    this.camera.position.y += ps.y * 0.02 * sway;
    this.camera.fov = c.fov;
    this.camera.filmOffset = this.portrait ? 0 : c.film;
    if (this.portrait) {
      const w = this.canvas.clientWidth || window.innerWidth;
      const h = this.canvas.clientHeight || window.innerHeight;
      this.camera.setViewOffset(w, h, 0, h * 0.14, w, h);
    } else if (this.camera.view) {
      this.camera.clearViewOffset();
    }
    this.camera.updateProjectionMatrix();
    this.camera.lookAt(this._look);

    this.sax.setExplode(c.explode);
    this.sax.update(dt);

    const lvl = this.level;
    this.spot.intensity = 46 * c.spot * (1 + lvl * 0.35);
    this.wash.intensity = 5 * c.word * (1 + lvl * 0.25);
    this.rim.intensity = 1.6 * c.rim * (1 + lvl * 0.6);
    this.cone.material.uniforms.uIntensity.value = c.haze * (1 + lvl * 0.5);
    this.cone.material.uniforms.uTime.value = this.time;
    this.cone.visible = c.haze > 0.01;
    this.dust.material.uniforms.uTime.value = this.time;
    this.dust.material.uniforms.uLevel.value = lvl;
    this.dust.material.uniforms.uOpacity.value = c.dust;
    this.dust.visible = c.dust > 0.01;
    this.floor.material.opacity = c.floor;
    this.floor.visible = c.floor > 0.01;
    this.word.material.opacity = c.word;
    this.word.visible = c.word > 0.01;
    this.renderer.toneMappingExposure = c.exposure;
    this.bloom.strength = 0.18 + lvl * 0.3;
    this.final.uniforms.uMono.value = c.mono;
    this.final.uniforms.uTime.value = this.time;
    this.composer.render(dt);
  }
}

export function cloneShot(s) {
  const o = { ...s };
  for (const k of VEC_KEYS) o[k] = [...s[k]];
  return o;
}

export function blendShots(a, b, t) {
  const o = cloneShot(t < 0.5 ? a : b);
  for (const k of NUM_KEYS) o[k] = (a[k] ?? 0) + ((b[k] ?? 0) - (a[k] ?? 0)) * t;
  for (const k of ['rot', 'pos']) for (let i = 0; i < 3; i++) o[k][i] = a[k][i] + (b[k][i] - a[k][i]) * t;
  // camera offsets are blended in the stage via focus resolution; here we keep the nearer shot's focus
  // but blend its offsets so the motion stays continuous
  for (const k of ['cam', 'look']) for (let i = 0; i < 3; i++) o[k][i] = a[k][i] + (b[k][i] - a[k][i]) * t;
  o.focus = t < 0.5 ? a.focus : b.focus;
  o._a = a;
  o._b = b;
  o._t = t;
  o.interactive = t < 0.5 ? a.interactive : b.interactive;
  return o;
}
