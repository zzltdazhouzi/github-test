/* 地图连通性回归检查：不需要浏览器，直接读 js/market-data.js 与 js/world/navigation.js。
   用法：node tools/check_map.mjs   （退出码 0 = 全过）
   检查内容：
     · 每个路点在可行走矩形内、且不落在任何碰撞体里（半径 0.3）
     · 每条路点边在门全开的情况下走得通（半径 0.3）
     · 整张路点图连通
     · 躲藏点的出口位、商品的站位、敌人刷新点都能站人 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sandbox = { window: {} };
sandbox.globalThis = sandbox.window;
vm.createContext(sandbox);
for (const f of ['js/market-data.js', 'js/world/navigation.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), sandbox, { filename: f });
}
const NS = sandbox.window.NS;
const M = NS.marketData;
const R = 0.3;

const doorCols = M.doors.map((d) => d.col)
  .concat([M.frontDoor.col, [-1.9, -14.06, -1.14, -13.94], [M.cage.gate.x0, M.cage.z1 - 0.08, M.cage.gate.x1, M.cage.z1 + 0.08]]);
const colliders = M.colliders.concat(doorCols);
const walk = M.walkBase.concat(M.walk);
const nav = NS.createNavigation(walk, M.zones, colliders);
const doorSet = new Set(doorCols);
const open = (c) => doorSet.has(c);

const problems = [];
const fail = (msg) => problems.push(msg);

const inWalk = (x, z) => walk.some((r) => x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3]);
const insideSolid = (x, z, r) => colliders.some((c) => !doorSet.has(c) &&
  x > c[0] - r && x < c[2] + r && z > c[1] - r && z < c[3] + r);

/* 1. 路点本身 */
const names = Object.keys(M.nodes);
names.forEach((k) => {
  const p = M.nodes[k];
  if (!inWalk(p[0], p[1])) fail(`路点 ${k} (${p[0]}, ${p[1]}) 不在可行走矩形内`);
  if (insideSolid(p[0], p[1], R)) fail(`路点 ${k} (${p[0]}, ${p[1]}) 卡在碰撞体里`);
});

/* 2. 边 */
const adj = {};
names.forEach((k) => { adj[k] = []; });
const seen = new Set();
M.edges.forEach((e) => {
  const key = e[0] < e[1] ? e[0] + '|' + e[1] : e[1] + '|' + e[0];
  if (seen.has(key)) { fail(`重复的边 ${e[0]}-${e[1]}`); return; }
  seen.add(key);
  const a = M.nodes[e[0]], b = M.nodes[e[1]];
  if (!a || !b) { fail(`边 ${e[0]}-${e[1]} 引用了不存在的路点`); return; }
  if (nav.blocked(a[0], a[1], b[0], b[1], R, open)) fail(`边 ${e[0]}-${e[1]} 被挡住 (${a[0]},${a[1]})→(${b[0]},${b[1]})`);
  adj[e[0]].push(e[1]); adj[e[1]].push(e[0]);
});

/* 3. 连通性 */
const start = names[0];
const reached = new Set([start]);
const queue = [start];
while (queue.length) {
  const cur = queue.pop();
  adj[cur].forEach((n) => { if (!reached.has(n)) { reached.add(n); queue.push(n); } });
}
names.forEach((k) => { if (!reached.has(k)) fail(`路点 ${k} 从 ${start} 走不到`); });

/* 4. 站位 */
const stand = (label, x, z) => {
  if (!inWalk(x, z)) fail(`${label} (${x}, ${z}) 不在可行走矩形内`);
  else if (insideSolid(x, z, 0.25)) fail(`${label} (${x}, ${z}) 卡在碰撞体里`);
};
M.hideSpots.forEach((s) => {
  stand(`躲藏点 ${s.id} 的出口位`, s.fx, s.fz);
  if (!M.nodes[s.node]) fail(`躲藏点 ${s.id} 的 node "${s.node}" 不存在`);
});
M.shelves.forEach((s) => stand(`商品 ${s.id} 的站位`, s.stand[0], s.stand[1]));
Object.keys(M.spawns).forEach((zone) => M.spawns[zone].forEach((p, i) => stand(`刷新点 ${zone}[${i}]`, p[0], p[1])));
Object.keys(M.spots).forEach((k) => {
  const v = M.spots[k];
  (Array.isArray(v[0]) ? v : [v]).forEach((p, i) => stand(`站位 ${k}${Array.isArray(v[0]) ? '[' + i + ']' : ''}`, p[0], p[1]));
});
stand('玩家出生点', M.player.spawn[0], M.player.spawn[1]);
stand('报到点', M.player.reportAt[0], M.player.reportAt[1]);

/* 5. 语义区域 */
const zoneIds = new Set(M.zones.map((z) => z.id));
const SPAWN_POOLS = new Set(['store']);        // 跨区域兜底池，不对应单个区域
Object.keys(M.spawns).forEach((z) => { if (!zoneIds.has(z) && !SPAWN_POOLS.has(z)) fail(`刷新点分区 "${z}" 不在 M.zones 里`); });
M.shelves.forEach((s) => { if (!zoneIds.has(s.zone)) fail(`商品 ${s.id} 的 zone "${s.zone}" 不存在`); });
M.hideSpots.forEach((s) => { if (!zoneIds.has(s.zone)) fail(`躲藏点 ${s.id} 的 zone "${s.zone}" 不存在`); });
M.jobs.forEach((j) => {
  if (j.zone && !zoneIds.has(j.zone)) fail(`工作 ${j.id} 的 zone "${j.zone}" 不存在`);
  ['from', 'to'].forEach((k) => { if (j[k] && !M.poi[j[k]]) fail(`工作 ${j.id} 的 ${k} 指向不存在的交互点 "${j[k]}"`); });
});
if (nav.zoneCount() !== M.zones.length) fail(`导航只认出 ${nav.zoneCount()} 个区域，应为 ${M.zones.length}`);

// 同时验证行走面和交互面。旧图只检查了半径 0.30 的 NPC，玩家半径是 0.32。
for (const [id, s] of Object.entries(M.stations)) {
  if (!s.stand || !s.point) { fail('缺站位或目标 ' + id); continue; }
  const [x,z] = s.stand, [px,,pz] = s.point;
  if (![x,z,px,pz].every(Number.isFinite) || !inWalk(x,z) || insideSolid(x,z,0.32)) fail('玩家站位无效 ' + id + ' ' + s.stand);
  if (!names.some(k => !nav.blocked(x,z,...M.nodes[k],.32,open))) fail('玩家走不到 ' + id);
  if (Math.hypot(x-px,z-pz) > 2.55) fail('无法交互 ' + id);
}
for (const [x,z] of [M.spots.food, M.spots.bossStand, [M.bossArena.x,M.bossArena.z]]) {
  if (M.zoneAt(x,z)?.id !== 'dining' || insideSolid(x,z,.32)) fail('餐厅领域越界或卡桌 ' + [x,z]);
}
console.log('七夜操作面 ' + Object.keys(M.stations).length + ' 处，含餐厅领域');

/* 6. 区域矩形必须铺满建筑且互不重叠（采样点避开矩形边界） */
const EPS = 0.013;
for (let x = -20.7; x <= 20.7; x += 0.5) {
  for (let z = -15.7; z <= 15.7; z += 0.5) {
    const sx = x + EPS, sz = z + EPS;
    const hits = M.zones.filter((zn) => zn.rects.some((r) => sx >= r[0] && sx <= r[2] && sz >= r[1] && sz <= r[3]));
    if (hits.length === 0) fail(`建筑内 (${x.toFixed(1)}, ${z.toFixed(1)}) 没有归属任何区域`);
    else if (hits.length > 1) fail(`(${x.toFixed(1)}, ${z.toFixed(1)}) 同时属于 ${hits.map((h) => h.id).join(' / ')}`);
  }
}

console.log(`路点 ${names.length} 个，边 ${M.edges.length} 条，区域 ${M.zones.length} 个，碰撞体 ${colliders.length} 个`);
if (problems.length) {
  console.error(`✗ ${problems.length} 个问题：`);
  problems.forEach((p) => console.error('  · ' + p));
  process.exit(1);
}
console.log('✓ 地图连通性与站位检查全部通过');
