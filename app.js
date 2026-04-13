// app.js — Three.js 渲染 + lil-gui UI + 动画循环
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import GUI from 'lil-gui';
import { step, calcAccelerations, totalEnergy, totalMomentum, PRESETS, PRESET_NAMES } from './physics.js';

// ─── 常量 ────────────────────────────────────────────────────────────────────
const MAX_TRAIL = 1200;           // 每条轨迹最大历史点数 
const BODY_COLORS = [0xff6030, 0x40aaff, 0x50ee80];  // 橙 / 蓝 / 绿
const BODY_NAMES  = ['天体 α', '天体 β', '天体 γ'];

// ─── 模拟参数（lil-gui 将直接绑定此对象）────────────────────────────────────
const params = {
  预设轨道: PRESET_NAMES[0],
  Z轴扰动强度: 0,
  G常量: 1.0,
  时间步长dt: 0.002,
  每帧子步数: 10,
  轨迹长度: 1200,
  自动旋转: false,
  // 天体质量（重置后生效）
  质量α: 1, 质量β: 1, 质量γ: 1,
  // 只读监控
  总能量: '---',
  能量漂移: '---',
  总动量: '---',
  // 控制按钮
  播放暂停: togglePause,
  重置: resetSim,
};

// ─── 状态 ────────────────────────────────────────────────────────────────────
let bodies = [];
let paused = false;
let E0 = 0;                       // 初始总能量（用于计算相对漂移）
let pauseBtn;                     // lil-gui 暂停按钮控件引用

// 轨迹环形缓冲区状态（每个天体独立）
const trailState = [
  { head: 0, count: 0 },
  { head: 0, count: 0 },
  { head: 0, count: 0 },
];

// ─── Three.js 基础场景 ────────────────────────────────────────────────────────
const canvas = document.getElementById('gl-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.01, 1000);
camera.position.set(0, 0, 6);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.autoRotateSpeed = 0.8;

// ─── 星空背景 ─────────────────────────────────────────────────────────────────
(function buildStarfield() {
  const N = 2000;
  const pos = new Float32Array(N * 3);
  for (let i = 0; i < N * 3; i++) pos[i] = (Math.random() - 0.5) * 400;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.25, sizeAttenuation: true });
  scene.add(new THREE.Points(geo, mat));
})();

// ─── 环境光 ──────────────────────────────────────────────────────────────────
scene.add(new THREE.AmbientLight(0xffffff, 0.25));

// ─── 天体球体 + 点光源 ────────────────────────────────────────────────────────
const spheres = [];
const pointLights = [];

for (let i = 0; i < 3; i++) {
  const geo = new THREE.SphereGeometry(0.12, 32, 16);
  const mat = new THREE.MeshPhongMaterial({
    color: BODY_COLORS[i],
    emissive: BODY_COLORS[i],
    emissiveIntensity: 0.4,
    shininess: 80,
  });
  const mesh = new THREE.Mesh(geo, mat);
  scene.add(mesh);
  spheres.push(mesh);

  const light = new THREE.PointLight(BODY_COLORS[i], 2.5, 8);
  scene.add(light);
  pointLights.push(light);
}

// ─── 轨迹 BufferGeometry ──────────────────────────────────────────────────────
const trailLines = [];
const trailPosAttrs = [];
const trailColAttrs = [];

for (let i = 0; i < 3; i++) {
  const geo = new THREE.BufferGeometry();
  const posArr = new Float32Array(MAX_TRAIL * 3);
  const colArr = new Float32Array(MAX_TRAIL * 3);

  const posAttr = new THREE.BufferAttribute(posArr, 3);
  const colAttr = new THREE.BufferAttribute(colArr, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  colAttr.setUsage(THREE.DynamicDrawUsage);

  geo.setAttribute('position', posAttr);
  geo.setAttribute('color', colAttr);
  geo.setDrawRange(0, 0);

  const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85 });
  const line = new THREE.Line(geo, mat);
  scene.add(line);

  trailLines.push(line);
  trailPosAttrs.push(posAttr);
  trailColAttrs.push(colAttr);
}

// ─── 辅助：将十六进制颜色拆分为 r/g/b (0-1) ──────────────────────────────────
function hexToRgb(hex) {
  return [(hex >> 16 & 0xff) / 255, (hex >> 8 & 0xff) / 255, (hex & 0xff) / 255];
}
const bodyColorRgb = BODY_COLORS.map(hexToRgb);

// ─── 重置模拟（加载预设 + 清轨迹）──────────────────────────────────────────────
function resetSim() {
  const presetFn = PRESETS[params.预设轨道];
  bodies = presetFn(params.Z轴扰动强度);

  // 同步质量
  bodies[0].mass = params.质量α;
  bodies[1].mass = params.质量β;
  bodies[2].mass = params.质量γ;

  // 清轨迹
  for (let i = 0; i < 3; i++) {
    trailState[i].head = 0;
    trailState[i].count = 0;
    trailLines[i].geometry.setDrawRange(0, 0);
    trailPosAttrs[i].needsUpdate = true;
    trailColAttrs[i].needsUpdate = true;
  }

  // 更新球体尺寸（按质量开立方缩放）
  for (let i = 0; i < 3; i++) {
    const s = Math.cbrt(bodies[i].mass);
    spheres[i].scale.setScalar(s);
  }

  E0 = totalEnergy(bodies, params.G常量, 0.02);
  paused = false;
  if (pauseBtn) pauseBtn.name('暂停');
}

// ─── 暂停 / 播放 ─────────────────────────────────────────────────────────────
function togglePause() {
  paused = !paused;
  if (pauseBtn) pauseBtn.name(paused ? '继续' : '暂停');
}

// ─── 写入轨迹环形缓冲区 ───────────────────────────────────────────────────────
function appendTrail(i) {
  const b = bodies[i];
  const st = trailState[i];
  const maxPts = Math.min(params.轨迹长度, MAX_TRAIL);
  const posArr = trailPosAttrs[i].array;
  const colArr = trailColAttrs[i].array;
  const [r, g, bl] = bodyColorRgb[i];

  // 写入新点
  const idx3 = st.head * 3;
  posArr[idx3]     = b.px;
  posArr[idx3 + 1] = b.py;
  posArr[idx3 + 2] = b.pz;

  st.head = (st.head + 1) % maxPts;
  st.count = Math.min(st.count + 1, maxPts);

  // 每帧重绘颜色衰减（旧点更暗）
  const count = st.count;
  for (let k = 0; k < count; k++) {
    // k=0 是最旧的点（相对于当前 head）
    const age = (st.head - count + k + maxPts) % maxPts;
    const fade = (k + 1) / count;          // 0（最旧）→ 1（最新）
    const ci = age * 3;
    colArr[ci]     = r * fade;
    colArr[ci + 1] = g * fade;
    colArr[ci + 2] = bl * fade;
  }

  trailLines[i].geometry.setDrawRange(0, count);
  trailPosAttrs[i].needsUpdate = true;
  trailColAttrs[i].needsUpdate = true;
}

// ─── lil-gui 控制面板 ─────────────────────────────────────────────────────────
(function buildGUI() {
  const guiRoot = document.getElementById('gui-root');
  const gui = new GUI({
    title: '三体控制台',
    width: 360,
    container: guiRoot,
  });

  // 顶层控件
  gui.add(params, '预设轨道', PRESET_NAMES).name('预设轨道').onChange(resetSim);
  pauseBtn = gui.add(params, '播放暂停').name('暂停');
  gui.add(params, '重置').name('重置');

  // 模拟参数
  const simFolder = gui.addFolder('参数');
  simFolder.add(params, '时间步长dt', 0.0005, 0.008, 0.0001).name('步长 dt');
  simFolder.add(params, '每帧子步数', 1, 60, 1).name('子步数');
  simFolder.add(params, 'G常量', 0.1, 5.0, 0.01).name('引力 G').onChange(resetSim);
  simFolder.add(params, 'Z轴扰动强度', 0, 1.0, 0.01).name('Z 扰动');
  simFolder.add(params, '轨迹长度', 100, MAX_TRAIL, 50).name('轨迹点数');
  simFolder.add(params, '自动旋转').name('镜头自转').onChange(v => { controls.autoRotate = v; });
  simFolder.open();

  // 天体质量
  const bodyFolder = gui.addFolder('质量（重置生效）');
  for (let i = 0; i < 3; i++) {
    const key = ['质量α', '质量β', '质量γ'][i];
    bodyFolder.add(params, key, 0.1, 5.0, 0.1).name(BODY_NAMES[i] + ' 质量');
  }
  bodyFolder.open();

  // 只读监控
  const monFolder = gui.addFolder('监控');
  monFolder.add(params, '总能量').name('总能量 E').listen().disable();
  monFolder.add(params, '能量漂移').name('|ΔE/E₀|').listen().disable();
  monFolder.add(params, '总动量').name('总动量 |p|').listen().disable();
  monFolder.open();
})();

// ─── 窗口尺寸响应 ─────────────────────────────────────────────────────────────
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ─── 初始化 ───────────────────────────────────────────────────────────────────
resetSim();

// ─── 主动画循环 ───────────────────────────────────────────────────────────────
function animate() {
  requestAnimationFrame(animate);

  if (!paused) {
    const substeps = Math.round(params.每帧子步数);
    const dt = params.时间步长dt;
    const G  = params.G常量;
    const eps = 0.02;

    for (let s = 0; s < substeps; s++) {
      step(bodies, dt, G, eps);
    }

    // 同步天体位置到 Three.js 场景
    for (let i = 0; i < 3; i++) {
      const b = bodies[i];
      spheres[i].position.set(b.px, b.py, b.pz);
      pointLights[i].position.set(b.px, b.py, b.pz);
      appendTrail(i);
    }

    // 更新守恒量监控（每 4 帧更新一次，减少计算量）
    if (Math.floor(performance.now() / 16) % 4 === 0) {
      const E = totalEnergy(bodies, G, eps);
      const P = totalMomentum(bodies);
      params.总能量   = E.toFixed(4);
      params.能量漂移 = E0 !== 0 ? Math.abs((E - E0) / E0).toExponential(1) : '---';
      params.总动量   = P.toExponential(1);
    }
  }

  controls.update();
  renderer.render(scene, camera);
}

animate();
