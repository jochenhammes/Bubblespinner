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

const THEMES = {
  light: { bg: '#F4F3F0', board: '#F3F1EC', rail: '#E2DFD8', ink: '#1E1F24', soft: '#CFCDC7', faint: '#ECEAE5', danger: '#E5484D', shadow: 0.16, env: 0.45 },
  dark: { bg: '#111114', board: '#1B1B20', rail: '#2A2A31', ink: '#ECECF1', soft: '#45454E', faint: '#26262C', danger: '#FF6369', shadow: 0.45, env: 0.22 },
};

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
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, LITE ? 1.5 : 2));
  renderer.shadowMap.enabled = !LITE;
  renderer.shadowMap.type = THREE.VSMShadowMap;

  const material = (base, extras = {}) =>
    LITE ? new THREE.MeshStandardMaterial(base) : new THREE.MeshPhysicalMaterial({ ...base, ...extras });

  const darkQuery = matchMedia('(prefers-color-scheme: dark)');
  let theme = darkQuery.matches ? THEMES.dark : THEMES.light;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 400);

  // ── studio environment for reflections: soft box overhead, two strip lights ──
  {
    const env = new THREE.Scene();
    const glow = (geo, v) => new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(v, v, v), side: THREE.DoubleSide }));
    env.add(glow(new THREE.BoxGeometry(80, 80, 80), 0.35));
    const top = glow(new THREE.PlaneGeometry(30, 30), 3.2);
    top.position.set(-6, 30, 6);
    top.lookAt(0, 0, 0);
    env.add(top);
    for (const sx of [-1, 1]) {
      const strip = glow(new THREE.PlaneGeometry(4, 30), 1.6);
      strip.position.set(sx * 30, 10, 0);
      strip.lookAt(0, 0, 0);
      env.add(strip);
    }
    const front = glow(new THREE.PlaneGeometry(30, 8), 1.0);
    front.position.set(0, 8, 34);
    front.lookAt(0, 0, 0);
    env.add(front);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(env, 0.02, 0.1, 200).texture;
    pmrem.dispose();
    env.traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  }

  // ── lights ──
  const sun = new THREE.DirectionalLight(0xfffaf2, 1.25);
  sun.position.set(-16, 34, 12);
  sun.castShadow = !LITE;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.blurSamples = 10;
  sun.shadow.bias = -0.0005;
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 80;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xffffff, 0xd9d6cf, 0.45);
  scene.add(hemi);

  // ── materials ──
  const mats = {
    board: new THREE.MeshStandardMaterial({ roughness: 0.92 }),
    rail: material({ roughness: 0.35 }, { clearcoat: 0.8, clearcoatRoughness: 0.25 }),
    bubble: material({ color: 0xffffff, roughness: 0.3, metalness: 0 }, { clearcoat: 1, clearcoatRoughness: 0.06 }),
    spark: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }),
    core: material({ roughness: 0.22, metalness: 0.1 }, { clearcoat: 1, clearcoatRoughness: 0.05 }),
    coreRing: new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
    dot: new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
    shotDot: new THREE.MeshStandardMaterial({ roughness: 0.6 }),
    flat: new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
    ground: new THREE.ShadowMaterial({ opacity: 0.15 }),
  };
  const palette = PALETTE.map(c => new THREE.Color(c));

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
  scene.add(dangerDots);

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

    const ext = Math.max(w, h) / 2 + 4;
    Object.assign(sun.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext });
    sun.shadow.camera.updateProjectionMatrix();
    if (contact) resizeContact();
    fitDirty = true;
  }

  function applyTheme() {
    theme = darkQuery.matches ? THEMES.dark : THEMES.light;
    scene.background = new THREE.Color(theme.bg);
    mats.board.color.set(theme.board);
    mats.rail.color.set(theme.rail);
    mats.core.color.set(theme.ink);
    mats.coreRing.color.set(theme.ink);
    mats.shotDot.color.set(0xffffff);
    tick.material.color.set(theme.ink);
    nextDisc.material.color.set(theme.faint);
    shooterRing.material.color.set(theme.soft);
    mats.ground.opacity = theme.shadow;
    hemi.groundColor.set(theme.board);
    for (const m of [mats.bubble, mats.board, mats.rail, mats.core]) m.envMapIntensity = theme.env + 0.35;
  }
  darkQuery.addEventListener?.('change', applyTheme);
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
      range: { value: 14 },
      strength: { value: 10 },
      maxBlur: { value: 6 },
      vignette: { value: 0.22 },
    },
    vertexShader: QUAD_VERTEX,
    fragmentShader: `
      #include <packing>
      uniform sampler2D tColor, tDepth;
      uniform vec2 texel;
      uniform float near, far, focus, range, strength, maxBlur, vignette;
      varying vec2 vUv;
      const int TAPS = 24;
      float coc(vec2 uv) {
        float d = -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, near, far);
        return min(maxBlur, strength * max(0.0, abs(d - focus) - range) / d);
      }
      void main() {
        float c = coc(vUv);
        vec3 sum = texture2D(tColor, vUv).rgb;
        float wsum = 1.0;
        if (c > 0.6) {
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
        col *= 1.0 - vignette * smoothstep(0.4, 1.0, length(q) * 1.3);
        // compress only the brightest highlights, keep the clean background untouched
        float l = max(col.r, max(col.g, col.b));
        if (l > 0.92) col *= (0.92 + (l - 0.92) / (1.0 + (l - 0.92) * 4.0)) / l;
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
      u.range.value = Math.max(bw, bh) * 0.32;
      u.strength.value = size.y * 0.012;
      u.maxBlur.value = size.y * 0.004;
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
  const flatRot = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  const up = new THREE.Vector3(0, 1, 0);
  let G = null;

  const wx = (g, x) => (x - g.W / 2) / S;
  const wz = (g, y) => (y - g.H / 2) / S;

  function sync(g) {
    if (g.H !== boardH) buildBoard(g.W, g.H);
    let n = 0;
    const put = (c, x, y, s = 1, h = BR) => {
      if (n >= MAX_BUBBLES || s <= 0.001) return;
      pos.set(wx(g, x), h, wz(g, y));
      scl.setScalar(s);
      m4.compose(pos, q, scl);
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
      put(c.c, c.wx, c.wy, s);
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

  const raycaster = new THREE.Raycaster();
  const hitPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BR);
  const ndc = new THREE.Vector2();

  return {
    lite: LITE,
    render(g) {
      G = g;
      const texts = sync(g);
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
      darkQuery.removeEventListener?.('change', applyTheme);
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
