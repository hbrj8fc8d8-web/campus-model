/*
 * 河南应用技术职业学院 · 开封南院（南苑）—— 三维校园数据
 *
 * 坐标依据：地理信息资料包中的高德卫星影像 18 级（GCJ-02）参考网格，1600×1350 像素；
 *   中心 GCJ-02 约 (114.232530, 34.825000)；
 *   约 0.490212 米/像素（北纬 34.825°）。
 * 重要：卫星图仅作为位置/尺寸的参考底稿，当前三维场景不再加载或显示任何卫星影像；
 *   草地、道路、广场、运动场、停车场、水系、树木等全部由程序化 3D 几何构成。
 * 建筑轮廓按参考图量取，层数/高度为估算值（图中未标注）。
 * 设施名称依据学校 2026 级新生入学指南校园地图 + 用户提供的地理信息资料包。
 * 立面风格（橙红砖墙、白色腰线/窗框、蓝灰色坡屋顶、南门大拱门和校名标牌）
 * 依据用户后续提供的 13 张校园航拍视频截图进行近似还原。
 *
 * 像素坐标系：图面左上角为 (0,0)，x 向东（右），y 向南（下）。
 * 世界坐标：x = (px - 800) * PIX_M，z = (py - 675) * PIX_M，北为 -z。
 */
(function () {
  'use strict';

  const PIX_M = 0.4902122261;
  const IMG_W = 1600, IMG_H = 1350;
  const CX = IMG_W / 2, CY = IMG_H / 2;
  const wx = function (px) { return (px - CX) * PIX_M; };
  const wz = function (py) { return (py - CY) * PIX_M; };

  function rect(x0, y0, x1, y1) {
    return { x0: wx(x0), z0: wz(y0), x1: wx(x1), z1: wz(y1) };
  }

  function building(id, name, x0, y0, x1, y1, opts) {
    const r = rect(x0, y0, x1, y1);
    return Object.assign({
      id: id,
      name: name,
      x: (r.x0 + r.x1) / 2,
      z: (r.z0 + r.z1) / 2,
      w: r.x1 - r.x0,
      d: r.z1 - r.z0
    }, opts);
  }

  function stone(px, py, rx, ry, rz, color, rot) {
    return { x: wx(px), z: wz(py), rx: rx, ry: ry, rz: rz, color: color, rot: rot };
  }

  function tree(px, py) {
    return { x: wx(px), z: wz(py) };
  }

  function pathPx(points, width) {
    return {
      width: width,
      points: points.map(function (p) { return { x: wx(p[0]), z: wz(p[1]) }; })
    };
  }

  function areaPx(points) {
    return points.map(function (p) { return { x: wx(p[0]), z: wz(p[1]) }; });
  }

  function label(text, px, py, y, extras) {
    return Object.assign({ text: text, x: wx(px), z: wz(py), y: y }, extras || {});
  }

  // 建筑外观依据用户补充的校园视频截图：橙红砖墙、白色腰线与窗框、蓝灰色坡屋顶
  const BRICK = '#c05a35';
  const TRIM = '#f0ece2';
  const ROOF_BLUE = '#50687c';
  const ROOF_AUTO = '#3d62a0';

  const buildings = [
    // ---- 西侧生活区 ----
    building('station', '菜鸟驿站', 400, 333, 445, 364, {
      floors: 1, height: 4.5, color: BRICK, roof: ROOF_BLUE, trim: TRIM, use: '快递收发', front: '+z'
    }),
    building('water', '水房', 418, 414, 452, 438, {
      floors: 1, height: 5.0, color: BRICK, roof: ROOF_BLUE, trim: TRIM, use: '供水设施', front: '+z'
    }),
    building('canteen', '餐厅', 383, 446, 532, 523, {
      floors: 3, height: 12, color: BRICK, roof: ROOF_BLUE, trim: TRIM, use: '餐厅', front: '+z'
    }),
    building('dorm-d', '宿舍楼D', 383, 548, 530, 600, {
      floors: 6, height: 21, color: BRICK, roof: ROOF_BLUE, trim: TRIM, use: '学生宿舍', front: '+z'
    }),
    building('dorm-c', '宿舍楼C', 383, 632, 530, 698, {
      floors: 6, height: 21, color: BRICK, roof: ROOF_BLUE, trim: TRIM, use: '学生宿舍', front: '+z'
    }),
    building('dorm-b', '宿舍楼B', 383, 720, 530, 782, {
      floors: 6, height: 21, color: BRICK, roof: ROOF_BLUE, trim: TRIM, use: '学生宿舍', front: '+z'
    }),
    building('west-guard', '西门门卫', 385, 380, 430, 403, {
      floors: 1, height: 4.0, color: BRICK, roof: ROOF_BLUE, trim: TRIM, use: '门卫室', front: '-x', label: false
    }),

    // ---- 中央教学区 ----
    building('teach', '教学楼', 570, 648, 744, 718, {
      floors: 5, height: 19, color: BRICK, roof: ROOF_BLUE, trim: TRIM, use: '教学楼', front: '+z'
    }),
    building('training', '实训楼', 858, 649, 1026, 716, {
      floors: 5, height: 19, color: BRICK, roof: ROOF_BLUE, trim: TRIM, use: '实训楼', front: '+z'
    }),

    // ---- 东北侧拓展训练基地（现状为大跨度平屋顶 + 太阳能板） ----
    building('training-base', '拓展训练基地', 898, 139, 1146, 259, {
      floors: 2, height: 12, color: '#d6d2c6', roof: '#bcb9ad', trim: TRIM, use: '拓展训练基地',
      front: '+z', flatRoof: true, roofBox: false
    }),

    // ---- 东侧汽修实训楼 ----
    building('auto', '汽修实训楼', 1052, 552, 1162, 600, {
      floors: 2, height: 10, color: BRICK, roof: ROOF_AUTO, trim: TRIM, use: '汽修实训楼',
      front: '+z'
    }),

    // ---- 南侧行政办公楼群（倒 U 形，中间为拱形南门/大厅） ----
    building('admin-w', '西行政办公楼', 642, 780, 760, 830, {
      floors: 4, height: 16, color: BRICK, roof: ROOF_BLUE, trim: TRIM, use: '行政办公', front: '+z'
    }),
    // 中间为真实照片中的大拱门；放门厅（大厅）与南大门合用此门楼。
    // label:false 是为了不遮挡屋顶的校名标牌，仍可点击门楼查看“大厅”信息。
    building('admin-hall', '大厅', 760, 772, 845, 820, {
      // 共 5 层：下部 4 层砖砌 + 顶部白色 1 层
      floors: 5, baseFloors: 4, height: 20.5, color: BRICK, roof: ROOF_BLUE, trim: TRIM,
      use: '综合服务大厅 / 南门', front: '+z', label: false,
      archGate: true, archWidth: 17, archSpring: 9.0, archRise: 3.4
    }),
    building('admin-e', '东行政办公楼', 845, 780, 966, 830, {
      floors: 4, height: 16, color: BRICK, roof: ROOF_BLUE, trim: TRIM, use: '行政办公', front: '+z'
    }),

    // ---- 南大门两侧门卫室 ----
    building('south-guard-l', '南门卫', 742, 884, 774, 908, {
      floors: 1, height: 4.2, color: BRICK, roof: ROOF_BLUE, trim: TRIM, use: '门卫室', front: '-z', label: false
    }),
    building('south-guard-r', '南门卫', 830, 884, 862, 908, {
      floors: 1, height: 4.2, color: BRICK, roof: ROOF_BLUE, trim: TRIM, use: '门卫室', front: '-z', label: false
    })
  ];

  // 拓展训练基地屋顶的太阳能板阵列（位于屋顶上方）
  const roofPanels = [
    { x0: wx(909), z0: wz(165), x1: wx(932), z1: wz(234), y0: 12.60, y1: 12.82, color: '#3d6f9b' },
    { x0: wx(941), z0: wz(165), x1: wx(964), z1: wz(234), y0: 12.60, y1: 12.82, color: '#3d6f9b' },
    { x0: wx(973), z0: wz(166), x1: wx(996), z1: wz(236), y0: 12.60, y1: 12.82, color: '#3a6b96' },
    { x0: wx(1005), z0: wz(168), x1: wx(1028), z1: wz(237), y0: 12.60, y1: 12.82, color: '#3a6b96' }
  ];

  // 行政楼前广场中央的假山/景观石
  const rocks = [
    stone(800, 832, 2.3, 1.5, 2.0, '#c9b891', 0.4),
    stone(795, 837, 1.6, 1.0, 1.4, '#b7a67f', 1.2),
    stone(805, 836, 1.7, 1.05, 1.5, '#d3c29b', 2.1),
    stone(803, 828, 1.3, 0.85, 1.1, '#c2b089', 0.8),
    stone(797, 829, 1.2, 0.75, 1.05, '#d6c7a2', 1.7),
    stone(808, 831, 1.0, 0.65, 0.9, '#cdbb93', 2.4)
  ];

  // 用户手绘标注的花园石子路（黑色描线）与四角亭（红色方框）。
  // 小路按卫星参考图/用户描线近似：北侧曲折小路、中央小广场、连接亭子的短径、南侧东西向小径。
  const gardenPaths = [
    pathPx([[582, 733], [582, 746], [582, 758], [584, 770], [588, 783]], 1.8),
    { polygon: areaPx([[588, 784], [610, 784], [610, 802], [601, 805], [578, 806], [578, 798], [584, 788]]) },
    pathPx([[604, 806], [605, 815], [606, 822]], 1.6),
    pathPx([[535, 845], [575, 842], [610, 838], [642, 836]], 2.4)
  ];

  // 四角亭：现场屋顶为红褐色，中心约在 (606, 830.5) 像素处
  const pavilion = {
    x: wx(606), z: wz(830.5),
    baseHalf: 3.05,
    columnHalf: 2.05,
    eaveHalf: 3.65,
    eaveY: 3.55,
    midHalf: 2.2,
    midY: 4.35,
    apexY: 5.8
  };

  // 3D 树木：保留原资料中按树冠位置选取的校园树，并补植程序化行道树、操场树环、
  // 北侧空地行列树、公园树群、广场树池等。它们不依赖卫星底图，全部是实时几何。
  const trees = [
    tree(1187, 459), tree(1031, 795), tree(1031, 771),
    tree(1019, 903), tree(995, 843), tree(779, 399), tree(755, 399), tree(707, 399),
    tree(635, 771), tree(611, 759), tree(575, 819), tree(575, 771), tree(551, 819),
    tree(551, 783), tree(551, 459), tree(539, 807), tree(539, 423), tree(527, 795),
    tree(503, 423), tree(503, 399), tree(443, 903), tree(995, 771), tree(611, 903),
    tree(635, 855), tree(563, 651), tree(551, 435)
  ];

  (function addExtraTrees() {
    // 操场周边树环（避开东侧中央广场方向）
    for (let deg = 60; deg <= 300; deg += 20) {
      const a = deg * Math.PI / 180;
      trees.push(tree(657 + Math.cos(a) * 102, 511 + Math.sin(a) * 126));
    }

    // 中央广场四角树池
    for (const p of [[766, 478], [766, 622], [862, 478], [862, 622]]) {
      trees.push(tree(p[0], p[1]));
    }

    // 行政楼前广场四角的树池
    for (const p of [[660, 855], [660, 889], [984, 855], [984, 889]]) {
      trees.push(tree(p[0], p[1]));
    }

    // 北侧空地的行列树（果园/苗圃）
    for (const yy of [292, 348]) {
      for (let xx = 590; xx <= 850; xx += 52) {
        trees.push(tree(xx + (yy === 292 ? 4 : -3), yy));
      }
    }

    // 南侧公园树群（避开水面与主桥）
    const park = [
      [380, 952], [374, 984], [390, 1010], [425, 1020],
      [1220, 950], [1234, 982], [1220, 1012], [1180, 1020],
      [766, 948], [766, 1004], [836, 952], [836, 1004],
      [460, 928], [540, 930], [620, 929], [700, 932],
      [910, 930], [990, 929], [1070, 932], [1150, 938],
      [360, 945], [360, 980], [1250, 945], [1250, 980],
      [430, 1022], [540, 1022], [650, 1022], [1060, 1022], [1160, 1022]
    ];
    for (const p of park) trees.push(tree(p[0], p[1]));

    // 校园东界行道树（补足场地与九大街之间的绿化带）
    for (let yy = 170; yy <= 900; yy += 74) {
      trees.push(tree(1225 + Math.sin(yy * 0.17) * 2, yy));
    }

    // 外侧城市道路行道树；交叉口附近留空
    function roadRowPx(fixed, horizontal, start, end, step, skip) {
      let i = 0;
      for (let c = start; c <= end; c += step, i++) {
        if (skip && skip(c)) continue;
        const jitter = Math.sin(i * 12.9898 + fixed * 0.07) * 2.4;
        if (horizontal) trees.push(tree(c, fixed + jitter + Math.sin(i * 3.7) * 1.3));
        else trees.push(tree(fixed + jitter + Math.sin(i * 2.3) * 1.3, c));
      }
    }
    function nearNS(c) { return Math.abs(c - 321) < 48 || Math.abs(c - 1361) < 48; }
    function nearEW(c) { return Math.abs(c - 70) < 46 || Math.abs(c - 1062) < 56; }

    roadRowPx(22, true, 70, 1530, 92, nearNS);
    roadRowPx(116, true, 70, 1530, 92, nearNS);
    roadRowPx(1114, true, 70, 1530, 92, nearNS);
    roadRowPx(282, false, 140, 1030, 92, nearEW);
    roadRowPx(362, false, 140, 1030, 92, function (c) { return nearEW(c) || Math.abs(c - 380) < 34; });
    roadRowPx(1320, false, 140, 1030, 92, nearEW);
    roadRowPx(1403, false, 140, 1030, 92, nearEW);
  })();

  // 把落在用户标注沥青道路范围内的树移走，避免树干/树池出现在车行路上。
  (function removeTreesOnRoads() {
    const roadRects = [
      [537, 371, 1239, 397], [1030, 397, 1052, 521], [556, 627, 1034, 643],
      [1048, 603, 1185, 618], [556, 731, 1034, 753], [1048, 776, 1194, 790],
      [535, 852, 1034, 901], [535, 801, 560, 901]
    ];
    for (let i = trees.length - 1; i >= 0; i--) {
      const px = trees[i].x / PIX_M + 800;
      const py = trees[i].z / PIX_M + 675;
      if (roadRects.some(function (r) { return px >= r[0] && px <= r[2] && py >= r[1] && py <= r[3]; })) {
        trees.splice(i, 1);
      }
    }
  })();

  window.CAMPUS_DATA = {
    name: '河南应用技术职业学院',
    campus: '开封南院（南苑）',
    subtitle: '纯程序化三维地面 + 3D 建筑 · 建筑高度为估算值',

    // 南大门外、景观水系步道上的入口视角
    spawn: { x: wx(800), z: wz(926), yaw: 0 },

    // “先看校园全景”的鸟瞰机位
    birdview: { x: wx(800), z: 300, y: 200, yaw: 0, pitch: -0.6632 },

    // 仅作为定位网格和移动范围的参考；index.html 不加载任何地面图片。
    ground: {
      x0: wx(0), z0: wz(0), x1: wx(IMG_W), z1: wz(IMG_H),
      imageW: IMG_W, imageH: IMG_H, pixelSize: PIX_M
    },

    buildings: buildings,
    roofPanels: roofPanels,
    trees: trees,
    paths: gardenPaths,
    pavilion: pavilion,

    rockery: {
      rocks: rocks,
      collider: {
        minX: wx(787), maxX: wx(813), minZ: wz(820), maxZ: wz(846),
        h: 3.8, height: 3.8
      }
    },

    // 中央轴线（跑道与网球场之间）的十字花坛与升旗台
    flagBed: {
      x: wx(789), z: wz(567), radius: 4.7, arm: 5.75, poleHeight: 15.0,
      collider: {
        minX: wx(789) - 6.1, maxX: wx(789) + 6.1,
        minZ: wz(567) - 6.1, maxZ: wz(567) + 6.1,
        h: 0.85, height: 15.0
      }
    },

    // 非建筑要素标签（位置沿用资料包网格，对应场景中程序化生成的设施）
    extraLabels: [
      label('足球场', 657, 511, 6.0),
      label('网球场', 900, 548, 5.5),
      label('排球场', 983, 548, 5.5),
      label('篮球场', 1115, 691, 5.5),
      label('西停车场', 450, 848, 5.0),
      label('东停车场', 1110, 832, 5.0),
      label('假山', 800, 831, 5.0),
      label('升旗台', 789, 567, 16.3),
      label('南大门', 800, 902, 3.8, { gate: true }),
      label('西门', 380, 379, 4.0, { gate: true }),
      label('北侧空地（现状）', 750, 310, 6.0, { context: true }),
      label('职教路', 800, 60, 5.0, { context: true, road: true }),
      label('十大街', 321, 650, 5.0, { context: true, road: true }),
      label('九大街', 1361, 650, 5.0, { context: true, road: true }),
      label('东京大道', 800, 1049, 5.0, { context: true, road: true })
    ]
  };
})();
