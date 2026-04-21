import * as THREE from "three";

// ---------- constants ----------
const PARTICLE_COUNT = 14000;
const SHAPES = ["sphere", "torus", "helix", "galaxy", "grid"];
const DEBOUNCE_MS = 2000;

// palettes: past (amber / ember) vs future (cyan / white)
const PAST = [
  new THREE.Color(0xff7a2a),
  new THREE.Color(0xffb347),
  new THREE.Color(0xb23a1a),
];
const FUTURE = [
  new THREE.Color(0x8ad8ff),
  new THREE.Color(0xffffff),
  new THREE.Color(0x3d5cff),
];

// ---------- three setup ----------
const canvas = document.getElementById("stage");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setClearColor(0x000000, 1);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x000000, 0.0018);

const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 4000);
camera.position.set(0, 0, 520);

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", resize);
resize();

// ---------- particle buffers ----------
const current = new Float32Array(PARTICLE_COUNT * 3);
const target = new Float32Array(PARTICLE_COUNT * 3);
const velocity = new Float32Array(PARTICLE_COUNT * 3);
const colors = new Float32Array(PARTICLE_COUNT * 3);
const sizes = new Float32Array(PARTICLE_COUNT);
const seeds = new Float32Array(PARTICLE_COUNT);
const colorSeed = new Float32Array(PARTICLE_COUNT); // 0..1, biases past/future

for (let i = 0; i < PARTICLE_COUNT; i++) {
  seeds[i] = Math.random();
  colorSeed[i] = Math.random();
  sizes[i] = 1.0 + Math.random() * 2.5;
}

// ---------- shape generators ----------
function writeSphere(buf) {
  const r = 230;
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const u = Math.random();
    const v = Math.random();
    const theta = 2 * Math.PI * u;
    const phi = Math.acos(2 * v - 1);
    const jitter = 0.88 + Math.random() * 0.24;
    const rr = r * jitter;
    const ix = i * 3;
    buf[ix + 0] = rr * Math.sin(phi) * Math.cos(theta);
    buf[ix + 1] = rr * Math.sin(phi) * Math.sin(theta);
    buf[ix + 2] = rr * Math.cos(phi);
  }
}

function writeTorus(buf) {
  const R = 220, r = 70;
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const u = Math.random() * Math.PI * 2;
    const v = Math.random() * Math.PI * 2;
    const jitter = (Math.random() - 0.5) * 18;
    const ix = i * 3;
    buf[ix + 0] = (R + r * Math.cos(v)) * Math.cos(u);
    buf[ix + 1] = (R + r * Math.cos(v)) * Math.sin(u);
    buf[ix + 2] = r * Math.sin(v) + jitter;
  }
}

function writeHelix(buf) {
  const turns = 5;
  const height = 520;
  const radius = 140;
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const t = i / PARTICLE_COUNT;
    const a = t * turns * Math.PI * 2 + Math.random() * 0.05;
    const y = (t - 0.5) * height + (Math.random() - 0.5) * 6;
    const rr = radius + (Math.random() - 0.5) * 22;
    const ix = i * 3;
    buf[ix + 0] = rr * Math.cos(a);
    buf[ix + 1] = y;
    buf[ix + 2] = rr * Math.sin(a);
  }
}

function writeGalaxy(buf) {
  const arms = 4;
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const t = Math.random();
    const arm = i % arms;
    const angle = t * 6.0 + (arm / arms) * Math.PI * 2;
    const radius = 40 + t * 300;
    const spread = (1 - t) * 60 + 10;
    const ix = i * 3;
    buf[ix + 0] = Math.cos(angle) * radius + (Math.random() - 0.5) * spread;
    buf[ix + 1] = (Math.random() - 0.5) * (12 + (1 - t) * 40);
    buf[ix + 2] = Math.sin(angle) * radius + (Math.random() - 0.5) * spread;
  }
}

function writeGrid(buf) {
  const side = Math.ceil(Math.cbrt(PARTICLE_COUNT));
  const step = 36;
  const offset = (side - 1) * step * 0.5;
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const x = i % side;
    const y = Math.floor(i / side) % side;
    const z = Math.floor(i / (side * side));
    const ix = i * 3;
    buf[ix + 0] = x * step - offset + (Math.random() - 0.5) * 3;
    buf[ix + 1] = y * step - offset + (Math.random() - 0.5) * 3;
    buf[ix + 2] = z * step - offset + (Math.random() - 0.5) * 3;
  }
}

const writers = {
  sphere: writeSphere,
  torus: writeTorus,
  helix: writeHelix,
  galaxy: writeGalaxy,
  grid: writeGrid,
};

// text rasterization
const textCanvas = document.createElement("canvas");
textCanvas.width = 1024;
textCanvas.height = 256;
const tctx = textCanvas.getContext("2d", { willReadFrequently: true });

function writeText(buf, text) {
  const W = textCanvas.width;
  const H = textCanvas.height;
  tctx.clearRect(0, 0, W, H);
  tctx.fillStyle = "#fff";
  tctx.textAlign = "center";
  tctx.textBaseline = "middle";
  const maxFont = 220;
  let font = maxFont;
  tctx.font = `900 ${font}px "Inter", "Helvetica Neue", sans-serif`;
  while (tctx.measureText(text).width > W * 0.92 && font > 20) {
    font -= 8;
    tctx.font = `900 ${font}px "Inter", "Helvetica Neue", sans-serif`;
  }
  tctx.fillText(text, W / 2, H / 2);
  const data = tctx.getImageData(0, 0, W, H).data;
  const pts = [];
  const step = 2;
  for (let y = 0; y < H; y += step) {
    for (let x = 0; x < W; x += step) {
      const idx = (y * W + x) * 4 + 3;
      if (data[idx] > 128) pts.push([x, y]);
    }
  }
  if (!pts.length) {
    writeSphere(buf);
    return;
  }
  // shuffle
  for (let i = pts.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [pts[i], pts[j]] = [pts[j], pts[i]];
  }

  const scale = 1.1; // world units per pixel factor
  const worldW = W * scale * 0.42;
  const worldH = H * scale * 0.42;

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const ix = i * 3;
    if (i < pts.length) {
      const [px, py] = pts[i];
      buf[ix + 0] = (px / W - 0.5) * worldW;
      buf[ix + 1] = -(py / H - 0.5) * worldH;
      buf[ix + 2] = (Math.random() - 0.5) * 30;
    } else {
      // leftover particles drift in a halo
      const a = Math.random() * Math.PI * 2;
      const r = 320 + Math.random() * 180;
      buf[ix + 0] = Math.cos(a) * r;
      buf[ix + 1] = Math.sin(a) * r * 0.45 + (Math.random() - 0.5) * 30;
      buf[ix + 2] = (Math.random() - 0.5) * 140;
    }
  }
}

// ---------- initial shape + colors ----------
let currentShapeIdx = 0;
writers[SHAPES[currentShapeIdx]](current);
writers[SHAPES[currentShapeIdx]](target);
// small random offsets so current != target and things breathe
for (let i = 0; i < current.length; i++) {
  current[i] += (Math.random() - 0.5) * 10;
}

// initial color blend
function refreshColors(mixBase) {
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const t = THREE.MathUtils.clamp(mixBase + (colorSeed[i] - 0.5) * 0.9, 0, 1);
    const pa = PAST[i % 3];
    const fu = FUTURE[i % 3];
    const r = pa.r * (1 - t) + fu.r * t;
    const g = pa.g * (1 - t) + fu.g * t;
    const b = pa.b * (1 - t) + fu.b * t;
    const ix = i * 3;
    colors[ix + 0] = r;
    colors[ix + 1] = g;
    colors[ix + 2] = b;
  }
}
refreshColors(0.5);

// ---------- geometry + material ----------
const geometry = new THREE.BufferGeometry();
geometry.setAttribute("position", new THREE.BufferAttribute(current, 3).setUsage(THREE.DynamicDrawUsage));
geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage));
geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));

const material = new THREE.ShaderMaterial({
  uniforms: {
    uTime: { value: 0 },
    uPixelRatio: { value: renderer.getPixelRatio() },
    uSizeScale: { value: 1.0 },
    uBrightness: { value: 1.0 },
    uInvert: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    attribute float aSize;
    attribute float aSeed;
    uniform float uTime;
    uniform float uPixelRatio;
    uniform float uSizeScale;
    varying vec3 vColor;
    varying float vDepth;
    void main() {
      vColor = color;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      float distFactor = 420.0 / max(-mv.z, 1.0);
      float twinkle = 0.75 + 0.25 * sin(uTime * 1.4 + aSeed * 12.5664);
      gl_PointSize = aSize * uSizeScale * distFactor * uPixelRatio * twinkle;
      vDepth = -mv.z;
      gl_Position = projectionMatrix * mv;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uBrightness;
    uniform float uInvert;
    varying vec3 vColor;
    varying float vDepth;
    void main() {
      vec2 c = gl_PointCoord - 0.5;
      float d = length(c);
      if (d > 0.5) discard;
      float alpha = smoothstep(0.5, 0.05, d);
      float glow = pow(1.0 - d * 2.0, 2.2);
      vec3 col = vColor * (0.6 + glow * 0.9) * uBrightness;
      float depthFade = clamp(1.0 - (vDepth - 200.0) / 900.0, 0.15, 1.0);
      float a = alpha * depthFade;
      if (uInvert > 0.5) {
        // multiply-blend onto white background — darker col = darker particle
        vec3 darkened = clamp(1.0 - col, 0.0, 1.0);
        gl_FragColor = vec4(mix(vec3(1.0), darkened, a), 1.0);
      } else {
        gl_FragColor = vec4(col, a);
      }
    }
  `,
  vertexColors: true,
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});

const points = new THREE.Points(geometry, material);
scene.add(points);

// ---------- input state ----------
const mouse = new THREE.Vector2(0, 0);
const mouseWorld = new THREE.Vector3(0, 0, 0);
let mouseActive = false;
const raycaster = new THREE.Raycaster();
const pickPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);

function updateMouseWorld(clientX, clientY) {
  mouse.x = (clientX / window.innerWidth) * 2 - 1;
  mouse.y = -(clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(mouse, camera);
  raycaster.ray.intersectPlane(pickPlane, mouseWorld);
}

window.addEventListener("mousemove", (e) => {
  mouseActive = true;
  updateMouseWorld(e.clientX, e.clientY);
});
window.addEventListener("mouseleave", () => { mouseActive = false; });
window.addEventListener("mouseenter", () => { mouseActive = true; });

// click bursts
const bursts = []; // {x,y,z, t, strength} — stored in object-local space

const invMat = new THREE.Matrix4();
const tmpVec = new THREE.Vector3();

window.addEventListener("pointerdown", (e) => {
  updateMouseWorld(e.clientX, e.clientY);
  points.updateMatrixWorld();
  invMat.copy(points.matrixWorld).invert();
  tmpVec.copy(mouseWorld).applyMatrix4(invMat);
  bursts.push({
    x: tmpVec.x,
    y: tmpVec.y,
    z: tmpVec.z,
    t: 0,
    strength: 1.0,
  });
  if (bursts.length > 6) bursts.shift();
  // ~1 in 4 clicks triggers a shape shift (unless in text mode)
  if (!inTextMode && Math.random() < 0.28) {
    shiftShape();
  }
  // palette nudge
  paletteTarget = Math.max(0, Math.min(1, paletteTarget + (Math.random() - 0.5) * 0.5));
});

// keyboard
let keyBuffer = "";
let debounceTimer = null;
let textResetTimer = null;
let inTextMode = false;
let inverted = false;
const bufferEl = document.getElementById("buffer");

const TEXT_HOLD_MS = 8000;

function returnToAmbient() {
  inTextMode = false;
  writers[SHAPES[currentShapeIdx]](target);
}

function renderBufferHint() {
  if (!keyBuffer) {
    bufferEl.textContent = "";
    bufferEl.classList.remove("visible");
  } else {
    bufferEl.textContent = keyBuffer;
    bufferEl.classList.add("visible");
  }
}

function commitText() {
  if (!keyBuffer) return;
  writeText(target, keyBuffer);
  inTextMode = true;
  keyBuffer = "";
  renderBufferHint();
  if (textResetTimer) clearTimeout(textResetTimer);
  textResetTimer = setTimeout(returnToAmbient, TEXT_HOLD_MS);
}

const SIZE_MIN = 0.35;
const SIZE_MAX = 3.2;
const BRIGHT_MIN = 0.25;
const BRIGHT_MAX = 2.4;

window.addEventListener("keydown", (e) => {
  // ignore modifier chords
  if (e.metaKey || e.ctrlKey || e.altKey) return;

  // arrow keys: size (up/down) and brightness (left/right)
  if (e.key === "ArrowUp" || e.key === "ArrowDown" ||
      e.key === "ArrowLeft" || e.key === "ArrowRight") {
    e.preventDefault();
    const u = material.uniforms;
    if (e.key === "ArrowUp")    u.uSizeScale.value  = Math.min(SIZE_MAX,   u.uSizeScale.value  * 1.18);
    if (e.key === "ArrowDown")  u.uSizeScale.value  = Math.max(SIZE_MIN,   u.uSizeScale.value  / 1.18);
    if (e.key === "ArrowRight") u.uBrightness.value = Math.min(BRIGHT_MAX, u.uBrightness.value * 1.18);
    if (e.key === "ArrowLeft")  u.uBrightness.value = Math.max(BRIGHT_MIN, u.uBrightness.value / 1.18);
    return;
  }

  // spacebar: invert colors
  if (e.key === " " || e.code === "Space") {
    e.preventDefault();
    inverted = !inverted;
    material.uniforms.uInvert.value = inverted ? 1.0 : 0.0;
    material.blending = inverted ? THREE.MultiplyBlending : THREE.AdditiveBlending;
    material.transparent = !inverted;
    material.needsUpdate = true;
    renderer.setClearColor(inverted ? 0xffffff : 0x000000, 1);
    scene.fog.color.setHex(inverted ? 0xffffff : 0x000000);
    document.body.style.background = inverted ? "#fff" : "#000";
    document.body.style.color = inverted ? "#222" : "#cfd8e3";
    return;
  }

  if (e.key === "Escape") {
    keyBuffer = "";
    renderBufferHint();
    if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
    if (textResetTimer) { clearTimeout(textResetTimer); textResetTimer = null; }
    returnToAmbient();
    return;
  }

  if (e.key === "Backspace") {
    keyBuffer = keyBuffer.slice(0, -1);
    renderBufferHint();
    if (debounceTimer) clearTimeout(debounceTimer);
    if (keyBuffer) {
      debounceTimer = setTimeout(commitText, DEBOUNCE_MS);
    }
    return;
  }

  // printable single-character keys
  if (e.key.length === 1) {
    keyBuffer += e.key;
    renderBufferHint();
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(commitText, DEBOUNCE_MS);
  }
});

// ---------- shape shifting ----------
function shiftShape() {
  currentShapeIdx = (currentShapeIdx + 1) % SHAPES.length;
  writers[SHAPES[currentShapeIdx]](target);
  inTextMode = false;
}

// auto cycle ambient shape every 18s (unless user is typing / in text mode)
setInterval(() => {
  if (!inTextMode) shiftShape();
}, 18000);

// ---------- palette drift ----------
let paletteMix = 0.5;
let paletteTarget = 0.5;
let paletteDir = 1;
setInterval(() => {
  paletteDir *= -1;
  paletteTarget = 0.5 + paletteDir * (0.25 + Math.random() * 0.25);
}, 7000);

// ---------- animation ----------
const clock = new THREE.Clock();
const posAttr = geometry.getAttribute("position");
const colAttr = geometry.getAttribute("color");

const HOVER_RADIUS = 90;
const HOVER_RADIUS_SQ = HOVER_RADIUS * HOVER_RADIUS;
const HOVER_STRENGTH = 420;
const BURST_RADIUS = 260;
const BURST_DURATION = 1.1;

let frame = 0;

function animate() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const time = clock.elapsedTime;
  material.uniforms.uTime.value = time;
  frame++;

  // palette easing + occasional color refresh (every few frames)
  paletteMix += (paletteTarget - paletteMix) * Math.min(1, dt * 0.6);
  if (frame % 6 === 0) refreshColors(paletteMix);

  // scene gentle rotation
  points.rotation.y += dt * 0.06;
  points.rotation.x = Math.sin(time * 0.15) * 0.12;

  // simulate
  const springK = inTextMode ? 4.2 : 2.6; // text snaps faster
  const damping = Math.exp(-dt * (inTextMode ? 3.0 : 2.0));

  // burst update
  for (let b = bursts.length - 1; b >= 0; b--) {
    bursts[b].t += dt;
    if (bursts[b].t > BURST_DURATION) bursts.splice(b, 1);
  }

  // transform mouse into object-local space so hover tracks rotating particle field
  points.updateMatrixWorld();
  invMat.copy(points.matrixWorld).invert();
  tmpVec.copy(mouseWorld).applyMatrix4(invMat);
  const mx = tmpVec.x, my = tmpVec.y, mz = tmpVec.z;

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const ix = i * 3;
    let cx = current[ix + 0];
    let cy = current[ix + 1];
    let cz = current[ix + 2];
    let vx = velocity[ix + 0];
    let vy = velocity[ix + 1];
    let vz = velocity[ix + 2];

    // rotate target back into particle local space — actually target is in object space
    // but rotation is applied to points mesh; keep target in object space

    // spring toward target
    const tx = target[ix + 0];
    const ty = target[ix + 1];
    const tz = target[ix + 2];
    vx += (tx - cx) * springK * dt;
    vy += (ty - cy) * springK * dt;
    vz += (tz - cz) * springK * dt;

    // hover repulsion (in object space — approximate by using mouse world because the
    // rotation is small and repulsion is a soft field; the effect still reads as "where the cursor is")
    if (mouseActive) {
      // transform mouse into object-local via inverse rotation
      // quick approx: just use mouse world; the points mesh rotates slowly.
      const dx = cx - mx;
      const dy = cy - my;
      const dz = cz - mz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < HOVER_RADIUS_SQ && d2 > 0.01) {
        const d = Math.sqrt(d2);
        const falloff = 1 - d / HOVER_RADIUS;
        const f = HOVER_STRENGTH * falloff * falloff * dt;
        vx += (dx / d) * f;
        vy += (dy / d) * f;
        vz += (dz / d) * f;
      }
    }

    // bursts — additive impulses, decaying in time
    for (let b = 0; b < bursts.length; b++) {
      const burst = bursts[b];
      const dx = cx - burst.x;
      const dy = cy - burst.y;
      const dz = cz - burst.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < BURST_RADIUS * BURST_RADIUS && d2 > 0.01) {
        const d = Math.sqrt(d2);
        const falloff = 1 - d / BURST_RADIUS;
        const age = 1 - burst.t / BURST_DURATION;
        const f = 1800 * falloff * age * burst.strength * dt;
        vx += (dx / d) * f;
        vy += (dy / d) * f;
        vz += (dz / d) * f;
      }
    }

    // damping
    vx *= damping;
    vy *= damping;
    vz *= damping;

    // integrate
    cx += vx * dt;
    cy += vy * dt;
    cz += vz * dt;

    current[ix + 0] = cx;
    current[ix + 1] = cy;
    current[ix + 2] = cz;
    velocity[ix + 0] = vx;
    velocity[ix + 1] = vy;
    velocity[ix + 2] = vz;
  }

  posAttr.needsUpdate = true;
  if (frame % 6 === 0) colAttr.needsUpdate = true;

  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

animate();
