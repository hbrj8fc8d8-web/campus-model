/* 校园第一人称漫游 —— 纯程序化 3D 地面 + 3D 建筑（零依赖 WebGL2）
 * 操作：WASD 移动 / 鼠标视角 / 空格跳跃 / Shift 加速 / F 飞行 / R 回到入口 / ESC 暂停
 * 说明：场景不再使用任何卫星底图/卫星贴图；草地、道路、运动场、水系均为实时几何。
 */
(function () {
  'use strict';

  const DATA = window.CAMPUS_DATA;
  if (!DATA) {
    document.body.innerHTML = '<div class="fatal">未找到校园数据（data.js）。</div>';
    return;
  }

  // ---------------- 常量 ----------------
  const EYE_HEIGHT = 1.7;
  const PLAYER_RADIUS = 0.42;
  const GRAVITY = 24;
  const JUMP_VELOCITY = 8.2;
  const WALK_SPEED = 4.8;
  const SPRINT_SPEED = 8.2;
  const FLY_SPEED = 11;
  const FLY_SPRINT_SPEED = 24;
  const FOV = (70 * Math.PI) / 180;
  const NEAR_PLANE = 0.35;
  const FAR_PLANE = 950;

  const SUN_DIR = normalize3([0.42, 0.78, 0.36]);
  const SKY_ZENITH = [0.24, 0.46, 0.79];
  const SKY_HORIZON = [0.80, 0.88, 0.95];
  const SKY_SUN = [1.0, 0.86, 0.62];
  const FOG_COLOR = [0.80, 0.88, 0.95];
  const FOG_NEAR = 260;
  const FOG_FAR = 1400;

  // ---------------- 数学工具 ----------------
  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  function normalize3(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  }

  function cross3(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0]
    ];
  }

  function hexToRgb(hex) {
    let h = String(hex || '#808080').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    const n = parseInt(h, 16);
    if (isNaN(n)) return [0.5, 0.5, 0.5];
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  const col = hexToRgb;

  // 地面几何仍沿用旧卫星图的参考像素坐标作为“位置网格”，但不再加载、也不再绘制卫星影像。
  // 这样所有校园建筑/设施位置仍与地理信息资料一致，而地面完全由程序化 3D 几何构成。
  const PIXEL_SIZE = DATA.ground.pixelSize;
  const PIXEL_CX = DATA.ground.imageW / 2;
  const PIXEL_CY = DATA.ground.imageH / 2;
  function gX(px) { return (px - PIXEL_CX) * PIXEL_SIZE; }
  function gZ(py) { return (py - PIXEL_CY) * PIXEL_SIZE; }

  function shade(c, f) { return [clamp(c[0] * f, 0, 1), clamp(c[1] * f, 0, 1), clamp(c[2] * f, 0, 1)]; }

  function hash32(a, b, c, d) {
    let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2147483647) ^ Math.imul(d | 0, 41234123);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return h >>> 0;
  }

  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function rand01(n) { return hash32(n, 17, 31, 7) / 4294967296; }

  function windowLit(seed, side, floor, bay) {
    return hash32(seed, side * 97 + 1, floor * 131 + 3, bay * 17 + 5) % 13 === 0;
  }

  function faceNormal(a, b, c) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    return normalize3([uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]);
  }

  // ---------------- 几何构建 ----------------
  class MeshBuilder {
    constructor() { this.v = []; }

    push(p, n, c) {
      this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2]);
    }

    tri(a, b, c, color, normal) {
      const n = normal || faceNormal(a, b, c);
      this.push(a, n, color);
      this.push(b, n, color);
      this.push(c, n, color);
    }

    quad(a, b, c, d, normal, color) {
      const n = normal || faceNormal(a, b, c);
      this.push(a, n, color);
      this.push(b, n, color);
      this.push(c, n, color);
      this.push(a, n, color);
      this.push(c, n, color);
      this.push(d, n, color);
    }

    box(x0, x1, y0, y1, z0, z1, color, opts) {
      opts = opts || {};
      this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], color);
      this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], color);
      this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], color);
      this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], color);
      if (opts.top !== false) {
        this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], color);
      }
      if (opts.bottom === true) {
        this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], color);
      }
    }
  }

  const colliders = [];
  const labels = [];
  const fencePanels = [];
  let adminSignSpec = null;

  // ---------------- 建筑生成 ----------------
  function addBand(b, x0, x1, z0, z1, y, thick, protrude, color) {
    const y0 = y - thick / 2, y1 = y + thick / 2;
    b.box(x0 - protrude, x1 + protrude, y0, y1, z1, z1 + protrude, color, { bottom: true });
    b.box(x0 - protrude, x1 + protrude, y0, y1, z0 - protrude, z0, color, { bottom: true });
    b.box(x1, x1 + protrude, y0, y1, z0 - protrude, z1 + protrude, color, { bottom: true });
    b.box(x0 - protrude, x0, y0, y1, z0 - protrude, z1 + protrude, color, { bottom: true });
  }

  function addCornerPiers(b, x0, x1, z0, z1, y0, y1, color) {
    const cw = 0.52;
    b.box(x0 - 0.045, x0 + cw, y0, y1, z0 - 0.045, z0 + cw, color);
    b.box(x1 - cw, x1 + 0.045, y0, y1, z0 - 0.045, z0 + cw, color);
    b.box(x0 - 0.045, x0 + cw, y0, y1, z1 - cw, z1 + 0.045, color);
    b.box(x1 - cw, x1 + 0.045, y0, y1, z1 - cw, z1 + 0.045, color);
  }

  function addFaceWindows(b, face, floors, floorH, seed, trim, skip, baseY) {
    const span = face.span;
    const bays = Math.max(1, Math.round(span / 4.4));
    const bayW = span / bays;
    const winW = bayW * 0.53;
    const winH = Math.min(floorH * 0.42, 1.75);
    const yStart = baseY || 0;
    for (let f = 0; f < floors; f++) {
      const yc = yStart + f * floorH + floorH * 0.6;
      const ya = yc - winH / 2, yb = yc + winH / 2;
      for (let bay = 0; bay < bays; bay++) {
        const a = face.start + bay * bayW + (bayW - winW) / 2;
        const c2 = a + winW;
        const mid = (a + c2) / 2;
        if (skip && skip({ f: f, bay: bay, ya: ya, yb: yb, yc: yc, a: a, c2: c2, center: mid, side: face.side })) continue;

        let wc;
        if (windowLit(seed, face.side, f, bay)) {
          wc = col('#ffd692');
        } else {
          const v = rand01(hash32(seed, f + 1, bay + 2, face.side));
          wc = [0.14 + v * 0.04, 0.20 + v * 0.04, 0.27 + v * 0.04];
        }

        const fOff = face.off + face.out * 0.05;
        const gOff = face.off + face.out * 0.10;
        const mOff = face.off + face.out * 0.125;
        const fa = a - 0.15, fc = c2 + 0.15, fya = ya - 0.15, fyb = yb + 0.15;

        if (face.alongX) {
          b.quad([fa, fya, fOff], [fc, fya, fOff], [fc, fyb, fOff], [fa, fyb, fOff], face.normal, trim);
          b.quad([a, ya, gOff], [c2, ya, gOff], [c2, yb, gOff], [a, yb, gOff], face.normal, wc);
          b.quad([mid - 0.04, ya, mOff], [mid + 0.04, ya, mOff], [mid + 0.04, yb, mOff], [mid - 0.04, yb, mOff], face.normal, trim);
          b.quad([a, yc - 0.04, mOff], [c2, yc - 0.04, mOff], [c2, yc + 0.04, mOff], [a, yc + 0.04, mOff], face.normal, trim);
        } else {
          b.quad([fOff, fya, fa], [fOff, fya, fc], [fOff, fyb, fc], [fOff, fyb, fa], face.normal, trim);
          b.quad([gOff, ya, a], [gOff, ya, c2], [gOff, yb, c2], [gOff, yb, a], face.normal, wc);
          b.quad([mOff, ya, mid - 0.04], [mOff, ya, mid + 0.04], [mOff, yb, mid + 0.04], [mOff, yb, mid - 0.04], face.normal, trim);
          b.quad([mOff, yc - 0.04, a], [mOff, yc - 0.04, c2], [mOff, yc + 0.04, c2], [mOff, yc + 0.04, a], face.normal, trim);
        }
      }
    }
  }

  function addHipRoof(b, x0, x1, z0, z1, eaveY, ridgeH, color, overhang) {
    const o = overhang === undefined ? 0.65 : overhang;
    const ex0 = x0 - o, ex1 = x1 + o, ez0 = z0 - o, ez1 = z1 + o;
    const w = ex1 - ex0, d = ez1 - ez0;
    const yR = eaveY + ridgeH;
    if (w >= d) {
      const inset = d / 2;
      const rxa = ex0 + inset, rxb = ex1 - inset;
      const zc = (ez0 + ez1) / 2;
      b.quad([ex0, eaveY, ez1], [ex1, eaveY, ez1], [rxb, yR, zc], [rxa, yR, zc], undefined, color);
      b.quad([ex1, eaveY, ez0], [ex0, eaveY, ez0], [rxa, yR, zc], [rxb, yR, zc], undefined, color);
      b.tri([ex0, eaveY, ez0], [ex0, eaveY, ez1], [rxa, yR, zc], color);
      b.tri([ex1, eaveY, ez1], [ex1, eaveY, ez0], [rxb, yR, zc], color);
      if (rxb - rxa > 0.35) {
        b.box(rxa, rxb, yR - 0.06, yR + 0.11, zc - 0.13, zc + 0.13, shade(color, 1.14), { bottom: true });
      }
    } else {
      const inset = w / 2;
      const rza = ez0 + inset, rzb = ez1 - inset;
      const xc = (ex0 + ex1) / 2;
      b.quad([ex1, eaveY, ez1], [ex1, eaveY, ez0], [xc, yR, rza], [xc, yR, rzb], undefined, color);
      b.quad([ex0, eaveY, ez0], [ex0, eaveY, ez1], [xc, yR, rzb], [xc, yR, rza], undefined, color);
      b.tri([ex0, eaveY, ez1], [ex1, eaveY, ez1], [xc, yR, rzb], color);
      b.tri([ex1, eaveY, ez0], [ex0, eaveY, ez0], [xc, yR, rza], color);
      if (rzb - rza > 0.35) {
        b.box(xc - 0.13, xc + 0.13, yR - 0.06, yR + 0.11, rza, rzb, shade(color, 1.14), { bottom: true });
      }
    }
  }

  function addDoor(b, s, x0, x1, z0, z1, floorH, trim, roof) {
    const front = s.front || '+z';
    const dh = Math.min(3.1, floorH * 0.85);
    const y0 = 0.8, y1 = 0.8 + dh;
    const half = 1.35;
    const doorCol = col('#31475a');
    const cw = 2.1, depth = 1.4;
    if (front === '+z') {
      b.quad([s.x - half - 0.2, y0 - 0.1, z1 + 0.05], [s.x + half + 0.2, y0 - 0.1, z1 + 0.05], [s.x + half + 0.2, y1 + 0.16, z1 + 0.05], [s.x - half - 0.2, y1 + 0.16, z1 + 0.05], [0, 0, 1], trim);
      b.quad([s.x - half, y0, z1 + 0.1], [s.x + half, y0, z1 + 0.1], [s.x + half, y1, z1 + 0.1], [s.x - half, y1, z1 + 0.1], [0, 0, 1], doorCol);
      b.box(s.x - cw, s.x + cw, y1 + 0.22, y1 + 0.42, z1, z1 + depth, trim);
    } else if (front === '-z') {
      b.quad([s.x + half + 0.2, y0 - 0.1, z0 - 0.05], [s.x - half - 0.2, y0 - 0.1, z0 - 0.05], [s.x - half - 0.2, y1 + 0.16, z0 - 0.05], [s.x + half + 0.2, y1 + 0.16, z0 - 0.05], [0, 0, -1], trim);
      b.quad([s.x + half, y0, z0 - 0.1], [s.x - half, y0, z0 - 0.1], [s.x - half, y1, z0 - 0.1], [s.x + half, y1, z0 - 0.1], [0, 0, -1], doorCol);
      b.box(s.x - cw, s.x + cw, y1 + 0.22, y1 + 0.42, z0 - depth, z0, trim);
    } else if (front === '+x') {
      b.quad([x1 + 0.05, y0 - 0.1, s.z + half + 0.2], [x1 + 0.05, y0 - 0.1, s.z - half - 0.2], [x1 + 0.05, y1 + 0.16, s.z - half - 0.2], [x1 + 0.05, y1 + 0.16, s.z + half + 0.2], [1, 0, 0], trim);
      b.quad([x1 + 0.1, y0, s.z + half], [x1 + 0.1, y0, s.z - half], [x1 + 0.1, y1, s.z - half], [x1 + 0.1, y1, s.z + half], [1, 0, 0], doorCol);
      b.box(x1, x1 + depth, y1 + 0.22, y1 + 0.42, s.z - cw, s.z + cw, trim);
    } else {
      b.quad([x0 - 0.05, y0 - 0.1, s.z - half - 0.2], [x0 - 0.05, y0 - 0.1, s.z + half + 0.2], [x0 - 0.05, y1 + 0.16, s.z + half + 0.2], [x0 - 0.05, y1 + 0.16, s.z - half - 0.2], [-1, 0, 0], trim);
      b.quad([x0 - 0.1, y0, s.z - half], [x0 - 0.1, y0, s.z + half], [x0 - 0.1, y1, s.z + half], [x0 - 0.1, y1, s.z - half], [-1, 0, 0], doorCol);
      b.box(x0 - depth, x0, y1 + 0.22, y1 + 0.42, s.z - cw, s.z + cw, trim);
    }
  }

  function addBuilding(b, s) {
    if (s.archGate) { addArchGate(b, s); return; }
    const x0 = s.x - s.w / 2, x1 = s.x + s.w / 2;
    const z0 = s.z - s.d / 2, z1 = s.z + s.d / 2;
    const h = s.height;
    const wall = col(s.color);
    const roof = col(s.roof || '#50687c');
    const trim = col(s.trim || '#f0ece2');
    const plinth = col(s.plinth || '#d9d2c5');
    const seed = hashStr(s.id || s.name || 'building');
    const floors = Math.max(1, s.floors || 1);
    const floorH = h / floors;
    const flatRoof = s.flatRoof === true;

    b.box(x0 - 0.2, x1 + 0.2, 0, 0.8, z0 - 0.2, z1 + 0.2, plinth);
    b.box(x0, x1, 0.8, h, z0, z1, wall, { top: false });

    const faces = [
      { normal: [0, 0, 1], span: s.w, alongX: true, off: z1, out: 1, start: x0, side: 1 },
      { normal: [0, 0, -1], span: s.w, alongX: true, off: z0, out: -1, start: x0, side: 2 },
      { normal: [1, 0, 0], span: s.d, alongX: false, off: x1, out: 1, start: z0, side: 3 },
      { normal: [-1, 0, 0], span: s.d, alongX: false, off: x0, out: -1, start: z0, side: 4 }
    ];
    faces.forEach(function (face) { addFaceWindows(b, face, floors, floorH, seed, trim, null, 0); });

    for (let f = 1; f < floors; f++) {
      addBand(b, x0, x1, z0, z1, f * floorH, 0.38, 0.06, trim);
    }
    addCornerPiers(b, x0, x1, z0, z1, 0.8, h, trim);
    addDoor(b, s, x0, x1, z0, z1, floorH, trim, roof);

    let topY;
    if (flatRoof) {
      addBand(b, x0, x1, z0, z1, h - 0.04, 0.3, 0.18, trim);
      b.box(x0 - 0.55, x1 + 0.55, h, h + 0.55, z0 - 0.55, z1 + 0.55, roof, { bottom: true });
      if (s.roofBox !== false && s.w > 14 && s.d > 12) {
        const rw = Math.min(s.w * 0.2, 6);
        const rd = Math.min(s.d * 0.28, 5);
        const rcx = x0 + 2.4 + rw / 2;
        const rcz = z0 + 2.4 + rd / 2;
        b.box(rcx - rw / 2, rcx + rw / 2, h + 0.55, h + 2.55, rcz - rd / 2, rcz + rd / 2, shade(roof, 0.94));
      }
      topY = h + 0.55;
    } else {
      const ridgeH = clamp(Math.min(s.w, s.d) * 0.16, 1.1, 3.8);
      addBand(b, x0, x1, z0, z1, h + 0.04, 0.3, 0.26, trim);
      addHipRoof(b, x0, x1, z0, z1, h + 0.22, ridgeH, roof, clamp(Math.min(s.w, s.d) * 0.03, 0.35, 0.8));
      topY = h + 0.22 + ridgeH;
    }

    const c = {
      name: s.name,
      use: s.use || '',
      minX: x0, maxX: x1, minZ: z0, maxZ: z1,
      h: topY,
      floors: floors,
      height: h,
      w: s.w, d: s.d
    };
    colliders.push(c);

    if (s.label !== false) {
      labels.push({ text: s.name, pos: [s.x, topY + 1.6, s.z], el: null, owner: c });
    }
  }

  // 南门大厅：橙色砖墙 + 中央拱门 + 白色顶层 + 蓝灰色屋顶
  function addArchGate(b, s) {
    const x0 = s.x - s.w / 2, x1 = s.x + s.w / 2;
    const z0 = s.z - s.d / 2, z1 = s.z + s.d / 2;
    const cx = s.x, cz = s.z;
    const H = s.height;
    const wall = col(s.color);
    const roof = col(s.roof || '#50687c');
    const trim = col(s.trim || '#f0ece2');
    const plinth = col(s.plinth || '#d9d2c5');
    const seed = hashStr(s.id || 'arch-gate');
    const baseFloors = Math.max(1, s.baseFloors || (s.floors ? s.floors - 1 : 3));
    const whiteBase = H - 3.8;
    const floorH = whiteBase / baseFloors;
    const openW = s.archWidth || 17;
    const spring = s.archSpring || 9.0;
    const rise = s.archRise || 3.4;
    const R = openW / 2;
    const openL = cx - R, openR = cx + R;
    const archTop = spring + rise;

    function archY(x) {
      const q = 1 - Math.pow(clamp((x - cx) / R, -1, 1), 2);
      return spring + rise * Math.sqrt(Math.max(0, q));
    }

    // 两侧基座和砖墙
    b.box(x0 - 0.2, openL, 0, 0.8, z0 - 0.2, z1 + 0.2, plinth);
    b.box(openR, x1 + 0.2, 0, 0.8, z0 - 0.2, z1 + 0.2, plinth);
    b.box(x0, openL, 0.8, whiteBase, z0, z1, wall, { top: false });
    b.box(openR, x1, 0.8, whiteBase, z0, z1, wall, { top: false });

    // 拱门上方：只保留前后两片砖墙，通道顶部另做平滑的白色拱顶
    const N = 28;
    for (let i = 0; i < N; i++) {
      const xa = openL + (openR - openL) * (i / N);
      const xb = openL + (openR - openL) * ((i + 1) / N);
      const ya = archY(xa), yb = archY(xb);
      b.quad([xa, ya, z1], [xb, yb, z1], [xb, whiteBase, z1], [xa, whiteBase, z1], [0, 0, 1], wall);
      b.quad([xb, yb, z0], [xa, ya, z0], [xa, whiteBase, z0], [xb, whiteBase, z0], [0, 0, -1], wall);
    }

    const gateFaces = [
      { normal: [0, 0, 1], span: s.w, alongX: true, off: z1, out: 1, start: x0, side: 1 },
      { normal: [0, 0, -1], span: s.w, alongX: true, off: z0, out: -1, start: x0, side: 2 },
      { normal: [1, 0, 0], span: s.d, alongX: false, off: x1, out: 1, start: z0, side: 3 },
      { normal: [-1, 0, 0], span: s.d, alongX: false, off: x0, out: -1, start: z0, side: 4 }
    ];
    const skipOpening = function (info) {
      if (info.side !== 1 && info.side !== 2) return false;
      if (info.c2 < openL - 0.25 || info.a > openR + 0.25) return false;
      if (info.yb < archTop + 0.45) return true;
      if (info.f === baseFloors - 1 && Math.abs(info.center - cx) < 4.2) return true;
      return false;
    };

    gateFaces.forEach(function (face) {
      addFaceWindows(b, face, baseFloors, floorH, seed, trim, skipOpening, 0);
    });

    function gateBand(y, full) {
      const th = 0.38, pr = 0.07;
      const ya = y - th / 2, yb = y + th / 2;
      if (full) {
        addBand(b, x0, x1, z0, z1, y, th, pr, trim);
        return;
      }
      // 东西两侧整条
      b.box(x1, x1 + pr, ya, yb, z0 - pr, z1 + pr, trim, { bottom: true });
      b.box(x0 - pr, x0, ya, yb, z0 - pr, z1 + pr, trim, { bottom: true });
      // 前后两侧只做拱门左右两段
      b.box(x0 - pr, openL, ya, yb, z1, z1 + pr, trim, { bottom: true });
      b.box(openR, x1 + pr, ya, yb, z1, z1 + pr, trim, { bottom: true });
      b.box(x0 - pr, openL, ya, yb, z0 - pr, z0, trim, { bottom: true });
      b.box(openR, x1 + pr, ya, yb, z0 - pr, z0, trim, { bottom: true });
    }

    for (let f = 1; f < baseFloors; f++) {
      const y = f * floorH;
      gateBand(y, y >= archTop + 0.45);
    }
    gateBand(whiteBase, true);
    gateBand(H - 0.06, true);
    addCornerPiers(b, x0, x1, z0, z1, 0.8, whiteBase, trim);

    // 白色顶层
    b.box(x0, x1, whiteBase, H, z0, z1, trim, { top: false });
    gateFaces.forEach(function (face) {
      addFaceWindows(b, face, 1, H - whiteBase, hashStr(s.id + '-top'), trim, null, whiteBase);
    });

    // 白蓝色小坡屋顶
    const ridgeH = 1.25;
    addHipRoof(b, x0, x1, z0, z1, H + 0.2, ridgeH, roof, 0.8);
    const topY = H + 0.2 + ridgeH;

    // 白色拱形饰边（南北两面）
    const TT = 0.8;
    for (let face = 0; face < 2; face++) {
      const zz = face === 0 ? z1 + 0.055 : z0 - 0.055;
      const nn = face === 0 ? [0, 0, 1] : [0, 0, -1];
      for (let i = 0; i < N; i++) {
        const xa = openL + (openR - openL) * (i / N);
        const xb = openL + (openR - openL) * ((i + 1) / N);
        const ya = archY(xa), yb = archY(xb);
        b.quad([xa, ya, zz], [xb, yb, zz], [xb, yb + TT, zz], [xa, ya + TT, zz], nn, trim);
      }
      // 下垂的竖向门套
      b.quad([openL - 0.18, 0.8, zz], [openL + 0.18, 0.8, zz], [openL + 0.18, spring, zz], [openL - 0.18, spring, zz], nn, trim);
      b.quad([openR - 0.18, 0.8, zz], [openR + 0.18, 0.8, zz], [openR + 0.18, spring, zz], [openR - 0.18, spring, zz], nn, trim);
    }

    // 拱顶白色吊顶（让通道内部有连续的弧形顶）
    for (let i = 0; i < N; i++) {
      const xa = openL + (openR - openL) * (i / N);
      const xb = openL + (openR - openL) * ((i + 1) / N);
      const ya = archY(xa) - 0.035, yb = archY(xb) - 0.035;
      b.quad([xa, ya, z0], [xb, yb, z0], [xb, yb, z1], [xa, ya, z1], [0, 1, 0], trim);
    }

    // 门洞上方的圆形校徽（简化圆盘）
    const discZ = z1 + 0.09;
    const discY = archTop + 2.6, discR = 1.25;
    for (let i = 0; i < 24; i++) {
      const a0 = (i / 24) * Math.PI * 2, a1 = ((i + 1) / 24) * Math.PI * 2;
      const p0 = [cx + Math.cos(a0) * discR, discY + Math.sin(a0) * discR, discZ];
      const p1 = [cx + Math.cos(a1) * discR, discY + Math.sin(a1) * discR, discZ];
      b.tri([cx, discY, discZ], p0, p1, trim, [0, 0, 1]);
    }
    for (let i = 0; i < 18; i++) {
      const a0 = (i / 18) * Math.PI * 2, a1 = ((i + 1) / 18) * Math.PI * 2;
      const p0 = [cx + Math.cos(a0) * discR * 0.58, discY + Math.sin(a0) * discR * 0.58, discZ + 0.01];
      const p1 = [cx + Math.cos(a1) * discR * 0.58, discY + Math.sin(a1) * discR * 0.58, discZ + 0.01];
      b.tri([cx, discY, discZ + 0.01], p0, p1, col('#6d8f9e'), [0, 0, 1]);
    }

    // 屋顶上的校名金属架位置（文字纹理在渲染阶段叠加）
    const signH = 2.8;
    const signAspect = (window.CAMPUS_SIGN && window.CAMPUS_SIGN.width && window.CAMPUS_SIGN.height)
      ? window.CAMPUS_SIGN.width / window.CAMPUS_SIGN.height : 7.826;
    const signW = Math.min(24, s.w * 0.58, signH * signAspect);
    adminSignSpec = {
      cx: cx,
      cy: topY + 2.05,
      cz: z1 + 0.55,
      width: signW,
      height: signH,
      topY: topY
    };
    addGateSignFrame(b, adminSignSpec);

    const cUpper = {
      name: s.name, use: s.use || '', minX: openL, maxX: openR, minZ: z0, maxZ: z1,
      minY: archTop, h: topY, floors: s.floors || (baseFloors + 1), height: H, w: s.w, d: s.d
    };
    colliders.push(cUpper);
    colliders.push({
      name: s.name, use: s.use || '', minX: x0, maxX: openL, minZ: z0, maxZ: z1,
      h: topY, floors: s.floors || (baseFloors + 1), height: H, w: openL - x0, d: s.d, notPickable: true
    });
    colliders.push({
      name: s.name, use: s.use || '', minX: openR, maxX: x1, minZ: z0, maxZ: z1,
      h: topY, floors: s.floors || (baseFloors + 1), height: H, w: x1 - openR, d: s.d, notPickable: true
    });

    if (s.label !== false) {
      labels.push({ text: s.name, pos: [cx, topY + 3.7, cz], el: null, owner: cUpper });
    }
  }

  function addGateSignFrame(b, spec) {
    const x0 = spec.cx - spec.width / 2, x1 = spec.cx + spec.width / 2;
    const y0 = spec.cy - spec.height / 2, y1 = spec.cy + spec.height / 2;
    const zf = spec.cz - 0.10;
    const metal = col('#3b444c');
    b.box(x0 - 0.25, x1 + 0.25, y0 - 0.08, y0 + 0.08, zf - 0.10, zf + 0.02, metal);
    b.box(x0 - 0.25, x1 + 0.25, y1 - 0.08, y1 + 0.08, zf - 0.10, zf + 0.02, metal);
    [x0, spec.cx, x1].forEach(function (x) {
      b.box(x - 0.06, x + 0.06, y0 - 0.35, y1 + 0.18, zf - 0.08, zf + 0.01, metal);
    });
    [x0 + spec.width * 0.16, spec.cx, x1 - spec.width * 0.16].forEach(function (x) {
      b.box(x - 0.07, x + 0.07, spec.topY - 0.15, y0 + 0.15, spec.cz - 0.42, spec.cz - 0.28, metal);
    });
  }

  // ---------------- 假山、太阳能板 ----------------
  const ICO = (function () {
    const t = (1 + Math.sqrt(5)) / 2;
    const raw = [
      [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
      [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
      [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]
    ];
    const verts = raw.map(function (v) { return normalize3(v); });
    const faces = [
      [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
      [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
      [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]
    ];
    return { verts: verts, faces: faces };
  })();

  function addIcoBlob(b, cx, cy, cz, rx, ry, rz, color, rot) {
    const cr = Math.cos(rot || 0), sr = Math.sin(rot || 0);
    for (const f of ICO.faces) {
      const p = f.map(function (i) {
        const v = ICO.verts[i];
        const x = v[0] * cr + v[2] * sr;
        const z = -v[0] * sr + v[2] * cr;
        return [cx + x * rx, cy + v[1] * ry, cz + z * rz];
      });
      b.tri(p[0], p[1], p[2], color);
    }
  }

  function addRockery(b, rk) {
    for (const r of rk.rocks) {
      addIcoBlob(b, r.x, r.ry * 0.72, r.z, r.rx, r.ry, r.rz, col(r.color), r.rot);
    }
    const c = rk.collider;
    colliders.push({
      name: '假山', use: '景观假山', kind: 'landmark', floors: null,
      height: c.h, h: c.h,
      minX: c.minX, maxX: c.maxX, minZ: c.minZ, maxZ: c.maxZ,
      w: c.maxX - c.minX, d: c.maxZ - c.minZ
    });
  }

  function addCylinder(b, cx, cz, y0, y1, r0, r1, seg, color) {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const x0 = cx + Math.cos(a0) * r0, z0 = cz + Math.sin(a0) * r0;
      const x1 = cx + Math.cos(a1) * r0, z1 = cz + Math.sin(a1) * r0;
      const x2 = cx + Math.cos(a1) * r1, z2 = cz + Math.sin(a1) * r1;
      const x3 = cx + Math.cos(a0) * r1, z3 = cz + Math.sin(a0) * r1;
      const n = normalize3([Math.cos((a0 + a1) / 2), 0, Math.sin((a0 + a1) / 2)]);
      b.quad([x0, y0, z0], [x1, y0, z1], [x2, y1, z2], [x3, y1, z3], n, color);
    }
  }

  function addDiscY(b, cx, cz, y, r, seg, color, normal) {
    const n = normal || [0, 1, 0];
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const p0 = [cx + Math.cos(a0) * r, y, cz + Math.sin(a0) * r];
      const p1 = [cx + Math.cos(a1) * r, y, cz + Math.sin(a1) * r];
      b.tri([cx, y, cz], p0, p1, color, n);
    }
  }

  // ---------------- 纯几何地面工具 ----------------
  // 不再使用卫星底图；地面由以下程序化几何拼成。像素坐标只作为与资料一致的定位网格。
  function gRect(b, x0, y0, x1, y1, y, color) {
    const ax = gX(x0), bx = gX(x1), az = gZ(y0), bz = gZ(y1);
    b.quad([ax, y, az], [bx, y, az], [bx, y, bz], [ax, y, bz], [0, 1, 0], color);
  }

  function gRectW(b, x0, x1, z0, z1, y, color) {
    b.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [0, 1, 0], color);
  }

  // 校内沥青车行路（带浅色路缘）
  function gAsphaltRect(b, x0, y0, x1, y1) {
    // 略高于铺装广场，避免新旧地面共面闪烁
    gRect(b, x0 - 2, y0 - 2, x1 + 2, y1 + 2, 0.043, col('#aaa59a'));
    gRect(b, x0, y0, x1, y1, 0.050, col('#44484c'));
  }

  function gPolyW(b, pts, y, color) {
    if (!pts || pts.length < 3) return;
    let cx = 0, cz = 0;
    for (const p of pts) { cx += p[0]; cz += p[1]; }
    cx /= pts.length; cz /= pts.length;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], c = pts[(i + 1) % pts.length];
      b.tri([cx, y, cz], [a[0], y, a[1]], [c[0], y, c[1]], color, [0, 1, 0]);
    }
  }

  function gPoly(b, ptsPx, y, color) {
    gPolyW(b, ptsPx.map(function (p) { return [gX(p[0]), gZ(p[1])]; }), y, color);
  }

  function gRibbon(b, pts, width, y, color, round) {
    if (!pts || pts.length < 2) return;
    const w2 = width / 2;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i], p1 = pts[i + 1];
      const dx = p1.x - p0.x, dz = p1.z - p0.z;
      const len = Math.hypot(dx, dz);
      if (len < 1e-4) continue;
      const nx = -dz / len * w2, nz = dx / len * w2;
      b.quad(
        [p0.x + nx, y, p0.z + nz], [p1.x + nx, y, p1.z + nz],
        [p1.x - nx, y, p1.z - nz], [p0.x - nx, y, p0.z - nz],
        [0, 1, 0], color
      );
    }
    if (round) {
      for (const p of pts) addDiscY(b, p.x, p.z, y, w2, 10, color, [0, 1, 0]);
    }
  }

  function gLineW(b, ax, az, bx, bz, width, y, color) {
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
    if (len < 1e-5) return;
    const nx = -dz / len * width / 2, nz = dx / len * width / 2;
    b.quad([ax + nx, y, az + nz], [bx + nx, y, bz + nz], [bx - nx, y, bz - nz], [ax - nx, y, az - nz], [0, 1, 0], color);
  }

  function gRing(b, cx, cz, r0, r1, y, color, seg) {
    for (let i = 0; i < seg; i++) {
      const a0 = i / seg * Math.PI * 2, a1 = (i + 1) / seg * Math.PI * 2;
      const o0x = cx + Math.cos(a0) * r0, o0z = cz + Math.sin(a0) * r0;
      const o1x = cx + Math.cos(a1) * r0, o1z = cz + Math.sin(a1) * r0;
      const i0x = cx + Math.cos(a0) * r1, i0z = cz + Math.sin(a0) * r1;
      const i1x = cx + Math.cos(a1) * r1, i1z = cz + Math.sin(a1) * r1;
      b.quad([o0x, y, o0z], [o1x, y, o1z], [i1x, y, i1z], [i0x, y, i0z], [0, 1, 0], color);
    }
  }

  function gDashed(b, x0, z0, x1, z1, width, y, color, dash, gap) {
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
    if (len < 1e-4) return;
    const ux = dx / len, uz = dz / len;
    let d = 0;
    while (d < len) {
      const e = Math.min(len, d + dash);
      gLineW(b, x0 + ux * d, z0 + uz * d, x0 + ux * e, z0 + uz * e, width, y, color);
      d += dash + gap;
    }
  }

  function gStadiumPts(cx, cz, R, halfS, arcSeg) {
    const pts = [];
    for (let i = 0; i <= arcSeg; i++) {
      const a = Math.PI * i / arcSeg;
      pts.push([cx + Math.cos(a) * R, cz - halfS - Math.sin(a) * R]);
    }
    for (let i = 0; i <= arcSeg; i++) {
      const a = Math.PI - Math.PI * i / arcSeg;
      pts.push([cx + Math.cos(a) * R, cz + halfS + Math.sin(a) * R]);
    }
    return pts;
  }

  function gStadiumRing(b, cx, cz, outerR, innerR, halfS, y, color, arcSeg) {
    const o = gStadiumPts(cx, cz, outerR, halfS, arcSeg);
    const n = gStadiumPts(cx, cz, innerR, halfS, arcSeg);
    for (let i = 0; i < o.length; i++) {
      const j = (i + 1) % o.length;
      b.quad(
        [o[i][0], y, o[i][1]], [o[j][0], y, o[j][1]],
        [n[j][0], y, n[j][1]], [n[i][0], y, n[i][1]],
        [0, 1, 0], color
      );
    }
    return o;
  }

  function pointInPoly(x, z, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i].x, zi = pts[i].z;
      const xj = pts[j].x, zj = pts[j].z;
      if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) inside = !inside;
    }
    return inside;
  }

  // 用户标注的花园：石子小路 + 四角亭
  function addGardenPaths(b, paths) {
    const edgeColor = col('#a79d88');
    const mainColor = col('#d5cdbd');
    const pebbleCols = ['#b9af9c', '#c6bca8', '#ded6c6', '#a79e8b', '#cfc6b4', '#b1a793'];
    let seed = 20261218;
    const rnd = function () {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const edgeY = 0.076, mainY = 0.088, pebbleY = 0.101;

    for (const p of paths || []) {
      if (p.points) {
        gRibbon(b, p.points, p.width + 0.38, edgeY, edgeColor, true);
        gRibbon(b, p.points, p.width, mainY, mainColor, true);
        for (let i = 0; i < p.points.length - 1; i++) {
          const a = p.points[i], c = p.points[i + 1];
          const dx = c.x - a.x, dz = c.z - a.z;
          const len = Math.hypot(dx, dz);
          if (len < 1e-3) continue;
          const nx = -dz / len, nz = dx / len;
          const count = Math.max(2, Math.round(len * p.width * 0.55));
          for (let n = 0; n < count; n++) {
            const t = rnd();
            const lat = (rnd() - 0.5) * (p.width - 0.3);
            const x = a.x + dx * t + nx * lat;
            const z = a.z + dz * t + nz * lat;
            const r = 0.045 + rnd() * 0.075;
            addDiscY(b, x, z, pebbleY, r, 6, col(pebbleCols[Math.floor(rnd() * pebbleCols.length)]), [0, 1, 0]);
          }
        }
      } else if (p.polygon) {
        const poly = p.polygon;
        gPolyW(b, poly, edgeY, edgeColor);
        let cx = 0, cz = 0;
        for (const q of poly) { cx += q.x; cz += q.z; }
        cx /= poly.length; cz /= poly.length;
        const inner = poly.map(function (q) { return { x: cx + (q.x - cx) * 0.92, z: cz + (q.z - cz) * 0.92 }; });
        gPolyW(b, inner.map(function (q) { return [q.x, q.z]; }), mainY, mainColor);
        // 广场内的碎石
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (const q of inner) {
          minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x);
          minZ = Math.min(minZ, q.z); maxZ = Math.max(maxZ, q.z);
        }
        const area = (maxX - minX) * (maxZ - minZ);
        const count = Math.round(area * 0.6);
        let tries = 0, placed = 0;
        while (placed < count && tries < count * 8) {
          tries++;
          const x = minX + rnd() * (maxX - minX);
          const z = minZ + rnd() * (maxZ - minZ);
          if (!pointInPoly(x, z, inner)) continue;
          addDiscY(b, x, z, pebbleY, 0.045 + rnd() * 0.075, 6,
            col(pebbleCols[Math.floor(rnd() * pebbleCols.length)]), [0, 1, 0]);
          placed++;
        }
      }
    }
  }

  function addPavilion(b, pv) {
    if (!pv) return;
    const x = pv.x, z = pv.z;
    const baseHalf = pv.baseHalf;
    const ch = pv.columnHalf;
    const e = pv.eaveHalf;
    const eaveY = pv.eaveY, midHalf = pv.midHalf, midY = pv.midY, apexY = pv.apexY;
    const roofColor = col('#9b3f31');
    const roofDark = col('#7f3028');
    const trim = col('#eee9dc');
    const column = col('#7f3a2b');
    const beam = col('#8b3f30');
    const base = col('#d2cbbb');
    const gold = col('#caa856');

    // 台基和柱础
    b.box(x - baseHalf - 0.35, x + baseHalf + 0.35, 0.01, 0.08, z - baseHalf - 0.35, z + baseHalf + 0.35, col('#bdb5a3'));
    b.box(x - baseHalf, x + baseHalf, 0.08, 0.25, z - baseHalf, z + baseHalf, base);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const px = x + sx * ch, pz = z + sz * ch;
        b.box(px - 0.27, px + 0.27, 0.25, 0.46, pz - 0.27, pz + 0.27, trim);
        b.box(px - 0.15, px + 0.15, 0.46, 3.16, pz - 0.15, pz + 0.15, column);
      }
    }

    // 檐下额枋
    for (const sz of [-1, 1]) {
      b.box(x - ch - 0.2, x + ch + 0.2, 2.96, 3.2, z + sz * ch - 0.11, z + sz * ch + 0.11, beam);
    }
    for (const sx of [-1, 1]) {
      b.box(x + sx * ch - 0.11, x + sx * ch + 0.11, 2.96, 3.2, z - ch - 0.2, z + ch + 0.2, beam);
    }

    // 三面美人靠（南侧留出入口）
    function railSide(ax0, az0, ax1, az1) {
      const dx = ax1 - ax0, dz = az1 - az0, len = Math.hypot(dx, dz);
      const nx = -dz / len * 0.055, nz = dx / len * 0.055;
      for (const ry of [[0.83, 0.95], [1.22, 1.34]]) {
        b.quad([ax0 + nx, ry[0], az0 + nz], [ax1 + nx, ry[0], az1 + nz],
          [ax1 + nx, ry[1], az1 + nz], [ax0 + nx, ry[1], az0 + nz], undefined, beam);
        b.quad([ax0 - nx, ry[0], az0 - nz], [ax1 - nx, ry[0], az1 - nz],
          [ax1 - nx, ry[1], az1 - nz], [ax0 - nx, ry[1], az0 - nz], undefined, beam);
      }
    }
    railSide(x - ch, z - ch, x + ch, z - ch); // 北
    railSide(x - ch, z - ch, x - ch, z + ch); // 西
    railSide(x + ch, z - ch, x + ch, z + ch); // 东

    // 四角攒尖顶：下层檐 + 上层尖顶
    b.quad([x - e, eaveY, z + e], [x + e, eaveY, z + e], [x + midHalf, midY, z + midHalf], [x - midHalf, midY, z + midHalf], undefined, roofColor);
    b.quad([x + e, eaveY, z - e], [x - e, eaveY, z - e], [x - midHalf, midY, z - midHalf], [x + midHalf, midY, z - midHalf], undefined, roofColor);
    b.quad([x - e, eaveY, z - e], [x - e, eaveY, z + e], [x - midHalf, midY, z + midHalf], [x - midHalf, midY, z - midHalf], undefined, roofColor);
    b.quad([x + e, eaveY, z + e], [x + e, eaveY, z - e], [x + midHalf, midY, z - midHalf], [x + midHalf, midY, z + midHalf], undefined, roofColor);
    b.tri([x - midHalf, midY, z + midHalf], [x + midHalf, midY, z + midHalf], [x, apexY, z], roofColor);
    b.tri([x + midHalf, midY, z - midHalf], [x - midHalf, midY, z - midHalf], [x, apexY, z], roofColor);
    b.tri([x - midHalf, midY, z - midHalf], [x - midHalf, midY, z + midHalf], [x, apexY, z], roofColor);
    b.tri([x + midHalf, midY, z + midHalf], [x + midHalf, midY, z - midHalf], [x, apexY, z], roofColor);
    addBand(b, x - e, x + e, z - e, z + e, eaveY - 0.02, 0.22, 0.1, trim);
    // 宝顶
    addCylinder(b, x, z, apexY - 0.08, apexY + 0.42, 0.12, 0.045, 8, gold);
    addIcoBlob(b, x, apexY + 0.52, z, 0.23, 0.2, 0.23, gold, 0);

    const roofCollider = {
      name: '四角亭', use: '景观凉亭', kind: 'landmark', floors: null,
      height: apexY, h: apexY, minY: 3.35,
      minX: x - e, maxX: x + e, minZ: z - e, maxZ: z + e,
      w: e * 2, d: e * 2
    };
    colliders.push(roofCollider);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const px = x + sx * ch, pz = z + sz * ch;
        colliders.push({
          name: '四角亭', use: '景观凉亭', kind: 'landmark', floors: null,
          height: 3.2, h: 3.2,
          minX: px - 0.24, maxX: px + 0.24, minZ: pz - 0.24, maxZ: pz + 0.24,
          w: 0.48, d: 0.48, notPickable: true
        });
      }
    }
    labels.push({ text: '四角亭', pos: [x, apexY + 1.15, z], el: null, owner: roofCollider });
  }

  // 网球场/排球场外侧的深绿色铁网围栏（立柱/横杆为几何，网面使用程序生成的透明贴图）。
  function addFencePost(b, x, z, height, thick, color) {
    b.box(x - thick / 2, x + thick / 2, 0.02, height, z - thick / 2, z + thick / 2, color);
  }

  function pushFencePanelPx(ax, ay, bx, by, height) {
    const axw = gX(ax), azw = gZ(ay), bxw = gX(bx), bzw = gZ(by);
    const y0 = 0.06, y1 = height;
    const tile = 1.0;
    const len = Math.hypot(bxw - axw, bzw - azw);
    const u = len / tile, v = (y1 - y0) / tile;
    fencePanels.push(
      axw, y0, azw, 0, 0,
      bxw, y0, bzw, u, 0,
      bxw, y1, bzw, u, v,
      axw, y0, azw, 0, 0,
      bxw, y1, bzw, u, v,
      axw, y1, azw, 0, v
    );
  }

  function addFenceRun(b, ax, ay, bx, by, height) {
    const axw = gX(ax), azw = gZ(ay), bxw = gX(bx), bzw = gZ(by);
    const len = Math.hypot(bxw - axw, bzw - azw);
    if (len < 0.2) return;
    const frame = col('#2f4a3b');
    const base = col('#b9b4a7');
    pushFencePanelPx(ax, ay, bx, by, height);
    const horizontal = Math.abs(ay - by) < 1e-4;
    // 立柱
    const n = Math.max(1, Math.ceil(len / 4.2));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      addFencePost(b, axw + (bxw - axw) * t, azw + (bzw - azw) * t, height + 0.18, 0.095, frame);
    }
    // 顶部、底部横杆和混凝土基座
    if (horizontal) {
      const x0 = Math.min(axw, bxw), x1 = Math.max(axw, bxw), z = azw;
      b.box(x0, x1, height - 0.12, height + 0.02, z - 0.045, z + 0.045, frame);
      b.box(x0, x1, 0.5, 0.56, z - 0.04, z + 0.04, frame);
      b.box(x0, x1, 0.005, 0.20, z - 0.13, z + 0.13, base);
    } else {
      const z0 = Math.min(azw, bzw), z1 = Math.max(azw, bzw), x = axw;
      b.box(x - 0.045, x + 0.045, height - 0.12, height + 0.02, z0, z1, frame);
      b.box(x - 0.04, x + 0.04, 0.5, 0.56, z0, z1, frame);
      b.box(x - 0.13, x + 0.13, 0.005, 0.20, z0, z1, base);
    }
    // 碰撞体：把围网作为不可穿过、不可点选的边界
    const thick = 0.16;
    colliders.push({
      name: '球场围网', use: '网球场 / 排球场铁网', kind: 'fence', floors: null,
      height: Math.round(height), h: height,
      minX: Math.min(axw, bxw) - (horizontal ? 0 : thick),
      maxX: Math.max(axw, bxw) + (horizontal ? 0 : thick),
      minZ: Math.min(azw, bzw) - (horizontal ? thick : 0),
      maxZ: Math.max(azw, bzw) + (horizontal ? thick : 0),
      w: Math.abs(bxw - axw) + (horizontal ? 0 : thick * 2),
      d: Math.abs(bzw - azw) + (horizontal ? thick * 2 : 0),
      notPickable: true
    });
  }

  function addSportsFence(b) {
    // 含网球两片、排球两片的外圈：x 864..1014，y 522..615；西侧中央广场留一扇出入口。
    const x0 = 864, x1 = 1014, y0 = 522, y1 = 615;
    const gate0 = 566, gate1 = 576;
    const h = 3.6;
    addFenceRun(b, x0, y0, x1, y0, h);       // 北
    addFenceRun(b, x1, y0, x1, y1, h);       // 东
    addFenceRun(b, x1, y1, x0, y1, h);       // 南
    addFenceRun(b, x0, y0, x0, gate0, h);    // 西（北段）
    addFenceRun(b, x0, gate1, x0, y1, h);    // 西（南段）
    // 门柱
    const frame = col('#2f4a3b');
    for (const gy of [gate0, gate1]) {
      addFencePost(b, gX(x0), gZ(gy), h + 0.38, 0.2, frame);
    }
  }

  // D/C/B 宿舍区的砖砌围墙（浅色压顶，按通道位置留门洞）
  function addDormWalls(b) {
    const brick = col('#b85b3b');
    const cap = col('#eee9dc');
    const plinth = col('#cdc6b6');
    const iron = col('#2f3b36');
    const H = 2.2, T = 0.28, B = 0.42;
    // 铁艺围栏：低砖墙基座 + 砖柱 + 深色竖向铁栏/横杆，代替原来的通高实心砖墙。
    function ironH(x0, x1, z) {
      b.box(x0, x1, B + 0.09, B + 0.15, z - 0.032, z + 0.032, iron);
      b.box(x0, x1, H - 0.08, H, z - 0.032, z + 0.032, iron);
      b.box(x0, x1, (B + H) / 2 - 0.025, (B + H) / 2 + 0.025, z - 0.03, z + 0.03, iron);
      const n = Math.max(2, Math.round((x1 - x0) / 0.32));
      for (let i = 0; i <= n; i++) {
        const xx = x0 + (x1 - x0) * i / n;
        b.box(xx - 0.025, xx + 0.025, B + 0.09, H - 0.02, z - 0.025, z + 0.025, iron);
      }
    }
    function ironV(x, z0, z1) {
      b.box(x - 0.032, x + 0.032, B + 0.09, B + 0.15, z0, z1, iron);
      b.box(x - 0.032, x + 0.032, H - 0.08, H, z0, z1, iron);
      b.box(x - 0.03, x + 0.03, (B + H) / 2 - 0.025, (B + H) / 2 + 0.025, z0, z1, iron);
      const n = Math.max(2, Math.round((z1 - z0) / 0.32));
      for (let i = 0; i <= n; i++) {
        const zz = z0 + (z1 - z0) * i / n;
        b.box(x - 0.025, x + 0.025, B + 0.09, H - 0.02, zz - 0.025, zz + 0.025, iron);
      }
    }
    function wallH(x0px, x1px, zpx) {
      const x0 = gX(x0px), x1 = gX(x1px), z = gZ(zpx);
      // 低砖墙 + 石质勒脚 + 浅色压顶
      b.box(x0, x1, 0.02, B, z - T / 2, z + T / 2, brick);
      b.box(x0 - 0.02, x1 + 0.02, 0.02, 0.20, z - T / 2 - 0.03, z + T / 2 + 0.03, plinth);
      b.box(x0 - 0.04, x1 + 0.04, B, B + 0.09, z - T / 2 - 0.05, z + T / 2 + 0.05, cap);
      ironH(x0, x1, z);
      colliders.push({
        name: '宿舍区围墙', use: 'D/C/B 宿舍区铁艺围栏', kind: 'wall', floors: null,
        height: 2.3, h: H,
        minX: x0 - 0.05, maxX: x1 + 0.05, minZ: z - T / 2 - 0.06, maxZ: z + T / 2 + 0.06,
        w: x1 - x0, d: T + 0.12, notPickable: true
      });
    }
    function wallV(xpx, z0px, z1px) {
      const x = gX(xpx), z0 = gZ(z0px), z1 = gZ(z1px);
      b.box(x - T / 2, x + T / 2, 0.02, B, z0, z1, brick);
      b.box(x - T / 2 - 0.03, x + T / 2 + 0.03, 0.02, 0.20, z0 - 0.02, z1 + 0.02, plinth);
      b.box(x - T / 2 - 0.05, x + T / 2 + 0.05, B, B + 0.09, z0 - 0.04, z1 + 0.04, cap);
      ironV(x, z0, z1);
      colliders.push({
        name: '宿舍区围墙', use: 'D/C/B 宿舍区铁艺围栏', kind: 'wall', floors: null,
        height: 2.3, h: H,
        minX: x - T / 2 - 0.06, maxX: x + T / 2 + 0.06, minZ: z0 - 0.05, maxZ: z1 + 0.05,
        w: T + 0.12, d: z1 - z0, notPickable: true
      });
    }
    function pier(px, py, h) {
      const x = gX(px), z = gZ(py), t = 0.56;
      b.box(x - t / 2, x + t / 2, 0.02, h, z - t / 2, z + t / 2, brick);
      b.box(x - t / 2 - 0.06, x + t / 2 + 0.06, h, h + 0.18, z - t / 2 - 0.06, z + t / 2 + 0.06, cap);
      colliders.push({
        name: '宿舍区围墙', use: 'D/C/B 宿舍区围墙', kind: 'wall', floors: null,
        height: h + 0.18, h: h + 0.18,
        minX: x - t / 2, maxX: x + t / 2, minZ: z - t / 2, maxZ: z + t / 2,
        w: t, d: t, notPickable: true
      });
    }
    // 用户黑线标注的范围：东侧围栏收回至 D/C/B 宿舍楼东墙线（约 x=531），
    // 只在楼与楼的间隙补铁艺围栏；宿舍楼本身作为东侧边界。
    // 三个楼间隙的围栏各留一扇双开铁艺门（与内部横路对齐）。
    const xW = 371, xE = 531, zN = 526, zS = 786;
    const gatePairs = [[530, 542], [610, 622], [704, 716]];
    wallV(xW, zN, zS);
    wallH(xW, xE, zN);
    wallH(xW, xE, zS);
    // 3号楼/宿舍D、宿舍D/C、宿舍C/B、宿舍B/南墙之间的东侧间隙围栏
    wallV(xE, zN, 530);
    wallV(xE, 542, 548);
    wallV(xE, 600, 610);
    wallV(xE, 622, 632);
    wallV(xE, 698, 704);
    wallV(xE, 716, 720);
    wallV(xE, 782, zS);
    for (const p of [[xW, zN], [xW, zS], [xE, zN], [xE, zS],
      [xE, 530], [xE, 542], [xE, 548], [xE, 600], [xE, 610], [xE, 622],
      [xE, 632], [xE, 698], [xE, 704], [xE, 716], [xE, 720], [xE, 782]]) {
      pier(p[0], p[1], H + 0.35);
    }
    pier(450, zN, H + 0.22);
    pier(450, zS, H + 0.22);
    pier(xW, 650, H + 0.22);
    pier(xW, 720, H + 0.22);
    // 双开铁艺门（向院内开启）
    for (const gate of gatePairs) {
      for (const zGate of gate) {
        const x0 = gX(xE), x1 = gX(525), zg = gZ(zGate);
        const xLo = Math.min(x0, x1), xHi = Math.max(x0, x1);
        b.box(xLo, xHi, 0.22, 0.30, zg - 0.035, zg + 0.035, iron);
        b.box(xLo, xHi, 2.02, 2.10, zg - 0.035, zg + 0.035, iron);
        const n = 12;
        for (let i = 0; i <= n; i++) {
          const xx = xLo + (xHi - xLo) * i / n;
          b.box(xx - 0.022, xx + 0.022, 0.22, 2.06, zg - 0.025, zg + 0.025, iron);
        }
      }
    }
  }

  function addFlagBed(b, fb) {
    const x = fb.x, z = fb.z, r = fb.radius, arm = fb.arm || 5.7;
    const rim = col('#ded6c6');
    const lawn = col('#3f5a2f');
    const armLawn = col('#3a532c');
    const red = col('#b13b31');
    const flowerCols = ['#b4342e', '#c84938', '#d58b2d', '#b53d53'];

    // 圆形石质花坛边和草坪
    addCylinder(b, x, z, 0.05, 0.42, r, r, 24, rim);
    addDiscY(b, x, z, 0.43, r, 24, rim, [0, 1, 0]);
    addCylinder(b, x, z, 0.43, 0.52, r * 0.9, r * 0.9, 24, lawn);
    addDiscY(b, x, z, 0.53, r * 0.9, 24, lawn, [0, 1, 0]);

    // 十字形花坛的四臂
    const armW = 1.45;
    b.box(x - arm - 0.12, x + arm + 0.12, 0.16, 0.36, z - armW / 2 - 0.12, z + armW / 2 + 0.12, rim);
    b.box(x - armW / 2 - 0.12, x + armW / 2 + 0.12, 0.16, 0.36, z - arm - 0.12, z + arm + 0.12, rim);
    b.box(x - arm, x + arm, 0.36, 0.5, z - armW / 2, z + armW / 2, armLawn);
    b.box(x - armW / 2, x + armW / 2, 0.36, 0.5, z - arm, z + arm, armLawn);

    // 中心红色花带
    addCylinder(b, x, z, 0.5, 0.66, 2.15, 2.15, 20, red);
    addDiscY(b, x, z, 0.67, 2.15, 20, red, [0, 1, 0]);
    addDiscY(b, x, z, 0.69, 0.85, 18, col('#4e6a36'), [0, 1, 0]);

    // 花带周围的小花丛
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      addIcoBlob(
        b, x + Math.cos(a) * 2.95, 0.7, z + Math.sin(a) * 2.95,
        0.42, 0.19, 0.42, col(flowerCols[i % flowerCols.length]), a
      );
    }

    // 旗杆和红旗
    addCylinder(b, x, z, 0.7, fb.poleHeight, 0.11, 0.075, 8, col('#e9e7e1'));
    addIcoBlob(b, x, fb.poleHeight + 0.1, z, 0.2, 0.2, 0.2, col('#d0af58'), 0);
    const fy0 = fb.poleHeight - 1.85, fy1 = fb.poleHeight - 0.15;
    const fx0 = x + 0.06, fx1 = x + 3.35;
    const waveZ = [z + 0.1, z + 0.32, z + 0.17, z + 0.36];
    for (let i = 0; i < 3; i++) {
      const xa = fx0 + (fx1 - fx0) * (i / 3);
      const xb = fx0 + (fx1 - fx0) * ((i + 1) / 3);
      b.quad([xa, fy0, waveZ[i]], [xb, fy0, waveZ[i + 1]], [xb, fy1, waveZ[i + 1]], [xa, fy1, waveZ[i]], [0, 0, 1], col('#c52d2b'));
    }

    const c = fb.collider;
    colliders.push({
      name: '升旗台', use: '中心花坛', kind: 'landmark', floors: null,
      height: c.height, h: c.h,
      minX: c.minX, maxX: c.maxX, minZ: c.minZ, maxZ: c.maxZ,
      w: c.maxX - c.minX, d: c.maxZ - c.minZ
    });
  }

  function addTree(b, t) {
    const seed = hash32(Math.round(t.x * 10), Math.round(t.z * 10), 23, 11);
    const rnd = function (n) { return hash32(seed, n, 3, 7) / 4294967296; };
    const s = 0.82 + rnd(1) * 0.38;
    const greens = ['#2f4a29', '#36552e', '#2b4326', '#3a5b31', '#304e2a'];

    addCylinder(b, t.x, t.z, 0, 2.9 * s, 0.22 * s, 0.16 * s, 6, col('#4a3a2b'));

    addIcoBlob(
      b, t.x, 4.05 * s, t.z,
      2.35 * s, 1.65 * s, 2.15 * s,
      col(greens[seed % greens.length]), rnd(2) * 6.28
    );
    addIcoBlob(
      b, t.x + (rnd(3) - 0.5) * 1.5 * s, 5.2 * s, t.z + (rnd(4) - 0.5) * 1.4 * s,
      1.85 * s, 1.45 * s, 1.75 * s,
      col(greens[(seed + 1) % greens.length]), rnd(5) * 6.28
    );
    addIcoBlob(
      b, t.x + (rnd(6) - 0.5) * 1.1 * s, 6.15 * s, t.z + (rnd(7) - 0.5) * 1.1 * s,
      1.35 * s, 1.2 * s, 1.35 * s,
      col(greens[(seed + 2) % greens.length]), rnd(8) * 6.28
    );
  }

  function gRibbonPx(b, ptsPx, width, y, color, round) {
    gRibbon(b, ptsPx.map(function (p) { return { x: gX(p[0]), z: gZ(p[1]) }; }), width, y, color, round);
  }

  function gPathPx(b, ptsPx, width, color, edge, y) {
    gRibbonPx(b, ptsPx, width + 0.4, y - 0.006, edge, true);
    gRibbonPx(b, ptsPx, width, y, color, true);
  }

  // 外侧四条城市道路：纯几何路面、人行道、车道线
  function addOuterRoads(b) {
    const asphalt = col('#44484c');
    const sidewalk = col('#b8b4a8');
    const edge = col('#e8e4d8');
    const yellow = col('#d0b05a');
    const white = col('#eeebe0');
    const X0 = -180, X1 = 1780, Z0 = -150, Z1 = 1530;
    const roads = [
      { dir: 'h', c: 70, w: 62, y: 0.060 },
      { dir: 'h', c: 1062, w: 66, y: 0.061 },
      { dir: 'v', c: 321, w: 48, y: 0.058 },
      { dir: 'v', c: 1361, w: 54, y: 0.059 }
    ];
    for (const r of roads) {
      if (r.dir === 'h') {
        gRect(b, X0, r.c - r.w / 2 - 5, X1, r.c + r.w / 2 + 5, 0.048, sidewalk);
        gRect(b, X0, r.c - r.w / 2, X1, r.c + r.w / 2, r.y, asphalt);
        const zc = gZ(r.c), hw = r.w * PIXEL_SIZE / 2;
        const ax = gX(X0), bx = gX(X1);
        // 双黄中线
        gLineW(b, ax, zc - 0.18, bx, zc - 0.18, 0.12, r.y + 0.012, yellow);
        gLineW(b, ax, zc + 0.18, bx, zc + 0.18, 0.12, r.y + 0.012, yellow);
        // 白色虚线车道线
        gDashed(b, ax, zc - hw / 2, bx, zc - hw / 2, 0.13, r.y + 0.012, white, 4.0, 6.0);
        gDashed(b, ax, zc + hw / 2, bx, zc + hw / 2, 0.13, r.y + 0.012, white, 4.0, 6.0);
        // 边线
        gLineW(b, ax, zc - hw + 0.55, bx, zc - hw + 0.55, 0.12, r.y + 0.012, edge);
        gLineW(b, ax, zc + hw - 0.55, bx, zc + hw - 0.55, 0.12, r.y + 0.012, edge);
        // 南侧大道学校入口斑马线
        if (Math.abs(r.c - 1062) < 2) {
          for (let z = r.c - r.w / 2 + 5; z < r.c + r.w / 2 - 4; z += 6) {
            gRect(b, 786, z, 820, z + 2.6, r.y + 0.015, white);
          }
        }
      } else {
        gRect(b, r.c - r.w / 2 - 5, Z0, r.c + r.w / 2 + 5, Z1, 0.049, sidewalk);
        gRect(b, r.c - r.w / 2, Z0, r.c + r.w / 2, Z1, r.y, asphalt);
        const xc = gX(r.c), hw = r.w * PIXEL_SIZE / 2;
        const az = gZ(Z0), bz = gZ(Z1);
        gLineW(b, xc - 0.18, az, xc - 0.18, bz, 0.12, r.y + 0.012, yellow);
        gLineW(b, xc + 0.18, az, xc + 0.18, bz, 0.12, r.y + 0.012, yellow);
        gDashed(b, xc - hw / 2, az, xc - hw / 2, bz, 0.13, r.y + 0.012, white, 4.0, 6.0);
        gDashed(b, xc + hw / 2, az, xc + hw / 2, bz, 0.13, r.y + 0.012, white, 4.0, 6.0);
        gLineW(b, xc - hw + 0.55, az, xc - hw + 0.55, bz, 0.12, r.y + 0.012, edge);
        gLineW(b, xc + hw - 0.55, az, xc + hw - 0.55, bz, 0.12, r.y + 0.012, edge);
      }
    }
  }

  function gTennisCourt(b, px, py) {
    const cx = gX(px), cz = gZ(py);
    const halfW = 10.97 / 2, halfL = 23.77 / 2;
    const surface = col('#375980');
    const line = col('#f2efe5');
    gRectW(b, cx - halfW, cx + halfW, cz - halfL, cz + halfL, 0.060, surface);
    const yLine = 0.076;
    // 双打边线/底线
    gLineW(b, cx - halfW, cz - halfL, cx + halfW, cz - halfL, 0.07, yLine, line);
    gLineW(b, cx - halfW, cz + halfL, cx + halfW, cz + halfL, 0.07, yLine, line);
    gLineW(b, cx - halfW, cz - halfL, cx - halfW, cz + halfL, 0.07, yLine, line);
    gLineW(b, cx + halfW, cz - halfL, cx + halfW, cz + halfL, 0.07, yLine, line);
    // 单打边线
    for (const sx of [-1, 1]) {
      gLineW(b, cx + sx * 4.115, cz - halfL, cx + sx * 4.115, cz + halfL, 0.055, yLine, line);
    }
    // 发球线和中线
    for (const sz of [-1, 1]) {
      gLineW(b, cx - 4.115, cz + sz * 6.4, cx + 4.115, cz + sz * 6.4, 0.055, yLine, line);
    }
    gLineW(b, cx, cz - 6.4, cx, cz + 6.4, 0.055, yLine, line);
    for (const sx of [-1, 1]) {
      gLineW(b, cx + sx * halfW, cz, cx + sx * (halfW - 0.25), cz, 0.055, yLine, line);
    }
    // 球网
    const netHalf = 6.4;
    b.box(cx - netHalf, cx + netHalf, 0.06, 0.9, cz - 0.025, cz + 0.025, col('#2f3439'));
    b.box(cx - netHalf, cx + netHalf, 0.86, 0.96, cz - 0.04, cz + 0.04, col('#eeeae0'));
    for (const sx of [-1, 1]) {
      addCylinder(b, cx + sx * netHalf, cz, 0.06, 1.08, 0.055, 0.04, 6, col('#e8e5dc'));
    }
  }

  function gVolleyballCourt(b, px, py) {
    const cx = gX(px), cz = gZ(py);
    const halfW = 4.5, halfL = 9.0;
    const surface = col('#b36b50');
    const line = col('#f2efe5');
    gRectW(b, cx - halfW, cx + halfW, cz - halfL, cz + halfL, 0.060, surface);
    const yLine = 0.076;
    gLineW(b, cx - halfW, cz - halfL, cx + halfW, cz - halfL, 0.075, yLine, line);
    gLineW(b, cx - halfW, cz + halfL, cx + halfW, cz + halfL, 0.075, yLine, line);
    gLineW(b, cx - halfW, cz - halfL, cx - halfW, cz + halfL, 0.075, yLine, line);
    gLineW(b, cx + halfW, cz - halfL, cx + halfW, cz + halfL, 0.075, yLine, line);
    gLineW(b, cx - halfW, cz, cx + halfW, cz, 0.065, yLine, line);
    // 网
    const netHalf = halfW + 0.3;
    b.box(cx - netHalf, cx + netHalf, 0.06, 2.35, cz - 0.025, cz + 0.025, col('#d6d4ce'));
    b.box(cx - netHalf, cx + netHalf, 2.30, 2.43, cz - 0.04, cz + 0.04, col('#f4f1e8'));
    for (const sx of [-1, 1]) {
      addCylinder(b, cx + sx * netHalf, cz, 0.06, 2.46, 0.06, 0.045, 6, col('#dad7cf'));
    }
  }

  function gBasketballCourt(b, px, py) {
    const cx = gX(px), cz = gZ(py);
    const halfW = 7.5, halfL = 14;
    const surface = col('#5a7864');
    const keyColor = col('#b65e46');
    const line = col('#f1eee5');
    const yLine = 0.079;
    gRectW(b, cx - halfW, cx + halfW, cz - halfL, cz + halfL, 0.060, surface);
    // 罚球区（限制区）
    for (const sz of [-1, 1]) {
      const z0 = cz + sz * halfL;
      const z1 = z0 - sz * 5.8;
      gRectW(b, cx - 2.45, cx + 2.45, Math.min(z0, z1), Math.max(z0, z1), 0.063, keyColor);
      gLineW(b, cx - 2.45, z0, cx - 2.45, z1, 0.075, yLine, line);
      gLineW(b, cx + 2.45, z0, cx + 2.45, z1, 0.075, yLine, line);
      gLineW(b, cx - 2.45, z1, cx + 2.45, z1, 0.075, yLine, line);
      gRing(b, cx, z1, 1.84, 1.74, yLine, line, 24);
    }
    // 边界、中线、中圈
    gLineW(b, cx - halfW, cz - halfL, cx + halfW, cz - halfL, 0.075, yLine, line);
    gLineW(b, cx - halfW, cz + halfL, cx + halfW, cz + halfL, 0.075, yLine, line);
    gLineW(b, cx - halfW, cz - halfL, cx - halfW, cz + halfL, 0.075, yLine, line);
    gLineW(b, cx + halfW, cz - halfL, cx + halfW, cz + halfL, 0.075, yLine, line);
    gLineW(b, cx - halfW, cz, cx + halfW, cz, 0.075, yLine, line);
    gRing(b, cx, cz, 1.84, 1.74, yLine, line, 28);
    gRing(b, cx, cz, 0.28, 0.22, yLine, line, 18);

    // 篮板、篮圈、立柱
    const boardY0 = 2.9, boardY1 = 3.95, rimY = 3.05;
    for (const sz of [-1, 1]) {
      const baseline = cz + sz * halfL;
      const boardZ = baseline - sz * 1.2;
      const rimZ = baseline - sz * 1.575;
      const poleZ = baseline + sz * 1.0;
      addCylinder(b, cx, poleZ, 0.05, 3.6, 0.085, 0.06, 6, col('#454a50'));
      b.box(cx - 0.9, cx + 0.9, boardY0, boardY1, boardZ - 0.035, boardZ + 0.035, col('#e9e6dc'));
      b.box(cx - 0.55, cx - 0.45, 3.18, 3.78, boardZ - 0.06, boardZ - 0.035, col('#b65e46'));
      b.box(cx + 0.45, cx + 0.55, 3.18, 3.78, boardZ - 0.06, boardZ - 0.035, col('#b65e46'));
      b.box(cx - 0.55, cx + 0.55, 3.68, 3.78, boardZ - 0.06, boardZ - 0.035, col('#b65e46'));
      gRing(b, cx, rimZ, 0.23, 0.19, rimY, col('#d85d32'), 14);
      b.box(cx - 0.03, cx + 0.03, rimY - 0.03, rimY + 0.03, boardZ, rimZ, col('#d85d32'));
    }
  }

  function gParkingLot(b, x0, y0, x1, y1, stallCols, carCount, carSeed) {
    const asphalt = col('#4a4d50');
    const line = col('#e8e4d8');
    gRect(b, x0, y0, x1, y1, 0.036, asphalt);
    const lotW = x1 - x0, lotD = y1 - y0;
    const bayDepth = 12.5 / PIXEL_SIZE;
    const cw = lotW / stallCols;
    const lineY = 0.051;
    for (let i = 0; i <= stallCols; i++) {
      const x = x0 + i * cw;
      gLineW(b, gX(x), gZ(y0), gX(x), gZ(y0 + bayDepth), 0.09, lineY, line);
      gLineW(b, gX(x), gZ(y1), gX(x), gZ(y1 - bayDepth), 0.09, lineY, line);
    }
    for (const yy of [y0, y0 + bayDepth, y1 - bayDepth, y1]) {
      gLineW(b, gX(x0), gZ(yy), gX(x1), gZ(yy), 0.09, lineY, line);
    }
    const carColors = ['#d9d8d3', '#8b9096', '#a33f36', '#2f4e74', '#d0c9b9', '#495b6d', '#789a86', '#b7773e'];
    const carW = 1.8 / PIXEL_SIZE, carL = 4.35 / PIXEL_SIZE;
    for (let i = 0; i < carCount; i++) {
      const c = hash32(carSeed + i, 7, 13, 5);
      const bay = c % stallCols;
      const row = (c >> 8) & 1;
      const x = x0 + (bay + 0.5) * cw;
      const z = row === 0 ? y0 + bayDepth * 0.52 : y1 - bayDepth * 0.52;
      const w = gX(x), zz = gZ(z);
      const colr = col(carColors[(c >> 16) % carColors.length]);
      const body = col('#33363a');
      // 车身
      b.box(w - carW / 2, w + carW / 2, 0.34, 1.02, zz - carL / 2, zz + carL / 2, colr);
      // 车顶/车窗
      b.box(w - carW / 2 + 0.12, w + carW / 2 - 0.12, 1.02, 1.48, zz - carL / 2 + 0.7, zz + carL / 2 - 0.7, colr);
      b.box(w - carW / 2 + 0.135, w + carW / 2 - 0.135, 1.08, 1.39, zz - carL / 2 + 0.82, zz + carL / 2 - 0.82, col('#25313b'));
      // 车轮/底盘阴影
      b.box(w - carW / 2 + 0.08, w + carW / 2 - 0.08, 0.18, 0.35, zz - carL / 2 + 0.35, zz + carL / 2 - 0.35, body);
    }
  }

  function addGround(b) {
    const lawn = col('#627f50');
    const parkLawn = col('#657f55');
    const northField = col('#8f8e61');
    const roadSide = col('#b8b4a8');

    // 最外层大地
    b.quad([-950, -0.12, -950], [950, -0.12, -950], [950, -0.12, 950], [-950, -0.12, 950], [0, 1, 0], col('#7b8562'));

    // 校园用地与南侧公园草地
    gPoly(b, [[368, 918], [368, 250], [430, 120], [1240, 120], [1240, 918]], 0.000, lawn);
    gPoly(b, [[350, 1026], [1260, 1026], [1260, 918], [350, 918]], 0.004, parkLawn);

    // 北侧现状空地（干草地色块）
    gPoly(b, [[540, 120], [1240, 120], [1240, 418], [540, 418]], 0.006, northField);
    gPoly(b, [[368, 120], [540, 120], [540, 320], [368, 320]], 0.005, col('#85885c'));
    // 北侧空地种植条带
    for (let i = 0; i < 9; i++) {
      const x = 564 + i * 72;
      gRect(b, x, 150, x + 26, 398, 0.007, col(i % 2 ? '#85845a' : '#969367'));
    }

    // 南侧景观水系（两个池塘，中间为南北通道桥）
    const westPond = [[368, 957], [430, 940], [540, 934], [660, 939], [745, 952], [752, 977], [700, 995], [590, 1005], [470, 1004], [390, 990], [360, 975]];
    const eastPond = [[848, 952], [930, 938], [1040, 932], [1140, 938], [1230, 958], [1244, 982], [1200, 1004], [1090, 1010], [970, 1005], [885, 993], [845, 975]];
    gPoly(b, westPond, 0.016, col('#426873'));
    gPoly(b, eastPond, 0.016, col('#426873'));
    // 水面增亮带，避免大面积纯色
    gPoly(b, [[450, 962], [540, 950], [650, 953], [700, 965], [620, 980], [500, 982], [420, 975]], 0.018, col('#4b7580'));
    gPoly(b, [[900, 958], [1010, 948], [1140, 954], [1190, 968], [1110, 988], [990, 990], [890, 978]], 0.018, col('#4b7580'));

    // 公园步道
    const parkPathColor = col('#c9c1af');
    const parkEdge = col('#a49b87');
    gPathPx(b, [[390, 930], [470, 925], [560, 922], [640, 926], [720, 933], [780, 945]], 2.1, parkPathColor, parkEdge, 0.04);
    gPathPx(b, [[826, 945], [880, 933], [960, 925], [1040, 922], [1120, 928], [1200, 938], [1250, 952]], 2.1, parkPathColor, parkEdge, 0.04);
    gPathPx(b, [[380, 1011], [470, 1016], [560, 1019], [650, 1017], [740, 1011]], 1.9, parkPathColor, parkEdge, 0.04);
    gPathPx(b, [[850, 1011], [950, 1017], [1050, 1019], [1140, 1016], [1210, 1008]], 1.9, parkPathColor, parkEdge, 0.04);

    // 南门外主入口桥/通道
    gRect(b, 782, 918, 826, 1028, 0.070, col('#b8b09e'));
    gRect(b, 786, 918, 822, 1028, 0.078, col('#cfc7b5'));
    for (const xx of [780, 826]) {
      gRect(b, xx, 930, xx + 3.2, 1010, 0.085, col('#aaa18e'));
      b.box(gX(xx + 1.6), gX(xx + 1.6) + 0.22, 0.08, 0.95, gZ(930), gZ(1010), col('#d7d0c1'));
      b.box(gX(xx + 1.6) - 0.02, gX(xx + 1.6) + 0.24, 0.9, 1.02, gZ(930), gZ(1010), col('#ede7da'));
    }

    // 道路
    addOuterRoads(b);

    // 中央铺装、广场和步道
    const pave = col('#c7c0af');
    const paveLight = col('#cec7b7');
    gRect(b, 640, 830, 1004, 905, 0.04, pave);
    gRect(b, 756, 466, 876, 634, 0.041, pave);
    gRect(b, 772, 634, 836, 905, 0.042, paveLight);
    // 南北入口小段
    gRect(b, 786, 905, 822, 920, 0.041, paveLight);

    // 校内车行路：按用户黑线圈出的道路范围改为沥青路面
    // 北部东西路、东北南北路、教学区北侧东西路、汽修南侧路、教学/行政之间东西路、
    // 篮球场南侧路、行政楼前东西路、西侧南北路延伸及主线、东侧南北主线。
    gAsphaltRect(b, 537, 371, 1239, 397);
    gAsphaltRect(b, 1030, 397, 1052, 521);
    gAsphaltRect(b, 556, 627, 1034, 643);
    gAsphaltRect(b, 1048, 603, 1185, 618);
    gAsphaltRect(b, 556, 731, 1034, 753);
    gAsphaltRect(b, 1048, 776, 1194, 790);
    gAsphaltRect(b, 535, 852, 1034, 901);
    gAsphaltRect(b, 535, 801, 560, 901);
    gAsphaltRect(b, 537, 397, 557, 801);
    for (const yy of [530, 610, 704, 790]) {
      gAsphaltRect(b, 374, yy, 557, yy + 12);
    }
    gAsphaltRect(b, 1032, 521, 1050, 902);
    gAsphaltRect(b, 1008, 606, 1032, 618);
    // 沥青车行路的虚线中线
    gDashed(b, gX(547), gZ(397), gX(547), gZ(901), 0.13, 0.058, col('#e2ded3'), 3.2, 4.8);
    gDashed(b, gX(1041), gZ(397), gX(1041), gZ(902), 0.13, 0.058, col('#e2ded3'), 3.2, 4.8);
    gDashed(b, gX(537), gZ(384), gX(1239), gZ(384), 0.13, 0.058, col('#e2ded3'), 3.2, 4.8);
    gDashed(b, gX(556), gZ(635), gX(1034), gZ(635), 0.13, 0.058, col('#e2ded3'), 3.2, 4.8);
    gDashed(b, gX(1048), gZ(610), gX(1185), gZ(610), 0.13, 0.058, col('#e2ded3'), 3.2, 4.8);
    gDashed(b, gX(556), gZ(742), gX(1034), gZ(742), 0.13, 0.058, col('#e2ded3'), 3.2, 4.8);
    gDashed(b, gX(1048), gZ(783), gX(1194), gZ(783), 0.13, 0.058, col('#e2ded3'), 3.2, 4.8);
    gDashed(b, gX(535), gZ(876), gX(1034), gZ(876), 0.13, 0.058, col('#e2ded3'), 3.2, 4.8);

    // 建筑周边铺装
    for (const s of DATA.buildings || []) {
      const ex = 1.6;
      gRectW(b, s.x - s.w / 2 - ex, s.x + s.w / 2 + ex, s.z - s.d / 2 - ex, s.z + s.d / 2 + ex, 0.03, col('#bdb6a6'));
    }

    // 中央广场四角树池
    for (const tp of [[766, 478], [766, 622], [862, 478], [862, 622]]) {
      const tx = gX(tp[0]), tz = gZ(tp[1]);
      gRing(b, tx, tz, 1.0, 1.25, 0.047, col('#b2a58d'), 20);
      addDiscY(b, tx, tz, 0.048, 1.0, 20, col('#4f6e39'), [0, 1, 0]);
    }
    // 中央花坛广场的铺装环和十字花坛轴线强调
    if (DATA.flagBed) {
      const fb = DATA.flagBed;
      gRing(b, fb.x, fb.z, 8.4, 9.2, 0.045, col('#b7aa8e'), 36);
      gRing(b, fb.x, fb.z, 10.4, 10.7, 0.045, col('#b0a389'), 36);
      gRectW(b, fb.x - 0.7, fb.x + 0.7, fb.z - 7.5, fb.z + 7.5, 0.044, col('#bcae92'));
      gRectW(b, fb.x - 7.5, fb.x + 7.5, fb.z - 0.7, fb.z + 0.7, 0.044, col('#bcae92'));
    }

    // ---- 体育区 ----
    const trackCx = gX(657), trackCz = gZ(511);
    const trackR = 44.5, trackIn = 38.2, trackS = 11.5;
    gStadiumRing(b, trackCx, trackCz, trackR + 1.8, trackR, trackS, 0.044, col('#c5c0b3'), 24);
    gStadiumRing(b, trackCx, trackCz, trackR, trackIn, trackS, 0.052, col('#bf583b'), 24);
    for (let i = 1; i <= 5; i++) {
      const rr = trackR - i * 1.05;
      gStadiumRing(b, trackCx, trackCz, rr + 0.045, rr - 0.045, trackS, 0.068, col('#f0ece0'), 24);
    }
    gStadiumRing(b, trackCx, trackCz, trackIn + 0.07, trackIn - 0.07, trackS, 0.068, col('#f0ece0'), 24);
    gStadiumRing(b, trackCx, trackCz, trackR + 0.07, trackR - 0.07, trackS, 0.068, col('#f0ece0'), 24);
    gPolyW(b, gStadiumPts(trackCx, trackCz, trackIn, trackS, 24), 0.057, col('#527d46'));

    // 足球场草皮
    const pitchHalfW = 27, pitchHalfL = 37;
    gRectW(b, trackCx - pitchHalfW, trackCx + pitchHalfW, trackCz - pitchHalfL, trackCz + pitchHalfL, 0.061, col('#568349'));
    for (let i = 0; i < 8; i++) {
      const xa = trackCx - pitchHalfW + i * (pitchHalfW * 2 / 8);
      const xb = xa + pitchHalfW * 2 / 8;
      gRectW(b, xa, xb, trackCz - pitchHalfL, trackCz + pitchHalfL, 0.063, col(i % 2 ? '#5a884b' : '#538146'));
    }
    const yLine = 0.077;
    const white = col('#f1eee4');
    // 球场边线
    gLineW(b, trackCx - pitchHalfW, trackCz - pitchHalfL, trackCx + pitchHalfW, trackCz - pitchHalfL, 0.14, yLine, white);
    gLineW(b, trackCx - pitchHalfW, trackCz + pitchHalfL, trackCx + pitchHalfW, trackCz + pitchHalfL, 0.14, yLine, white);
    gLineW(b, trackCx - pitchHalfW, trackCz - pitchHalfL, trackCx - pitchHalfW, trackCz + pitchHalfL, 0.14, yLine, white);
    gLineW(b, trackCx + pitchHalfW, trackCz - pitchHalfL, trackCx + pitchHalfW, trackCz + pitchHalfL, 0.14, yLine, white);
    // 中线、中圈
    gLineW(b, trackCx - pitchHalfW, trackCz, trackCx + pitchHalfW, trackCz, 0.14, yLine, white);
    gRing(b, trackCx, trackCz, 9.2, 9.05, yLine, white, 36);
    addDiscY(b, trackCx, trackCz, yLine, 0.28, 16, white, [0, 1, 0]);
    // 禁区、球门区
    for (const sz of [-1, 1]) {
      const zLine = trackCz + sz * pitchHalfL;
      const penZ = zLine - sz * 16.5;
      gLineW(b, trackCx - 20.16, zLine, trackCx - 20.16, penZ, 0.14, yLine, white);
      gLineW(b, trackCx + 20.16, zLine, trackCx + 20.16, penZ, 0.14, yLine, white);
      gLineW(b, trackCx - 20.16, penZ, trackCx + 20.16, penZ, 0.14, yLine, white);
      const goalZ = zLine - sz * 5.5;
      gLineW(b, trackCx - 9.16, zLine, trackCx - 9.16, goalZ, 0.14, yLine, white);
      gLineW(b, trackCx + 9.16, zLine, trackCx + 9.16, goalZ, 0.14, yLine, white);
      gLineW(b, trackCx - 9.16, goalZ, trackCx + 9.16, goalZ, 0.14, yLine, white);
      addDiscY(b, trackCx, zLine - sz * 11, yLine, 0.23, 12, white, [0, 1, 0]);
    }
    // 球门
    for (const sz of [-1, 1]) {
      const gz = trackCz + sz * pitchHalfL;
      for (const sx of [-1, 1]) {
        addCylinder(b, trackCx + sx * 3.66, gz, 0.1, 2.44, 0.07, 0.055, 6, col('#eae7de'));
      }
      b.box(trackCx - 3.66, trackCx + 3.66, 2.4, 2.48, gz - 0.06, gz + 0.06, col('#eae7de'));
    }

    // 网球场/排球场
    gRect(b, 866, 524, 1013, 613, 0.042, col('#b9b4a7')); // 硬地外圈
    gRect(b, 873, 528, 956, 611, 0.052, col('#aab7c2')); // 网球场蓝色外围
    for (const xpx of [896, 932.5]) gTennisCourt(b, xpx, 568.5);
    gRect(b, 954, 531, 1010, 605, 0.050, col('#6f8467')); // 排球场外圈
    for (const xpx of [970, 995]) gVolleyballCourt(b, xpx, 566);

    // 篮球场
    gRect(b, 1044, 616, 1186, 786, 0.045, col('#b7b2a5'));
    gRect(b, 1050, 622, 1180, 778, 0.052, col('#456454'));
    for (const xpx of [1084, 1146]) {
      for (const ypx of [657, 731]) gBasketballCourt(b, xpx, ypx);
    }

    // 停车场
    gParkingLot(b, 366, 805, 535, 902, 12, 6, 101);
    gParkingLot(b, 1052, 790, 1195, 902, 10, 5, 202);

    // 花园地面（用户标注的石子路/四角亭所在绿地）
    gPoly(b, [[528, 720], [678, 720], [678, 866], [528, 866]], 0.005, col('#5d7a49'));

    // 校园及道路边线的树池/细部留待树木系统补充。
  }

  function buildScene() {
    const b = new MeshBuilder();

    // 纯程序化三维地面（不再加载/绘制卫星底图）
    addGround(b);
    addDormWalls(b);
    addSportsFence(b);

    (DATA.buildings || []).forEach(function (s) { addBuilding(b, s); });
    (DATA.roofPanels || []).forEach(function (p) {
      b.box(p.x0, p.x1, p.y0, p.y1, p.z0, p.z1, col(p.color));
    });
    (DATA.trees || []).forEach(function (t) { addTree(b, t); });
    addRockery(b, DATA.rockery);
    if (DATA.flagBed) addFlagBed(b, DATA.flagBed);
    addGardenPaths(b, DATA.paths);
    addPavilion(b, DATA.pavilion);

    (DATA.extraLabels || []).forEach(function (l) {
      labels.push({
        text: l.text, pos: [l.x, l.y, l.z], el: null, owner: null,
        gate: !!l.gate, context: !!l.context, road: !!l.road
      });
    });
    return b;
  }

  // ---------------- 矩阵 ----------------
  function mat4Perspective(fov, aspect, near, far) {
    const f = 1 / Math.tan(fov / 2);
    const nf = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0
    ]);
  }

  function mat4Ortho(left, right, bottom, top, near, far) {
    const o = new Float32Array(16);
    o[0] = 2 / (right - left);
    o[5] = 2 / (top - bottom);
    o[10] = -2 / (far - near);
    o[12] = -(right + left) / (right - left);
    o[13] = -(top + bottom) / (top - bottom);
    o[14] = -(far + near) / (far - near);
    o[15] = 1;
    return o;
  }

  function mat4LookAt(eye, target, up) {
    let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
    let l = Math.hypot(zx, zy, zz) || 1;
    zx /= l; zy /= l; zz /= l;
    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    l = Math.hypot(xx, xy, xz) || 1;
    xx /= l; xy /= l; xz /= l;
    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;
    return new Float32Array([
      xx, yx, zx, 0,
      xy, yy, zy, 0,
      xz, yz, zz, 0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
      -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
      -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
      1
    ]);
  }

  function mat4Multiply(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        o[c * 4 + r] =
          a[r] * b[c * 4] +
          a[4 + r] * b[c * 4 + 1] +
          a[8 + r] * b[c * 4 + 2] +
          a[12 + r] * b[c * 4 + 3];
      }
    }
    return o;
  }

  // ---------------- 状态 ----------------
  const state = {
    x: DATA.spawn.x,
    y: 0,
    z: DATA.spawn.z,
    yaw: DATA.spawn.yaw || 0,
    pitch: DATA.spawn.pitch || 0,
    vy: 0,
    mode: 'walk',
    onGround: true
  };

  function forwardVec(yaw, pitch) {
    const cp = Math.cos(pitch);
    return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
  }

  // ---------------- 输入 ----------------
  const keys = new Set();
  let locked = false;
  let debugView = false;
  let orthoMap = false;
  let touchActive = false;
  let lookDrag = null;

  const canvas = document.getElementById('gl');
  const overlay = document.getElementById('overlay');
  const hud = document.getElementById('hud');
  const startBtn = document.getElementById('startBtn');
  const birdBtn = document.getElementById('birdBtn');
  const pausedNote = document.getElementById('pausedNote');
  const overlayTitle = document.getElementById('overlayTitle');
  const overlaySub = document.getElementById('overlaySub');
  const brandName = document.getElementById('brandName');
  const modeChip = document.getElementById('modeChip');
  const coordEl = document.getElementById('coord');
  const infoPanel = document.getElementById('infoPanel');
  const infoName = document.getElementById('infoName');
  const infoMeta = document.getElementById('infoMeta');
  const infoUse = document.getElementById('infoUse');
  const infoClose = document.getElementById('infoClose');
  const touchUI = document.getElementById('touchUI');
  const touchHint = document.getElementById('touchHint');
  const touchFlyBtn = document.querySelector('#touchUI [data-action="fly"]');

  const campusLabel = DATA.campus ? DATA.name + ' · ' + DATA.campus : DATA.name;
  if (overlayTitle) overlayTitle.innerHTML = DATA.name + '<span>' + (DATA.campus ? DATA.campus + ' · ' : '') + '第一人称漫游</span>';
  if (overlaySub) overlaySub.textContent = DATA.subtitle || 'WASD 移动 · 鼠标控制视角';
  if (brandName) brandName.textContent = campusLabel;
  document.title = campusLabel + ' · 第一人称漫游';

  const params = new URLSearchParams(location.search);
  debugView = params.has('view');
  orthoMap = params.get('ortho') === '1';

  // 手机 / 微信内直接打开时，不依赖 Pointer Lock 和键盘。
  let touchDevice = params.get('touch') === '1';
  if (!touchDevice && window.matchMedia) {
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const fine = window.matchMedia('(pointer: fine)').matches;
    touchDevice = coarse || (navigator.maxTouchPoints > 0 && !fine);
  }
  if (touchDevice) {
    document.documentElement.classList.add('touch');
    if (brandName) brandName.textContent = (DATA.campus || '校园') + '三维漫游';
    if (overlaySub) overlaySub.textContent = '单指拖动视角 · 左下方向键移动 · 右下飞行 / 升降';
    if (startBtn) startBtn.textContent = '进入校园漫游';
    const hint = overlay ? overlay.querySelector('.hint') : null;
    if (hint) hint.textContent = '纯程序化三维校园（不使用卫星底图） · 手机可触屏漫游';
  }

  function enterTouchMode() {
    if (!touchDevice) return;
    touchActive = true;
    keys.clear();
    lookDrag = null;
    if (overlay) overlay.classList.add('hidden');
    if (hud) hud.classList.remove('hidden');
    if (touchUI) touchUI.classList.remove('hidden');
    if (touchHint) touchHint.classList.remove('hidden');
    if (infoPanel) infoPanel.classList.add('hidden');
    if (pausedNote) pausedNote.textContent = '';
    updateModeChip();
  }

  function exitTouchMode() {
    touchActive = false;
    keys.clear();
    lookDrag = null;
    if (touchUI) touchUI.classList.add('hidden');
    if (touchHint) touchHint.classList.add('hidden');
    if (hud) hud.classList.add('hidden');
    if (overlay) overlay.classList.remove('hidden');
    if (pausedNote) pausedNote.textContent = '已暂停 · 点击继续漫游';
    if (startBtn) startBtn.textContent = '继续漫游';
  }

  function requestLock() {
    if (touchDevice) { enterTouchMode(); return; }
    if (document.pointerLockElement === canvas) return;
    try {
      const ret = canvas.requestPointerLock();
      if (ret && typeof ret.catch === 'function') ret.catch(function () {});
    } catch (err) { /* pointerlockerror 会给出提示 */ }
  }

  if (overlay) overlay.addEventListener('click', requestLock);
  if (birdBtn) birdBtn.addEventListener('click', function (e) {
    e.preventDefault();
    e.stopPropagation();
    startBirdView();
  });
  document.addEventListener('pointerlockchange', function () {
    locked = document.pointerLockElement === canvas;
    keys.clear();
    if (overlay) overlay.classList.toggle('hidden', locked || touchActive);
    if (hud) hud.classList.toggle('hidden', !locked && !touchActive && !debugView);
    if (!locked && !touchActive) {
      if (pausedNote) pausedNote.textContent = '已暂停 · 点击任意位置继续漫游';
      if (startBtn) startBtn.textContent = '继续漫游';
    } else if (locked) {
      if (pausedNote) pausedNote.textContent = '';
    }
    updateModeChip();
  });
  document.addEventListener('pointerlockerror', function () {
    if (pausedNote) pausedNote.textContent = '鼠标锁定失败，请稍等一下再点击一次。';
  });
  document.addEventListener('mousemove', function (e) {
    if (!locked) return;
    const sens = 0.0022;
    state.yaw -= e.movementX * sens;
    state.pitch -= e.movementY * sens;
    state.pitch = clamp(state.pitch, -1.52, 1.52);
  });
  document.addEventListener('mousedown', function (e) {
    if (!locked) return;
    if (e.button === 0) pickBuilding();
  });
  window.addEventListener('keydown', function (e) {
    if (!locked) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(e.code) !== -1) e.preventDefault();
    keys.add(e.code);
    if (e.code === 'KeyF' && !e.repeat) toggleFly();
    if (e.code === 'KeyR' && !e.repeat) resetPlayer();
  });
  window.addEventListener('keyup', function (e) { keys.delete(e.code); });
  window.addEventListener('blur', function () { keys.clear(); });
  if (infoClose) infoClose.addEventListener('click', function () { infoPanel.classList.add('hidden'); });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  // 触屏视角与点按查看建筑（微信内不依赖鼠标锁定）
  canvas.addEventListener('pointerdown', function (e) {
    if (!touchActive || lookDrag) return;
    lookDrag = {
      id: e.pointerId, x: e.clientX, y: e.clientY,
      startT: performance.now(), moved: 0
    };
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!lookDrag || e.pointerId !== lookDrag.id) return;
    const dx = e.clientX - lookDrag.x;
    const dy = e.clientY - lookDrag.y;
    lookDrag.x = e.clientX;
    lookDrag.y = e.clientY;
    lookDrag.moved += Math.abs(dx) + Math.abs(dy);
    state.yaw -= dx * 0.0045;
    state.pitch = clamp(state.pitch - dy * 0.0045, -1.52, 1.52);
    e.preventDefault();
  });
  function endTouchLook(e) {
    if (!lookDrag || e.pointerId !== lookDrag.id) return;
    const drag = lookDrag;
    lookDrag = null;
    try { canvas.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    if (e.type === 'pointerup' && touchActive && drag.moved < 12 &&
        performance.now() - drag.startT < 500) {
      pickBuilding();
    }
  }
  canvas.addEventListener('pointerup', endTouchLook);
  canvas.addEventListener('pointercancel', endTouchLook);

  // 触屏方向键 / 动作键
  for (const btn of document.querySelectorAll('#touchUI [data-key]')) {
    const code = btn.getAttribute('data-key');
    btn.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      if (!touchActive) return;
      keys.add(code);
      btn.classList.add('active');
      try { btn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    const release = function () {
      keys.delete(code);
      btn.classList.remove('active');
    };
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
  }
  for (const btn of document.querySelectorAll('#touchUI [data-action]')) {
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (!touchActive) return;
      const action = btn.getAttribute('data-action');
      if (action === 'fly') toggleFly();
      else if (action === 'bird') startBirdView();
      else if (action === 'pause') exitTouchMode();
    });
  }

  function updateModeChip() {
    if (!modeChip) return;
    modeChip.textContent = state.mode === 'fly' ? '飞行模式' : '行走模式';
    modeChip.classList.toggle('fly', state.mode === 'fly');
    if (touchFlyBtn) {
      touchFlyBtn.textContent = state.mode === 'fly' ? '行走' : '飞行';
      touchFlyBtn.classList.toggle('active', state.mode === 'fly');
    }
  }

  function toggleFly() {
    if (state.mode === 'walk') {
      state.mode = 'fly';
      state.vy = 0;
      state.onGround = false;
    } else {
      state.mode = 'walk';
      state.vy = 0;
      unstick();
      // 从空中切回步行时直接落到当前脚下最近的支撑面，避免长时间下坠
      state.y = supportHeight(state.x, state.z, state.y);
      state.onGround = true;
    }
    updateModeChip();
  }

  function startBirdView() {
    const bv = DATA.birdview;
    if (!bv) return;
    state.x = bv.x;
    state.y = bv.y;
    state.z = bv.z;
    state.yaw = bv.yaw;
    state.pitch = bv.pitch;
    state.mode = 'fly';
    state.vy = 0;
    state.onGround = false;
    updateModeChip();
    if (infoPanel) infoPanel.classList.add('hidden');
    requestLock();
  }

  function resetPlayer() {
    state.x = DATA.spawn.x;
    state.z = DATA.spawn.z;
    state.y = 0;
    state.yaw = DATA.spawn.yaw || 0;
    state.pitch = DATA.spawn.pitch || 0;
    state.vy = 0;
    state.mode = 'walk';
    state.onGround = true;
    updateModeChip();
    if (infoPanel) infoPanel.classList.add('hidden');
  }

  // ---------------- 碰撞 / 物理 ----------------
  function collidesAt(x, z, feetY) {
    for (const c of colliders) {
      if (feetY + 1.8 > (c.minY || 0) && feetY < c.h - 0.12) {
        if (x > c.minX - PLAYER_RADIUS && x < c.maxX + PLAYER_RADIUS &&
            z > c.minZ - PLAYER_RADIUS && z < c.maxZ + PLAYER_RADIUS) return c;
      }
    }
    return null;
  }

  function supportHeight(x, z, currentFeet) {
    let s = 0;
    for (const c of colliders) {
      if (x > c.minX - 0.05 && x < c.maxX + 0.05 && z > c.minZ - 0.05 && z < c.maxZ + 0.05) {
        if (c.h <= currentFeet + 0.06 && c.h > s) s = c.h;
      }
    }
    return s;
  }

  function unstick() {
    for (let iter = 0; iter < 8; iter++) {
      const c = collidesAt(state.x, state.z, state.y);
      if (!c) return;
      const cand = [
        { x: c.minX - PLAYER_RADIUS - 0.05, z: state.z },
        { x: c.maxX + PLAYER_RADIUS + 0.05, z: state.z },
        { x: state.x, z: c.minZ - PLAYER_RADIUS - 0.05 },
        { x: state.x, z: c.maxZ + PLAYER_RADIUS + 0.05 }
      ];
      let best = null, bestD = Infinity;
      for (const p of cand) {
        const d = (p.x - state.x) * (p.x - state.x) + (p.z - state.z) * (p.z - state.z);
        if (d < bestD) { bestD = d; best = p; }
      }
      state.x = best.x;
      state.z = best.z;
    }
  }

  function updatePlayer(dt) {
    const forward =
      (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
      (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const strafe =
      (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
      (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const cy = Math.cos(state.yaw), sy = Math.sin(state.yaw);
    let mx = -sy * forward + cy * strafe;
    let mz = -cy * forward - sy * strafe;
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');

    if (state.mode === 'fly') {
      const speed = sprint ? FLY_SPRINT_SPEED : FLY_SPEED;
      state.x += mx * speed * dt;
      state.z += mz * speed * dt;
      const vdir = (keys.has('Space') ? 1 : 0) - (keys.has('KeyC') ? 1 : 0);
      state.y = clamp(state.y + vdir * speed * 0.85 * dt, 0, 180);
      state.vy = 0;
    } else {
      const speed = sprint ? SPRINT_SPEED : WALK_SPEED;
      const nx = state.x + mx * speed * dt;
      if (!collidesAt(nx, state.z, state.y)) state.x = nx;
      const nz = state.z + mz * speed * dt;
      if (!collidesAt(state.x, nz, state.y)) state.z = nz;

      if (keys.has('Space') && state.onGround) {
        state.vy = JUMP_VELOCITY;
        state.onGround = false;
      }
      state.vy -= GRAVITY * dt;
      if (state.vy < -70) state.vy = -70;
      let ny = state.y + state.vy * dt;
      const support = supportHeight(state.x, state.z, state.y);
      if (ny <= support) {
        ny = support;
        state.vy = 0;
        state.onGround = true;
      } else {
        state.onGround = false;
      }
      state.y = ny;
    }

    // 限制在本次建模的地理范围内（参考网格边界，不代表卫星底图）
    const G = DATA.ground;
    state.x = clamp(state.x, G.x0 + 3, G.x1 - 3);
    state.z = clamp(state.z, G.z0 + 3, G.z1 - 3);
  }

  // ---------------- 拾取建筑 ----------------
  function rayBox(o, d, c) {
    let tmin = 0, tmax = Infinity;
    const mins = [c.minX, c.minY || 0, c.minZ];
    const maxs = [c.maxX, c.h, c.maxZ];
    for (let i = 0; i < 3; i++) {
      if (Math.abs(d[i]) < 1e-9) {
        if (o[i] < mins[i] || o[i] > maxs[i]) return null;
      } else {
        let t1 = (mins[i] - o[i]) / d[i];
        let t2 = (maxs[i] - o[i]) / d[i];
        if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return null;
      }
    }
    return tmin;
  }

  function pickBuilding() {
    const o = [state.x, state.y + EYE_HEIGHT, state.z];
    const d = forwardVec(state.yaw, state.pitch);
    let best = null, bestT = 260;
    for (const c of colliders) {
      if (c.notPickable) continue;
      const t = rayBox(o, d, c);
      if (t !== null && t < bestT) { bestT = t; best = c; }
    }
    if (!best) {
      if (infoPanel) infoPanel.classList.add('hidden');
      return;
    }
    infoName.textContent = best.name;
    if (best.kind === 'landmark') {
      infoMeta.innerHTML = '高度约 <b>' + Math.round(best.height) + ' m</b>';
    } else {
      infoMeta.innerHTML =
        '层数 <b>' + best.floors + '</b> · 高度 <b>' + Math.round(best.height) + ' m</b><br>' +
        '占地约 <b>' + Math.round(best.w * best.d) + '</b> m² · 建面约 <b>' + Math.round(best.w * best.d * best.floors) + '</b> m²';
    }
    infoUse.textContent = best.use || '';
    infoPanel.classList.remove('hidden');
  }

  // ---------------- WebGL ----------------
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!gl) {
    document.body.insertAdjacentHTML('beforeend', '<div class="fatal">你的浏览器不支持 WebGL2，请换用新版 Chrome / Edge / Firefox。</div>');
    return;
  }

  const MAIN_VS = `#version 300 es
precision highp float;
in vec3 aPos;
in vec3 aNormal;
in vec3 aColor;
uniform mat4 uViewProj;
out vec3 vNormal;
out vec3 vColor;
out vec3 vWorld;
void main() {
  vNormal = aNormal;
  vColor = aColor;
  vWorld = aPos;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

  const MAIN_FS = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec3 vColor;
in vec3 vWorld;
uniform vec3 uCam;
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
out vec4 outColor;
void main() {
  vec3 n = normalize(vNormal);
  vec3 sd = normalize(uSunDir);
  float ndl = max(dot(n, sd), 0.0);
  float hemi = 0.5 + 0.5 * n.y;
  vec3 lit = vColor * (0.40 + 0.20 * hemi + 0.66 * ndl);
  lit += vec3(0.03, 0.025, 0.01) * ndl;
  float d = distance(vWorld, uCam);
  float fog = smoothstep(uFogNear, uFogFar, d);
  lit = mix(lit, uFogColor, fog);
  outColor = vec4(lit, 1.0);
}`;

  const SKY_VS = `#version 300 es
precision highp float;
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  gl_Position = vec4(p, 1.0, 1.0);
}`;

  const SKY_FS = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform vec3 uForward;
uniform vec3 uRight;
uniform vec3 uUp;
uniform float uTanHalfFov;
uniform float uAspect;
uniform vec3 uSunDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
out vec4 outColor;
void main() {
  vec2 ndc = (gl_FragCoord.xy / uRes) * 2.0 - 1.0;
  vec3 dir = normalize(uForward + uRight * (ndc.x * uAspect * uTanHalfFov) + uUp * (ndc.y * uTanHalfFov));
  float t = smoothstep(-0.02, 0.65, dir.y);
  vec3 col = mix(uHorizon, uZenith, t);
  float h = pow(1.0 - clamp(abs(dir.y), 0.0, 1.0), 6.0);
  col = mix(col, vec3(0.93, 0.95, 0.97), h * 0.3);
  vec3 sd = normalize(uSunDir);
  float s = max(dot(dir, sd), 0.0);
  col += uSunColor * (pow(s, 900.0) * 1.6 + pow(s, 18.0) * 0.16);
  if (dir.y < 0.0) {
    col = mix(col, vec3(0.62, 0.70, 0.62), clamp(-dir.y * 6.0, 0.0, 1.0));
  }
  outColor = vec4(col, 1.0);
}`;

  const SIGN_VS = `#version 300 es
precision highp float;
in vec3 aPos;
in vec2 aUv;
uniform mat4 uViewProj;
out vec2 vUv;
out vec3 vWorld;
void main() {
  vUv = aUv;
  vWorld = aPos;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

  const SIGN_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec3 vWorld;
uniform sampler2D uTex;
uniform vec3 uCam;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
out vec4 outColor;
void main() {
  vec4 c = texture(uTex, vUv);
  if (c.a < 0.035) discard;
  float d = distance(vWorld, uCam);
  float fog = smoothstep(uFogNear, uFogFar, d);
  c.rgb = mix(c.rgb, uFogColor, fog);
  outColor = c;
}`;

  function compileShader(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error('Shader compile failed: ' + gl.getShaderInfoLog(sh));
    }
    return sh;
  }

  function createProgram(vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compileShader(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compileShader(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error('Program link failed: ' + gl.getProgramInfoLog(p));
    }
    return p;
  }

  let mainProg, skyProg, signProg;
  try {
    mainProg = createProgram(MAIN_VS, MAIN_FS);
    skyProg = createProgram(SKY_VS, SKY_FS);
    signProg = createProgram(SIGN_VS, SIGN_FS);
  } catch (err) {
    document.body.insertAdjacentHTML('beforeend', '<div class="fatal">渲染初始化失败：' + String(err.message || err) + '</div>');
    return;
  }

  const mesh = buildScene();
  const meshData = new Float32Array(mesh.v);
  const vertexCount = mesh.v.length / 9;

  const meshVao = gl.createVertexArray();
  gl.bindVertexArray(meshVao);
  const meshVbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, meshVbo);
  gl.bufferData(gl.ARRAY_BUFFER, meshData, gl.STATIC_DRAW);
  const stride = 9 * 4;
  const aPos = gl.getAttribLocation(mainProg, 'aPos');
  const aNormal = gl.getAttribLocation(mainProg, 'aNormal');
  const aColor = gl.getAttribLocation(mainProg, 'aColor');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, stride, 0);
  gl.enableVertexAttribArray(aNormal);
  gl.vertexAttribPointer(aNormal, 3, gl.FLOAT, false, stride, 12);
  gl.enableVertexAttribArray(aColor);
  gl.vertexAttribPointer(aColor, 3, gl.FLOAT, false, stride, 24);
  gl.bindVertexArray(null);

  const skyVao = gl.createVertexArray();

  // 校名文字（透明 PNG 贴在门顶金属架上）
  let signVao = null;
  const signTexture = gl.createTexture();
  let signReady = false;
  if (adminSignSpec) {
    const sp = adminSignSpec;
    const sx0 = sp.cx - sp.width / 2, sx1 = sp.cx + sp.width / 2;
    const sy0 = sp.cy - sp.height / 2, sy1 = sp.cy + sp.height / 2;
    const sz = sp.cz;
    const signVerts = new Float32Array([
      sx0, sy1, sz, 0, 0,
      sx0, sy0, sz, 0, 1,
      sx1, sy0, sz, 1, 1,
      sx0, sy1, sz, 0, 0,
      sx1, sy0, sz, 1, 1,
      sx1, sy1, sz, 1, 0
    ]);
    signVao = gl.createVertexArray();
    gl.bindVertexArray(signVao);
    const signVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, signVbo);
    gl.bufferData(gl.ARRAY_BUFFER, signVerts, gl.STATIC_DRAW);
    const sPosLoc = gl.getAttribLocation(signProg, 'aPos');
    const sUvLoc = gl.getAttribLocation(signProg, 'aUv');
    gl.enableVertexAttribArray(sPosLoc);
    gl.vertexAttribPointer(sPosLoc, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(sUvLoc);
    gl.vertexAttribPointer(sUvLoc, 2, gl.FLOAT, false, 20, 12);
    gl.bindVertexArray(null);
  }
  (function loadSignTexture() {
    if (!window.CAMPUS_SIGN || !window.CAMPUS_SIGN.src) return;
    const img = new Image();
    img.onload = function () {
      gl.bindTexture(gl.TEXTURE_2D, signTexture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_2D, null);
      signReady = true;
    };
    img.onerror = function () { signReady = false; };
    img.src = window.CAMPUS_SIGN.src;
  })();

  // 运动场围网的透明网面（程序生成帆布纹理，不加载外部图片）
  let fenceVao = null;
  let fenceTexture = null;
  let fenceReady = false;
  let fenceVertexCount = 0;
  if (fencePanels.length) {
    const fenceData = new Float32Array(fencePanels);
    fenceVertexCount = fenceData.length / 5;
    fenceVao = gl.createVertexArray();
    gl.bindVertexArray(fenceVao);
    const fenceVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, fenceVbo);
    gl.bufferData(gl.ARRAY_BUFFER, fenceData, gl.STATIC_DRAW);
    const fPosLoc = gl.getAttribLocation(signProg, 'aPos');
    const fUvLoc = gl.getAttribLocation(signProg, 'aUv');
    gl.enableVertexAttribArray(fPosLoc);
    gl.vertexAttribPointer(fPosLoc, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(fUvLoc);
    gl.vertexAttribPointer(fUvLoc, 2, gl.FLOAT, false, 20, 12);
    gl.bindVertexArray(null);

    const fc = document.createElement('canvas');
    fc.width = 256; fc.height = 256;
    const fx = fc.getContext('2d');
    fx.clearRect(0, 0, 256, 256);
    fx.strokeStyle = 'rgba(40, 66, 50, 0.94)';
    fx.lineWidth = 3;
    for (let k = -256; k <= 512; k += 32) {
      fx.beginPath();
      fx.moveTo(k, 0);
      fx.lineTo(k + 256, 256);
      fx.stroke();
      fx.beginPath();
      fx.moveTo(k, 256);
      fx.lineTo(k + 256, 0);
      fx.stroke();
    }
    fenceTexture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, fenceTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fc);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.bindTexture(gl.TEXTURE_2D, null);
    fenceReady = true;
  }

  const uMain = {
    viewProj: gl.getUniformLocation(mainProg, 'uViewProj'),
    cam: gl.getUniformLocation(mainProg, 'uCam'),
    sun: gl.getUniformLocation(mainProg, 'uSunDir'),
    fogColor: gl.getUniformLocation(mainProg, 'uFogColor'),
    fogNear: gl.getUniformLocation(mainProg, 'uFogNear'),
    fogFar: gl.getUniformLocation(mainProg, 'uFogFar')
  };
  const uSky = {
    res: gl.getUniformLocation(skyProg, 'uRes'),
    forward: gl.getUniformLocation(skyProg, 'uForward'),
    right: gl.getUniformLocation(skyProg, 'uRight'),
    up: gl.getUniformLocation(skyProg, 'uUp'),
    tanHalfFov: gl.getUniformLocation(skyProg, 'uTanHalfFov'),
    aspect: gl.getUniformLocation(skyProg, 'uAspect'),
    sun: gl.getUniformLocation(skyProg, 'uSunDir'),
    zenith: gl.getUniformLocation(skyProg, 'uZenith'),
    horizon: gl.getUniformLocation(skyProg, 'uHorizon'),
    sunColor: gl.getUniformLocation(skyProg, 'uSunColor')
  };
  const uSign = {
    viewProj: gl.getUniformLocation(signProg, 'uViewProj'),
    cam: gl.getUniformLocation(signProg, 'uCam'),
    fogColor: gl.getUniformLocation(signProg, 'uFogColor'),
    fogNear: gl.getUniformLocation(signProg, 'uFogNear'),
    fogFar: gl.getUniformLocation(signProg, 'uFogFar'),
    tex: gl.getUniformLocation(signProg, 'uTex')
  };

  // 标签 DOM
  const labelLayer = document.getElementById('labels');
  labels.forEach(function (l) {
    const el = document.createElement('div');
    let cls = 'label';
    if (l.gate) cls += ' gate';
    if (l.context) cls += ' context';
    if (l.road) cls += ' road';
    el.className = cls;
    el.textContent = l.text;
    labelLayer.appendChild(el);
    l.el = el;
  });

  // 调试视角
  if (debugView) {
    if (overlay) overlay.classList.add('hidden');
    if (hud) hud.classList.add('hidden');
    if (params.has('x')) state.x = parseFloat(params.get('x')) || 0;
    if (params.has('z')) state.z = parseFloat(params.get('z')) || 0;
    if (params.has('y')) state.y = parseFloat(params.get('y')) || 0;
    if (params.has('yaw')) state.yaw = -((parseFloat(params.get('yaw')) || 0) * Math.PI) / 180;
    if (params.has('pitch')) state.pitch = ((parseFloat(params.get('pitch')) || 0) * Math.PI) / 180;
    if (params.get('fly') === '1') state.mode = 'fly';
    if (params.get('labels') === '0' && labelLayer) labelLayer.style.display = 'none';
  } else {
    if (hud) hud.classList.add('hidden');
    updateModeChip();
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
  }
  window.addEventListener('resize', resize);
  resize();

  let lastViewProj = null;
  let hudTimer = 0;

  function render() {
    const aspect = canvas.width / canvas.height;
    let proj, eye, fwd, view, right, up;
    if (orthoMap) {
      // 仅用于生成无卫星底图的俯视平面素材：固定范围 x∈[-330,330]，z∈[-338.4,218.4]
      eye = [0, 320, -60];
      fwd = [0, -1, 0];
      proj = mat4Ortho(-330, 330, -278.4, 278.4, 0.1, 1200);
      view = mat4LookAt(eye, [0, 0, -60], [0, 0, -1]);
      right = [1, 0, 0];
      up = [0, 0, -1];
    } else {
      proj = mat4Perspective(FOV, aspect, NEAR_PLANE, FAR_PLANE);
      eye = [state.x, state.y + EYE_HEIGHT, state.z];
      fwd = forwardVec(state.yaw, state.pitch);
      view = mat4LookAt(eye, [eye[0] + fwd[0], eye[1] + fwd[1], eye[2] + fwd[2]], [0, 1, 0]);
      right = [Math.cos(state.yaw), 0, -Math.sin(state.yaw)];
      up = cross3(right, fwd);
    }
    const vp = mat4Multiply(proj, view);
    lastViewProj = vp;
    const tanHalf = Math.tan(FOV / 2);

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.93, 0.94, 0.95, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);

    // 天空
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    if (!orthoMap) {
      gl.useProgram(skyProg);
    gl.uniform2f(uSky.res, canvas.width, canvas.height);
    gl.uniform3fv(uSky.forward, fwd);
    gl.uniform3fv(uSky.right, right);
    gl.uniform3fv(uSky.up, up);
    gl.uniform1f(uSky.tanHalfFov, tanHalf);
    gl.uniform1f(uSky.aspect, aspect);
    gl.uniform3fv(uSky.sun, SUN_DIR);
    gl.uniform3fv(uSky.zenith, SKY_ZENITH);
    gl.uniform3fv(uSky.horizon, SKY_HORIZON);
    gl.uniform3fv(uSky.sunColor, SKY_SUN);
      gl.bindVertexArray(skyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);

    // 3D 场景（程序化地面 + 建筑 + 树木 + 亭子等）
    gl.useProgram(mainProg);
    gl.uniformMatrix4fv(uMain.viewProj, false, vp);
    gl.uniform3fv(uMain.cam, eye);
    gl.uniform3fv(uMain.sun, SUN_DIR);
    gl.uniform3fv(uMain.fogColor, FOG_COLOR);
    gl.uniform1f(uMain.fogNear, FOG_NEAR);
    gl.uniform1f(uMain.fogFar, FOG_FAR);
    gl.bindVertexArray(meshVao);
    gl.drawArrays(gl.TRIANGLES, 0, vertexCount);
    gl.bindVertexArray(null);

    // 球场铁网（透明程序纹理）
    if (fenceReady && fenceVao) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false);
      gl.useProgram(signProg);
      gl.uniformMatrix4fv(uSign.viewProj, false, vp);
      gl.uniform3fv(uSign.cam, eye);
      gl.uniform3fv(uSign.fogColor, FOG_COLOR);
      gl.uniform1f(uSign.fogNear, FOG_NEAR);
      gl.uniform1f(uSign.fogFar, FOG_FAR);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, fenceTexture);
      gl.uniform1i(uSign.tex, 0);
      gl.bindVertexArray(fenceVao);
      gl.drawArrays(gl.TRIANGLES, 0, fenceVertexCount);
      gl.bindVertexArray(null);
    }

    // 校名透明文字
    if (signReady && signVao) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.frontFace(gl.CCW);
      gl.depthMask(false);
      gl.useProgram(signProg);
      gl.uniformMatrix4fv(uSign.viewProj, false, vp);
      gl.uniform3fv(uSign.cam, eye);
      gl.uniform3fv(uSign.fogColor, FOG_COLOR);
      gl.uniform1f(uSign.fogNear, FOG_NEAR);
      gl.uniform1f(uSign.fogFar, FOG_FAR);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, signTexture);
      gl.uniform1i(uSign.tex, 0);
      gl.bindVertexArray(signVao);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.bindVertexArray(null);
      gl.disable(gl.CULL_FACE);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
    }

    gl.depthMask(true);
  }

  function updateLabels() {
    if (!lastViewProj) return;
    const W = window.innerWidth, H = window.innerHeight;
    const eye = [state.x, state.y + EYE_HEIGHT, state.z];
    const items = [];

    for (const l of labels) {
      const p = l.pos;
      const x = p[0], y = p[1], z = p[2];
      const dx = x - eye[0], dy = y - eye[1], dz = z - eye[2];
      const dist = Math.hypot(dx, dy, dz);
      const cx = lastViewProj[0] * x + lastViewProj[4] * y + lastViewProj[8] * z + lastViewProj[12];
      const cy = lastViewProj[1] * x + lastViewProj[5] * y + lastViewProj[9] * z + lastViewProj[13];
      const cw = lastViewProj[3] * x + lastViewProj[7] * y + lastViewProj[11] * z + lastViewProj[15];

      let hide = cw <= 0.1 || dist > 430;
      if (!hide) {
        const dir = [dx / dist, dy / dist, dz / dist];
        for (const c of colliders) {
          if (c === l.owner) continue;
          const t = rayBox(eye, dir, c);
          if (t !== null && t < dist - 1.2) { hide = true; break; }
        }
      }
      if (hide) {
        l.el.style.display = 'none';
        continue;
      }
      const sx = (cx / cw * 0.5 + 0.5) * W;
      const sy = (-(cy / cw) * 0.5 + 0.5) * H;
      if (sx < -180 || sx > W + 180 || sy < -100 || sy > H + 100) {
        l.el.style.display = 'none';
        continue;
      }
      items.push({ l: l, sx: sx, sy: sy, dist: dist });
    }

    items.sort(function (a, b) { return a.dist - b.dist; });
    const placed = [];
    for (const it of items) {
      const w = Math.min(300, Math.max(56, it.l.text.length * 13 + 36));
      const h = 28;
      const rect = {
        x0: it.sx - w / 2, x1: it.sx + w / 2,
        y0: it.sy - h, y1: it.sy
      };
      let overlap = false;
      for (const r of placed) {
        if (rect.x0 < r.x1 + 4 && rect.x1 > r.x0 - 4 &&
            rect.y0 < r.y1 + 4 && rect.y1 > r.y0 - 4) {
          overlap = true;
          break;
        }
      }
      if (overlap) {
        it.l.el.style.display = 'none';
        continue;
      }
      placed.push(rect);
      it.l.el.style.display = '';
      it.l.el.style.transform = 'translate(-50%, -100%) translate(' + it.sx.toFixed(1) + 'px, ' + it.sy.toFixed(1) + 'px)';
      it.l.el.style.opacity = clamp(1.15 - it.dist / 500, 0.3, 1).toFixed(2);
    }
  }

  let lastTime = performance.now();
  let firstFrame = true;

  function frame(now) {
    const dt = firstFrame ? 0.016 : clamp((now - lastTime) / 1000, 0, 0.05);
    firstFrame = false;
    lastTime = now;

    updatePlayer(dt);
    render();
    updateLabels();

    hudTimer += dt;
    if (hudTimer > 0.15) {
      hudTimer = 0;
      if (coordEl) coordEl.textContent = 'x ' + state.x.toFixed(0) + '  z ' + state.z.toFixed(0);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
