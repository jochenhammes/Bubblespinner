// 3D view: the same game state rendered with three.js on a tilted board.
// Techniques adapted from the 3D poker table in jochenhammes/texasholdem:
// lazy loading, a "lite" path for older devices, a procedural PMREM studio
// environment, physical materials with clearcoat, VSM shadows, contact
// shadows from a depth camera below the board, and a depth-of-field /
// vignette post pass. Single-finger input stays with the game (aiming);
// two fingers, right-drag and the mouse wheel move the camera.

import * as THREE from '../vendor/three.module.min.js';
import { R } from './hex.js';
import { PALETTE } from './render.js';

const S = 20;                         // virtual units per world unit (bubble radius = 1)
const BR = R / S;                     // bubble radius in world units
const MAX_BUBBLES = 700;
const MAX_SPARKS = 400;
const MAX_AIM = 64;
const MAX_SHOT_DOTS = 12;
const DANGER_DOTS = 110;
const LABEL_POOL = 16;
const QUAD_VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// One moody look for 3D, independent of the system theme: a dim back room,
// a single flickering lamp, worn surfaces, haze and dust.
const GRIT = {
  bg: '#0a0806', ink: '#d9ccb4', soft: '#5a4d3e', faint: '#16120e', danger: '#c2402f',
  core: '#2e2924', glow: '#e0a45c', rail: '#6a5838', shooter: '#7a6a52',
};
const LAMP_POS = new THREE.Vector3(2.5, 26, -3);

// ── procedural, dirty textures (no image files) ──
const rand = (a, b) => a + Math.random() * (b - a);

function noise(g, w, h, amount) {
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
}

function blotches(g, w, h, count, rMin, rMax, colour) {
  for (let i = 0; i < count; i++) {
    const x = rand(0, w), y = rand(0, h), r = rand(rMin, rMax);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, colour());
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
}

function scratches(g, w, h, count, colour, maxLen = 140) {
  for (let i = 0; i < count; i++) {
    const x = rand(0, w), y = rand(0, h), a = rand(0, Math.PI * 2), len = rand(8, maxLen);
    g.strokeStyle = colour();
    g.lineWidth = rand(0.4, 1.6);
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a + 0.3) * len / 2, y + Math.sin(a + 0.3) * len / 2, x + Math.cos(a) * len, y + Math.sin(a) * len);
    g.stroke();
  }
}

/** Worn, stained table top: colour map and a matching roughness map. */
function paintBoard(g, w, h) {
  // blue-grey sheet metal
  g.fillStyle = '#4f6176';
  g.fillRect(0, 0, w, h);
  // faint brushing along one direction
  for (let y = 0; y < h; y += 2) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '10,14,20' : '200,215,235'},${rand(0, 0.05)})`;
    g.fillRect(0, y, w, rand(1, 2));
  }
  blotches(g, w, h, 220, 20, 180, () => Math.random() < 0.65 ? `rgba(8,10,14,${rand(0.08, 0.22)})` : `rgba(150,165,185,${rand(0.03, 0.08)})`);
  // cup rings and burns
  for (let i = 0; i < 7; i++) {
    const x = rand(0, w), y = rand(0, h), r = rand(28, 60);
    g.strokeStyle = `rgba(14,9,4,${rand(0.15, 0.3)})`;
    g.lineWidth = rand(2, 6);
    g.beginPath();
    g.arc(x, y, r, rand(0, 6), rand(3, 6.28) + 1);
    g.stroke();
  }
  blotches(g, w, h, 6, 6, 16, () => 'rgba(5,3,1,0.7)');
  scratches(g, w, h, 420, () => `rgba(210,190,160,${rand(0.03, 0.12)})`);
  noise(g, w, h, 26);
  // edges darker, grime collects there
  const v = g.createRadialGradient(w / 2, h / 2, w * 0.25, w / 2, h / 2, w * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.45)');
  g.fillStyle = v;
  g.fillRect(0, 0, w, h);
}
function paintBoardRough(g, w, h) {
  g.fillStyle = '#dedede';
  g.fillRect(0, 0, w, h);
  // sticky, smoother spills
  blotches(g, w, h, 40, 30, 140, () => `rgba(40,40,40,${rand(0.2, 0.5)})`);
  scratches(g, w, h, 300, () => `rgba(255,255,255,${rand(0.1, 0.35)})`);
  noise(g, w, h, 40);
}

/** Smudges, fingerprints and dust for the balls (multiplies their colour). */
function paintSmudge(g, w, h) {
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, w, h);
  blotches(g, w, h, 40, 6, 40, () => `rgba(60,50,35,${rand(0.08, 0.25)})`);
  for (let i = 0; i < 6; i++) {
    const x = rand(0, w), y = rand(h * 0.2, h * 0.8);
    g.strokeStyle = 'rgba(70,60,45,0.12)';
    g.lineWidth = 1;
    for (let k = 2; k < 14; k += 2) {
      g.beginPath();
      g.ellipse(x, y, k * 1.4, k, rand(0, 3), 0, Math.PI * 2);
      g.stroke();
    }
  }
  scratches(g, w, h, 60, () => `rgba(80,70,55,${rand(0.1, 0.3)})`, 40);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(60,50,40,${rand(0.05, 0.3)})`;
    g.fillRect(rand(0, w), rand(0, h), 1.2, 1.2);
  }
}
function paintSmudgeRough(g, w, h) {
  g.fillStyle = '#505050';
  g.fillRect(0, 0, w, h);
  blotches(g, w, h, 50, 6, 46, () => `rgba(230,230,230,${rand(0.2, 0.6)})`);
  scratches(g, w, h, 80, () => `rgba(255,255,255,${rand(0.2, 0.5)})`, 40);
  noise(g, w, h, 30);
}

/** Tarnished brass for the rails. */
function paintMetal(g, w, h) {
  g.fillStyle = '#8a7650';
  g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y++) {
    g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,240,200'},${rand(0, 0.06)})`;
    g.fillRect(0, y, w, 1);
  }
  blotches(g, w, h, 60, 6, 40, () => Math.random() < 0.5 ? `rgba(30,40,25,${rand(0.2, 0.5)})` : `rgba(20,14,8,${rand(0.2, 0.5)})`);
  noise(g, w, h, 20);
}

function paintDust(g, w, h) {
  const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.4, 'rgba(255,255,255,0.35)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
}

const easeOutBack = t => { const c = 1.6; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };

export function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

/**
 * @param {HTMLElement} stage element the canvas is added to
 * @param {{ lite: boolean, topInset: () => number }} opts
 */
export function createScene3D(stage, opts) {
  const canvas = document.createElement('canvas');
  canvas.className = 'canvas3d';
  const labels = document.createElement('div');
  labels.className = 'labels3d';
  stage.append(canvas, labels);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: opts.lite,
    powerPreference: opts.lite ? 'low-power' : 'high-performance',
  });
  const LITE = opts.lite || !renderer.capabilities.isWebGL2;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, LITE ? 1.25 : 1.75));
  renderer.shadowMap.enabled = !LITE;
  renderer.shadowMap.type = THREE.VSMShadowMap;

  const material = (base, extras = {}) =>
    LITE ? new THREE.MeshStandardMaterial(base) : new THREE.MeshPhysicalMaterial({ ...base, ...extras });

  const theme = GRIT;
  const textures = [];
  const canvasTexture = (w, h, draw, srgb = true) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    draw(c.getContext('2d', { willReadFrequently: true }), w, h);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    textures.push(tex);
    return tex;
  };

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 400);

  // ── environment for reflections: a dark room, the lamp as a hot disc,
  // a faint cold window somewhere behind the player ──
  {
    const env = new THREE.Scene();
    const glow = (geo, r, g, b) => new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(r, g, b), side: THREE.DoubleSide }));
    env.add(glow(new THREE.BoxGeometry(80, 80, 80), 0.022, 0.018, 0.014));
    const floor = glow(new THREE.PlaneGeometry(80, 80), 0.05, 0.04, 0.028);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -2;
    env.add(floor);
    const bulb = glow(new THREE.CircleGeometry(2.4, 32), 9, 6.2, 3.4);
    bulb.position.copy(LAMP_POS);
    bulb.lookAt(0, 0, 0);
    env.add(bulb);
    const win = glow(new THREE.PlaneGeometry(18, 8), 0.22, 0.3, 0.45);
    win.position.set(-14, 9, 30);
    win.lookAt(0, 0, 0);
    env.add(win);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(env, 0.03, 0.1, 200).texture;
    pmrem.dispose();
    env.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  }

  // ── one hanging lamp: warm pool of light, the rest falls into darkness ──
  const LAMP_BASE = LITE ? 1300 : 1600;
  const lamp = new THREE.SpotLight(0xffdcb4, LAMP_BASE, 0, 0.82, 0.75, 2);
  lamp.position.copy(LAMP_POS);
  lamp.target.position.set(0, 0, -1);
  lamp.castShadow = !LITE;
  lamp.shadow.mapSize.set(2048, 2048);
  lamp.shadow.radius = 4;
  lamp.shadow.blurSamples = 10;
  lamp.shadow.bias = -0.0005;
  lamp.shadow.camera.near = 6;
  lamp.shadow.camera.far = 60;
  scene.add(lamp, lamp.target);
  // cold, barely-there fill so the darkness keeps some shape
  const hemi = new THREE.HemisphereLight(0x52627a, 0x1c130a, 0.75);
  scene.add(hemi);
  scene.fog = new THREE.FogExp2(new THREE.Color(theme.bg), 0.006);
  // small work light over the launcher so the ball to shoot stays readable
  const shooterLight = new THREE.PointLight(0xffb36b, 60, 16, 2);
  scene.add(shooterLight);

  // ── materials ──
  const boardMap = canvasTexture(1024, 1024, paintBoard);
  const boardRough = canvasTexture(512, 512, paintBoardRough, false);
  const smudge = canvasTexture(512, 256, paintSmudge);
  const smudgeRough = canvasTexture(512, 256, paintSmudgeRough, false);
  const metal = canvasTexture(256, 256, paintMetal);
  const dustTex = canvasTexture(64, 64, paintDust);
  const mats = {
    board: new THREE.MeshStandardMaterial(LITE
      ? { map: boardMap, roughness: 0.6, metalness: 0.6 }
      : { map: boardMap, roughnessMap: boardRough, roughness: 0.75, metalness: 0.65, bumpMap: boardRough, bumpScale: 0.35 }),
    rail: new THREE.MeshStandardMaterial({ map: metal, roughness: 0.5, metalness: 0.85, roughnessMap: LITE ? null : boardRough }),
    bubble: material(
      { color: 0xffffff, map: smudge, roughness: 0.55, roughnessMap: LITE ? null : smudgeRough, metalness: 0 },
      { clearcoat: 0.55, clearcoatRoughness: 0.3, clearcoatRoughnessMap: smudgeRough },
    ),
    spark: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, emissive: 0x1a0d00 }),
    core: new THREE.MeshStandardMaterial({ map: metal, roughness: 0.5, metalness: 0.75 }),
    coreRing: new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
    dot: new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
    shotDot: new THREE.MeshStandardMaterial({ roughness: 0.6 }),
    flat: new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
    ground: new THREE.ShadowMaterial({ opacity: 0.55 }),
  };
  // Washed-out, slightly dirty versions of the 2D colours
  const palette = PALETTE.map(c => {
    const col = new THREE.Color(c);
    const l = col.r * 0.3 + col.g * 0.55 + col.b * 0.15;
    return col.lerp(new THREE.Color(l, l, l), 0.14).multiplyScalar(0.92);
  });
  // A handful of fixed random orientations so the smudges differ per ball
  const turns = Array.from({ length: 48 }, () => new THREE.Quaternion().setFromEuler(new THREE.Euler(rand(0, 6.3), rand(0, 6.3), rand(0, 6.3))));
  const spinQ = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);

  // Dust drifting through the lamp light
  const DUST = LITE ? 120 : 320;
  const dustPos = new Float32Array(DUST * 3);
  const dustSeed = new Float32Array(DUST);
  for (let i = 0; i < DUST; i++) {
    const a = rand(0, Math.PI * 2), r = Math.sqrt(Math.random()) * 11;
    dustPos.set([Math.cos(a) * r, rand(0.5, 16), Math.sin(a) * r], i * 3);
    dustSeed[i] = rand(0, 100);
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
    size: 0.11, map: dustTex, color: 0xffd8a0, transparent: true, opacity: 0.45,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
  }));
  dust.frustumCulled = false;
  scene.add(dust);

  // ── instanced objects ──
  const sphere = new THREE.SphereGeometry(BR * 0.95, LITE ? 24 : 40, LITE ? 16 : 28);
  const bubbles = new THREE.InstancedMesh(sphere, mats.bubble, MAX_BUBBLES);
  bubbles.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BUBBLES * 3), 3);
  bubbles.castShadow = true;
  bubbles.frustumCulled = false;
  bubbles.layers.enable(1);
  scene.add(bubbles);

  const sparks = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), mats.spark, MAX_SPARKS);
  sparks.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPARKS * 3), 3);
  sparks.frustumCulled = false;
  scene.add(sparks);

  const aimDots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 12, 8), mats.dot, MAX_AIM);
  aimDots.frustumCulled = false;
  scene.add(aimDots);

  const dangerDots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.07, 10), mats.flat, DANGER_DOTS);
  dangerDots.frustumCulled = false;
  dangerDots.visible = false; // the danger ring is not shown in 3D

  const shotDots = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.15, 0.15, 0.08, 16), mats.shotDot, MAX_SHOT_DOTS);
  shotDots.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SHOT_DOTS * 3), 3);
  shotDots.frustumCulled = false;
  scene.add(shotDots);

  const core = new THREE.Mesh(new THREE.SphereGeometry(BR * 0.9, 40, 28), mats.core);
  core.castShadow = true;
  core.layers.enable(1);
  scene.add(core);
  const coreRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.035, 8, 64), mats.coreRing);
  coreRing.rotation.x = -Math.PI / 2;
  scene.add(coreRing);

  const shooterRing = new THREE.Mesh(new THREE.TorusGeometry((R + 9) / S, 0.04, 8, 64), new THREE.MeshBasicMaterial());
  shooterRing.rotation.x = -Math.PI / 2;
  scene.add(shooterRing);
  const tick = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.3, 4, 8), new THREE.MeshStandardMaterial({ roughness: 0.4 }));
  scene.add(tick);
  const nextDisc = new THREE.Mesh(new THREE.CircleGeometry(BR * 0.95, 40), new THREE.MeshBasicMaterial());
  nextDisc.rotation.x = -Math.PI / 2;
  scene.add(nextDisc);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), mats.ground);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Board (rebuilt when the field height changes)
  const board = new THREE.Group();
  scene.add(board);
  let boardH = 0, bw = 28, bh = 40;

  function buildBoard(W, H) {
    for (const o of [...board.children]) { o.geometry.dispose(); board.remove(o); }
    bw = W / S; bh = H / S; boardH = H;
    const m = 0.9, rad = 1.6, depth = 0.7, bevel = 0.12;
    const w = bw + 2 * m, h = bh + 2 * m;
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2 + rad, -h / 2);
    shape.lineTo(w / 2 - rad, -h / 2);
    shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + rad);
    shape.lineTo(w / 2, h / 2 - rad);
    shape.quadraticCurveTo(w / 2, h / 2, w / 2 - rad, h / 2);
    shape.lineTo(-w / 2 + rad, h / 2);
    shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - rad);
    shape.lineTo(-w / 2, -h / 2 + rad);
    shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + rad, -h / 2);
    const slab = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 12 }),
      mats.board,
    );
    slab.rotation.x = -Math.PI / 2;
    slab.position.y = -(depth + bevel);
    for (const t of [boardMap, boardRough]) { t.repeat.set(1 / w, 1 / h); t.offset.set(0.5, 0.5); }
    slab.receiveShadow = true;
    slab.castShadow = true;
    board.add(slab);
    ground.position.y = -(depth + 2 * bevel);

    // Rails where the bubbles bounce: left, right and top
    const rr = 0.3;
    const side = new THREE.CapsuleGeometry(rr, bh, 6, 16);
    for (const sx of [-1, 1]) {
      const rail = new THREE.Mesh(side, mats.rail);
      rail.rotation.x = Math.PI / 2;
      rail.position.set(sx * (bw / 2 + rr), rr, 0);
      rail.castShadow = rail.receiveShadow = true;
      board.add(rail);
    }
    const top = new THREE.Mesh(new THREE.CapsuleGeometry(rr, bw + 2 * rr, 6, 16), mats.rail);
    top.rotation.z = Math.PI / 2;
    top.position.set(0, rr, -bh / 2 - rr);
    top.castShadow = top.receiveShadow = true;
    board.add(top);

    if (contact) resizeContact();
    fitDirty = true;
  }

  function applyTheme() {
    scene.background = new THREE.Color(theme.bg);
    mats.core.color.set(0x8a7a66);
    mats.coreRing.color.set(theme.glow);
    mats.core.emissive = new THREE.Color(0x2a1a08);
    mats.shotDot.color.set(0xffffff);
    tick.material.color.set(theme.ink);
    nextDisc.material.color.set(theme.faint);
    nextDisc.material.transparent = true;
    nextDisc.material.opacity = 0.7;
    shooterRing.material.color.set(theme.shooter);
    for (const m of [mats.bubble, mats.board, mats.rail, mats.core]) m.envMapIntensity = 0.8;
    renderer.toneMapping = LITE ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    renderer.toneMappingExposure = 1.15;
  }
  applyTheme();

  // ── post-processing: depth of field, soft vignette ──
  const target = LITE ? null : new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(4, 4) });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  const quadScene = new THREE.Scene().add(quad);
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  function drawQuad(mat, to) {
    quad.material = mat;
    renderer.setRenderTarget(to);
    renderer.render(quadScene, quadCamera);
  }
  const post = target ? new THREE.ShaderMaterial({
    uniforms: {
      tColor: { value: target.texture },
      tDepth: { value: target.depthTexture },
      texel: { value: new THREE.Vector2() },
      near: { value: camera.near },
      far: { value: camera.far },
      focus: { value: 40 },
      range: { value: 10 },
      strength: { value: 10 },
      maxBlur: { value: 6 },
      baseBlur: { value: 1.2 },
      exposure: { value: 1.55 },
      grain: { value: 0.014 },
      aberration: { value: 0.006 },
      time: { value: 0 },
    },
    vertexShader: QUAD_VERTEX,
    fragmentShader: `
      #include <packing>
      uniform sampler2D tColor, tDepth;
      uniform vec2 texel;
      uniform float near, far, focus, range, strength, maxBlur, baseBlur, exposure, grain, aberration, time;
      varying vec2 vUv;
      const int TAPS = 28;
      float coc(vec2 uv) {
        float d = -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, near, far);
        // a little softness everywhere, much more away from the focal plane
        return min(maxBlur, baseBlur + strength * max(0.0, abs(d - focus) - range) / d);
      }
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        float c = coc(vUv);
        vec3 sum = texture2D(tColor, vUv).rgb;
        float wsum = 1.0;
        if (c > 0.6 && c < 2.2) {
          // gentle overall softness: cheap 6-tap ring
          for (int i = 0; i < 6; i++) {
            float a = float(i) * 1.0472;
            sum += texture2D(tColor, vUv + vec2(cos(a), sin(a)) * c * 0.7 * texel).rgb;
          }
          wsum += 6.0;
        } else if (c >= 2.2) {
          for (int i = 1; i < TAPS; i++) {
            float r = sqrt(float(i) / float(TAPS)) * c;
            float a = float(i) * 2.39996;
            vec2 uv = vUv + vec2(cos(a), sin(a)) * r * texel;
            float w = clamp(coc(uv) / max(r, 0.6), 0.0, 1.0);
            sum += texture2D(tColor, uv).rgb * w;
            wsum += w;
          }
        }
        vec3 col = sum / wsum;
        vec2 q = vUv - 0.5;
        // cheap lens: colour fringes towards the edges
        vec2 ca = q * aberration * length(q) * 4.0;
        col.r = mix(col.r, texture2D(tColor, vUv + ca).r, 0.55);
        col.b = mix(col.b, texture2D(tColor, vUv - ca).b, 0.55);
        // tone mapping on luminance (keeps colours from washing out under the lamp)
        col *= exposure;
        float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col *= (1.0 + l / 6.25) / (1.0 + l);
        // grade: tired colours, nicotine tint, lifted murky blacks
        l = dot(col, vec3(0.2126, 0.7152, 0.0722));
        col = mix(vec3(l), col, 0.86);
        col = col * vec3(1.0, 0.99, 0.95) + vec3(0.006, 0.008, 0.012);
        // heavy vignette
        col *= 1.0 - 0.62 * smoothstep(0.3, 1.0, length(q) * 1.3);
        // film grain, a bit stronger in the shadows
        float n = hash(vUv * vec2(1931.0, 1277.0) + fract(time * 7.13) * vec2(17.0, 31.0)) - 0.5;
        col += n * grain;
        gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        #include <colorspace_fragment>
      }`,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  }) : null;

  // ── contact shadows: a depth camera below the board looks up and measures
  // how close bubbles are to the surface; blurred, it grounds them ──
  const CONTACT = { height: 1.4, res: 1024, opacity: 0.8, spread: 1.6 };
  const contact = LITE ? null : (() => {
    const rt = () => new THREE.WebGLRenderTarget(CONTACT.res / 2, CONTACT.res);
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, CONTACT.height);
    cam.rotation.x = Math.PI / 2;
    cam.layers.set(1);
    const depthMat = new THREE.MeshDepthMaterial();
    depthMat.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace(
        'gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );',
        'gl_FragColor = vec4( vec3( 0.0 ), pow( 1.0 - fragCoordZ, 2.2 ) );',
      );
    };
    const a = rt(), b = rt();
    const blur = new THREE.ShaderMaterial({
      uniforms: { tex: { value: null }, dir: { value: new THREE.Vector2() } },
      vertexShader: QUAD_VERTEX,
      fragmentShader: `
        uniform sampler2D tex;
        uniform vec2 dir;
        varying vec2 vUv;
        void main() {
          vec4 sum = texture2D(tex, vUv) * 0.227;
          sum += (texture2D(tex, vUv + dir * 1.38) + texture2D(tex, vUv - dir * 1.38)) * 0.316;
          sum += (texture2D(tex, vUv + dir * 3.23) + texture2D(tex, vUv - dir * 3.23)) * 0.0703;
          gl_FragColor = sum;
        }`,
      depthTest: false,
      depthWrite: false,
    });
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: a.texture, transparent: true, opacity: CONTACT.opacity, depthWrite: false, side: THREE.DoubleSide }),
    );
    plane.rotation.x = Math.PI / 2;
    plane.position.y = 0.006;
    plane.renderOrder = 1;
    scene.add(plane);
    return { cam, depthMat, a, b, blur, plane };
  })();

  function resizeContact() {
    const w = bw + 2, h = bh + 2;
    Object.assign(contact.cam, { left: -w / 2, right: w / 2, top: h / 2, bottom: -h / 2 });
    contact.cam.updateProjectionMatrix();
    contact.plane.scale.set(w, h, 1);
  }

  function renderContact() {
    if (!contact) return;
    const background = scene.background;
    scene.background = null;
    scene.overrideMaterial = contact.depthMat;
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(contact.a);
    renderer.clear();
    renderer.render(scene, contact.cam);
    scene.overrideMaterial = null;
    scene.background = background;
    const sx = CONTACT.spread / (CONTACT.res / 2), sy = CONTACT.spread / CONTACT.res;
    for (let pass = 0; pass < 2; pass++) {
      contact.blur.uniforms.tex.value = contact.a.texture;
      contact.blur.uniforms.dir.value.set(sx, 0);
      drawQuad(contact.blur, contact.b);
      contact.blur.uniforms.tex.value = contact.b.texture;
      contact.blur.uniforms.dir.value.set(0, sy);
      drawQuad(contact.blur, contact.a);
    }
    renderer.setClearColor(0x000000, 1);
    renderer.shadowMap.autoUpdate = true;
  }

  // ── DOM labels: floating score texts and the level banner ──
  const pool = [];
  for (let i = 0; i < LABEL_POOL; i++) {
    const el = document.createElement('div');
    el.className = 'float3d';
    labels.append(el);
    pool.push(el);
  }
  const banner = document.createElement('div');
  banner.className = 'banner3d';
  banner.innerHTML = '<span class="eyebrow">Level geschafft</span><strong></strong>';
  labels.append(banner);

  // ── camera: orbit around the board, auto-framed ──
  const view = { yaw: 0, pitch: 0.95 };
  let zoom = 1;
  let fitDirty = true;
  const look = new THREE.Vector3();
  const tmp = new THREE.Vector3();

  function placeCamera(dist) {
    camera.position.set(
      look.x + dist * Math.sin(view.yaw) * Math.cos(view.pitch),
      look.y + dist * Math.sin(view.pitch),
      look.z + dist * Math.cos(view.yaw) * Math.cos(view.pitch),
    );
    camera.lookAt(look);
    camera.updateMatrixWorld();
  }

  function projectedBox() {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const hw = bw / 2 + 0.7, hh = bh / 2 + 0.7;
    for (const [x, z] of [[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh]]) {
      for (const y of [0, 0.6]) {
        tmp.set(x, y, z).project(camera);
        x0 = Math.min(x0, tmp.x); x1 = Math.max(x1, tmp.x);
        y0 = Math.min(y0, tmp.y); y1 = Math.max(y1, tmp.y);
      }
    }
    return { x0, x1, y0, y1 };
  }

  let size = new THREE.Vector2();
  function fitCamera() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    size = renderer.getDrawingBufferSize(new THREE.Vector2());
    target?.setSize(size.x, size.y);
    camera.aspect = w / h;
    camera.clearViewOffset();
    camera.updateProjectionMatrix();

    // Available area in NDC: below the HUD, with a small margin
    const top = 1 - 2 * (opts.topInset() + 6) / h;
    const bottom = -1 + 2 * 12 / h;
    const side = 1 - 2 * 10 / w;
    const availH = top - bottom, availW = 2 * side;

    look.set(0, 0, 0);
    let lo = 5, hi = 600;
    for (let i = 0; i < 32; i++) {
      const mid = (lo + hi) / 2;
      placeCamera(mid);
      const b = projectedBox();
      if (b.x1 - b.x0 <= availW && b.y1 - b.y0 <= availH) hi = mid; else lo = mid;
    }
    placeCamera(hi * zoom);
    // Centre the board in the free area with a view offset (keeps perspective)
    const b = projectedBox();
    const dx = 0 - (b.x0 + b.x1) / 2;
    const dy = (top + bottom) / 2 - (b.y0 + b.y1) / 2;
    camera.setViewOffset(w, h, -dx * w / 2, dy * h / 2, w, h);
    camera.updateProjectionMatrix();

    if (post) {
      const u = post.uniforms;
      u.texel.value.set(1 / size.x, 1 / size.y);
      u.focus.value = camera.position.distanceTo(tmp.set(0, 1, 0));
      u.range.value = Math.max(bw, bh) * 0.2;
      u.strength.value = size.y * 0.022;
      u.maxBlur.value = size.y * 0.009;
      u.baseBlur.value = size.y * 0.0012;
    }
    fitDirty = false;
  }
  const resizeObserver = new ResizeObserver(() => { fitDirty = true; });
  resizeObserver.observe(stage);

  // ── gestures: two fingers orbit + pinch, right-drag orbits, wheel zooms ──
  const pointers = new Map();
  let multi = null, rdrag = null;
  function orbit(dx, dy) {
    view.yaw = Math.max(-0.9, Math.min(0.9, view.yaw - dx * 0.005));
    view.pitch = Math.max(0.55, Math.min(1.5, view.pitch + dy * 0.005));
    fitDirty = true;
  }
  const setZoom = z => { zoom = Math.max(0.5, Math.min(1.8, z)); fitDirty = true; };
  const twoFinger = () => {
    const [a, b] = [...pointers.values()];
    return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, dist: Math.hypot(a.x - b.x, a.y - b.y) };
  };
  const onDown = e => {
    if (e.pointerType === 'mouse') {
      if (e.button === 2) rdrag = { x: e.clientX, y: e.clientY };
      return;
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) multi = twoFinger();
  };
  const onMove = e => {
    if (rdrag && e.pointerType === 'mouse') {
      orbit(e.clientX - rdrag.x, e.clientY - rdrag.y);
      rdrag = { x: e.clientX, y: e.clientY };
      return;
    }
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (multi && pointers.size >= 2) {
      const t = twoFinger();
      orbit(t.cx - multi.cx, t.cy - multi.cy);
      if (multi.dist > 10 && t.dist > 10) setZoom(zoom * (multi.dist / t.dist));
      multi = t;
    }
  };
  const onEnd = e => {
    if (e.pointerType === 'mouse') { rdrag = null; return; }
    pointers.delete(e.pointerId);
    if (pointers.size < 2) multi = null;
  };
  const onWheel = e => { e.preventDefault(); setZoom(zoom * Math.exp(e.deltaY * 0.001)); };
  const onDbl = () => { view.yaw = 0; view.pitch = 0.95; zoom = 1; fitDirty = true; };
  stage.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onEnd);
  window.addEventListener('pointercancel', onEnd);
  stage.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('dblclick', onDbl);

  // ── per-frame scene update from the game state ──
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();
  const white = new THREE.Color(0xffffff);
  const tmpQ = new THREE.Quaternion();
  const flatRot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  const up = new THREE.Vector3(0, 1, 0);
  let G = null;

  const wx = (g, x) => (x - g.W / 2) / S;
  const wz = (g, y) => (y - g.H / 2) / S;

  function sync(g) {
    if (g.H !== boardH) buildBoard(g.W, g.H);
    let n = 0;
    spinQ.setFromAxisAngle(yAxis, -g.cluster.theta);
    const put = (c, x, y, s = 1, h = BR, seed = n, spin = false) => {
      if (n >= MAX_BUBBLES || s <= 0.001) return;
      pos.set(wx(g, x), h, wz(g, y));
      scl.setScalar(s);
      const t = turns[((seed % turns.length) + turns.length) % turns.length];
      m4.compose(pos, spin ? tmpQ.multiplyQuaternions(spinQ, t) : t, scl);
      bubbles.setMatrixAt(n, m4);
      bubbles.setColorAt(n, palette[c] || white);
      n++;
    };

    const cl = g.cluster;
    for (const c of cl.cells.values()) {
      if (c.core) {
        core.position.set(wx(g, c.wx), BR * 0.9, wz(g, c.wy));
        const pulse = 0.5 + 0.5 * Math.sin(g.time * 2.2);
        coreRing.position.set(core.position.x, 0.05, core.position.z);
        coreRing.scale.setScalar(BR * (1.15 + 0.1 * pulse));
        mats.coreRing.opacity = 0.18 + 0.3 * pulse;
        continue;
      }
      let s = 1;
      if (c.born >= 0) {
        const t = (g.time - c.born) / 0.28;
        if (t < 1) { const f = c.from ?? 0; s = Math.max(0, f + (1 - f) * easeOutBack(Math.max(0, t))); }
      }
      put(c.c, c.wx, c.wy, s, BR, c.q * 7 + c.r * 13, true);
    }
    if (g.proj) put(g.proj.c, g.proj.x, g.proj.y);

    // effects
    let ns = 0;
    const labelsUsed = [];
    for (const e of g.effects) {
      if (e.k === 'pop') {
        const t = e.t / 0.22;
        if (t < 1) put(e.c, e.x, e.y, (1 + 0.35 * t) * (1 - t * t));
      } else if (e.k === 'fall') {
        let h = BR;
        if (e.t > 0) h += 3 * Math.max(0, 4 * e.t - 6 * e.t * e.t);
        if (e.y > g.H) h -= (e.y - g.H) / S * 1.2;
        put(e.c, e.x, e.y, 1, h);
      } else if (e.k === 'spark' && ns < MAX_SPARKS) {
        const t = e.t / e.life;
        pos.set(wx(g, e.x), BR + t * 0.6, wz(g, e.y));
        scl.setScalar((e.r / S) * (1 - t * 0.6));
        m4.compose(pos, q, scl);
        sparks.setMatrixAt(ns, m4);
        sparks.setColorAt(ns, palette[e.c]);
        ns++;
      } else if (e.k === 'text') {
        labelsUsed.push(e);
      }
    }

    // shooter
    const playing = g.state !== 'menu';
    shooterRing.visible = tick.visible = nextDisc.visible = playing;
    if (playing) {
      const sx = wx(g, g.shooter.x), sz = wz(g, g.shooter.y);
      shooterRing.position.set(sx, 0.04, sz);
      shooterLight.position.set(sx, 4.5, sz + 1);
      const sw = Math.min(1, (g.time - g.swapAt) / 0.2);
      put(g.current, g.shooter.x, g.shooter.y, 0.85 + 0.15 * easeOutBack(Math.max(0, sw)));
      const tr = (R + 18) / S;
      tick.position.set(sx + Math.cos(g.aim) * tr, 0.12, sz + Math.sin(g.aim) * tr);
      tick.quaternion.setFromUnitVectors(up, tmp.set(Math.cos(g.aim), 0, Math.sin(g.aim)));
      nextDisc.position.set(wx(g, g.nextPos.x), 0.01, wz(g, g.nextPos.y));
      put(g.next, g.nextPos.x, g.nextPos.y, 0.66, BR * 0.66);
    }
    bubbles.count = n;
    bubbles.instanceMatrix.needsUpdate = true;
    bubbles.instanceColor.needsUpdate = true;
    sparks.count = ns;
    sparks.instanceMatrix.needsUpdate = true;
    if (ns) sparks.instanceColor.needsUpdate = true;

    // shots until growth
    let nd = 0;
    if (playing) {
      const total = Math.min(g.growEvery, MAX_SHOT_DOTS);
      for (let i = 0; i < total; i++) {
        pos.set(wx(g, g.shooter.x + 62 + i * 11), 0.04, wz(g, g.nextPos.y));
        scl.setScalar(1);
        m4.compose(pos, q, scl);
        shotDots.setMatrixAt(nd, m4);
        const filled = i < g.shotsLeft;
        col.set(filled ? (g.shotsLeft <= 2 ? theme.danger : theme.ink) : theme.soft);
        shotDots.setColorAt(nd, col);
        nd++;
      }
    }
    shotDots.count = nd;
    shotDots.instanceMatrix.needsUpdate = true;
    if (nd) shotDots.instanceColor.needsUpdate = true;

    // aim guide
    let na = 0;
    if (g.state === 'playing' && !g.proj) {
      const pts = g.aimPts;
      mats.dot.color.copy(palette[g.current] || white);
      mats.dot.opacity = 0.85;
      for (let i = 0; i < pts.length && na < MAX_AIM; i++) {
        const p = pts[i];
        const s = (p.end ? 1.3 : 1) * (1 - 0.5 * i / (pts.length + 4));
        pos.set(wx(g, p.x), BR, wz(g, p.y));
        scl.setScalar(s);
        m4.compose(pos, q, scl);
        aimDots.setMatrixAt(na++, m4);
      }
    }
    aimDots.count = na;
    aimDots.instanceMatrix.needsUpdate = true;

    // danger ring (dotted, like the 2D view)
    const warn = cl.maxR > g.DANGER - R * 1.5 && g.state !== 'menu';
    mats.flat.color.set(warn ? theme.danger : theme.soft);
    mats.flat.opacity = warn ? 0.45 + 0.4 * (0.5 + 0.5 * Math.sin(g.time * 7)) : 1;
    const dr = g.DANGER / S;
    const ccx = wx(g, g.center.x), ccz = wz(g, g.center.y);
    for (let i = 0; i < DANGER_DOTS; i++) {
      const a = i / DANGER_DOTS * Math.PI * 2;
      pos.set(ccx + Math.cos(a) * dr, 0.012, ccz + Math.sin(a) * dr);
      scl.setScalar(1);
      m4.compose(pos, flatRot, scl);
      dangerDots.setMatrixAt(i, m4);
    }
    dangerDots.instanceMatrix.needsUpdate = true;

    return labelsUsed;
  }

  function layoutLabels(g, texts) {
    const w = stage.clientWidth, h = stage.clientHeight;
    for (let i = 0; i < pool.length; i++) {
      const el = pool[i], e = texts[i];
      if (!e) { el.style.opacity = '0'; continue; }
      const t = e.t / 1.0;
      tmp.set(wx(g, e.x), BR * 2.4, wz(g, e.y)).project(camera);
      const x = (tmp.x + 1) / 2 * w, y = (1 - tmp.y) / 2 * h - 40 * t;
      el.textContent = e.text;
      el.style.opacity = String(Math.max(0, 1 - t * t));
      el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      el.style.fontSize = (e.size || 20) * 0.9 + 'px';
    }
    if (g.state === 'clear') {
      const t = 1 - g.timer / g.clearDuration;
      banner.style.opacity = String(Math.min(1, t * 4, (1 - t) * 4));
      banner.querySelector('strong').textContent = '+' + g.clearBonus;
      tmp.set(wx(g, g.center.x), BR * 3, wz(g, g.center.y)).project(camera);
      banner.style.transform = `translate(${(tmp.x + 1) / 2 * w}px, ${(1 - tmp.y) / 2 * h}px) translate(-50%, -50%)`;
    } else {
      banner.style.opacity = '0';
    }
  }

  let flickerUntil = 0;
  const raycaster = new THREE.Raycaster();
  const hitPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BR);
  const ndc = new THREE.Vector2();

  return {
    lite: LITE,
    render(g) {
      G = g;
      const texts = sync(g);
      // tired bulb: slow breathing plus the odd short dip
      const t = g.time;
      if (t > flickerUntil && Math.random() < 0.004) flickerUntil = t + rand(0.04, 0.14);
      lamp.intensity = LAMP_BASE * (0.95 + 0.035 * Math.sin(t * 11.3) * Math.sin(t * 3.7)) * (t < flickerUntil ? 0.6 : 1);
      const dp = dustGeo.attributes.position.array;
      for (let i = 0; i < DUST; i++) {
        const k = dustSeed[i];
        dp[i * 3] += Math.sin(t * 0.3 + k) * 0.003;
        dp[i * 3 + 1] += 0.0025 + Math.sin(t * 0.5 + k * 2) * 0.002;
        dp[i * 3 + 2] += Math.cos(t * 0.27 + k) * 0.003;
        if (dp[i * 3 + 1] > 16) dp[i * 3 + 1] = 0.5;
      }
      dustGeo.attributes.position.needsUpdate = true;
      if (post) post.uniforms.time.value = t;
      if (fitDirty) fitCamera();
      if (!target) {
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
      } else {
        renderContact();
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
        drawQuad(post, null);
      }
      layoutLabels(g, texts);
    },
    /** Screen point → virtual field coordinates (on the plane through the bubble centres). */
    toVirtual(clientX, clientY) {
      const r = canvas.getBoundingClientRect();
      ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const p = raycaster.ray.intersectPlane(hitPlane, tmp);
      if (!p || !G) return { x: -1e6, y: -1e6 };
      return { x: p.x * S + G.W / 2, y: p.z * S + G.H / 2 };
    },
    relayout() { fitDirty = true; },
    dispose() {
      resizeObserver.disconnect();
      stage.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      stage.removeEventListener('wheel', onWheel);
      scene.traverse(o => {
        if (o.isMesh) {
          o.geometry.dispose();
          (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose());
        }
      });
      Object.values(mats).forEach(m => m.dispose());
      scene.environment?.dispose();
      for (const t of textures) t.dispose();
      dustGeo.dispose();
      dust.material.dispose();
      target?.dispose();
      post?.dispose();
      if (contact) { contact.a.dispose(); contact.b.dispose(); contact.blur.dispose(); contact.depthMat.dispose(); }
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      labels.remove();
    },
  };
}
