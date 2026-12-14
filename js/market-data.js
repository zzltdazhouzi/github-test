/* 夜班 · 67超市：语义地图数据（纯数据，不依赖 DOM / three）
   —— 全游戏唯一的一份地图数据。世界几何体、碰撞体、路点、区域、交互点、任务目标、摄像头、
      灯光、躲藏点、出生点、武器位置、逃亡出口与剧情触发位置全部从这里读，
      小地图 / 大地图 / zoneKey / pickSpawn / 任务导航 / NPC 区域判断也读同一份。
   坐标约定：x 向东为正，z 向南（店门方向）为正，单位米；墙厚 0.2。

   建筑外轮廓 42 × 32 m（x ∈ [-21, 21]，z ∈ [-16, 16]），约 1,344 m²：
     · 前区（z 9.3 ~ 15.8）：收银区 / 门厅 / 服务台 / 67餐厅
     · 主卖场（z -6.8 ~ 9.3）：食品 / 饮料 / 零食 / 日用百货 / 生鲜 / 冷冻 + 促销堆头
       —— 南北向货架排 + 三条东西向通道（北通道 / 主通道 / 南通道）构成网格，
          外圈一圈环形路线，两条横向通道 + 中央纵通道可以绕开追兵、切断视线
     · 后区（z -15.8 ~ -6.8）：员工通道（东西向贯通）+ 后仓（东北角武器围笼）/
       卫生间 / 监控室 / 员工休息室 / 老板办公室 / 卸货区
     · 店外（z 15.8 以南）：人行道 / 停车场 / 逃亡公路与「67超市出口」霓虹拱门 */
(function () {
  'use strict';
  var NS = (window.NS = window.NS || {});
  var M = { version: 5, name: '67超市', bounds: [-21, -16, 21, 16], area: 1344 };

  /* ====================================================================== */
  /*  1. 可行走矩形：game.js 的 inWorld() 只读这一张表                         */
  /*     墙体与家具都是碰撞体，所以室内只需要一个大矩形 + 门洞由碰撞体让出来    */
  /* ====================================================================== */
  M.walk = [
    [-20.8, -15.8, 20.8, 16.0],      // 整栋建筑室内（含正门门洞厚度）
    [-21.0, 15.8, 21.0, 18.0],       // 店前人行道
    [-45.0, 18.0, 45.0, 68.0]        // 停车场 + 45m 逃亡公路
  ];

  /* ====================================================================== */
  /*  2. 语义区域：NPC 行为 / 混响 / 情报 / 区域名提示 / 大地图 / 小地图共用    */
  /*     矩形互不重叠，铺满整栋建筑与店外                                     */
  /* ====================================================================== */
  M.zones = [
    /* 前区 */
    { id: 'cashier',   name: '收银区',     rects: [[-20.8, 9.3, -4.5, 15.8]],  floor: 'floor',   dept: true },
    { id: 'entrance',  name: '门厅',       rects: [[-4.5, 9.3, 4.5, 15.8]],    floor: 'floor',   dept: true },
    { id: 'service',   name: '服务台',     rects: [[4.5, 9.3, 9.5, 15.8]],     floor: 'floor',   dept: true },
    { id: 'dining',    name: '67餐厅',     rects: [[9.5, 9.3, 20.8, 15.8]],    floor: 'tile',    dept: true },
    /* 主卖场 */
    { id: 'grocery',   name: '食品区',     rects: [[-20.8, -6.8, -11.8, 9.3]], floor: 'floor',   dept: true },
    { id: 'drinks',    name: '饮料区',     rects: [[-11.8, -6.8, -2.2, 9.3]],  floor: 'floor',   dept: true },
    { id: 'promo',     name: '促销堆头',   rects: [[-2.2, -6.8, 2.2, 9.3]],    floor: 'floor',   dept: true },
    { id: 'snacks',    name: '零食区',     rects: [[2.2, -6.8, 9.4, 9.3]],     floor: 'floor',   dept: true },
    { id: 'household', name: '日用百货',   rects: [[9.4, -6.8, 14.8, 9.3]],    floor: 'floor',   dept: true },
    { id: 'frozen',    name: '冷冻区',     rects: [[14.8, -6.8, 20.8, -0.6]],  floor: 'bathFloor', dept: true },
    { id: 'fresh',     name: '生鲜区',     rects: [[14.8, -0.6, 20.8, 9.3]],   floor: 'tile',    dept: true },
    /* 后区 */
    { id: 'corridor',  name: '员工通道',   rects: [[-20.8, -9.2, 20.8, -6.8]], floor: 'concFloor', dept: true },
    { id: 'warehouse', name: '后仓',       rects: [[-20.8, -15.8, -5.0, -9.2]], floor: 'concFloor', dept: true },
    { id: 'restroom',  name: '卫生间',     rects: [[-5.0, -15.8, -0.5, -9.2]], floor: 'bathFloor', dept: true },
    { id: 'cctv',      name: '监控室',     rects: [[-0.5, -15.8, 4.5, -9.2]],  floor: 'carpet',  dept: true },
    { id: 'lounge',    name: '员工休息室', rects: [[4.5, -15.8, 9.5, -9.2]],   floor: 'lino',    dept: true },
    { id: 'office',    name: '老板办公室', rects: [[9.5, -15.8, 14.5, -9.2]],  floor: 'wood',    dept: true },
    { id: 'dock',      name: '卸货区',     rects: [[14.5, -15.8, 20.8, -9.2]], floor: 'concFloor', dept: true },
    /* 店外 */
    { id: 'sidewalk',  name: '店前人行道', rects: [[-21.0, 15.8, 21.0, 18.0]],  floor: 'asphalt', dept: false },
    { id: 'parking',   name: '停车场',     rects: [[-21.0, 18.0, 21.0, 30.0]],  floor: 'asphalt', dept: false },
    { id: 'road',      name: '逃亡公路',   rects: [[-21.0, 30.0, 21.0, 68.0]],  floor: 'asphalt', dept: false }
  ];

  /* ====================================================================== */
  /*  3. 墙体：[x0, z0, x1, z1, 高, 材质]。既是碰撞体也是网格                   */
  /* ====================================================================== */
  M.walls = [
    /* 外墙 */
    [-21.0, -16.0, 21.0, -15.8, 4.2, 'conc'],            // 北墙
    [-21.0, -16.0, -20.8, 16.0, 4.2, 'wall'],            // 西墙
    [20.8, -16.0, 21.0, 16.0, 4.2, 'wall'],              // 东墙
    [-21.0, 15.8, -1.6, 16.0, 4.2, 'wall'],              // 南墙（正门以西）
    [1.6, 15.8, 21.0, 16.0, 4.2, 'wall'],                // 南墙（正门以东）
    /* 卖场 / 后区分隔墙 z ∈ [-7.0, -6.8]，留三个门洞 */
    [-20.8, -7.0, -18.2, -6.8, 3.2, 'wall'],             // 后仓通道门（backDoor）以西
    [-16.6, -7.0, -1.2, -6.8, 3.2, 'wall'],
    [0.4, -7.0, 12.4, -6.8, 3.2, 'wall'],
    [14.0, -7.0, 20.8, -6.8, 3.2, 'wall'],
    /* 员工通道 / 房间分隔墙 z ∈ [-9.4, -9.2]，留七个门洞 */
    [-20.8, -9.4, -19.2, -9.2, 3.2, 'conc'],
    [-18.0, -9.4, -7.6, -9.2, 3.2, 'conc'],
    [-6.4, -9.4, -3.4, -9.2, 3.2, 'wall'],
    [-2.4, -9.4, 1.5, -9.2, 3.2, 'wall'],
    [2.7, -9.4, 6.5, -9.2, 3.2, 'wall'],
    [7.9, -9.4, 11.4, -9.2, 3.2, 'wall'],
    [12.4, -9.4, 16.8, -9.2, 3.2, 'wall'],
    [18.2, -9.4, 20.8, -9.2, 3.2, 'conc'],
    /* 房间竖向隔墙 */
    [-5.2, -15.8, -5.0, -9.4, 3.2, 'wall'],              // 后仓 / 卫生间
    [-0.7, -15.8, -0.5, -9.4, 3.2, 'wall'],              // 卫生间 / 监控室
    [4.3, -15.8, 4.5, -9.4, 3.2, 'wall'],                // 监控室 / 休息室
    [9.3, -15.8, 9.5, -9.4, 3.2, 'wall'],                // 休息室 / 办公室
    [14.3, -15.8, 14.5, -9.4, 3.2, 'wall'],              // 办公室 / 卸货区
    /* 67餐厅隔断（南端敞开） */
    [9.4, 9.3, 9.6, 12.4, 3.2, 'wall']
  ];
  /* 门洞：只用来生成门楣 / 门框装饰，不产生碰撞体。dir = 'z' 表示墙沿 x 方向延伸 */
  M.openings = [
    { id: 'o_backdoor', x0: -18.2, x1: -16.6, z: -6.9, h: 2.3, top: 3.2 },
    { id: 'o_corridor_c', x0: -1.2, x1: 0.4, z: -6.9, h: 2.3, top: 3.2 },
    { id: 'o_corridor_e', x0: 12.4, x1: 14.0, z: -6.9, h: 2.3, top: 3.2 },
    { id: 'o_wh_w', x0: -19.2, x1: -18.0, z: -9.3, h: 2.3, top: 3.2 },
    { id: 'o_wh_e', x0: -7.6, x1: -6.4, z: -9.3, h: 2.3, top: 3.2 },
    { id: 'o_wc', x0: -3.4, x1: -2.4, z: -9.3, h: 2.1, top: 3.2 },
    { id: 'o_cctv', x0: 1.5, x1: 2.7, z: -9.3, h: 2.1, top: 3.2 },
    { id: 'o_lounge', x0: 6.5, x1: 7.9, z: -9.3, h: 2.3, top: 3.2 },
    { id: 'o_office', x0: 11.4, x1: 12.4, z: -9.3, h: 2.1, top: 3.2 },
    { id: 'o_dock', x0: 16.8, x1: 18.2, z: -9.3, h: 2.3, top: 3.2 },
    { id: 'o_front', x0: -1.6, x1: 1.6, z: 15.9, h: 2.5, top: 4.2 }
  ];

  /* ---------- 门：会挡路、挡声音、会被推开。col = 关门时的碰撞体（对象引用必须保留） ----------
     hinge: 合页位置 [x, z]；width: 门扇宽；dir: 门扇延伸方向（1 = +x）；openYaw: 全开转角 */
  M.doors = [
    { id: 'backDoor',  name: '后仓通道门', hinge: [-18.2, -6.9], width: 1.6, dir: 1, col: [-18.2, -7.0, -16.6, -6.8], openYaw: -1.45 },
    { id: 'rearDoor',  name: '后仓铁门',   hinge: [-6.4, -9.3],  width: 1.2, dir: -1, col: [-7.6, -9.4, -6.4, -9.2],   openYaw: -1.45 },
    { id: 'wcDoor',    name: '卫生间门',   hinge: [-2.4, -9.3],  width: 1.0, dir: -1, col: [-3.4, -9.4, -2.4, -9.2],   openYaw: -1.45 },
    { id: 'cctvDoor',  name: '监控室门',   hinge: [1.5, -9.3],   width: 1.2, dir: 1, col: [1.5, -9.4, 2.7, -9.2],     openYaw: 1.45 },
    { id: 'bossDoor',  name: '老板办公室门', hinge: [11.4, -9.3], width: 1.0, dir: 1, col: [11.4, -9.4, 12.4, -9.2],   openYaw: 1.45 }
  ];
  /* 正门（玻璃双开门，第五幕踹门）：世界搭建时单独建，这里只给坐标 */
  M.frontDoor = { x0: -1.6, x1: 1.6, z: 15.9, col: [-1.6, 15.8, 1.6, 16.0], openCol: [-1.75, 16.0, -1.45, 17.1] };

  /* ====================================================================== */
  /*  4. 房间：地板 / 天花板 / 主灯                                            */
  /* ====================================================================== */
  M.rooms = [
    { id: 'sales',     name: '主卖场',     rect: [-20.8, -6.8, 20.8, 15.8], ceil: 3.2, floor: 'floor' },
    { id: 'corridor',  name: '员工通道',   rect: [-20.8, -9.2, 20.8, -6.8], ceil: 3.2, floor: 'concFloor' },
    { id: 'warehouse', name: '后仓',       rect: [-20.8, -15.8, -5.0, -9.2], ceil: 4.2, floor: 'concFloor' },
    { id: 'restroom',  name: '卫生间',     rect: [-5.0, -15.8, -0.5, -9.2], ceil: 3.2, floor: 'bathFloor' },
    { id: 'cctv',      name: '监控室',     rect: [-0.5, -15.8, 4.5, -9.2],  ceil: 3.2, floor: 'carpet' },
    { id: 'lounge',    name: '员工休息室', rect: [4.5, -15.8, 9.5, -9.2],   ceil: 3.2, floor: 'lino' },
    { id: 'office',    name: '老板办公室', rect: [9.5, -15.8, 14.5, -9.2],  ceil: 3.2, floor: 'wood' },
    { id: 'dock',      name: '卸货区',     rect: [14.5, -15.8, 20.8, -9.2], ceil: 4.2, floor: 'concFloor' }
  ];

  /* ====================================================================== */
  /*  5. 卖场货架与陈列（几何体 + 碰撞体都从这张表生成）                       */
  /* ====================================================================== */
  /* 货架排：x 为中心线，z0~z1 为长度；dept 决定货品色系；label 是端头货架编号 */
  var GONDOLA_X = [-18.4, -15.4, -12.4, -8.8, -5.8, -2.8, 2.8, 5.8, 8.8, 12.4];
  var GONDOLA_DEPT = ['grocery', 'grocery', 'grocery', 'drinks', 'drinks', 'drinks', 'snacks', 'snacks', 'snacks', 'household'];
  M.gondolas = [];
  GONDOLA_X.forEach(function (x, i) {
    var label = String.fromCharCode(65 + i);        // A ~ J
    M.gondolas.push({ id: 'g' + label + 'n', x: x, z0: -3.8, z1: -0.4, dept: GONDOLA_DEPT[i], label: label + '1' });
    M.gondolas.push({ id: 'g' + label + 's', x: x, z0: 3.4, z1: 7.0, dept: GONDOLA_DEPT[i], label: label + '2' });
  });
  M.gondolaDepth = 1.2;

  /* 促销堆头：主通道两侧、货架端头前 */
  M.promos = [
    { id: 'p1', x: -15.4, z: 0.25, w: 1.1, d: 0.9, kind: 'stack' },
    { id: 'p2', x: -8.8,  z: 2.8,  w: 1.1, d: 0.9, kind: 'stack' },
    { id: 'p3', x: -5.8,  z: 0.25, w: 1.1, d: 0.9, kind: 'tower' },
    { id: 'p4', x: 5.8,   z: 0.25, w: 1.1, d: 0.9, kind: 'stack' },
    { id: 'p5', x: 8.8,   z: 2.8,  w: 1.1, d: 0.9, kind: 'tower' },
    { id: 'p6', x: 12.4,  z: 0.25, w: 1.1, d: 0.9, kind: 'stack' },
    { id: 'p7', x: -12.4, z: 2.8,  w: 1.1, d: 0.9, kind: 'stack' },
    { id: 'p8', x: 2.8,   z: 2.8,  w: 1.1, d: 0.9, kind: 'tower' }
  ];

  /* 靠墙冷藏柜（卖场北墙）：z 为柜体中心，depth 为进深。
     c1/c2 之间留 0.8m 缝（躲藏点 coolerGap），c4 东端让出东门洞的斜向进店路线 */
  M.coolers = [
    { id: 'c1', x0: -15.0, x1: -8.8,  z: -6.2, depth: 1.2, dir: 1, kind: 'chill' },
    { id: 'c2', x0: -8.0,  x1: -1.8,  z: -6.2, depth: 1.2, dir: 1, kind: 'chill' },
    { id: 'c3', x0: 1.0,   x1: 6.4,   z: -6.2, depth: 1.2, dir: 1, kind: 'chill' },
    { id: 'c4', x0: 6.8,   x1: 11.0,  z: -6.2, depth: 1.2, dir: 1, kind: 'chill' },
    { id: 'c5', x0: 15.2,  x1: 19.4,  z: -6.4, depth: 0.8, dir: 1, kind: 'frozen' }
  ];
  /* 冷冻岛柜：与北墙冷藏柜之间留 1.8m，两台之间留 1.6m（玩家与 NPC 都走得进去） */
  M.freezers = [
    { id: 'fz1', x: 17.8, z: -3.7, w: 3.2, d: 1.0 },
    { id: 'fz2', x: 17.8, z: -1.1, w: 3.2, d: 1.0 }
  ];
  /* 生鲜台：两台之间留 2.25m，生鲜区南端还空出 2.25m */
  M.produce = [
    { id: 'pr1', x: 17.8, z: 2.7, w: 3.2, d: 1.4, kind: 'fruit' },
    { id: 'pr2', x: 17.8, z: 6.35, w: 3.2, d: 1.4, kind: 'veg' }
  ];
  /* 收银台：x 为中心，z 为台面中心；cashier 站位在台面北侧，顾客排队在南侧 */
  M.registers = [
    { id: 'r1', x: -17.0, z: 12.6, w: 2.2, d: 0.8 },
    { id: 'r2', x: -13.0, z: 12.6, w: 2.2, d: 0.8, manned: true },
    { id: 'r3', x: -9.0,  z: 12.6, w: 2.2, d: 0.8 },
    { id: 'r4', x: -5.6,  z: 12.6, w: 2.2, d: 0.8 }
  ];
  /* 服务台 */
  M.serviceDesk = { x: 7.0, z: 11.9, w: 3.6, d: 0.6 };
  /* 67餐厅餐桌 */
  M.tables = [
    { id: 't1', x: 12.6, z: 10.9, w: 1.1, d: 1.1 }, { id: 't2', x: 16.2, z: 10.9, w: 1.1, d: 1.1 }, { id: 't3', x: 19.2, z: 10.9, w: 1.1, d: 1.1 },
    { id: 't4', x: 12.6, z: 14.0, w: 1.1, d: 1.1 }, { id: 't5', x: 16.2, z: 14.0, w: 1.1, d: 1.1 }, { id: 't6', x: 19.2, z: 14.0, w: 1.1, d: 1.1 }
  ];
  /* 后仓货架 */
  M.racks = [
    { id: 'rk1', z: -12.9, x0: -19.2, x1: -11.4, depth: 1.0, bays: 5 }
  ];
  /* 后仓 / 卸货区托盘堆 */
  M.pallets = [
    { id: 'pl1', x: -19.9, z: -15.2, stack: 3 }, { id: 'pl2', x: -18.3, z: -15.2, stack: 2 },
    { id: 'pl3', x: -12.4, z: -15.2, stack: 2 },
    { id: 'pl5', x: 15.6, z: -14.6, stack: 3 }, { id: 'pl6', x: 19.6, z: -14.6, stack: 2 },
    { id: 'pl7', x: 19.6, z: -11.0, stack: 1 }
  ];
  /* 武器围笼（后仓东北角） */
  M.cage = { x0: -9.0, x1: -5.2, z0: -15.6, z1: -12.0, h: 2.6, gate: { x0: -7.9, x1: -6.3, z: -12.0 }, gun: [-7.1, 1.0, -15.0], ammo: [-5.75, 0.7, -14.9] };
  /* 后仓 / 卸货区吊灯：state 1 = 正常，2 = 接触不良，0 = 坏了 */
  M.whFix = [[-17.5, -11.4, 1], [-11.5, -11.4, 1], [-17.5, -14.4, 1], [-11.5, -14.4, 2], [17.6, -11.6, 1], [17.6, -14.4, 0]];

  /* ====================================================================== */
  /*  6. 悬挂式区域标识 / 货架编号 / 指示牌 / 墙面导向图 / 促销海报             */
  /* ====================================================================== */
  /* 悬挂标识：挂在主要路口的正上方，双面可读 */
  M.hangSigns = [
    { x: 0,     z: 1.5,  text: '促销堆头',  sub: '本期特卖 · 满 67 减 6',  color: '#d7263d', w: 3.2 },
    { x: -10.6, z: 1.5,  text: '食品区',    sub: 'A–C 排 · 粮油调味',      color: '#1e6fd9', w: 3.0 },
    { x: -4.3,  z: 1.5,  text: '饮料区',    sub: 'D–F 排 · 牛奶果汁',      color: '#0f9d8f', w: 3.0 },
    { x: 4.3,   z: 1.5,  text: '零食区',    sub: 'G–I 排 · 薯片辣条',      color: '#e8871e', w: 3.0 },
    { x: 10.6,  z: 1.5,  text: '日用百货',  sub: 'J 排 · 纸品清洁',        color: '#7b4bc4', w: 3.0 },
    { x: 15.5,  z: 1.5,  text: '生鲜 · 冷冻', sub: '果蔬肉蛋 · 速冻水饺',  color: '#2e9e4b', w: 3.4 },
    { x: 0,     z: 8.15, text: '收银台 ←  → 67餐厅', sub: '出口 · 服务台', color: '#2a2d33', w: 4.6 },
    { x: 0,     z: -4.7, text: '后仓 · 员工通道', sub: '员工专用 · 顾客止步', color: '#b23a48', w: 4.2 },
    { x: -10.6, z: -4.7, text: '冷藏柜',    sub: '酸奶 · 鲜奶 · 饮料',      color: '#1e6fd9', w: 2.6 },
    { x: 10.6,  z: -4.7, text: '冷藏柜',    sub: '酸奶 · 鲜奶 · 饮料',      color: '#1e6fd9', w: 2.6 }
  ];
  /* 货架端头编号牌（每排货架朝向主通道的一端） */
  M.aisleTags = GONDOLA_X.map(function (x, i) {
    return { x: x, z: -0.35, label: String.fromCharCode(65 + i) + '1', dept: GONDOLA_DEPT[i] };
  }).concat(GONDOLA_X.map(function (x, i) {
    return { x: x, z: 3.35, label: String.fromCharCode(65 + i) + '2', dept: GONDOLA_DEPT[i] };
  }));
  /* 墙面导向图（可交互查看的大地图） */
  M.directory = [
    { id: 'dir_entrance', x: -3.0, y: 1.7, z: 15.788, dir: 'z-', w: 2.4, h: 1.7, name: '店面导向图' },
    { id: 'dir_corridor', x: -19.5, y: 1.7, z: -6.788, dir: 'z+', w: 2.4, h: 1.7, name: '后区导向图' }
  ];
  /* 促销海报：贴在墙面 / 隔断上（坐标就是墙面，搭建时向外偏 1.2cm） */
  M.posters = [
    { x: -20.8, y: 1.75, z: -4.7,  dir: 'x+', kind: 'rules' },
    { x: -20.8, y: 1.75, z: 2.0,   dir: 'x+', kind: 'sale' },
    { x: -20.8, y: 1.75, z: 6.0,   dir: 'x+', kind: 'hire' },
    { x: 20.8,  y: 1.75, z: -3.0,  dir: 'x-', kind: 'sale' },
    { x: 20.8,  y: 1.75, z: 5.0,   dir: 'x-', kind: 'sale' },
    { x: 9.4,   y: 1.75, z: 10.4,  dir: 'x-', kind: 'sale' },
    { x: 9.6,   y: 1.75, z: 11.4,  dir: 'x+', kind: 'noodle' },
    { x: -1.5,  y: 1.75, z: -9.4,  dir: 'z-', kind: 'rules' }
  ];

  /* ====================================================================== */
  /*  7. 灯光：source 数量远多于硬件灯，运行时按相机挑选 12 + 2 盏             */
  /*     role 决定 world.js 把它们归到哪一组（L.ceil / L.fridge / ...）         */
  /* ====================================================================== */
  M.lights = [];
  (function () {
    function add(o) { M.lights.push(o); return o; }
    /* 主卖场吊顶灯：每 8m × 6m 一盏 */
    [-16, -8, 0, 8, 16].forEach(function (x) {
      [-3.5, 2.5, 8.5].forEach(function (z) {
        add({ x: x, y: 2.7, z: z, color: 0xe2ecff, intensity: 0.5, range: 15, role: 'ceil', mkt: true });
      });
    });
    /* 冷藏柜冷光 */
    [[-11.5, -5.4], [-4.9, -5.4], [3.7, -5.4], [9.3, -5.4]].forEach(function (p) {
      add({ x: p[0], y: 1.5, z: p[1], color: 0xa9d8ff, intensity: 0.34, range: 8, role: 'fridge' });
    });
    /* 冷冻 / 生鲜 */
    add({ x: 17.8, y: 2.6, z: -2.4, color: 0xcfe4ff, intensity: 0.55, range: 11, role: 'ceil', mkt: true });
    add({ x: 17.8, y: 2.6, z: 4.5, color: 0xfff0d8, intensity: 0.6, range: 11, role: 'ceil', mkt: true });
    /* 前区 */
    add({ x: -13.0, y: 2.6, z: 12.0, color: 0xe2ecff, intensity: 0.5, range: 13, role: 'ceil' });
    add({ x: 0, y: 2.6, z: 12.6, color: 0xe2ecff, intensity: 0.5, range: 13, role: 'ceil' });
    add({ x: 7.0, y: 2.6, z: 12.0, color: 0xffe6b8, intensity: 0.5, range: 11, role: 'ceil' });
    add({ x: 15.2, y: 2.6, z: 12.6, color: 0xffd9a0, intensity: 0.6, range: 13, role: 'ceil' });
    /* 员工通道 */
    [-16, -8, 0, 8, 16].forEach(function (x) {
      add({ x: x, y: 2.6, z: -8.0, color: 0xffe6b8, intensity: 0.5, range: 12, role: 'ceil' });
    });
    /* 房间：卫生间单独一组（关灯后靠 restPanel）；休息室是一盏会晃的吊灯 */
    add({ x: -2.75, y: 2.6, z: -12.5, color: 0xdff5ea, intensity: 0.6, range: 8, role: 'rest' });
    add({ x: 2.0, y: 2.6, z: -12.5, color: 0x9fd0ff, intensity: 0.5, range: 8, role: 'ceil' });
    add({ x: 7.0, y: 2.34, z: -12.6, color: 0xffcf8a, intensity: 0.6, range: 8, role: 'back' });
    add({ x: 12.0, y: 2.6, z: -12.5, color: 0xffcf8a, intensity: 0.7, range: 8, role: 'ceil' });
    /* 收银台（值夜班的那台）头顶单独一盏，停电时靠它看清小票 */
    add({ x: -13.0, y: 2.5, z: 11.8, color: 0xe2ecff, intensity: 0.42, range: 7.5, role: 'counter' });
    /* 后仓 / 卸货区补光：模拟墙面和水泥地互相反射的那点光，不然背光面会死黑 */
    [[-13, -12.6], [-13, -14.4], [-7.1, -13.4], [17.6, -12.6]].forEach(function (p) {
      add({ x: p[0], y: 1.3, z: p[1], color: 0xcfd8e6, intensity: 0.22, range: 15, role: 'whFill' });
    });
    /* 店外 */
    add({ x: 2.6, y: 6.0, z: 20.6, color: 0xffb066, intensity: 1.5, range: 22, role: 'street' });
    /* 应急红灯（猎杀时脉动） */
    [[0, 2.7, 1.5, 16], [-10.6, 2.7, 1.5, 14], [10.6, 2.7, 1.5, 14], [0, 2.7, 8.5, 14],
     [-14, 2.6, -8.0, 12], [14, 2.6, -8.0, 12], [-13, 3.6, -12.6, 16], [17.6, 3.6, -12.6, 12]].forEach(function (p) {
      add({ x: p[0], y: p[1], z: p[2], color: 0xff2418, intensity: 0, range: p[3], role: 'emg', base: 1.9 });
    });
  })();

  /* ====================================================================== */
  /*  8. 路点图：卖场按通道网格自动生成，其余手工补                             */
  /* ====================================================================== */
  var AISLE_X = [-19.9, -16.9, -13.9, -10.6, -7.3, -4.3, 0, 4.3, 7.3, 10.6, 13.9, 15.5, 20.1];
  var AISLE_Z = [-4.7, -2.1, 1.5, 5.2, 8.15];
  var AISLE_Z_E = [0, 2, 4];              // 只有这三条东西向通道能横向走通
  M.nodes = {};
  M.edges = [];
  function node(id, x, z) { if (!M.nodes[id]) M.nodes[id] = [x, z]; return id; }
  function link(a, b) { if (M.nodes[a] && M.nodes[b] && a !== b) M.edges.push([a, b]); }

  AISLE_X.forEach(function (x, xi) {
    AISLE_Z.forEach(function (z, zi) { node('s' + xi + '_' + zi, x, z); });
    for (var zi = 0; zi < AISLE_Z.length - 1; zi++) link('s' + xi + '_' + zi, 's' + xi + '_' + (zi + 1));
  });
  AISLE_Z_E.forEach(function (zi) {
    for (var xi = 0; xi < AISLE_X.length - 1; xi++) link('s' + xi + '_' + zi, 's' + (xi + 1) + '_' + zi);
  });
  /* 冷冻 / 生鲜那排岛柜自己留了两条横向通道（z = -2.1 与 z = 5.2），其余货架排不通 */
  link('s11_1', 's12_1'); link('s11_3', 's12_3');

  /* 卖场北墙三个门洞 ↔ 员工通道（门洞节点与通道节点同 x，保证穿过门洞的那条边是垂直的） */
  var DOORWAY = [
    { id: 'dw_back',  x: -17.4, z: -6.9, floor: 's1_0',  hall: 'h_1' },
    { id: 'dw_mid',   x: -0.4,  z: -6.9, floor: 's6_0',  hall: 'h_7' },
    { id: 'dw_east',  x: 13.2,  z: -6.9, floor: 's10_0', hall: 'h_12' }
  ];
  DOORWAY.forEach(function (d) { node(d.id, d.x, d.z); });
  /* 员工通道：z = -8.0 东西向贯通。hd_* 是每个房间门洞正前方的节点 */
  var HALL = [
    ['h_0', -19.9], ['hd_whw', -18.6], ['h_1', -17.4], ['h_2', -16.9], ['h_3', -13.9], ['h_4', -10.6],
    ['h_5', -7.3], ['hd_whe', -7.0], ['h_6', -4.3], ['hd_wc', -2.9], ['h_7', -0.4], ['h_8', 0],
    ['hd_cctv', 2.1], ['h_9', 4.3], ['hd_lng', 7.2], ['h_10', 7.3], ['h_11', 10.6], ['hd_off', 11.9],
    ['h_12', 13.2], ['h_13', 13.9], ['h_14', 16.5], ['hd_dock', 17.5], ['h_15', 19.5]
  ];
  HALL.forEach(function (n) { node(n[0], n[1], -8.0); });
  for (var hi = 0; hi < HALL.length - 1; hi++) link(HALL[hi][0], HALL[hi + 1][0]);
  DOORWAY.forEach(function (d) { link(d.id, d.floor); link(d.id, d.hall); });

  /* 房间门洞（z = -9.3）与房间内部 */
  var ROOMS = [
    { id: 'wh',   door: 'dwh_w',  dx: -18.6, hall: 'hd_whw',  nodes: [['wh0b', -18.6, -10.2], ['wh0', -19.9, -10.2], ['wh1', -16.9, -10.2], ['wh2', -13.9, -10.2], ['wh3', -10.6, -10.2], ['wh4', -7.3, -10.2], ['wh5', -19.9, -14.0], ['wh6', -16.9, -14.0], ['wh7', -13.9, -14.0], ['wh8', -10.6, -14.0], ['cage', -7.1, -13.4]] },
    { id: 'wh2',  door: 'dwh_e',  dx: -7.0,  hall: 'hd_whe',  nodes: [['wh4b', -7.0, -10.2], ['wh4', -7.3, -10.2], ['cage', -7.1, -13.4]] },
    { id: 'wc',   door: 'dwc',    dx: -2.9,  hall: 'hd_wc',   nodes: [['wc0', -2.9, -10.4], ['wc1', -2.9, -12.6], ['wc2', -3.9, -14.0], ['wc3', -1.5, -13.4]] },
    { id: 'cctv', door: 'dcctv',  dx: 2.1,   hall: 'hd_cctv', nodes: [['cc0', 2.1, -10.4], ['cc1', 2.1, -12.6], ['cc2', 0.5, -13.6], ['cc3', 3.6, -13.6]] },
    { id: 'lng',  door: 'dlng',   dx: 7.2,   hall: 'hd_lng',  nodes: [['lg0', 7.2, -10.4], ['lg1', 6.0, -13.2], ['lg2', 8.4, -13.2]] },
    { id: 'off',  door: 'doff',   dx: 11.9,  hall: 'hd_off',  nodes: [['of0', 11.9, -10.4], ['of1', 11.9, -12.4], ['of2', 10.4, -13.8], ['of3', 13.6, -13.8]] },
    { id: 'dock', door: 'ddock',  dx: 17.5,  hall: 'hd_dock', nodes: [['dk0', 17.5, -10.4], ['dk1', 17.5, -12.8], ['dk2', 15.6, -13.6], ['dk3', 19.4, -13.6]] }
  ];
  ROOMS.forEach(function (r) {
    node(r.door, r.dx, -9.3);
    link(r.door, r.hall);
    r.nodes.forEach(function (n) { node(n[0], n[1], n[2]); });
  });
  link('dwh_w', 'wh0b'); link('wh0b', 'wh0'); link('wh0b', 'wh1'); link('wh1', 'wh2'); link('wh2', 'wh3'); link('wh3', 'wh4');
  link('wh4', 'wh4b'); link('wh4b', 'dwh_e');
  link('wh0', 'wh5'); link('wh5', 'wh6'); link('wh6', 'wh7'); link('wh7', 'wh8'); link('wh8', 'wh3');
  link('wh4', 'cage');
  link('dwc', 'wc0'); link('wc0', 'wc1'); link('wc1', 'wc2'); link('wc1', 'wc3'); link('wc2', 'wc3');
  link('dcctv', 'cc0'); link('cc0', 'cc1'); link('cc1', 'cc2'); link('cc1', 'cc3'); link('cc2', 'cc3');
  link('dlng', 'lg0'); link('lg0', 'lg1'); link('lg0', 'lg2'); link('lg1', 'lg2');
  link('doff', 'of0'); link('of0', 'of1'); link('of1', 'of2'); link('of1', 'of3'); link('of2', 'of3');
  link('ddock', 'dk0'); link('dk0', 'dk1'); link('dk1', 'dk2'); link('dk1', 'dk3'); link('dk2', 'dk3');

  /* 前区。收银台之间的缝隙才走得通，所以 cs/cq 落在缝隙里而不是台面正前方 */
  var FRONT = [
    ['cs0', -19.0, 11.3], ['cs1', -15.0, 11.3], ['cs2', -11.0, 11.3], ['cs3', -7.3, 11.3],
    ['cq0', -19.0, 14.2], ['cq1', -15.0, 14.2], ['cq2', -11.0, 14.2], ['cq3', -7.3, 14.2],
    ['en0', -3.0, 10.6], ['en1', 0, 10.6], ['en2', 3.0, 10.6], ['en3', 0, 13.2], ['en4', -2.6, 14.6], ['en5', 2.6, 14.6],
    ['sv0', 7.0, 10.6], ['sv1', 7.0, 13.4],
    ['dn0', 11.2, 12.6], ['dn1', 14.4, 12.6], ['dn2', 17.6, 12.6], ['dn3', 11.2, 9.9], ['dn4', 14.4, 9.9], ['dn5', 17.6, 9.9],
    ['dn6', 11.2, 15.2], ['dn7', 14.4, 15.2], ['dn8', 17.6, 15.2]
  ];
  FRONT.forEach(function (n) { node(n[0], n[1], n[2]); });
  /* 前区接卖场南通道（z = 8.15） */
  link('cs0', 's0_4'); link('cs1', 's2_4'); link('cs2', 's4_4'); link('cs3', 's5_4');
  link('cs0', 'cq0'); link('cs1', 'cq1'); link('cs2', 'cq2'); link('cs3', 'cq3');
  link('cq0', 'cq1'); link('cq1', 'cq2'); link('cq2', 'cq3');
  link('cq3', 'en4'); link('en4', 'en3'); link('en5', 'en3');
  link('en0', 's5_4'); link('en1', 's6_4'); link('en2', 's7_4');
  link('en0', 'en1'); link('en1', 'en2'); link('en3', 'en1'); link('en4', 'en0'); link('en5', 'en2');
  link('en2', 'sv0'); link('sv0', 's7_4'); link('sv1', 'en5'); link('sv1', 'dn6');
  link('dn3', 'dn4'); link('dn4', 'dn5'); link('dn5', 'dn2'); link('dn2', 'dn1'); link('dn1', 'dn0'); link('dn0', 'dn3');
  link('dn0', 'dn6'); link('dn1', 'dn7'); link('dn2', 'dn8'); link('dn6', 'dn7'); link('dn7', 'dn8');
  link('dn3', 's9_4'); link('dn4', 's10_4'); link('dn5', 's11_4');
  link('dn6', 's9_4');

  /* 店外 */
  var OUT = [['out0', 0, 17.0], ['out1', -4.6, 17.0], ['out2', 4.6, 17.0], ['out3', 0, 21.0], ['out4', -6.0, 22.0], ['out5', 6.0, 22.0],
    ['out6', 0, 28.0], ['out7', 0, 36.0], ['out8', 0, 44.0], ['out9', 0, 52.0], ['out10', 0, 60.0]];
  OUT.forEach(function (n) { node(n[0], n[1], n[2]); });
  link('en3', 'out0'); link('out0', 'out1'); link('out0', 'out2'); link('out1', 'out4'); link('out2', 'out5');
  link('out0', 'out3'); link('out3', 'out4'); link('out3', 'out5'); link('out3', 'out6');
  link('out6', 'out7'); link('out7', 'out8'); link('out8', 'out9'); link('out9', 'out10');

  /* ====================================================================== */
  /*  9. 交互点（世界坐标，y 为离地高度）                                      */
  /* ====================================================================== */
  M.poi = {
    /* 收银 / 前区 */
    register:   [-13.0, 1.0, 12.6],
    cashierSpot: [-13.0, 0, 11.3],
    serviceDesk: [7.0, 1.0, 11.9],
    frontdoor:  [0, 1.2, 15.9],
    scooter:    [3.2, 0.55, 17.9],
    directory:  [-3.0, 1.5, 15.2],
    directory2: [-19.5, 1.5, -6.4],
    /* 卖场（都落在货架朝通道的那一面上，x 为货品外沿） */
    groceryShelf: [-11.88, 0.95, -2.1],
    drinksShelf:  [-5.28, 0.95, -2.1],
    snacksShelf:  [6.32, 0.95, -2.1],
    householdShelf: [12.92, 0.95, -2.1],
    restock:    [-5.28, 0.95, -2.1],
    coolerA:    [-11.5, 1.1, -5.6],
    coolerB:    [3.7, 1.1, -5.6],
    freshShelfA: [17.8, 0.95, 2.7],
    freshShelfB: [17.8, 0.95, 6.35],
    freshScale:  [16.5, 1.0, 2.7],
    freshSpill:  [14.9, 0.05, 2.0],
    freezerA:   [17.8, 1.0, -3.7],
    freezerB:   [17.8, 1.0, -1.1],
    frostSpill: [15.6, 0.05, -2.6],
    promoStack: [5.8, 0.9, 0.25],
    aisleSpill: [-10.6, 0.05, 1.5],
    /* 员工通道 / 后区 */
    breaker2:   [-9.6, 1.5, -9.15],
    stock:      [-13.0, 0.9, -11.6],
    cageLock:   [-7.1, 1.25, -12.0],
    cageGun:    [-7.1, 1.0, -15.0],
    cageAmmo:   [-5.75, 0.7, -14.9],
    whShelf:    [-16.9, 1.72, -12.9],
    cctvDesk:   [2.0, 1.05, -14.6],
    paMic:      [0.2, 1.2, -14.8],
    lockerA:    [5.0, 1.2, -12.9],
    lockerB:    [5.0, 1.2, -14.7],
    sofa:       [8.4, 0.5, -15.0],
    water:      [9.0, 1.1, -11.2],
    bossDesk:   [12.0, 0.85, -14.9],
    bossPhone:  [12.9, 0.82, -14.9],
    bossSafe:   [10.2, 0.7, -15.2],
    bossRoster: [10.0, 1.4, -9.6],
    bossPA:     [14.0, 1.1, -15.2],
    palletA:    [15.6, 0.5, -14.6],
    palletB:    [19.6, 0.5, -11.0],
    handTruck:  [20.2, 0.8, -12.6],
    rollup:     [17.6, 1.4, -15.7],
    wcDoor:     [-2.9, 1.1, -9.3],
    wcSink:     [-4.6, 1.0, -11.6],
    wcStall:    [-1.5, 0.6, -15.2]
  };

  /* 卖场地面：market.js 的 inSalesFloor() 判定用 */
  M.walkBase = [[-20.8, -6.8, 20.8, 15.8]];

  /* ====================================================================== */
  /*  10. 可交互商品：火箭浣熊会打碎、顾客会拿、灭霸打响指会消失                */
  /*     货架商品：item 落在货架朝通道那一面的层板上（x 距货架中线 0.30，       */
  /*     y = 0.705 时模型底面正好压在 0.62 那层层板上），stand 落在通道里      */
  /* ====================================================================== */
  M.shelves = [
    { id: 'gr_rice',   zone: 'grocery',   kind: 'carton',  stand: [-13.5, -2.1], yaw: 1.5708,   item: [-12.70, 0.705, -2.1], floor: [-13.5, -2.1], price: 2, name: '大米' },
    { id: 'gr_oil',    zone: 'grocery',   kind: 'bottle',  stand: [-16.5, 5.2],  yaw: 1.5708,   item: [-15.70, 0.705, 5.2],  floor: [-16.5, 5.2],  price: 3, name: '食用油' },
    { id: 'dr_milk',   zone: 'drinks',    kind: 'bottle',  stand: [-6.95, -2.1], yaw: 1.5708,   item: [-6.10, 0.705, -2.1],  floor: [-6.95, -2.1], price: 1, name: '牛奶' },
    { id: 'dr_juice',  zone: 'drinks',    kind: 'bottle',  stand: [-9.95, 5.2],  yaw: 1.5708,   item: [-9.10, 0.705, 5.2],   floor: [-9.95, 5.2],  price: 2, name: '果汁' },
    { id: 'sn_chips',  zone: 'snacks',    kind: 'can',     stand: [4.7, -2.1],   yaw: 1.5708,   item: [5.50, 0.705, -2.1],   floor: [4.7, -2.1],   price: 2, name: '薯片' },
    { id: 'sn_spicy',  zone: 'snacks',    kind: 'carton',  stand: [7.7, 5.2],    yaw: 1.5708,   item: [8.50, 0.705, 5.2],    floor: [7.7, 5.2],    price: 1, name: '棍母辣条' },
    { id: 'hh_paper',  zone: 'household', kind: 'carton',  stand: [11.3, -2.1],  yaw: 1.5708,   item: [12.10, 0.705, -2.1],  floor: [11.3, -2.1],  price: 3, name: '卷纸' },
    { id: 'hh_soap',   zone: 'household', kind: 'bottle',  stand: [11.3, 5.2],   yaw: 1.5708,   item: [12.10, 0.705, 5.2],   floor: [11.3, 5.2],   price: 2, name: '洗洁精' },
    { id: 'fr_apple',  zone: 'fresh',     kind: 'produce', stand: [17.8, 1.5],   yaw: 0,        item: [17.8, 0.95, 2.7],   floor: [17.8, 1.4],   price: 2, name: '苹果' },
    { id: 'fr_veg',    zone: 'fresh',     kind: 'produce', stand: [17.8, 5.2],   yaw: 0,        item: [17.8, 0.95, 6.35],  floor: [17.8, 5.1],   price: 2, name: '青菜' },
    { id: 'fz_dump',   zone: 'frozen',    kind: 'carton',  stand: [17.8, -4.7],  yaw: 0,        item: [17.8, 1.0, -3.7],   floor: [17.8, -4.8],  price: 3, name: '速冻水饺' },
    { id: 'fz_ice',    zone: 'frozen',    kind: 'bottle',  stand: [17.8, -2.1],  yaw: 0,        item: [17.8, 1.0, -1.1],   floor: [17.8, -2.2],  price: 2, name: '冰棍' },
    { id: 'un_box',    zone: 'dock',      kind: 'carton',  stand: [15.6, -13.4], yaw: 3.1416,   item: [15.6, 1.16, -14.6], floor: [15.6, -13.3], price: 0, name: '货箱' },
    { id: 'un_can',    zone: 'dock',      kind: 'can',     stand: [19.6, -9.95], yaw: 3.1416,   item: [19.6, 0.60, -11.0], floor: [19.6, -10.0], price: 0, name: '罐头' },
    { id: 'wh_box',    zone: 'warehouse', kind: 'carton',  stand: [-16.9, -12.0], yaw: 3.1416,  item: [-16.9, 1.72, -12.9], floor: [-16.9, -11.9], price: 0, name: '整箱货' }
  ];

  /* ====================================================================== */
  /*  11. 埋伏 / 躲藏点（贵宾犬等待位、浣熊避险位、玩家躲藏位）                  */
  /*     x/z = 藏身时镜头所在的位置；fx/fz = 走出来之后站的位置（必须可走）      */
  /*     yaw = 藏好后镜头朝向（朝出口方向，相机约定：前 = (-sin, 0, -cos)）      */
  /*     node = 最近的可达路点；kind 决定 world.js 摆什么道具、game.js 藏哪件模型  */
  /* ====================================================================== */
  M.hideSpots = [
    { id: 'counter',      zone: 'cashier',   node: 'cs2',   x: -13.0, z: 12.6,  fx: -13.0, fz: 11.3,  yaw: 0,       y: 0.5,  kind: 'counter' },
    { id: 'gondolaA',     zone: 'grocery',   node: 's1_1',  x: -15.4, z: -2.1,  fx: -16.9, fz: -2.1,  yaw: 1.5708,  y: 0.85, kind: 'rack' },
    { id: 'gondolaB',     zone: 'snacks',    node: 's7_3',  x: 5.8,   z: 5.2,   fx: 4.3,   fz: 5.2,   yaw: 1.5708,  y: 0.85, kind: 'rack' },
    { id: 'coolerGap',    zone: 'drinks',    node: 's4_0',  x: -8.4,  z: -5.9,  fx: -8.4,  fz: -4.7,  yaw: 3.1416,  y: 1.0,  kind: 'gap' },
    { id: 'produceBin',   zone: 'fresh',     node: 's11_2', x: 16.05, z: 2.6,   fx: 16.05, fz: 1.5,   yaw: 0,       y: 0.7,  kind: 'bin' },
    { id: 'freezer',      zone: 'frozen',    node: 's12_0', x: 20.1,  z: -5.9,  fx: 20.1,  fz: -4.7,  yaw: 3.1416,  y: 1.0,  kind: 'freezer' },
    { id: 'promoTower',   zone: 'drinks',    node: 's5_1',  x: -5.8,  z: 0.25,  fx: -4.3,  fz: 0.25,  yaw: -1.5708, y: 0.8,  kind: 'tower' },
    { id: 'diningBooth',  zone: 'dining',    node: 'dn8',   x: 16.2,  z: 14.0,  fx: 16.2,  fz: 14.9,  yaw: 3.1416,  y: 0.5,  kind: 'table' },
    { id: 'serviceDesk',  zone: 'service',   node: 'sv1',   x: 7.0,   z: 11.9,  fx: 7.0,   fz: 13.4,  yaw: 3.1416,  y: 0.5,  kind: 'counter' },
    { id: 'loungeLocker', zone: 'lounge',    node: 'lg1',   x: 4.75,  z: -13.8, fx: 6.0,   fz: -13.8, yaw: -1.5708, y: 1.5,  kind: 'locker' },
    { id: 'whRack',       zone: 'warehouse', node: 'wh6',   x: -16.9, z: -13.0, fx: -16.9, fz: -14.0, yaw: 3.1416,  y: 0.85, kind: 'rack' },
    { id: 'dockPallet',   zone: 'dock',      node: 'dk3',   x: 19.6,  z: -14.6, fx: 19.6,  fz: -13.4, yaw: 0,       y: 0.7,  kind: 'pallet' },
    { id: 'wcStall',      zone: 'restroom',  node: 'wc3',   x: -1.5,  z: -15.0, fx: -1.5,  fz: -13.4, yaw: 0,       y: 1.0,  kind: 'stall' }
  ];

  /* ====================================================================== */
  /*  12. 工作（小丑发布；报酬单位是棍母辣条）                                   */
  /*      kind: carry 搬运 / hold 长按 / serve 收银 / fix 维修 / clean 清洁    */
  /*      限时由 market.js 按实际寻路距离重算，这里只给兜底值                    */
  /* ====================================================================== */
  M.jobs = [
    { id: 'restock_fresh',     name: '生鲜理货',   kind: 'carry', from: 'stock',   to: 'freshShelfA',    pay: 2, sec: 60, zone: 'fresh' },
    { id: 'replenish_frozen',  name: '冷冻补货',   kind: 'carry', from: 'stock',   to: 'freezerA',       pay: 2, sec: 65, zone: 'frozen' },
    { id: 'restock_grocery',   name: '食品区补货', kind: 'carry', from: 'stock',   to: 'groceryShelf',   pay: 2, sec: 60, zone: 'grocery' },
    { id: 'restock_snacks',    name: '零食区补货', kind: 'carry', from: 'stock',   to: 'snacksShelf',    pay: 2, sec: 60, zone: 'snacks' },
    { id: 'clean_fresh',       name: '清理生鲜区', kind: 'clean', to: 'freshSpill',                      pay: 1, sec: 35, zone: 'fresh' },
    { id: 'clean_frost',       name: '清理冷冻区', kind: 'clean', to: 'frostSpill',                      pay: 1, sec: 35, zone: 'frozen' },
    { id: 'clean_aisle',       name: '清理主通道', kind: 'clean', to: 'aisleSpill',                      pay: 1, sec: 30, zone: 'promo' },
    { id: 'unload',            name: '卸货',       kind: 'carry', from: 'palletA', to: 'stock',          pay: 3, sec: 70, zone: 'dock' },
    { id: 'fix_cctv',          name: '维修监控',   kind: 'fix',   to: 'cctvDesk',                        pay: 3, sec: 90, zone: 'cctv', needs: 'ironman' },
    { id: 'fix_light',         name: '检修照明',   kind: 'fix',   to: 'breaker2',                        pay: 2, sec: 45, zone: 'corridor' },
    { id: 'serve',             name: '收银',       kind: 'serve', to: 'register',                        pay: 1, sec: 110, zone: 'cashier' },
    { id: 'settle',            name: '工资结算',   kind: 'settle', to: 'bossDesk',                       pay: 0, sec: 0,  zone: 'office' }
  ];

  /* ---------- 价格（单位：棍母辣条） ---------- */
  M.prices = { water: 1, chips: 2, oden: 3, noodleChoc: 5, noodleSausage: 5, milk: 1, sausage: 2, veg: 2, dumpling: 3, service: 2 };

  /* ====================================================================== */
  /*  13. 监控机位（监控室用）：位置 + 朝向                                     */
  /* ====================================================================== */
  M.cams = [
    { id: 'cam_entrance', pos: [-3.6, 2.9, 15.2],  look: [2.0, 1.0, 10.5] },
    { id: 'cam_cashier',  pos: [-20.0, 2.9, 9.8],  look: [-11.0, 1.0, 13.5] },
    { id: 'cam_grocery',  pos: [-20.0, 2.9, -6.0], look: [-13.0, 1.0, 2.0] },
    { id: 'cam_center',   pos: [0, 2.9, -6.0],     look: [0, 1.0, 3.0] },
    { id: 'cam_snacks',   pos: [9.0, 2.9, -6.0],   look: [5.0, 1.0, 3.0] },
    { id: 'cam_fresh',    pos: [20.2, 2.9, 9.0],   look: [16.5, 1.0, 4.5] },
    { id: 'cam_hall',     pos: [-20.2, 2.9, -8.0], look: [4.0, 1.0, -8.0] },
    { id: 'cam_dock',     pos: [20.2, 3.6, -9.8],  look: [16.5, 1.0, -14.0] }
  ];

  /* ====================================================================== */
  /*  14. NPC / 经营用的站位（世界坐标 [x, z]）                                 */
  /* ====================================================================== */
  M.spots = {
    doorOut:    [0, 17.4],                 // 店门外（顾客入场 / 离场）
    doorIn:     [0, 13.2],                 // 店内门厅
    cashier:    [-13.0, 11.3],             // 收银员站位（玩家值守收银台时站这里）
    dispatchStand: [-14.6, 11.6],          // 老板在收银区派活时的站位（收银台 r1 / r2 之间的过道）
    queue:      [[-13.0, 13.8], [-12.4, 14.5], [-11.8, 15.1]],   // 顾客排队位（柜台南侧）
    duckTill:   [-11.2, 11.3],             // 鸭子守收银台时的站位
    stock:      [-13.0, -10.6],            // 仓库取货点
    bossDesk:   [12.0, -13.8],             // 小丑在办公室的站位
    bossFront:  [11.9, -11.0],             // 鸭子讨薪时站的位置
    bossStand:  [17.6, 12.6],                // 67餐厅领域：小丑站在拌面旁边
    food:       [14.4, 12.6],              // 餐厅中央桌间走道
    rocketDance: [-7.3, 5.2],              // 火箭浣熊首遇：饮料区货架中间
    cageGate:   [-7.1, -11.2],             // 围笼门口（撬锁时追兵能围上来）
    /* 猎杀退守位：搜查完躲藏点之后往卖场另一头走，别在原地打转 */
    huntNorthW: [-7.3, -4.7],              // 卖场北通道西段
    huntNorthE: [7.3, -4.7],               // 卖场北通道东段
    huntSouth:  [0, 8.15]                  // 卖场南通道中段
  };

  /* ====================================================================== */
  /*  15. 敌人刷新点（按区域，全部落在路点上）。store 是跨区域的兜底池          */
  /* ====================================================================== */
  M.spawns = {
    store:    [[0, 5.2], [4.3, -2.1], [-4.3, 5.2], [10.6, 1.5]],
    cashier:  [[-15.0, 14.2], [-7.3, 14.2]],
    entrance: [[0, 13.2], [2.6, 14.6]],
    service:  [[7.0, 13.4]],
    dining:   [[14.4, 12.6], [17.6, 12.6]],
    grocery:  [[-16.9, 1.5], [-13.9, -2.1]],
    drinks:   [[-7.3, 5.2], [-4.3, -2.1]],
    promo:    [[0, -2.1], [0, 5.2]],
    snacks:   [[4.3, 5.2], [7.3, -2.1]],
    household: [[10.6, 1.5], [13.9, -2.1]],
    frozen:   [[15.5, -4.7], [20.1, -2.1]],
    fresh:    [[15.5, 5.2], [20.1, 1.5]],
    corridor: [[-10.6, -8.0], [0, -8.0], [10.6, -8.0], [19.5, -8.0]],
    warehouse: [[-16.9, -10.2], [-13.9, -14.0], [-10.6, -10.2]],
    restroom: [[-2.9, -12.6]],
    cctv:     [[2.1, -12.6]],
    lounge:   [[6.0, -13.2]],
    office:   [[11.9, -12.4]],
    dock:     [[17.5, -12.8], [15.6, -13.6]]
  };

  /* ====================================================================== */
  /*  16. 玩家 / 剧情触发位置                                                  */
  /* ====================================================================== */
  M.player = { spawn: [0, 13.6], yaw: 0, reportAt: [0, 10.6] };
  M.escape = { exit: [0, 52], archZ: 52, roadEnd: 62, scooter: [3.2, 0.55, 17.9], scooterYaw: 0 };
  M.bossArena = { x: M.spots.food[0], z: M.spots.food[1], r: 5.6 };

  /* ====================================================================== */
  /*  17. 实体碰撞体：除墙与门以外的所有固定家具。world.js 按这张表建模型，      */
  /*     game.js 的导航网格索引的也是同一批数组对象                              */
  /* ====================================================================== */
  M.solids = [];
  (function () {
    function solid(id, x0, z0, x1, z1, kind) { M.solids.push({ id: id, kind: kind || 'prop', rect: [x0, z0, x1, z1] }); }
    function centered(id, x, z, w, d, kind) { solid(id, x - w / 2, z - d / 2, x + w / 2, z + d / 2, kind); }
    /* 卖场 */
    M.gondolas.forEach(function (g) { solid(g.id, g.x - 0.55, g.z0 - 0.06, g.x + 0.55, g.z1 + 0.06, 'gondola'); });
    M.promos.forEach(function (p) { centered(p.id, p.x, p.z, p.w, p.d, 'promo'); });
    M.coolers.forEach(function (c) { solid(c.id, c.x0, c.z - c.depth / 2, c.x1, c.z + c.depth / 2, 'cooler'); });
    M.freezers.forEach(function (f) { centered(f.id, f.x, f.z, f.w, f.d, 'freezer'); });
    M.produce.forEach(function (p) { centered(p.id, p.x, p.z, p.w, p.d, 'produce'); });
    solid('freezerAlcove', 19.5, -6.7, 20.7, -5.05, 'alcove');
    solid('produceBin', 15.85, 2.35, 16.25, 2.85, 'bin');
    M.registers.forEach(function (r) { centered(r.id, r.x, r.z, r.w, r.d, 'register'); });
    centered('serviceDesk', M.serviceDesk.x, M.serviceDesk.z, M.serviceDesk.w, M.serviceDesk.d, 'serviceDesk');
    M.tables.forEach(function (t) { centered(t.id, t.x, t.z, t.w, t.d, 'table'); });
    solid('vend', -20.8, 14.3, -20.05, 15.5, 'vend');
    /* 员工通道 */
    solid('mopBucket', -3.78, -7.48, -3.42, -7.12, 'mop');
    /* 后仓 */
    M.racks.forEach(function (r) { solid(r.id, r.x0 - 0.08, r.z - r.depth / 2 - 0.04, r.x1 + 0.08, r.z + r.depth / 2 + 0.04, 'rack'); });
    M.pallets.forEach(function (p) { centered(p.id, p.x, p.z, 1.2, 1.0, 'pallet'); });
    solid('boxPile', -19.1, -11.6, -18.1, -10.8, 'boxes');
    solid('stockPallet', -13.5, -12.0, -12.5, -11.2, 'stock');
    solid('cageWest', M.cage.x0 - 0.06, M.cage.z0, M.cage.x0 + 0.06, M.cage.z1, 'cage');
    solid('cageSouthW', M.cage.x0, M.cage.z1 - 0.06, M.cage.gate.x0, M.cage.z1 + 0.06, 'cage');
    solid('cageSouthE', M.cage.gate.x1, M.cage.z1 - 0.06, M.cage.x1, M.cage.z1 + 0.06, 'cage');
    solid('cageShelf', -8.95, -15.5, -8.4, -12.3, 'cageShelf');
    solid('cageGunTable', -7.8, -15.4, -6.4, -14.6, 'gunTable');
    solid('cageAmmo', -6.06, -15.15, -5.44, -14.65, 'ammo');
    /* 卫生间 */
    solid('stallSide', -1.94, -15.8, -1.86, -14.0, 'partition');
    solid('stallFront', -1.1, -14.04, -0.5, -13.96, 'partition');
    solid('toilet', -1.75, -15.8, -1.25, -15.05, 'toilet');
    solid('wcBin', -1.11, -12.76, -0.79, -12.44, 'bin');
    solid('wcDryer', -0.92, -11.18, -0.68, -10.82, 'dryer');
    solid('wcSink', -5.0, -11.91, -4.56, -11.29, 'sink');
    /* 监控室 */
    solid('cctvDesk', 0.4, -15.5, 3.6, -14.9, 'desk');
    solid('cctvChair', 1.75, -14.65, 2.25, -14.15, 'chair');
    solid('paMic', 0.1, -14.92, 0.3, -14.68, 'mic');
    /* 员工休息室 */
    solid('lockerA', 4.5, -13.3, 4.95, -12.5, 'locker');
    solid('lockerC', 4.5, -14.2, 4.95, -13.4, 'locker');
    solid('lockerB', 4.5, -15.1, 4.95, -14.3, 'locker');
    solid('sofa', 7.5, -15.8, 9.3, -15.0, 'sofa');
    solid('teaCabinet', 8.93, -12.44, 9.30, -11.62, 'table');
    solid('loungeTable', 6.2, -15.5, 7.0, -14.9, 'table');
    solid('water', 8.93, -11.42, 9.37, -10.98, 'water');
    /* 老板办公室 */
    solid('bossDesk', 10.9, -15.3, 13.1, -14.5, 'desk');
    solid('bossChair', 11.75, -15.75, 12.25, -15.3, 'chair');
    solid('bossSafe', 9.9, -15.8, 10.5, -15.1, 'safe');
    solid('bossPA', 13.6, -15.8, 14.4, -15.1, 'pa');
    /* 卸货区 */
    solid('handTruck', 19.9, -12.9, 20.5, -12.3, 'truck');
    /* 店外 */
    solid('scooter', 2.3, 17.52, 4.1, 18.28, 'scooter');
    solid('streetLamp', 2.45, 20.45, 2.75, 20.75, 'lamp');
    solid('parkedCar', -11.2, 21.5, -6.8, 23.5, 'car');
    solid('outBin', 5.35, 16.05, 5.85, 16.55, 'bin');
    /* 逃亡路上的路灯杆 */
    solid('roadLamp0', -7.75, 32.85, -7.45, 33.15, 'lamp');
    solid('roadLamp1', 7.45, 32.85, 7.75, 33.15, 'lamp');
    solid('roadLamp2', -7.75, 44.85, -7.45, 45.15, 'lamp');
    solid('roadLamp3', 7.45, 44.85, 7.75, 45.15, 'lamp');
  })();
  M.solid = function (id) {
    for (var i = 0; i < M.solids.length; i++) if (M.solids[i].id === id) return M.solids[i];
    return null;
  };
  /* 墙 + 家具：静态碰撞体全集（门另算，门扇要按开关状态增删） */
  M.colliders = M.walls.map(function (w) { return [w[0], w[1], w[2], w[3]]; })
    .concat(M.solids.map(function (s) { return s.rect; }));

  /* ====================================================================== */
  /*  18. 派生查询：区域名 / 区域 id / 区域中心                                 */
  /* ====================================================================== */
  // 七夜共用站位。point 是物件所在位置，stand 是可步行的操作面，不能把人导航进台面。
  M.stations = {};
  function station(id, name, stand, point) {
    var p = point || M.poi[id];
    M.stations[id] = { id: id, name: name, stand: typeof stand === 'string' ? M.nodes[stand] : stand, point: p };
  }
  station('serviceDesk', '服务台', 'sv1', [M.serviceDesk.x+.12,1.24,M.serviceDesk.z+.08]);
  station('directory', '入口导购牌', 'en4');
  station('register', '二号收银机', M.spots.cashier);
  station('stock', '后仓备货架', M.spots.stock);
  station('palletA', '卸货托盘', 'dk2');
  station('rollup', '卸货卷帘', [17.6, -14.3]);
  station('handTruck', '卸货手推车', 'dk3');
  station('freshSpill', '生鲜积水', [14.9, 3.8]);
  station('aisleSpill', '饮料区积水', [-10.6, 1.5]);
  station('freshScale', '生鲜电子秤', [16.5, 1.5]);
  station('cctvDesk', '监控主机', 'cc1');
  station('paMic', '广播话筒', 'cc2');
  station('breaker2', '走廊配电箱', [-9.6, -8]);
  station('lockerA', '更衣柜', 'lg1');
  station('water', '饮水机', [8.4, -11]);
  station('sofa', '休息室沙发', 'lg2');
  station('bossDesk', '老板办公桌', 'of1');
  station('bossPhone', '办公室电话', 'of3');
  station('bossSafe', '财务柜', 'of2');
  station('bossRoster', '值班表', [10.4, -10.5]);
  station('bossPA', '总广播机柜', 'of3');
  station('wcSink', '洗手池', [-3.1, -11.6]);
  station('cageLock', '后仓围笼', M.spots.cageGate);
  station('cageGun', '围笼陈列台', 'cage');
  station('frontdoor', '超市正门', [0,14.1]);
  station('scooter', '小电驴', [1.45, 17.7]);
  station('cart', '购物车', 'en0', [-3.9, 0.95, 10.7]);
  station('rocket', '饮料区音箱', [-7.3, 4.3], [M.spots.rocketDance[0], 0.8, M.spots.rocketDance[1]]);
  station('freezerA', '冷柜控制器', [17.8, -4.7]);
  station('dining', '餐厅取餐台', 'dn2', [18.95, 1.08, 12.6]);
  station('bowl', '餐厅大碗面', [13.05, 12.6], [M.spots.food[0], 0.85, M.spots.food[1]]);
  M.smokePartition={x:-4.28,z:-8,width:2.35,height:2.26};
  station('fire', '消防箱', [-4.3, -8], [-4.25, 1.25, -9.1]);
  station('exit', '门厅应急灯', 'en5', [2.65, 1.9, 15.6]);
  station('van', '讨薪登记台', 'dk1', [17.6, 1.1, -13.2]);
  M.shelves.forEach(function (s) { station(s.id, s.name, s.stand, s.item); });
  var ZONE_BY_ID = {};
  M.zones.forEach(function (z) {
    ZONE_BY_ID[z.id] = z;
    z.nodes = Object.keys(M.nodes).filter(function (k) {
      var p = M.nodes[k];
      return z.rects.some(function (r) { return p[0] >= r[0] && p[0] <= r[2] && p[1] >= r[1] && p[1] <= r[3]; });
    });
    z.center = [(z.rects[0][0] + z.rects[0][2]) / 2, (z.rects[0][1] + z.rects[0][3]) / 2];
  });
  M.zone = function (id) { return ZONE_BY_ID[id] || null; };
  M.zoneAt = function (x, z) {
    for (var i = 0; i < M.zones.length; i++) {
      var rs = M.zones[i].rects;
      for (var k = 0; k < rs.length; k++) if (x >= rs[k][0] && x <= rs[k][2] && z >= rs[k][1] && z <= rs[k][3]) return M.zones[i];
    }
    return null;
  };
  M.zoneNameAt = function (x, z) { var zn = M.zoneAt(x, z); return zn ? zn.name : '店外'; };

  NS.marketData = M;
})();
