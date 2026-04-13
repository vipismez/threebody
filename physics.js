// physics.js — 三体模拟物理引擎
// 积分器：速度 Verlet（KDK 蛙跳），辛性好，能量守恒长期稳定

export class Body {
  constructor(x, y, z, vx, vy, vz, mass) {
    this.px = x;  this.py = y;  this.pz = z;
    this.vx = vx; this.vy = vy; this.vz = vz;
    this.ax = 0;  this.ay = 0;  this.az = 0;
    this.mass = mass;
  }
}

// 计算所有天体的引力加速度（O(n²)，含软化参数 ε）
export function calcAccelerations(bodies, G, eps) {
  const eps2 = eps * eps;
  for (const b of bodies) { b.ax = 0; b.ay = 0; b.az = 0; }

  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const bi = bodies[i], bj = bodies[j];
      const dx = bj.px - bi.px;
      const dy = bj.py - bi.py;
      const dz = bj.pz - bi.pz;
      const r2 = dx * dx + dy * dy + dz * dz + eps2;
      const r3 = r2 * Math.sqrt(r2);
      const fi = G * bj.mass / r3;
      const fj = G * bi.mass / r3;
      bi.ax += fi * dx; bi.ay += fi * dy; bi.az += fi * dz;
      bj.ax -= fj * dx; bj.ay -= fj * dy; bj.az -= fj * dz;
    }
  }
}

// 速度 Verlet 积分一步（KDK 形式）
export function step(bodies, dt, G, eps) {
  const dt2 = 0.5 * dt;

  // 第一次半步踢速度 + 漂移位置
  for (const b of bodies) {
    b.vx += b.ax * dt2; b.vy += b.ay * dt2; b.vz += b.az * dt2;
    b.px += b.vx * dt;  b.py += b.vy * dt;  b.pz += b.vz * dt;
  }

  // 用新位置计算加速度
  calcAccelerations(bodies, G, eps);

  // 第二次半步踢速度
  for (const b of bodies) {
    b.vx += b.ax * dt2; b.vy += b.ay * dt2; b.vz += b.az * dt2;
  }
}

// 计算系统总能量（动能 + 势能，含软化）
export function totalEnergy(bodies, G, eps) {
  const eps2 = eps * eps;
  let ke = 0, pe = 0;
  for (const b of bodies) {
    ke += 0.5 * b.mass * (b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
  }
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const bi = bodies[i], bj = bodies[j];
      const dx = bj.px - bi.px, dy = bj.py - bi.py, dz = bj.pz - bi.pz;
      const r = Math.sqrt(dx * dx + dy * dy + dz * dz + eps2);
      pe -= G * bi.mass * bj.mass / r;
    }
  }
  return ke + pe;
}

// 计算总线动量大小
export function totalMomentum(bodies) {
  let px = 0, py = 0, pz = 0;
  for (const b of bodies) {
    px += b.mass * b.vx;
    py += b.mass * b.vy;
    pz += b.mass * b.vz;
  }
  return Math.sqrt(px * px + py * py + pz * pz);
}

// ─── 预设初始条件 ─────────────────────────────────────────────────────────────

// 辅助：将系统质心速度归零（消除整体漂移）
function zeroCenterOfMass(bodies) {
  let totalMass = 0, cx = 0, cy = 0, cz = 0;
  let cvx = 0, cvy = 0, cvz = 0;
  for (const b of bodies) {
    totalMass += b.mass;
    cx  += b.mass * b.px;  cy  += b.mass * b.py;  cz  += b.mass * b.pz;
    cvx += b.mass * b.vx;  cvy += b.mass * b.vy;  cvz += b.mass * b.vz;
  }
  cx /= totalMass; cy /= totalMass; cz /= totalMass;
  cvx /= totalMass; cvy /= totalMass; cvz /= totalMass;
  for (const b of bodies) {
    b.px -= cx;  b.py -= cy;  b.pz -= cz;
    b.vx -= cvx; b.vy -= cvy; b.vz -= cvz;
  }
}

// 叠加 Z 轴扰动（打破平面对称性，产生混沌演化）
function applyZPerturbation(bodies, strength) {
  if (strength === 0) return;
  for (const b of bodies) {
    b.pz += (Math.random() - 0.5) * 2 * strength;
    b.vz += (Math.random() - 0.5) * 2 * strength * 0.1;
  }
  zeroCenterOfMass(bodies);
}

export const PRESETS = {
  // 八字形：Chenciner-Montgomery，Simó(2002) 精化数值解
  // 周期 T ≈ 6.3259，G=1，m=1
  '八字形（经典）': (zPerturb) => {
    const bodies = [
      new Body( 0.97000436, -0.24308753, 0,  0.46620368,  0.43236573, 0, 1),
      new Body(-0.97000436,  0.24308753, 0,  0.46620368,  0.43236573, 0, 1),
      new Body( 0,           0,          0, -0.93240737, -0.86473146, 0, 1),
    ];
    applyZPerturbation(bodies, zPerturb);
    calcAccelerations(bodies, 1.0, 0.02);
    return bodies;
  },

  // 拉格朗日等边三角形：G=1，m=1，边长 a=1，等质量圆轨道
  '拉格朗日三角': (zPerturb) => {
    const R = 1 / Math.sqrt(3);   // 外接圆半径
    const v = Math.sqrt(3) * R;   // 轨道速度 = ω·R，ω=√3
    const bodies = [
      new Body( R,          0,           0,  0,    v,    0, 1),
      new Body(-R / 2,  R * Math.sqrt(3) / 2, 0, -v * Math.sqrt(3)/2, -v/2, 0, 1),
      new Body(-R / 2, -R * Math.sqrt(3) / 2, 0,  v * Math.sqrt(3)/2, -v/2, 0, 1),
    ];
    applyZPerturbation(bodies, zPerturb);
    calcAccelerations(bodies, 1.0, 0.02);
    return bodies;
  },

  // 欧拉共线：G=1，m=1，间距 d=1，绕质心旋转
  '欧拉共线': (zPerturb) => {
    const d = 1.0;
    const omega = Math.sqrt(5 / 4); // G=1,m=1: ω=√(5Gm/(4d³))
    const bodies = [
      new Body(-d, 0, 0,  0,  -d * omega, 0, 1),
      new Body( 0, 0, 0,  0,   0,         0, 1),
      new Body( d, 0, 0,  0,   d * omega, 0, 1),
    ];
    zeroCenterOfMass(bodies);
    applyZPerturbation(bodies, zPerturb);
    calcAccelerations(bodies, 1.0, 0.02);
    return bodies;
  },

  // Butterfly-I：Simó (2002) 数值周期解
  'Butterfly-I': (zPerturb) => {
    const bodies = [
      new Body(-1.0,   0,    0,  0.30689,  0.12551, 0, 1),
      new Body( 1.0,   0,    0,  0.30689,  0.12551, 0, 1),
      new Body( 0,     0,    0, -0.61378, -0.25102, 0, 1),
    ];
    zeroCenterOfMass(bodies);
    applyZPerturbation(bodies, zPerturb);
    calcAccelerations(bodies, 1.0, 0.02);
    return bodies;
  },

  // Moth-I：Simó (2002) 数值周期解 
  'Moth-I': (zPerturb) => {
    const bodies = [
      new Body(-1.0,   0,    0,  0.46444,  0.39606, 0, 1),
      new Body( 1.0,   0,    0,  0.46444,  0.39606, 0, 1),
      new Body( 0,     0,    0, -0.92888, -0.79212, 0, 1),
    ];
    zeroCenterOfMass(bodies);
    applyZPerturbation(bodies, zPerturb);
    calcAccelerations(bodies, 1.0, 0.02);
    return bodies;
  },

  // 随机混沌 3D：随机初始条件（含 Z 分量），质心归零
  '随机混沌 3D': (_zPerturb) => {
    const rand = (a, b) => a + Math.random() * (b - a);
    const bodies = [
      new Body(rand(-1.5, 1.5), rand(-1.5, 1.5), rand(-0.8, 0.8),
               rand(-0.4, 0.4), rand(-0.4, 0.4), rand(-0.3, 0.3), rand(0.5, 2.0)),
      new Body(rand(-1.5, 1.5), rand(-1.5, 1.5), rand(-0.8, 0.8),
               rand(-0.4, 0.4), rand(-0.4, 0.4), rand(-0.3, 0.3), rand(0.5, 2.0)),
      new Body(rand(-1.5, 1.5), rand(-1.5, 1.5), rand(-0.8, 0.8),
               rand(-0.4, 0.4), rand(-0.4, 0.4), rand(-0.3, 0.3), rand(0.5, 2.0)),
    ];
    zeroCenterOfMass(bodies);
    calcAccelerations(bodies, 1.0, 0.02);
    return bodies;
  },
};

export const PRESET_NAMES = Object.keys(PRESETS);
