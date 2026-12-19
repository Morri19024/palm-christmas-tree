import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

// ---------------------------------------------------------------------------
// 常量与全局状态
// ---------------------------------------------------------------------------
const VISION_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task";

const TREE_HEIGHT = 5.6;
const TREE_BASE_RADIUS = 2.35;
const TREE_TIP_Y = TREE_HEIGHT / 2;

const state = {
  mode: "auto", // auto | manual
  gesture: "open", // open | closed
  mix: 0, // 0 = 散开, 1 = 合拢（平滑值）
  mixTarget: 0,
  handDetected: false,
  cameraReady: false,
};

let pendingGesture = null;
let pendingSince = 0;
let iloveYouCooldownUntil = 0;

const stageEl = document.getElementById("stage");
const videoEl = document.getElementById("video");
const overlayEl = document.getElementById("overlay");
const startBtn = document.getElementById("startBtn");
const overlayNote = document.getElementById("overlayNote");
const statusChip = document.getElementById("statusChip");
const statusText = document.getElementById("statusText");
const controlBtns = [...document.querySelectorAll("#controls button[data-state]")];
const snowEl = document.getElementById("snow");
const shootingEl = document.getElementById("shootingStars");
const musicBtn = document.getElementById("musicBtn");
const audioEl = document.getElementById("bgm");
const loveEl = document.getElementById("loveMessage");
const loveLineEl = document.getElementById("loveLine");
const snapBtn = document.getElementById("snapBtn");
const countdownEl = document.getElementById("countdown");
const revealEl = document.getElementById("reveal");

// ---------------------------------------------------------------------------
// Three.js 基础
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  alpha: false,
  preserveDrawingBuffer: true,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x0b0714, 1);
stageEl.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x0b0714, 0.016);

const camera = new THREE.PerspectiveCamera(
  55,
  window.innerWidth / window.innerHeight,
  0.1,
  120,
);
camera.position.set(0, 0.6, 9.2);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.15, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minDistance = 4.5;
controls.maxDistance = 18;
controls.maxPolarAngle = Math.PI * 0.88;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.4;
controls.update();

// 根据横竖屏调整镜头，保证手机竖屏也能看到完整的树和名字
function adaptToScreen() {
  const portrait = window.innerWidth < window.innerHeight;
  const distance = portrait ? 13.4 : 9.2;
  camera.position.set(0, portrait ? 0.6 : 0.6, distance);
  controls.target.set(0, portrait ? 0.2 : 0.15, 0);
  controls.minDistance = portrait ? 7 : 4.5;
  controls.maxDistance = portrait ? 22 : 18;
  controls.update();
}
adaptToScreen();

// ---------------------------------------------------------------------------
// 粒子着色器
// ---------------------------------------------------------------------------
const particleMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  uniforms: {
    uTime: { value: 0 },
    uMix: { value: 0 },
    uPixelRatio: { value: renderer.getPixelRatio() },
  },
  vertexShader: /* glsl */ `
    attribute vec3 aScatterColor;
    attribute vec3 aTreeColor;
    attribute float aSize;
    attribute float aPhase;

    uniform float uTime;
    uniform float uMix;
    uniform float uPixelRatio;

    varying vec3 vColor;
    varying float vTwinkle;
    varying float vAlpha;

    void main() {
      vec3 p = position;

      float sway = (0.35 + uMix * 0.65);
      p += vec3(
        sin(uTime * 1.15 + aPhase * 8.0),
        cos(uTime * 0.9 + aPhase * 5.0),
        sin(uTime * 1.3 + aPhase * 7.0)
      ) * 0.035 * sway;

      vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mvPosition;

      float size = aSize * uPixelRatio * (260.0 / -mvPosition.z);
      gl_PointSize = clamp(size, 1.0, 28.0);

      vColor = mix(aScatterColor, aTreeColor, uMix);
      vTwinkle = 0.72 + 0.28 * sin(uTime * (1.4 + fract(aPhase) * 2.4) + aPhase * 12.0);
      vAlpha = 0.5 + 0.5 * vTwinkle;
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec3 vColor;
    varying float vTwinkle;
    varying float vAlpha;

    void main() {
      vec2 uv = gl_PointCoord - 0.5;
      float d = length(uv);
      if (d > 0.5) discard;

      float glow = smoothstep(0.5, 0.04, d);
      float core = smoothstep(0.16, 0.0, d);

      vec3 col = vColor * vTwinkle * 1.4 + vec3(1.0) * core * 0.9;
      gl_FragColor = vec4(col, glow * vAlpha);
    }
  `,
});

function makeFloatAttr(geometry, name, data, itemSize) {
  geometry.setAttribute(
    name,
    new THREE.BufferAttribute(new Float32Array(data), itemSize),
  );
}

function makeParticleCloud({
  scatter,
  tree,
  scatterColor,
  treeColor,
  sizeRange,
}) {
  const n = scatter.length / 3;
  const geometry = new THREE.BufferGeometry();
  const phases = new Float32Array(n);
  const sizes = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    phases[i] = Math.random();
    sizes[i] =
      sizeRange[0] + Math.random() * (sizeRange[1] - sizeRange[0]);
  }

  makeFloatAttr(geometry, "position", scatter.slice(), 3);
  makeFloatAttr(geometry, "aScatter", scatter, 3);
  makeFloatAttr(geometry, "aTree", tree, 3);
  makeFloatAttr(geometry, "aScatterColor", scatterColor, 3);
  makeFloatAttr(geometry, "aTreeColor", treeColor, 3);
  makeFloatAttr(geometry, "aPhase", phases, 1);
  makeFloatAttr(geometry, "aSize", sizes, 1);
  geometry.getAttribute("position").setUsage(THREE.DynamicDrawUsage);

  const points = new THREE.Points(geometry, particleMaterial);
  return points;
}

// ---------------------------------------------------------------------------
// 生成形状数据
// ---------------------------------------------------------------------------
const ORNAMENT_COLORS = [
  [1.0, 0.76, 0.32], // 金
  [1.0, 0.36, 0.38], // 红
  [0.62, 0.82, 1.0], // 冰蓝
  [1.0, 0.68, 0.82], // 粉
  [0.9, 0.94, 1.0], // 银白
];

const SCATTER_COLORS = [
  [1.0, 0.97, 0.88],
  [1.0, 0.86, 0.58],
  [0.76, 0.88, 1.0],
  [1.0, 0.82, 0.94],
];

function randomOrnamentColor() {
  return ORNAMENT_COLORS[
    Math.floor(Math.random() * ORNAMENT_COLORS.length)
  ].map((c) => c * (0.82 + Math.random() * 0.2));
}

function randomGreen() {
  const hue = 0.31 + Math.random() * 0.09;
  const sat = 0.52 + Math.random() * 0.34;
  const light = 0.34 + Math.random() * 0.24;
  return new THREE.Color().setHSL(hue, sat, light).toArray();
}

function randomScatterColor() {
  const c = SCATTER_COLORS[Math.floor(Math.random() * SCATTER_COLORS.length)];
  return c.map((v) => v * (0.75 + Math.random() * 0.3));
}

function randomScatterPoint() {
  // 均匀分布在半径 3.6 ~ 11 的球壳上，制造“满天星”的感觉
  const dir = new THREE.Vector3(
    Math.random() * 2 - 1,
    Math.random() * 2 - 1,
    Math.random() * 2 - 1,
  ).normalize();
  const radius = 3.6 + Math.pow(Math.random(), 0.72) * 7.4;
  return dir.multiplyScalar(radius);
}

function buildTreeShape() {
  const scatter = [];
  const tree = [];
  const scatterColor = [];
  const treeColor = [];

  const push = (tx, ty, tz, tc, isOrnament) => {
    const sp = randomScatterPoint();
    scatter.push(sp.x, sp.y, sp.z);
    tree.push(tx, ty, tz);
    treeColor.push(...tc);
    scatterColor.push(...randomScatterColor());
  };

  // 1. 锥形树体
  const bodyCount = 1500;
  for (let i = 0; i < bodyCount; i++) {
    const t = Math.random();
    const y = -TREE_TIP_Y + t * TREE_HEIGHT;
    const radius = TREE_BASE_RADIUS * (1 - t);
    const angle = Math.random() * Math.PI * 2;
    const radial = Math.pow(Math.random(), 0.42);
    const x = Math.cos(angle) * radius * radial;
    const z = Math.sin(angle) * radius * radial;

    const isOrnament = Math.random() < 0.2;
    const color = isOrnament ? randomOrnamentColor() : randomGreen();
    push(x, y, z, color, isOrnament);
  }

  // 2. 金色灯带（螺旋花环）
  const garlandCount = 460;
  const turns = 5.5;
  for (let i = 0; i < garlandCount; i++) {
    const t = i / garlandCount;
    const y = -TREE_TIP_Y + t * TREE_HEIGHT;
    const radius = TREE_BASE_RADIUS * (1 - t) * 0.97;
    const angle = t * turns * Math.PI * 2;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const jitter = 0.07;
    const color = [1.0, 0.78 + Math.random() * 0.12, 0.38].map(
      (c) => c * (0.85 + Math.random() * 0.2),
    );
    push(
      x + (Math.random() - 0.5) * jitter,
      y + (Math.random() - 0.5) * jitter,
      z + (Math.random() - 0.5) * jitter,
      color,
      true,
    );
  }

  // 3. 树干
  const trunkCount = 130;
  for (let i = 0; i < trunkCount; i++) {
    const y = -TREE_TIP_Y - Math.random() * 0.55;
    const angle = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * 0.3;
    const color = [0.36, 0.22, 0.1].map(
      (c) => c * (0.8 + Math.random() * 0.35),
    );
    push(Math.cos(angle) * r, y, Math.sin(angle) * r, color, false);
  }

  return {
    scatter: new Float32Array(scatter),
    tree: new Float32Array(tree),
    scatterColor: new Float32Array(scatterColor),
    treeColor: new Float32Array(treeColor),
  };
}

const treeShape = buildTreeShape();
const treeCloud = makeParticleCloud({
  scatter: treeShape.scatter,
  tree: treeShape.tree,
  scatterColor: treeShape.scatterColor,
  treeColor: treeShape.treeColor,
  sizeRange: [1.5, 3.2],
});

// 第三个目标形状：散开时星星会周期性组成文字
function buildTextTarget(text, totalCount) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 220;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 150px 'PingFang SC', 'Microsoft YaHei', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);

  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const samples = [];
  for (let y = 0; y < canvas.height; y += 2) {
    for (let x = 0; x < canvas.width; x += 2) {
      const alpha = data[(y * canvas.width + x) * 4 + 3];
      if (alpha > 100) samples.push([x, y]);
    }
  }

  const planeW = 6.2;
  const planeH = planeW * (canvas.height / canvas.width);
  const target = new Float32Array(totalCount * 3);
  const usedCount = Math.min(samples.length, Math.floor(totalCount * 0.42));

  for (let i = 0; i < usedCount; i++) {
    const j = Math.floor(Math.random() * samples.length);
    const [px, py] = samples[j];
    target[i * 3] = (px / canvas.width - 0.5) * planeW;
    target[i * 3 + 1] = (0.5 - py / canvas.height) * planeH;
    target[i * 3 + 2] = 0;
  }

  const scatter = treeShape.scatter;
  for (let i = usedCount; i < totalCount; i++) {
    target[i * 3] = scatter[i * 3];
    target[i * 3 + 1] = scatter[i * 3 + 1];
    target[i * 3 + 2] = scatter[i * 3 + 2];
  }
  return target;
}

const textTarget = buildTextTarget(
  "小张同学 ❤",
  treeShape.scatter.length / 3,
);
treeCloud.geometry.setAttribute(
  "aText",
  new THREE.BufferAttribute(textTarget, 3),
);

scene.add(treeCloud);

// 远处静态星空，始终存在，增加景深
function buildBackgroundStars() {
  const n = 520;
  const scatter = new Float32Array(n * 3);
  const scatterColor = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const dir = new THREE.Vector3(
      Math.random() * 2 - 1,
      Math.random() * 2 - 1,
      Math.random() * 2 - 1,
    ).normalize();
    const r = 13 + Math.random() * 14;
    const p = dir.multiplyScalar(r);
    scatter.set([p.x, p.y, p.z], i * 3);
    const c = [0.72, 0.8, 1.0].map((v) => v * (0.5 + Math.random() * 0.5));
    scatterColor.set(c, i * 3);
  }
  return makeParticleCloud({
    scatter,
    tree: scatter,
    scatterColor,
    treeColor: scatterColor,
    sizeRange: [0.9, 1.8],
  });
}
scene.add(buildBackgroundStars());

// ---------------------------------------------------------------------------
// 树顶星星
// ---------------------------------------------------------------------------
function makeGlowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, "rgba(255, 236, 180, 1)");
  gradient.addColorStop(0.28, "rgba(255, 205, 120, 0.55)");
  gradient.addColorStop(1, "rgba(255, 180, 90, 0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

const starGroup = new THREE.Group();
starGroup.position.set(0, TREE_TIP_Y + 0.42, 0);

const starMesh = new THREE.Mesh(
  new THREE.OctahedronGeometry(0.38, 0),
  new THREE.MeshBasicMaterial({
    color: 0xffe39a,
    transparent: true,
    opacity: 0,
  }),
);
starMesh.scale.set(1, 1.4, 1);
starGroup.add(starMesh);

const glowSprite = new THREE.Sprite(
  new THREE.SpriteMaterial({
    map: makeGlowTexture(),
    color: 0xffd27a,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }),
);
glowSprite.scale.set(3.6, 3.6, 1);
starGroup.add(glowSprite);

scene.add(starGroup);

// ---------------------------------------------------------------------------
// 树底礼物盒
// ---------------------------------------------------------------------------
const giftGroup = new THREE.Group();
giftGroup.visible = false;
const giftMaterials = [];

function makeGift(color, ribbon, x, z, size, rotY) {
  const boxMat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0,
  });
  const ribbonMat = new THREE.MeshBasicMaterial({
    color: ribbon,
    transparent: true,
    opacity: 0,
  });

  const group = new THREE.Group();
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(size, size * 0.82, size),
    boxMat,
  );
  const ribbonX = new THREE.Mesh(
    new THREE.BoxGeometry(size * 1.08, size * 0.11, size * 0.11),
    ribbonMat,
  );
  ribbonX.position.y = size * 0.08;
  const ribbonZ = new THREE.Mesh(
    new THREE.BoxGeometry(size * 0.11, size * 0.11, size * 1.08),
    ribbonMat,
  );
  ribbonZ.position.y = size * 0.08;

  group.add(box, ribbonX, ribbonZ);
  group.position.set(x, -TREE_TIP_Y - size * 0.38, z);
  group.rotation.y = rotY;
  giftGroup.add(group);

  giftMaterials.push(boxMat, ribbonMat);
}

makeGift(0xd95555, 0xffe3a3, -0.72, 0.2, 0.42, 0.4);
makeGift(0x4d7fd9, 0xffe3a3, 0.62, 0.34, 0.36, -0.7);
makeGift(0x3f9d63, 0xffd27a, 0.18, -0.72, 0.4, 1.1);
makeGift(0xc98bd6, 0xffd27a, 0.66, -0.34, 0.34, -0.3);
scene.add(giftGroup);

// ---------------------------------------------------------------------------
// 手势识别
// ---------------------------------------------------------------------------
let recognizer = null;

async function loadRecognizer() {
  const mod = await import(`${VISION_URL}/vision_bundle.mjs`);
  const vision = await mod.FilesetResolver.forVisionTasks(`${VISION_URL}/wasm`);

  const baseOptions = { modelAssetPath: MODEL_URL };
  try {
    recognizer = await mod.GestureRecognizer.createFromOptions(vision, {
      baseOptions: { ...baseOptions, delegate: "GPU" },
      runningMode: "VIDEO",
    });
  } catch (err) {
    recognizer = await mod.GestureRecognizer.createFromOptions(vision, {
      baseOptions: { ...baseOptions, delegate: "CPU" },
      runningMode: "VIDEO",
    });
  }
}

function applyGestureResult(gestures, now) {
  if (!gestures || gestures.length === 0) {
    state.handDetected = false;
    pendingGesture = null;
    return;
  }

  state.handDetected = true;
  const top = gestures[0][0];
  if (!top) return;

  const { categoryName, score } = top;

  if (
    categoryName === "ILoveYou" &&
    score >= 0.6 &&
    now > iloveYouCooldownUntil
  ) {
    burstHearts(window.innerWidth / 2, window.innerHeight * 0.42);
    iloveYouCooldownUntil = now + 2400;
    pendingGesture = null;
    return;
  }

  let desired = null;
  if (categoryName === "Closed_Fist" && score >= 0.55) desired = "closed";
  else if (categoryName === "Open_Palm" && score >= 0.55) desired = "open";

  if (!desired) {
    pendingGesture = null;
    return;
  }

  if (pendingGesture !== desired) {
    pendingGesture = desired;
    pendingSince = now;
  } else if (now - pendingSince > 150 && state.mode === "auto") {
    state.gesture = desired;
  }
}

// ---------------------------------------------------------------------------
// 摄像头
// ---------------------------------------------------------------------------
async function startCamera() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: "user",
      width: { ideal: 640 },
      height: { ideal: 480 },
    },
  });
  videoEl.srcObject = stream;
  await videoEl.play();
  state.cameraReady = true;
}

// ---------------------------------------------------------------------------
// 背景音乐
// ---------------------------------------------------------------------------
let musicOn = false;
let musicAvailable = true;

function updateMusicLabel() {
  if (!musicAvailable) {
    musicBtn.textContent = "🔇 无音乐";
    musicBtn.disabled = true;
  } else {
    musicBtn.textContent = musicOn ? "🔊 音乐开" : "🔇 音乐关";
  }
}

function tryPlayMusic() {
  if (!musicAvailable) return;
  audioEl
    .play()
    .then(() => {
      musicOn = true;
      updateMusicLabel();
    })
    .catch(() => {
      musicAvailable = false;
      musicOn = false;
      updateMusicLabel();
    });
}

function toggleMusic() {
  if (!musicAvailable) return;
  if (musicOn) {
    audioEl.pause();
    musicOn = false;
  } else {
    tryPlayMusic();
  }
  updateMusicLabel();
}

// ---------------------------------------------------------------------------
// 雪花
// ---------------------------------------------------------------------------
function makeSnow() {
  const count = window.innerWidth < 640 ? 34 : 58;
  for (let i = 0; i < count; i++) {
    const flake = document.createElement("span");
    flake.className = "snowflake";
    flake.textContent = Math.random() < 0.15 ? "✦" : "❄";
    flake.style.left = `${Math.random() * 100}%`;
    const size = 9 + Math.random() * 14;
    flake.style.fontSize = `${size}px`;
    flake.style.opacity = (0.35 + Math.random() * 0.55).toFixed(2);
    flake.style.animationDuration = `${7 + Math.random() * 9}s`;
    flake.style.animationDelay = `${-Math.random() * 16}s`;
    snowEl.appendChild(flake);
  }
}
makeSnow();

// ---------------------------------------------------------------------------
// 流星
// ---------------------------------------------------------------------------
const WISHES = [
  "愿所有美好都如约而至",
  "愿你今晚梦见圣诞老人",
  "愿你的每一天都闪闪发光",
  "所愿皆成真",
  "Merry Christmas，小张同学",
];

function spawnShootingStar() {
  const star = document.createElement("span");
  star.className = "shooting-star";
  star.style.top = `${6 + Math.random() * 28}vh`;
  star.style.left = `${-20 - Math.random() * 30}vw`;
  const duration = 3.8 + Math.random() * 1.2;
  star.style.animationDuration = `${duration}s`;

  const wish = document.createElement("span");
  wish.className = "wish";
  wish.textContent = WISHES[Math.floor(Math.random() * WISHES.length)];
  wish.style.animationDuration = `${duration}s`;
  star.appendChild(wish);

  shootingEl.appendChild(star);
  star.addEventListener("animationend", () => star.remove());
}

function scheduleShootingStar() {
  const delay = 3800 + Math.random() * 5200;
  setTimeout(() => {
    spawnShootingStar();
    scheduleShootingStar();
  }, delay);
}
scheduleShootingStar();

// ---------------------------------------------------------------------------
// 爱心彩蛋
// ---------------------------------------------------------------------------
const HEART_CHARS = ["❤️", "💛", "💖", "✨", "💗"];

function burstHearts(x, y) {
  const count = 20 + Math.floor(Math.random() * 8);
  for (let i = 0; i < count; i++) {
    const heart = document.createElement("span");
    heart.className = "burst-heart";
    heart.textContent =
      HEART_CHARS[Math.floor(Math.random() * HEART_CHARS.length)];
    heart.style.left = `${x}px`;
    heart.style.top = `${y}px`;
    document.body.appendChild(heart);

    const angle = Math.random() * Math.PI * 2;
    const dist = 70 + Math.random() * 150;
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist - 60;

    heart.animate(
      [
        { transform: "translate(-50%, -50%) scale(0.4)", opacity: 0 },
        { transform: "translate(-50%, -50%) scale(1.15)", opacity: 1 },
        {
          transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.7)`,
          opacity: 0,
        },
      ],
      {
        duration: 1100 + Math.random() * 700,
        easing: "cubic-bezier(.2,.8,.3,1)",
      },
    ).onfinish = () => heart.remove();
  }
}

// ---------------------------------------------------------------------------
// 每帧更新
// ---------------------------------------------------------------------------
const clock = new THREE.Clock();
const smoothstep = (x) => x * x * (3 - 2 * x);

function updateParticles(treeMix, textMix) {
  const position = treeCloud.geometry.getAttribute("position");
  const pos = position.array;
  const scatter = treeCloud.geometry.getAttribute("aScatter").array;
  const tree = treeCloud.geometry.getAttribute("aTree").array;
  const text = treeCloud.geometry.getAttribute("aText").array;

  for (let i = 0; i < pos.length; i += 3) {
    pos[i] =
      scatter[i] +
      (tree[i] - scatter[i]) * treeMix +
      (text[i] - scatter[i]) * textMix;
    pos[i + 1] =
      scatter[i + 1] +
      (tree[i + 1] - scatter[i + 1]) * treeMix +
      (text[i + 1] - scatter[i + 1]) * textMix;
    pos[i + 2] =
      scatter[i + 2] +
      (tree[i + 2] - scatter[i + 2]) * treeMix +
      (text[i + 2] - scatter[i + 2]) * textMix;
  }
  position.needsUpdate = true;
}

function updateStar(mixCurve, time) {
  const visible = mixCurve > 0.015;
  starGroup.visible = visible;
  if (!visible) return;

  const opacity = Math.min(1, mixCurve * 1.4);
  starMesh.material.opacity = opacity;
  glowSprite.material.opacity = opacity * 0.85;
  starMesh.rotation.y = time * 1.4;
  starMesh.rotation.z = Math.sin(time * 2.1) * 0.18;
  const pulse = 1 + Math.sin(time * 3.2) * 0.09;
  starMesh.scale.set(pulse, pulse * 1.4, pulse);
}

let treeBurstFired = false;

function updateGifts(mixCurve, time) {
  const visible = mixCurve > 0.08;
  giftGroup.visible = visible;
  if (!visible) return;

  const opacity = Math.min(1, (mixCurve - 0.08) / 0.55);
  giftMaterials.forEach((material) => {
    material.opacity = opacity;
  });
  giftGroup.rotation.y = time * 0.25;
}

// ---------------------------------------------------------------------------
// 圣诞倒计时
// ---------------------------------------------------------------------------
function updateCountdown() {
  const now = new Date();
  let christmas = new Date(now.getFullYear(), 11, 25, 0, 0, 0);
  if (now > christmas) {
    christmas = new Date(now.getFullYear() + 1, 11, 25, 0, 0, 0);
  }
  const days = Math.ceil((christmas - now) / 86400000);
  countdownEl.textContent =
    days === 0 ? "🎄 今天就是圣诞节！" : `🎄 距离圣诞节还有 ${days} 天`;
}
updateCountdown();

// ---------------------------------------------------------------------------
// 情话轮播
// ---------------------------------------------------------------------------
const LOVE_LINES = [
  "愿你的圣诞，也愿你的每一天，都闪闪发光。",
  "遇见你之后，我好像每天都在过圣诞节。",
  "星光很亮，但没你亮。",
  "愿所有美好，都像礼物一样，准时送到你身边。",
  "Merry Christmas，小张同学。",
];
let loveLineIndex = 0;
let lastLineSwitch = 0;

function updateLoveLine(now) {
  if (!loveEl.classList.contains("show")) return;
  if (lastLineSwitch === 0) {
    lastLineSwitch = now;
    return;
  }
  if (now - lastLineSwitch < 3600) return;
  lastLineSwitch = now;
  loveLineEl.style.opacity = "0";
  setTimeout(() => {
    loveLineIndex = (loveLineIndex + 1) % LOVE_LINES.length;
    loveLineEl.textContent = LOVE_LINES[loveLineIndex];
    loveLineEl.style.opacity = "1";
  }, 500);
}

// ---------------------------------------------------------------------------
// 星星写字
// ---------------------------------------------------------------------------
let textMix = 0;
let textPhase = "off";
let textPhaseEnd = 2600;

function updateTextPhase(now) {
  if (state.gesture === "closed") {
    textPhase = "off";
    textPhaseEnd = now + 4200;
    return;
  }
  if (now >= textPhaseEnd) {
    if (textPhase === "off") {
      textPhase = "on";
      textPhaseEnd = now + 3600;
    } else {
      textPhase = "off";
      textPhaseEnd = now + 9000;
    }
  }
}

function updateStatus() {
  if (state.mode === "manual") {
    statusChip.className = "chip " + state.gesture;
    statusText.textContent =
      state.gesture === "closed" ? "✊ 手动 · 聚成圣诞树" : "👐 手动 · 散作满天星";
  } else if (!state.cameraReady) {
    statusChip.className = "chip";
    statusText.textContent = "等待开启摄像头";
  } else if (!state.handDetected) {
    statusChip.className = "chip";
    statusText.textContent = "未检测到手，请把手放进画面";
  } else if (state.gesture === "closed") {
    statusChip.className = "chip closed";
    statusText.textContent = "✊ 握拳 · 聚成圣诞树";
  } else {
    statusChip.className = "chip open";
    statusText.textContent = "👐 张开 · 散作满天星";
  }
}

function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.05);
  const now = performance.now();

  if (recognizer && state.cameraReady && videoEl.readyState >= 2) {
    try {
      const results = recognizer.recognizeForVideo(videoEl, now);
      applyGestureResult(results.gestures, now);
    } catch (err) {
      // 单帧识别失败不影响整体运行
    }
  }

  updateTextPhase(now);

  state.mixTarget = state.gesture === "closed" ? 1 : 0;
  state.mix = THREE.MathUtils.damp(state.mix, state.mixTarget, 5.5, dt);
  const treeMix = smoothstep(THREE.MathUtils.clamp(state.mix, 0, 1));

  textMix = THREE.MathUtils.damp(
    textMix,
    textPhase === "on" ? 1 : 0,
    3.2,
    dt,
  );
  const textWeight = textMix * (1 - treeMix);

  updateParticles(treeMix, textWeight);
  updateStar(treeMix, clock.elapsedTime);
  updateGifts(treeMix, clock.elapsedTime);

  if (treeMix > 0.72) {
    loveEl.classList.add("show");
  } else if (treeMix < 0.22) {
    loveEl.classList.remove("show");
    lastLineSwitch = 0;
  }
  updateLoveLine(now);

  if (treeMix > 0.85 && !treeBurstFired) {
    treeBurstFired = true;
    burstHearts(window.innerWidth / 2, window.innerHeight * 0.42);
  } else if (treeMix < 0.2) {
    treeBurstFired = false;
  }

  const textActive = textWeight > 0.4 && treeMix < 0.3;
  controls.autoRotate = !textActive;
  controls.autoRotateSpeed = textActive ? 0.12 : 0.4 + treeMix * 1.0;
  controls.update();

  particleMaterial.uniforms.uTime.value = clock.elapsedTime;
  particleMaterial.uniforms.uMix.value = treeMix;

  renderer.render(scene, camera);

  if (Math.floor(now / 200) !== Math.floor((now - dt * 1000) / 200)) {
    updateStatus();
  }
}

// ---------------------------------------------------------------------------
// 事件
// ---------------------------------------------------------------------------
window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  particleMaterial.uniforms.uPixelRatio.value = renderer.getPixelRatio();
  adaptToScreen();
});

startBtn.addEventListener("click", async () => {
  tryPlayMusic();
  startBtn.disabled = true;
  startBtn.textContent = "正在加载识别模型…";

  try {
    await loadRecognizer();
    startBtn.textContent = "正在请求摄像头权限…";
    await startCamera();
    overlayEl.classList.add("hidden");
    revealEl.classList.add("show");
    setTimeout(() => revealEl.classList.remove("show"), 2500);
  } catch (err) {
    console.error(err);
    startBtn.disabled = false;
    startBtn.textContent = "重新开启摄像头";
    const denied =
      err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError");
    overlayNote.textContent = denied
      ? "未获得摄像头权限，请在浏览器地址栏允许访问摄像头后重试。"
      : "初始化失败，请确认网络可访问且通过本地服务器打开页面。";
  }
});

musicBtn.addEventListener("click", toggleMusic);

function saveSnapshot() {
  try {
    const url = renderer.domElement.toDataURL("image/png");
    const link = document.createElement("a");
    link.href = url;
    link.download = "给小张同学的圣诞礼物.png";
    document.body.appendChild(link);
    link.click();
    link.remove();
  } catch (err) {
    // 某些浏览器可能限制 canvas 导出，忽略即可
  }
}
snapBtn.addEventListener("click", saveSnapshot);

stageEl.addEventListener("dblclick", (e) => {
  burstHearts(e.clientX, e.clientY);
});

let lastTap = 0;
stageEl.addEventListener("pointerdown", (e) => {
  const now = performance.now();
  if (now - lastTap < 320) {
    burstHearts(e.clientX, e.clientY);
    lastTap = 0;
  } else {
    lastTap = now;
  }
});

controlBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    const target = btn.dataset.state;
    if (target === "auto") {
      state.mode = "auto";
    } else {
      state.mode = "manual";
      state.gesture = target;
      pendingGesture = null;
    }
    controlBtns.forEach((b) => {
      const isActive =
        state.mode === "auto"
          ? b.dataset.state === "auto"
          : b.dataset.state === target;
      b.classList.toggle("active", isActive);
    });
    updateStatus();
  });
});

window.addEventListener("keydown", (e) => {
  if (e.key === "1") {
    state.mode = "manual";
    state.gesture = "open";
    updateStatus();
  } else if (e.key === "2") {
    state.mode = "manual";
    state.gesture = "closed";
    updateStatus();
  } else if (e.key === "0") {
    state.mode = "auto";
    updateStatus();
  } else if (e.key === "m" || e.key === "M") {
    toggleMusic();
  }
});

updateMusicLabel();
// 启动渲染循环（即使还没开摄像头，也会先展示散开的星空）
tick();
updateStatus();
