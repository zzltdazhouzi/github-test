import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import THREE from '../three.min.js';

const root = fileURLToPath(new URL('../', import.meta.url));
/* 开场节目单与带班教练的约定：谁先登场、最晚什么时候、武器教学必须排在最后。 */
const OPENING_CUES = ['boss_dispatch', 'duck_wage', 'thanos_shop', 'iron_tease', 'strange_tease', 'jarvis_rebel', 'poodle_unease'];
const COACH_STEPS = ['move', 'sprint', 'job', 'wage', 'rocket', 'feed', 'chase', 'cctv', 'gun'];
const source = file => readFileSync(path.join(root, 'js', file), 'utf8');
function load(context, ...files) {
  for (const file of files) vm.runInContext(source(file), context, { filename: file });
}

function scripts(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const filename = path.join(directory, entry.name);
    return entry.isDirectory() ? scripts(filename) : entry.name.endsWith('.js') ? [filename] : [];
  });
}

for (const filename of [...scripts(path.join(root, 'js')), ...scripts(path.join(root, 'tools')), path.join(root, 'three.min.js')]) {
  const result = spawnSync(process.execPath, ['--check', filename], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || filename);
}

const context = vm.createContext({ window: {} });
context.window.THREE = THREE;
load(context, 'core/event-bus.js', 'core/time-system.js', 'world/navigation.js', 'world/lighting.js', 'modes.js');
const { bus, time, createNavigation } = context.window.NS;

for (const [difficulty, minutes] of Object.entries({ easy: 18, normal: 20, hard: 24 })) {
  time.restore();
  for (let i = 0; i < 1200; i++) time.tick(0.05, { difficulty });
  assert.ok(Math.abs(time.state.shiftMin - minutes) < 1e-8);
}
time.restore();
const timers = [];
time.scheduleGame(3, () => timers.push('game'));
time.scheduleShift(1, () => timers.push('shift'));
time.scheduleGame(0, () => assert.fail('Cancelled timer fired'), 'cancelled');
time.cancelByTag('cancelled');
const uiBefore = time.state.uiSec;
time.runTimers(time.tick(12, { paused: true }));
assert.equal(time.state.uiSec, uiBefore + 12);
assert.equal(time.state.realSec, 0);
time.state.shiftPaused = true;
assert.equal(time.tick(1, { taskFreeze: true }).taskDt, 0);
assert.equal(time.state.shiftMin, 0);
time.state.shiftPaused = false;
time.runTimers(time.tick(3));
assert.deepEqual(timers, ['game', 'shift']);
const packet = time.netSnapshot();
time.restore();
assert.equal(time.applyNetSnapshot(packet), true);
assert.equal(time.applyNetSnapshot(packet), false);
assert.equal(time.tick(1, { follower: true }).shiftDeltaMin, 0);
time.restore();
for (let seq = 1; seq <= 5; seq++) assert.equal(time.netSnapshot().serverSeq, seq);
const hostClock = { day: 1, shiftMin: 10, shiftPaused: false, taskFreeze: false, serverSeq: 1 };
assert.equal(time.applyNetSnapshot(hostClock), true);
assert.equal(time.state.shiftMin, 10);
assert.equal(time.applyNetSnapshot({ ...hostClock, shiftMin: 20 }), false);
assert.equal(time.applyNetSnapshot({ ...hostClock, serverSeq: 2, shiftMin: 21 }), true);
assert.equal(time.netSnapshot().serverSeq, 6);
assert.equal(time.state.shiftMin, 21);
for (const difficulty of ['__proto__', 'toString', 'constructor']) assert.equal(time.secPerGameMin(difficulty), 3);
assert.doesNotMatch(source('core/time-system.js'), /Object\.hasOwn\b/);

let count = 0;
const listener = () => { count++; };
const dispose = bus.on('work', listener);
bus.on('work', listener);
bus.once('work', () => bus.emit('work'));
bus.emit('work');
dispose();
bus.emit('work');
assert.equal(count, 2);

const wall = [1, -1, 1.04, 1];
const room = { id: 'room', rects: [[-4, -4, 0, 4]] };
const nav = createNavigation([[-4, -4, 4, 4]], [room, room], [wall]);
assert.equal(nav.zoneCount(), 1);
assert.equal(nav.isInZone(0, 4, 'room'), true);
assert.equal(nav.isInZone(1, 0, 'room'), false);
assert.equal(nav.blocked(0, 0, 3, 0, 0), true);
assert.equal(nav.blocked(0, 2, 3, 2, 0.3), false);
nav.removeCollider(wall);
assert.equal(nav.blocked(0, 0, 3, 0, 0), false);
nav.addCollider(wall);
const points = [[0, 0], [0, 2], [3, 2], [3, 0]];
const edges = [[1, 3], [0, 2], [1, 3], [0, 2]];
assert.deepEqual(Array.from(nav.findPath(0, 1)), []);
nav.setGraph(points, edges, (a, b) => !nav.blocked(...a, ...b, 0.3));
assert.deepEqual(Array.from(nav.findPath(0, 3)), [1, 2, 3]);
nav.setGraph(points, edges);
assert.deepEqual(Array.from(nav.findPath(0, 3)), [3]);
nav.setGraph(points, [[1, 9]]);
assert.deepEqual(Array.from(nav.findPath(0, 3)), []);

const { createLighting, modes } = context.window.NS;
function lightRig() {
  const scene = new THREE.Scene(), lighting = createLighting(scene);
  const hardware = [];
  scene.traverse(node => { if (node.isPointLight) hardware.push(node); });
  function add(channel, count, intensity) {
    const color = channel === 'emergency' ? 0xff0000 : 0xffffff;
    return Array.from({ length: count }, (_, i) => {
      const light = lighting.source(scene, color, intensity, 8, 1, channel);
      light.position.x = i / 4;
      return light;
    });
  }
  return { lighting, hardware, add };
}
const outage = lightRig();
outage.add('normal', 9, 0);
const emergency = outage.add('emergency', 6, 2);
outage.lighting.prepare(new THREE.PerspectiveCamera(), 1000);
assert.equal(outage.hardware.length, 15);
for (const light of emergency) {
  assert.ok(outage.hardware.some(slot => slot.intensity > 0 && slot.position.equals(light.position)));
}
const mixed = lightRig();
mixed.add('normal', 12, 2);
mixed.add('emergency', 4, 2);
mixed.lighting.prepare(new THREE.PerspectiveCamera(), 1000);
const active = mixed.hardware.filter(light => light.intensity > 0);
assert.equal(active.length, 14);
assert.equal(active.filter(light => light.color.getHex() === 0xff0000).length, 2);
assert.equal(active.filter(light => light.color.getHex() === 0xffffff).length, 12);
function fadeAt(...times) {
  const rig = lightRig(), camera = new THREE.PerspectiveCamera();
  const [light] = rig.add('normal', 1, 0);
  rig.lighting.prepare(camera, 1000);
  light.intensity = 3;
  camera.position.x = 4; // 超出选灯缓存的位移阈值，下一帧立即选中新灯。
  times.forEach(now => rig.lighting.prepare(camera, now));
  return rig.hardware[0].intensity;
}
assert.ok(Math.abs(fadeAt(1016) - 3 * 16 / 120) < 1e-8);
assert.equal(fadeAt(1120), 3);
assert.equal(fadeAt(1030, 1060, 1090, 1120), fadeAt(1120));
const cached = lightRig(), cameras = [new THREE.PerspectiveCamera(), new THREE.PerspectiveCamera()];
const [sampled] = cached.add('normal', 1, 1);
let samples = 0;
const getWorldPosition = sampled.getWorldPosition;
sampled.getWorldPosition = function (target) {
  if (target === this.worldPosition) samples++;
  return getWorldPosition.call(this, target);
};
for (const now of [1000, 1100, 1150]) cameras.forEach(camera => cached.lighting.prepare(camera, now));
assert.equal(samples, 4);

const transition = modes.evaluateStoryTransitions;
const report = { mode: 'story', active: true, act: 1, day: 1, tutorialDone: true, shiftMin: 12,
  requiredTasksCompleted: true, bossMood: 0, playerZone: 'office', activeThreat: false, storyFlags: { reported: true } };
assert.equal(transition(report), 2);
// 汇报不卡时间：两件活干完就能报，早报晚报都不该把人晾在办公室里。
assert.equal(transition({ ...report, shiftMin: 3 }), 2);
for (const patch of [{ mode: 'endless' }, { active: false }, { day: 2 }, { tutorialDone: false },
  { requiredTasksCompleted: false, bossMood: 23 }, { activeThreat: true }, { playerZone: null }, { storyFlags: {} }]) {
  assert.equal(transition({ ...report, ...patch }), 0);
}
assert.equal(transition({ ...report, requiredTasksCompleted: false, bossMood: 24 }), 2);
assert.equal(transition({ ...report, requiredTasksCompleted: false, shiftMin: 360 }), 2);
const challenge = { ...report, act: 3, playerZone: 'cashier', hasGun: true, activeThreat: true,
  bossOrDomainActive: false, storyFlags: { challenged: true } };
assert.equal(transition(challenge), 4);
for (const patch of [{ hasGun: false }, { bossOrDomainActive: true }, { playerZone: null }, { storyFlags: {} }]) {
  assert.equal(transition({ ...challenge, ...patch }), 0);
}
assert.doesNotMatch(source('modes.js').split('function renderShop()')[1].split('function buyShopItem')[0], /innerHTML/);

const jobsContext = vm.createContext({ window: {} });
load(jobsContext, 'core/time-system.js', 'market-data.js', 'rocket-data.js');
const jobsTest = jobsContext.window.NS, wallet = { snacks: 30 }, workEvents = [];
const spillUpdates = [], tasks = [];
jobsTest.marketFx = { setSpill: (...args) => spillUpdates.push(args), setBroken() {}, setVanished() {}, setDoor() {} };
load(jobsContext, 'market.js');
jobsTest.Rocket = { state: () => wallet };
jobsTest.lam = () => ({});
const jobHost = {
  G: { started: true, flags: {}, get min() { return jobsTest.time.state.shiftMin; } },
  W: { lights: { ceil: [] } },
  THREE: { Mesh: class { position = { set() {} }; }, BoxGeometry: class {}, Vector3: class {} },
  camera: { add() {} }, emit: event => workEvents.push(event),
  phone() {}, sub() {}, addInt() {}, setTaskText() {},
  addTask(id) { if (!tasks.some(task => task.id === id)) tasks.push({ id, done: false }); },
  doneTask(id) { tasks.find(task => task.id === id).done = true; },
  removeTask(id) { const index = tasks.findIndex(task => task.id === id); if (index >= 0) tasks.splice(index, 1); }
};
const gameSource = source('game.js');
// 使用实际结算函数，跳过浏览器专用的游戏启动。
const getStats = vm.runInContext('(' + gameSource.slice(gameSource.indexOf('function failStats()'),
  gameSource.indexOf('  function startFailShow(')).trim() + ')',
vm.createContext({ NS: jobsTest, G: { t: 0 }, tasks }));
function assertWork(done, total) {
  const stats = getStats();
  assert.deepEqual([stats.workDone, stats.workTotal], [done, total]);
}
jobsTest.market.init(jobHost);
tasks.push({ id: 'act_work' }, { id: 'warning', warn: true }, { id: 'fake', fake: true, done: true });
jobsTest.time.state.shiftMin = 4;
jobsTest.market.update(0.05);
assert.equal(jobsTest.market.jobs().restock_fresh.state, 'active');
assertWork(0, 1);
jobsTest.market.complete('restock_fresh');
jobsTest.market.complete('restock_fresh');
assert.equal(wallet.snacks, 32);
const rewardSave = jobsTest.market.snapshot();
jobsTest.market.restore(rewardSave);
assert.equal(jobsTest.market.earn(2, 'job', rewardSave.jobs.restock_fresh.tx), 0);
jobsTest.time.state.shiftMin = 12;
const cleanLimit = jobsTest.marketData.jobs.find(job => job.id === 'clean_fresh').sec;
jobsTest.market.update(cleanLimit * 0.65);
assert.equal(jobsTest.market.snapshot().spills.freshSpill, true);
assert.deepEqual(spillUpdates.at(-1), ['freshSpill', true]);
assert.ok(workEvents.includes('task:urgent'));
jobsTest.market.update(cleanLimit * 0.35 + 0.01);
assert.equal(jobsTest.market.jobs().clean_fresh.grace, true);
assert.equal(wallet.snacks, 32);
jobsTest.market.update(15);
assert.equal(jobsTest.market.jobs().clean_fresh.state, 'failed');
assert.equal(jobsTest.market.bossMood(), 12);
assert.equal(wallet.snacks, 31);
const expired = jobsTest.market.snapshot();
assert.equal(expired.spills.freshSpill, false);
assert.deepEqual(spillUpdates.at(-1), ['freshSpill', false]);
jobsTest.market.restore(expired);
assert.equal(jobsTest.market.snapshot().spills.freshSpill, false);
expired.spills.freshSpill = true; // 旧存档留下的污渍。
jobsTest.market.restore(expired);
assert.equal(jobsTest.market.snapshot().spills.freshSpill, false);
tasks.splice(0);
jobsTest.market.restore({});
jobsTest.time.state.shiftMin = 0;
jobsTest.market.assign('clean_fresh');
jobsTest.market.update(cleanLimit + 15);
assertWork(0, 1);
jobsTest.market.restore({});
for (const id of ['restock_fresh', 'clean_fresh']) {
  jobsTest.market.assign(id);
  jobsTest.market.complete(id);
}
assertWork(2, 2);
jobsTest.market.assign('settle');
assertWork(2, 2);
jobsTest.market.settle();
assertWork(2, 2);
const oldSettlement = jobsTest.market.snapshot();
delete oldSettlement.seq;
oldSettlement.assigned++;
jobsTest.market.restore(oldSettlement);
assertWork(2, 2);
tasks.push({ id: 'regular', done: true }, { id: 'pending' });
assertWork(3, 4);

console.log('OK  JS syntax, clock rates and sequences, timers, events, navigation and story transition rules');
console.log('OK  15 hardware lights, six emergency lights during outage, 12+2 allocation, timed fade and per-camera cache');
console.log('OK  failure work totals (0/1, 2/2), settlement exclusion, spill cleanup, task grace period, single payouts and safe shop rendering');

/* ---------- 环境压迫层（js/tension.js）：只在没枪、没猎杀的夜里响，而且只响在玩家看不见的地方 ---------- */
const tensionMath = Object.create(Math);
const tensionContext = vm.createContext({ window: {}, Math: tensionMath });
load(tensionContext, 'tension.js');
const T = tensionContext.window.NS;
const tensionEvents = [], tensionAudio = [];
let tensionRandom = 0.1, directorOn = true;
tensionMath.random = () => tensionRandom;
T.marketData = { nodes: { hidden: [-3, -11], visible: [3, 9], tooClose: [1, 1], tooFar: [30, 30] } };
T.bus = { emit: (name, data) => tensionEvents.push({ name, data }) };
T.voice = {
  spatial: (x, z, maxD, wall) => {
    const d = Math.hypot(x, z), k = Math.max(0, 1 - d / maxD), smooth = k * k * (3 - 2 * k), occ = x === -3 && z === -11 ? 1 : 0;
    return { gain: smooth * (1 - (1 - wall) * occ), pan: 0, occ, rear: 0, d };
  },
  busy: () => null,
  say: (id, o) => { tensionAudio.push(['say', id, o]); return { dur: 2.5 }; }
};
T.audio = {};
['wheelRoll', 'farSteps', 'creak', 'farThud', 'paChime'].forEach(name => {
  T.audio[name] = (...args) => tensionAudio.push([name, ...args]);
});
const storyState = { mode: 'story', active: true, act: 1, hasGun: false, boss: { on: false } };
T.modes = { state: () => storyState };
T.director = { active: () => directorOn };
T.net = { isGuestMatch: () => false };
const tensionHost = {
  P: { x: 0, z: 0, yaw: 0 }, G: { hunt: null, invHunt: false }, A: T.audio,
  clearWalk: (x0, z0) => !(x0 === -3 && z0 === -11)          // 只有 hidden 这个路点被墙挡着
};
T.tension.init(tensionHost);

assert.equal(T.tension.level(), 0, '开场演出期间不该有压迫音效');
directorOn = false;
assert.equal(T.tension.level(), 0.3);
storyState.act = 2;
assert.equal(T.tension.level(), 0.85);
storyState.act = 1;
const silent = (patch, why) => {
  Object.assign(storyState, patch.state || {});
  Object.assign(tensionHost.G, patch.host || {});
  assert.equal(T.tension.level(), 0, why + ' 时压迫层必须闭嘴');
  Object.assign(storyState, { act: 1, hasGun: false, boss: { on: false }, mode: 'story', active: true });
  Object.assign(tensionHost.G, { hunt: null, invHunt: false });
};
silent({ host: { hunt: {} } }, '猎杀进行中');
silent({ host: { invHunt: true } }, '盘点猎杀');
silent({ state: { hasGun: true } }, '已拿到 M870');
silent({ state: { act: 3 } }, '第三幕');
silent({ state: { boss: { on: true } } }, 'Boss 战');
silent({ state: { mode: 'endless' } }, '无尽模式');
silent({ state: { active: false } }, '剧情未开始');

function runTension(seconds) {
  for (let i = 0; i < seconds * 10; i++) T.tension.update(0.1);
  return tensionEvents.splice(0).map(e => e.data);
}
T.tension.reset();
assert.equal(T.tension.state().count, 0, 'reset 之后不该有历史');
const firstAct = runTension(200);
assert.ok(firstAct.length >= 5, `第一幕 200 秒只响了 ${firstAct.length} 次`);
for (const e of firstAct) {
  assert.deepEqual([e.x, e.z], [-3, -11], '声音必须出现在玩家看不见的路点');
  assert.ok(e.gain >= 0.14, JSON.stringify(e));
  assert.notEqual(e.kind, 'pa', '第一幕不该放异常广播');
}
assert.ok(firstAct.every((e, i) => i === 0 || e.at - firstAct[i - 1].at >= 12), '第一幕两次之间至少隔 12 秒');
assert.ok(tensionAudio.some(a => a[0] === 'wheelRoll'), '轮椅声没有响过');
assert.equal(tensionAudio.find(a => a[0] === 'wheelRoll')[2].muffle, 1, '隔墙的声音必须变闷');

storyState.act = 2;
tensionRandom = 0.95;
const secondAct = runTension(120);
assert.ok(secondAct.some(e => e.kind === 'pa'), '第二幕应该出现异常广播');
assert.ok(secondAct.every((e, i) => i === 0 || e.at - secondAct[i - 1].at >= 7), '第二幕两次之间至少隔 7 秒');
assert.ok(tensionAudio.some(a => a[0] === 'paChime' && a[1].broken), '异常广播必须先响走调的提示音');
assert.ok(tensionAudio.some(a => a[0] === 'say' && a[2].filter === 'speaker' && a[2].channel === 'ambient'));

storyState.hasGun = true;
assert.equal(runTension(200).length, 0, '拿到 M870 之后压迫层必须立刻熄火');
assert.equal(T.tension.state().level, 0);
storyState.hasGun = false;
storyState.act = 2;
tensionHost.G.hunt = {};
assert.equal(runTension(200).length, 0, '猎杀期间不该再叠一层环境音');
tensionHost.G.hunt = null;
assert.ok(runTension(60).length > 0, '猎杀结束后压迫感应该回来');
console.log('OK  dread ambience: silent during the opening show / hunt / boss / after the M870, fires only out of sight with occlusion');

// Keep the original browser variants independent. The offline suite always includes the V6 rules.
for (const file of ['check_nights.mjs','check_delivery.mjs','check_boss.mjs']) {
  const result=spawnSync(process.execPath,[path.join(root,'tools',file)],{cwd:root,stdio:'inherit',windowsHide:true});
  if(result.error)throw result.error;
  assert.equal(result.status,0,'V6 regression '+file);
}
if (process.env.NS_VERIFY_ORIGIN) await verifyBrowser(process.env.NS_VERIFY_ORIGIN);

async function eventually(action, description, timeout = 15000, interval = 100) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    const result = await action();
    if (result) return result;
    await delay(interval);
  }
  throw new Error('Timed out: ' + description);
}

/* 真实键盘走位：先转向再按住 W。WORK 与 ENDGAME 两个场景共用。 */
function makeWalker(evaluate, key, click) {
  const pose = () => evaluate('({ x: NS.debug.P.x, z: NS.debug.P.z, yaw: NS.debug.P.yaw })');
  const difference = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  const state = () => evaluate(`({ paused: NS.debug.G.paused, over: NS.debug.G.over,
    locked: document.pointerLockElement === document.querySelector('#c') })`);
  /* 无头浏览器会随时丢指针锁定，游戏按设计随之暂停；走位前先把它救回来。 */
  let resumes = 0;
  async function running() {
    const s = await state();
    if (!s.paused && !s.over) return;
    assert.equal(s.over, false, '走位途中游戏结束了');
    await click('#resumebtn');
    resumes++;
    await delay(150);
  }
  async function face(x, z) {
    await running();
    const p = await pose();
    const heading = Math.atan2(p.x - x, p.z - z);
    const delta = difference(heading, p.yaw);
    if (Math.abs(delta) < 0.02) return;
    const code = delta > 0 ? 'ArrowLeft' : 'ArrowRight';
    await key(code, true);
    try {
      await eventually(async () => difference(heading, (await pose()).yaw) * Math.sign(delta) < 0.02, 'turn', 4500, 12);
    } finally { await key(code, false); }
  }
  /* 这一段直线上挡路的是哪扇还没开的门（新翼的门走近会自动开，只有后仓门 / 卫生间门要按 E）。 */
  async function closedDoorOn(x0, z0, x1, z1) {
    return evaluate(`(() => {
      const D = NS.debug, W = D.W, doors = [];
      const add = (col, open, poi) => { if (col && poi && !open) doors.push({ col: col, x: poi.x, z: poi.z }); };
      add(W.backDoor && W.backDoor.col, W.backDoor && W.backDoor.open, W.poi && W.poi.backdoor);
      add(W.wcDoor && W.wcDoor.col, W.wcDoor && W.wcDoor.open, W.poi && W.poi.wcDoor);
      add(W.rearDoor && W.rearDoor.col, D.G.rearState === 'open', W.poi && W.poi.reardoor);
      for (const d of doors) {
        if (NS.nav.blocked(${x0}, ${z0}, ${x1}, ${z1}, 0.32, c => c !== d.col)) return { x: d.x, z: d.z };
      }
      return null;
    })()`);
  }
  /* 真人走到门前会先按 E 把门推开；这里只在真的被门挡住、且提示确实写着"开门"时才按。 */
  async function openDoorOn(x0, z0, x1, z1) {
    const door = await closedDoorOn(x0, z0, x1, z1);
    if (!door) return false;
    await face(door.x, door.z);
    const label = await evaluate('NS.debug.find("E")');
    if (!label || !/(开门|推开)/.test(label)) return false;
    await key('KeyE', true);
    await key('KeyE', false);
    await delay(350);
    return true;
  }
  /* 真人被 NPC 挡住会侧一步绕开；这里在真的被贴脸挡住时横移一下再重试。 */
  async function sidestep() {
    const blocker = await evaluate(`(() => {
      const D = NS.debug, w = NS.npc && NS.npc.world ? NS.npc.world() : null;
      if (!w) return null;
      const a = w.agents.filter(n => Math.hypot(n.x - D.P.x, n.z - D.P.z) < 1.1)[0];
      return a ? a.id : null;
    })()`);
    if (!blocker) return false;
    await key('KeyD', true);
    await delay(380);
    await key('KeyD', false);
    return true;
  }
  async function go(x, z) {
    for (let attempt = 0; attempt < 6; attempt++) {
      await running();
      const start = await pose();
      const distance = Math.hypot(start.x - x, start.z - z);
      if (distance < 0.19) return;
      await face(x, z);
      if (await openDoorOn(start.x, start.z, x, z)) continue;
      await key('KeyW', true);
      try {
        await eventually(async () => {
          const p = await pose();
          return Math.hypot(p.x - x, p.z - z) < 0.15 ||
            Math.hypot(p.x - start.x, p.z - start.z) >= distance - 0.05;
        }, `walk to ${x},${z}`, 6500, 12);
      } catch (error) {
        if (await openDoorOn(start.x, start.z, x, z)) continue;
        if (await sidestep()) continue;
        throw new Error(error.message + ' from ' + JSON.stringify(await pose()) + ' ' + JSON.stringify(await state()), { cause: error });
      } finally { await key('KeyW', false); }
    }
    const p = await pose();
    assert.ok(Math.hypot(p.x - x, p.z - z) < 0.2, JSON.stringify({ x, z, p }));
  }
  /* 沿导航图走：证明目标点真的走得到，而不是靠传送。 */
  async function walkTo(x, z) {
    const plan = await evaluate(`(() => {
      const D = NS.debug;
      const from = D.nearestNode(D.P.x, D.P.z, true), to = D.nearestNode(${x}, ${z}, true);
      return from < 0 || to < 0 ? null : { same: from === to, route: D.findPath(from, to).map(i => D.WP[D.WN[i]]) };
    })()`);
    assert.ok(plan && (plan.same || plan.route.length), `导航图上找不到去 ${x},${z} 的路线`);
    try {
      for (const [px, pz] of plan.route) await go(px, pz);
      await go(x, z);
    } catch (error) {
      const context = await evaluate(`(() => {
        const D = NS.debug, w = NS.npc && NS.npc.world ? NS.npc.world() : null;
        const near = w ? w.agents.filter(a => Math.hypot(a.x - D.P.x, a.z - D.P.z) < 2.4)
          .map(a => ({ id: a.id, x: +a.x.toFixed(2), z: +a.z.toFixed(2), pose: a.pose, act: a.act && a.act.id })) : [];
        return { p: { x: +D.P.x.toFixed(2), z: +D.P.z.toFixed(2), yaw: +D.P.yaw.toFixed(2) },
          prompt: D.find('E'), near, hunt: !!D.G.hunt, rear: D.G.rearState,
          carrying: !!(NS.market.snapshot().carry), hide: !!D.G.hide, resumes: ${resumes} };
      })()`);
      throw new Error(error.message + ' | ' + JSON.stringify(context), { cause: error });
    }
  }
  return { pose, difference, face, go, walkTo, running, resumes: () => resumes };
}

async function connectPage(tab, origin, sockets) {
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  sockets.push(socket);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let serial = 0;
  const pending = new Map(), errors = [];
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
    if (!pending.has(message.id)) return;
    const { resolve, reject, timer } = pending.get(message.id);
    pending.delete(message.id);
    clearTimeout(timer);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  });
  function command(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++serial;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error('Timed out: ' + method)); }, 15000);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const response = await command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    assert.equal(response.exceptionDetails, undefined, JSON.stringify(response.exceptionDetails));
    return response.result.value;
  }
  const key = (code, down) => command('Input.dispatchKeyEvent', { type: down ? 'rawKeyDown' : 'keyUp', code });
  async function press(code) { await key(code, true); await key(code, false); }
  async function click(selector) {
    const { x, y } = await evaluate(`(() => {
      const rect = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    })()`);
    await command('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, x, y });
    await command('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, x, y });
  }
  await command('Runtime.enable');
  await command('Page.navigate', { url: new URL('/', origin).href });
  await eventually(() => evaluate('Boolean(window.NS?.debug)'), 'game scripts', 45000);
  return { command, evaluate, key, press, click, errors };
}

async function verifyBrowser(origin) {
  for (const file of ['core/event-bus.js', 'core/time-system.js', 'world/navigation.js', 'world/lighting.js', 'world/zone-batch.js']) {
    assert.equal((await fetch(new URL('/js/' + file, origin))).status, 200, file);
  }
  assert.equal((await fetch(new URL('/js/missing/module.js', origin))).status, 404);

  const browser = [process.env.NS_VERIFY_BROWSER,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(candidate => candidate && existsSync(candidate));
  assert.ok(browser, 'Set NS_VERIFY_BROWSER to a Chromium executable');
  const tempRoot = realpathSync(tmpdir());
  const profile = realpathSync(mkdtempSync(path.join(tempRoot, 'nightshift-verify-')));
  const child = spawn(browser, ['--headless=new', '--enable-unsafe-swiftshader',
    '--disable-extensions', '--disable-background-networking', '--disable-renderer-backgrounding',
    '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
    '--no-first-run', '--remote-debugging-port=0',
    '--window-size=800,600', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  const onExit = new Promise(resolve => child.once('exit', resolve));
  const sockets = [];
  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    const port = await eventually(() => existsSync(portFile) && readFileSync(portFile, 'utf8').split('\n')[0].trim(), 'Chromium DevTools');
    const devtools = `http://127.0.0.1:${port}`;
    const tabs = await fetch(devtools + '/json/list').then(response => response.json());
    const { command, evaluate, click, key, press, errors } = await connectPage(
      tabs.find(tab => tab.type === 'page' && tab.url === 'about:blank'), origin, sockets);
    await command('Page.bringToFront');
    const scene = await evaluate(`(() => {
      const game = NS.debug;
      let pointLights = 0;
      game.rocketHost.scene.traverse(node => { if (node.isPointLight) pointLights++; });
      const gl = game.renderer.getContext(), driver = gl.getExtension('WEBGL_debug_renderer_info');
      const zones = NS.rocketData.MAP.zones;
      const badZones = zones.filter(zone => zone.rects.some(([x0, z0, x1, z1]) =>
        !NS.nav.isInZone(x0, z0, zone.id) || !NS.nav.isInZone(x1, z1, zone.id) ||
        !NS.nav.isInZone((x0 + x1) / 2, (z0 + z1) / 2, zone.id)));
      return { pointLights, zones: NS.nav.zoneCount(), uniqueZoneIds: new Set(zones.map(z => z.id)).size,
        badZones, bad: game.graphBad(), video: driver && gl.getParameter(driver.UNMASKED_RENDERER_WEBGL),
        unlinked: game.WN.filter((_, i) => i !== 0 && !game.findPath(0, i).length) };
    })()`);
    assert.deepEqual(scene.bad, [], JSON.stringify(scene));
    assert.deepEqual(scene.unlinked, [], JSON.stringify(scene));
    assert.equal(scene.pointLights, 15);
    assert.equal(scene.zones, 21);
    assert.equal(scene.uniqueZoneIds, 21);
    assert.deepEqual(scene.badZones, []);
    console.log('OK  renderer, connected graph and light budget', scene.video);
    await click('[data-mode=story]'); // 五幕快速班
    await click('#gobtn');
    await press('KeyE'); // 游戏自带的跳过开场按键
    await eventually(() => evaluate('NS.modes.isActive()'), 'story starts');
    const readRun = () => evaluate(`({ clock: NS.time.save(), act: NS.modes.state().act,
      paused: NS.debug.G.paused, over: NS.debug.G.over, job: NS.market.jobs().restock_fresh.state,
      uiSec: NS.time.state.uiSec, render: NS.debug.renderer.info.render,
      error: document.querySelector('#err').textContent })`);
    await eventually(async () => {
      assert.deepEqual(errors, [], JSON.stringify(errors[0]));
      const run = await readRun();
      assert.equal(run.error, '');
      if (run.paused) await click('#resumebtn');
      return run.job === 'active';
    }, 'first shift task', 45000).catch(async error => {
      throw new Error(error.message + '\n' + JSON.stringify(await readRun()), { cause: error });
    });
    const entryCalls = [];
    for (let i = 0; i < 5; i++) {
      entryCalls.push((await readRun()).render.calls);
      await delay(50);
    }
    assert.equal(await evaluate('NS.modes.state().act'), 1);
    await verifyOpeningContract(evaluate);
    await verifyTension(evaluate);
    await verifyDimLights(evaluate);
    await verifyHitReaction(evaluate);
    assert.deepEqual(await evaluate(`[getComputedStyle(document.querySelector('#keys-gun')).display,
      getComputedStyle(document.querySelector('#ammo-hud')).display]`), ['none', 'none'], '没枪的时候不该教开枪');
    if (process.env.NS_VERIFY_IDLE === '1') {
      await eventually(() => evaluate('NS.time.state.realSec >= 120'), '120 seconds of idle play', 240000);
      assert.equal(await evaluate('NS.modes.state().act'), 1);
      assert.equal(await evaluate('NS.modes.state().boss.on'), false);
    }
    if (process.env.NS_VERIFY_DIRECTOR === '1') {
      assert.equal(process.env.NS_VERIFY_IDLE, undefined, 'Run the opening scenario on its own');
      assert.equal(process.env.NS_VERIFY_WORK, undefined, 'Run the opening scenario on its own');
      await verifyOpeningRun(evaluate);
    }
    if (process.env.NS_VERIFY_WORK === '1') {
      assert.equal(process.env.NS_VERIFY_IDLE, undefined, 'Run idle and active job scenarios separately');
      const { face, walkTo } = makeWalker(evaluate, key, click);
      const before = await evaluate('NS.market.wallet()');
      /* 第一份活：后仓取货 → 生鲜区上架。坐标全部取自地图数据（spots / poi / shelves）。 */
      await walkTo(-13.0, -10.6);                       // M.spots.stock
      await face(-13.0, -11.6);                         // M.poi.stock
      assert.match(await evaluate('NS.debug.find("E")'), /搬起货箱/);
      await press('KeyE');
      await walkTo(17.8, 1.5);                          // 生鲜货架 fr_apple 的 stand
      await face(17.8, 2.7);                            // M.poi.freshShelfA
      assert.match(await evaluate('NS.debug.find("E")'), /放下货箱/);
      await press('KeyE');
      assert.equal(await evaluate('NS.market.jobs().restock_fresh.state'), 'done');
      assert.equal(await evaluate('NS.market.wallet()'), before + 2);
      assert.equal(await evaluate('NS.modes.state().act'), 1);
      console.log('OK  completed the first delivery with keyboard controls and received one payout');

      await eventually(() => evaluate('NS.market.jobs().clean_fresh.state === "active"'), 'second shift task');
      await walkTo(14.9, 3.8);                          // 站在 M.poi.freshSpill 南侧 1.8m（地上的水渍得低头才看得见）
      await face(14.9, 2.0);
      assert.match(await evaluate('NS.debug.find("E")'), /清理/);
      await key('KeyE', true);
      try {
        await eventually(() => evaluate('NS.market.jobs().clean_fresh.state === "done"'), 'hold E to clean');
      } finally { await key('KeyE', false); }
      assert.equal(await evaluate('NS.market.wallet()'), before + 3);
      assert.equal(await evaluate('NS.modes.state().act'), 1);
      assert.deepEqual(await evaluate('(({ workDone, workTotal }) => [workDone, workTotal])(NS.debug.failStats())'), [2, 2]);
      const reportContext = await evaluate(`({ shiftMin: NS.debug.G.min, workDone: NS.market.workDone(),
        mood: NS.market.bossMood(), hunt: !!NS.debug.G.hunt, invHunt: !!NS.debug.G.invHunt,
        domain: NS.market.domainOn(), boss: NS.modes.state().boss.on,
        tutorialDone: NS.debug.G.flags.tutorialDone, act: NS.modes.state().act,
        director: NS.director.elapsed(), coach: NS.onboarding.stepId() })`);
      assert.equal(await evaluate('NS.modes.snapshot().canReport'), true, JSON.stringify(reportContext));

      await walkTo(11.9, -12.4);                       // 办公室里的路点 of1
      await face(12.0, -14.9);                         // M.poi.bossDesk
      assert.match(await evaluate('NS.debug.find("E")'), /向老板汇报夜班工作/);
      await press('KeyE');
      assert.equal(await evaluate('NS.modes.state().act'), 2);
      console.log('OK  completed two jobs (failure stats 2/2), then reported to the office through normal gameplay');

      await evaluate(`(() => {
        NS.debug.giveShotgun();
        Object.assign(NS.debug.P, { x: -13.0, z: 11.3, yaw: Math.PI, pitch: -0.13 });
      })()`);
      assert.deepEqual(await evaluate('[NS.modes.state().act, NS.modes.state().hasGun, NS.nav.isInZone(-13.0, 11.3, "cashier")]'), [3, true, true]);
      assert.match(await evaluate('NS.debug.find("E")'), /和胖小丑当面对质/);
      await verifyWeaponFeedback(evaluate);
      assert.equal(await evaluate('NS.debug.startHunt()'), true);
      const emergencyCount = () => evaluate(`(() => {
        const { scene, W } = NS.debug;
        const hardware = [];
        scene.traverse(node => { if (node.isPointLight && node.intensity > 0) hardware.push(node); });
        return [...W.lights.emg, W.exitLight].filter(source => {
          const p = source.getWorldPosition(new THREE.Vector3());
          return hardware.some(light => light.position.distanceToSquared(p) < 0.000001);
        }).length;
      })()`);
      await eventually(async () => await emergencyCount() === 9, 'nine active emergency lights during the hunt');
      assert.match(await evaluate('NS.debug.find("E")'), /和胖小丑当面对质/);
      await press('KeyE');
      assert.deepEqual(await evaluate('[NS.modes.state().act, NS.modes.state().boss.on, Boolean(NS.debug.G.hunt)]'), [4, true, false]);
      console.log('OK  nine lit emergency sources during the hunt; E at the register started the Boss and ended the hunt');

      await verifyShop(evaluate, click);
      await command('Page.navigate', { url: new URL('/', origin).href });
      await eventually(() => evaluate('Boolean(window.NS?.debug && !NS.debug.G.started)'), 'fresh host lobby');
      const guestTab = await fetch(devtools + '/json/new?about:blank', { method: 'PUT' }).then(response => response.json());
      const guest = await connectPage(guestTab, origin, sockets);
      await verifyMultiplayer(evaluate, guest);
    }
    if (process.env.NS_VERIFY_ENDGAME === '1') {
      assert.equal(process.env.NS_VERIFY_IDLE, undefined, 'Run the endgame scenario on its own');
      assert.equal(process.env.NS_VERIFY_DIRECTOR, undefined, 'Run the endgame scenario on its own');
      assert.equal(process.env.NS_VERIFY_WORK, undefined, 'Run the endgame scenario on its own');
      await verifyEndgame({ evaluate, key, press, click, command, origin, devtools, sockets, connectPage });
    }
    assert.equal(await evaluate('document.querySelector("#err").textContent'), '');
    assert.deepEqual(errors, []);
    console.log(`OK  Chromium lobby, first job, ${scene.pointLights} point lights, ${scene.zones} unique zones and connected graph`);
    console.log(`INFO  first-person draw calls at spawn: ${entryCalls.join(', ')}`);
    if (process.env.NS_VERIFY_IDLE === '1') {
      console.log(`OK  remained in Act 1 with no Boss after ${(await readRun()).clock.realSec.toFixed(2)} seconds of idle play`);
    }
  } finally {
    sockets.forEach(socket => socket.close());
    child.kill();
    await Promise.race([onExit, delay(2000)]);
    assert.equal(path.dirname(profile), tempRoot);
    assert.ok(path.basename(profile).startsWith('nightshift-verify-'));
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
}

async function verifyOpeningContract(evaluate) {
  const contract = await evaluate(`(() => {
    const D = NS.npcData, cast = D.cast || [];
    return {
      ids: cast.map(cue => cue.id), at: cast.map(cue => cue.at), deadline: cast.map(cue => cue.deadline),
      entry: cast.map(cue => Object.keys(cue.entry || {})), window: D.directorWindow,
      steps: NS.onboarding.steps(), coach: !!document.querySelector('#coach'),
      protectedNow: NS.onboarding.jobProtected(), workDone: NS.market.workDone(),
      free: NS.market.jobs().restock_fresh.free, state: NS.market.jobs().restock_fresh.state
    };
  })()`);
  assert.deepEqual(contract.ids, OPENING_CUES, '开场节目单的顺序变了');
  assert.deepEqual(contract.steps, COACH_STEPS, '带班步骤的顺序变了');
  assert.ok(contract.coach, '带班提示条没有挂到页面上');
  for (let i = 0; i < contract.ids.length; i++) {
    assert.ok(contract.at[i] >= 0 && contract.at[i] < 120, `${contract.ids[i]} 必须在前两分钟内登场`);
    assert.ok(contract.deadline[i] >= contract.at[i], `${contract.ids[i]} 的 deadline 早于 at`);
    if (i > 0) assert.ok(contract.at[i] >= contract.at[i - 1], `${contract.ids[i]} 排在了上一段之前`);
  }
  assert.ok(contract.window >= Math.max(...contract.deadline), '导演窗口比最后一段的 deadline 还短');
  // 第一份工作在做带班期间不许计时
  assert.equal(contract.state, 'active');
  assert.equal(contract.workDone, 0);
  assert.equal(contract.protectedNow, true);
  assert.equal(contract.free, true);
  console.log('OK  opening cast order, two-minute deadlines, coach step order and first-job protection');
}

/* 受击抽动：模型层叠加（出现 + 自己收掉）、命中记账、客机同步入口三段都要真的接通。 */
async function verifyHitReaction(evaluate) {
  const result = await evaluate(`(() => {
    const a = NS.npc.get('clown') || NS.npc.list().find(n => n.model && !n.model.placeholder);
    if (!a || !a.model) return { err: '场上没有可以挨打的角色' };
    const sig = () => { const out = []; a.model.group.traverse(o => { out.push(o.rotation.x); }); return out; };
    const spread = (p, q) => Math.max.apply(null, p.map((v, i) => Math.abs(v - q[i])));
    for (let i = 0; i < 24; i++) a.model.animate(0.016, { pose: 'idle', speed: 0, hit: 0, hitSide: 1 });   // 先把姿势过渡走完
    const before = sig();
    a.model.animate(0.016, { pose: 'idle', speed: 0, hit: 1, hitSide: 1 });
    const during = sig();
    a.model.animate(0.016, { pose: 'idle', speed: 0, hit: 0, hitSide: 1 });
    const after = sig();
    const n0 = a.hitN || 0;
    NS.npc.hitAgent(a, { damage: 0 });
    const n1 = a.hitN || 0, side1 = a.hitSide, stamped = a.hitAt !== undefined;
    NS.npc.hitAgent(a, { damage: 0 });
    const n2 = a.hitN || 0, side2 = a.hitSide;
    const other = NS.npc.list().find(n => n !== a && n.model);
    let synced = null;
    if (other) { NS.npc.flinch(other.id, 7); synced = other.hitN === 7 && other.hitAt !== undefined && other.hitSide === 1; }
    return { flinch: spread(during, before), settle: spread(after, before), n0, n1, n2, side1, side2, stamped, synced };
  })()`);
  assert.equal(result.err, undefined, result.err);
  assert.ok(result.flinch > 0.25, `受击那一帧的姿态几乎没有变化（${result.flinch}）`);
  assert.ok(result.settle < 0.08, `抽动没有自己收掉（残留 ${result.settle}）`);
  assert.equal(result.stamped, true, '命中后没有记下受击时刻');
  assert.deepEqual([result.n1 - result.n0, result.n2 - result.n0], [1, 2], '命中计数没有累加');
  assert.equal(result.side1, -result.side2, '左右抽动没有交替');
  if (result.synced !== null) assert.equal(result.synced, true, '客机同步入口没有补上受击抽动');
  console.log(`OK  hit reaction: ${result.flinch.toFixed(2)} rad flinch that settles back to ${result.settle.toFixed(3)}, ` +
    'hit counter and guest sync entry all wired');
}

/* 压迫层在真实地图上跑一遍：借第二幕的状态推 60 秒，看它是不是真的能找到「看不见但听得见」的位置出声。 */
async function verifyTension(evaluate) {
  const probe = await evaluate(`(() => {
    const ms = NS.modes.state(), real = { act: ms.act, hasGun: ms.hasGun };
    const realDirector = NS.director.active, seen = [];
    const off = NS.bus.on('tension:event', d => seen.push(d));
    try {
      ms.act = 2; ms.hasGun = false;
      NS.director.active = () => false;
      NS.tension.reset();
      for (let i = 0; i < 600; i++) NS.tension.update(0.1);
    } finally {
      NS.director.active = realDirector;
      ms.act = real.act; ms.hasGun = real.hasGun;
      if (off) off();
      NS.tension.reset();
    }
    return { events: seen, level: NS.tension.level(), player: { x: NS.debug.P.x, z: NS.debug.P.z },
      shapes: [typeof NS.audio.wheelRoll, typeof NS.audio.paChime] };
  })()`);
  assert.deepEqual(probe.shapes, ['function', 'function']);
  assert.equal(probe.level, 0, '开场演出期间压迫层必须闭嘴');
  assert.ok(probe.events.length >= 3, '真实地图上 60 秒只出了 ' + probe.events.length + ' 次声');
  const kinds = new Set();
  for (const e of probe.events) {
    kinds.add(e.kind);
    assert.ok(e.gain >= 0.14, JSON.stringify(e));
    if (e.kind === 'pa') continue;                       // 广播是全店的，不算「远处」
    assert.ok(Math.hypot(e.x - probe.player.x, e.z - probe.player.z) >= 5, '声音不该出现在玩家脚边：' + JSON.stringify(e));
  }
  console.log(`OK  dread ambience found ${probe.events.length} out-of-sight spots in 60s on the real map (${[...kinds].join(', ')})`);
}

/* 灯光跟着剧情走：第二幕卖场坏两盏顶灯，拿到 M870 的那一刻全店亮回来。 */
async function verifyDimLights(evaluate) {
  const probe = await evaluate(`(async () => {
    const ms = NS.modes.state(), real = { act: ms.act, hasGun: ms.hasGun };
    const frames = async n => { for (let i = 0; i < n; i++) await new Promise(r => requestAnimationFrame(r)); };
    const dead = () => NS.debug.W.panels.filter(p => p.color.r > 0.04 && p.color.r < 0.08).length;
    const lit = () => NS.debug.W.panels.filter(p => p.color.r > 0.25).length;
    const clear = () => !(NS.debug.G.hunt || NS.debug.G.invHunt || NS.debug.G.blackout || NS.debug.G.lightsOff || NS.debug.G.paused);
    let act2 = null, armed = null;
    try {
      ms.act = 2; ms.hasGun = false;
      await frames(6);
      act2 = { clear: clear(), dead: dead(), lit: lit() };
      ms.hasGun = true;
      await frames(6);
      armed = { clear: clear(), dead: dead(), lit: lit() };
    } finally {
      ms.act = real.act; ms.hasGun = real.hasGun;
      await frames(6);
    }
    return { act2, armed, restored: dead(), lit: lit(), panels: NS.debug.W.panels.length };
  })()`);
  assert.equal(probe.panels, 28, '主卖场 15 盏 + 冷冻生鲜 2 盏 + 前区 4 盏 + 员工通道 5 盏 + 监控室与办公室 2 盏');
  assert.equal(probe.act2.clear, true, '灯光断言要在没有猎杀 / 断电 / 暂停的时候跑');
  assert.equal(probe.act2.dead, 2, '第二幕应该正好坏两盏顶灯');
  assert.equal(probe.act2.lit, 26);
  assert.equal(probe.armed.dead, 0, '拿到 M870 之后灯必须亮回来');
  assert.equal(probe.armed.lit, 28);
  assert.equal(probe.restored, 0, '探针结束之后不该留下坏灯');
  assert.equal(probe.lit, 28);
  console.log('OK  two of the 28 ceiling lights die in Act 2 and come back the moment the M870 is in hand');
}

/* 拿到枪之后的操作手感：按键栏才教开枪、弹药面板不被冲掉、开火顶镜头并自己回正、换弹与空仓都有反馈。 */
async function verifyWeaponFeedback(evaluate) {
  const hud = await evaluate(`(() => {
    const s = NS.weapons.state();
    return { keys: getComputedStyle(document.querySelector('#keys-gun')).display,
      hud: getComputedStyle(document.querySelector('#ammo-hud')).display,
      name: document.querySelector('#ammo-name').textContent, expected: NS.weapons.defs[s.cur].name,
      cnt: document.querySelector('#ammo-cnt').textContent, mag: s.mag, reserve: s.reserve,
      hint: document.querySelector('#ammo-switch').textContent };
  })()`);
  assert.notEqual(hud.keys, 'none', '拿到枪之后按键栏必须教开枪');
  assert.equal(hud.hud, 'block');
  assert.equal(hud.name, hud.expected);
  assert.equal(hud.cnt, hud.mag + ' / ' + hud.reserve);
  assert.match(hud.hint, /R.*换弹/, '换弹提示被 innerHTML 冲掉了');

  const kick = await evaluate(`(async () => {
    const frames = async n => { for (let i = 0; i < n; i++) await new Promise(r => requestAnimationFrame(r)); };
    const s = NS.weapons.state();
    const fired = NS.weapons.fire();
    const peak = s.camKick;
    await frames(45);
    const settled = s.camKick, yaw = s.camKickYaw;
    const reloading = NS.weapons.reload();
    return { fired, peak, settled, yaw, reloading, note: document.querySelector('#ammo-res').textContent };
  })()`);
  assert.equal(kick.fired, true);
  assert.ok(kick.peak > 0.03, '开火必须顶一下镜头，实际 ' + kick.peak);
  assert.equal(kick.settled, 0, '镜头后坐必须自己回正');
  assert.equal(kick.yaw, 0);
  assert.equal(kick.reloading, true);
  assert.match(kick.note, /换弹中/);

  const dry = await evaluate(`(() => {
    const s = NS.weapons.state();
    s.mag = 0; s.reserve = 0; s.reloading = false; s.fireT = 0;
    NS.weapons.syncHud();
    return { ok: NS.weapons.fire(), sub: document.querySelector('#sub').textContent,
      cnt: document.querySelector('#ammo-cnt').textContent };
  })()`);
  assert.equal(dry.ok, false);
  assert.equal(dry.cnt, '0 / 0');
  assert.match(dry.sub, /没奶弹/, '空仓扣扳机必须给提示');
  await evaluate('NS.debug.refillAmmo(); void 0');
  console.log('OK  weapon feedback: key hints unlock with the gun, HUD survives refresh, camera kick recovers, reload and dry fire respond');
}

/* 真实跑完整个开场窗口：每一段都要真的演出来，而不是刷个字幕就完事。 */
async function verifyOpeningRun(evaluate) {
  await evaluate(`(() => {
    const v = window.__opening = { samples: 0, maxConvs: 0, idle: {}, frozen: [], jobFree: true, err: '' };
    const staged = new Set(['clown', 'duck']);           // 导演亲自带进场的人；蚁人这类隐藏彩蛋本来就是在原地等人
    for (const cue of NS.npcData.cast) for (const id of Object.keys(cue.entry || {})) staged.add(id);
    v.timer = setInterval(() => {
      try {
        v.samples++;
        if (!NS.director.active()) return;          // 只查开场窗口：窗口外的时间表角色有自己的待机节奏
        const seen = new Set();                  // 一段对话有两个人：按「对话」数算，才跟导演的上限（js/director.js 的 activeConvs）一致
        for (const a of NS.npc.list()) {
          if (!a.active) { v.idle[a.id] = 0; continue; }
          if (a.conv) seen.add(a.conv);
          if (!staged.has(a.id)) continue;
          if (!a.actId && !a.conv && a.st.stage !== 'out') {
            v.idle[a.id] = (v.idle[a.id] || 0) + 0.5;
            if (v.idle[a.id] >= 3 && !v.frozen.includes(a.id)) v.frozen.push(a.id);
          } else v.idle[a.id] = 0;
        }
        v.maxConvs = Math.max(v.maxConvs, seen.size);
        const job = NS.market.jobs().restock_fresh;
        if (job.state === 'active' && !job.free) v.jobFree = false;
      } catch (error) { v.err = String(error); }
    }, 500);
    return true;
  })()`);
  await eventually(() => evaluate('NS.director.elapsed() >= 148 || !NS.director.active()'),
    'the opening director window', 300000, 500);
  const result = await evaluate(`(() => {
    clearInterval(window.__opening.timer);
    return { sample: window.__opening, log: NS.director.log(), cast: NS.npcData.cast,
      act: NS.modes.state().act, boss: NS.modes.state().boss.on, step: NS.onboarding.stepId(),
      done: NS.onboarding.state().done, err: document.querySelector('#err').textContent };
  })()`);
  assert.equal(result.err, '');
  assert.equal(result.sample.err, '');
  assert.equal(result.act, 1);
  assert.equal(result.boss, false);
  assert.deepEqual(result.sample.frozen, [], '有角色在开场里站着不动超过 3 秒');
  assert.ok(result.sample.maxConvs <= 2, `同时进行的对话太多：${result.sample.maxConvs}`);
  assert.equal(result.sample.jobFree, true, '带班期间第一份工作被计了时');
  const started = result.log.filter(entry => entry.ev === 'start' && entry.id !== 'director');
  assert.deepEqual(started.map(entry => entry.id), OPENING_CUES, '开场各段没有按节目单演完');
  assert.deepEqual(result.log.filter(entry => entry.ev === 'skip'), [], '有节目单段落被超时跳过');
  assert.ok(started.every(entry => entry.t < 120), '有角色超过两分钟才登场：' + JSON.stringify(started));
  for (const id of OPENING_CUES) {
    const entry = result.log.find(item => item.id === id && item.ev === 'start');
    const end = result.log.find(item => item.id === id && item.ev === 'done');
    assert.ok(entry && end && end.t - entry.t >= 1.5, `${id} 几乎没演就结束了`);
  }
  for (let i = 1; i < started.length; i++) {
    const gap = started[i].t - started[i - 1].t;
    assert.ok(gap >= 4, `${started[i].id} 紧跟着 ${started[i - 1].id} 开场（间隔 ${gap}s）`);
  }
  assert.deepEqual(Object.keys(result.done).sort(), ['move', 'sprint'], '带班前两步没有按顺序走完');
  assert.equal(result.step, 'job');
  console.log(`OK  opening director staged ${started.length} entrances in ${started[started.length - 1].t}s, ` +
    `at most ${result.sample.maxConvs} conversations at once, no frozen characters`);
}

async function verifyShop(evaluate, click) {
  const literal = '<b>工作鞋</b><img src=x>';
  const shop = await evaluate(`(() => {
    NS.debug.startEndless();
    const item = NS.story.shopItems.find(item => item.id === 'shoes');
    item.name = ${JSON.stringify(literal)};
    NS.modes.state().endless.left = 0;
    NS.modes.update(0);
    const box = document.querySelector('#shop-items');
    const name = box.querySelector('[data-id="shoes"]').closest('.shop-item').querySelector('b');
    return { open: document.querySelector('#shop').classList.contains('show'), rows: box.children.length,
      expected: NS.story.shopItems.length, text: name.textContent, images: box.querySelectorAll('img').length,
      balance: document.querySelector('#shop-snacks').textContent, wallet: NS.market.wallet(), cost: item.cost, speed: NS.modes.speedMul() };
  })()`);
  assert.equal(shop.open, true);
  assert.equal(shop.rows, shop.expected);
  assert.equal(shop.text, literal);
  assert.equal(shop.images, 0);
  assert.match(shop.balance, new RegExp(String(shop.wallet)));
  const button = '#shop-items [data-id="shoes"]';
  await evaluate(`document.querySelector(${JSON.stringify(button)}).scrollIntoView({ block: 'center' })`);
  await eventually(() => evaluate(`(() => {
    const btn = document.querySelector(${JSON.stringify(button)}), rect = btn.getBoundingClientRect();
    return !document.pointerLockElement && !btn.disabled &&
      document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === btn;
  })()`), 'shop purchase button accepts mouse input');
  await click(button);
  assert.equal(await evaluate('NS.market.wallet()'), shop.wallet - shop.cost);
  assert.ok(await evaluate('NS.modes.speedMul()') > shop.speed);
  console.log(`OK  shop displays ${shop.rows} items, renders markup as text and charges ${shop.cost} for a purchase`);
}

async function verifyMultiplayer(host, guest) {
  await host('NS.net.createRoom(); void 0');
  await eventually(() => host('NS.net.isActive() && NS.net.isHost()'), 'host room');
  await guest.evaluate('NS.net.joinRoom(location.host)');
  await eventually(() => host('NS.net.peerCount() === 1'), 'guest joins the host over WebSocket');
  await host(`(() => {
    NS.debug.rocketHost.startFromNet('story', false);
    NS.net.startMatch('story');
    window.storyRequests = [];
    for (const method of ['tryReportStory', 'tryChallengeBoss']) {
      const handle = NS.modes[method];
      NS.modes[method] = pos => {
        const accepted = handle(pos);
        window.storyRequests.push({ method, pos, accepted });
      };
    }
    NS.debug.G.min = 4;
    NS.market.update(0.05);
    NS.market.complete('restock_fresh');
    NS.debug.G.min = 12;
    NS.market.update(0.05);
    NS.net.publishState();
  })()`);
  await guest.command('Page.bringToFront');
  await eventually(() => guest.evaluate('NS.net.isGuestMatch() && NS.modes.state().act === 1'), 'guest enters Act 1');
  if (await guest.evaluate('NS.debug.G.paused')) await guest.click('#resumebtn');
  let attempts = 0;
  async function tryInteract(kind, x, z, accepted, prompt) {
    const yaw = kind === 'report' ? 0 : Math.PI;   // 汇报要面向办公桌（-z），对质要面向收银机（+z）
    await guest.evaluate(`Object.assign(NS.debug.P, { x: ${x}, z: ${z}, yaw: ${yaw}, pitch: -0.13 }); void 0`);
    if (prompt) {
      assert.match(await guest.evaluate('NS.debug.find("E")'), prompt);
      await guest.press('KeyE');
    } else {
      await guest.evaluate(`NS.net.sendInteract(${JSON.stringify(kind)})`);
    }
    const index = attempts++;
    const result = await eventually(() => host(`window.storyRequests[${index}]`), `host handles guest ${kind}`);
    assert.equal(result.method, kind === 'report' ? 'tryReportStory' : 'tryChallengeBoss');
    assert.equal(result.accepted, accepted, JSON.stringify(result));
    assert.ok(Math.hypot(result.pos.x - x, result.pos.z - z) < 0.01, JSON.stringify(result));
  }
  assert.equal(await guest.evaluate('NS.modes.snapshot().canReport'), false);
  await tryInteract('report', 12.0, -13.8, false); // 办公桌前的合法站位（M.spots.bossDesk），房主只完成一单。
  await host('NS.market.complete("clean_fresh"); NS.net.publishState()');
  await eventually(() => guest.evaluate('NS.modes.snapshot().canReport'), 'guest receives report eligibility');
  await tryInteract('report', -13.0, 11.3, false); // 已完成两单，但人在收银台，离办公桌太远。
  await tryInteract('report', 15.1, -14.9, false); // 离办公桌 3.1 米在半径内，但站在卸货区、办公室外。
  await tryInteract('report', 12.0, -13.8, true, /向老板汇报夜班工作/);
  assert.equal(await host('NS.modes.state().act'), 2);

  const hunted = await host('!!NS.debug.G.hunt || !!NS.debug.G.invHunt');
  assert.equal(await host('NS.tension.level()'), hunted ? 0 : 0.85, '第二幕没有猎杀时应该是压迫感最强的时候');
  assert.equal(await host('NS.audio.getBgm()'), 'chase', '没枪被追的时候应该放追逐音乐');

  await host('NS.modes.tryOpenCage(); NS.net.publishState()');
  await tryInteract('challenge', -13.0, 11.3, false); // 第三幕尚未拿枪。
  await host('NS.modes.pickupGun(); NS.debug.blackout(); NS.net.publishState()');
  assert.equal(await host('NS.tension.level()'), 0, '拿到 M870 之后压迫层必须立刻熄火');
  assert.equal(await host('NS.audio.getBgm()'), 'armed', '拿到 M870 之后音乐必须换成推进感的那一段');
  await eventually(() => guest.evaluate('NS.modes.state().hasGun'), 'guest receives the M870');
  await tryInteract('challenge', 12.0, -13.8, false); // 拿着枪但人在办公室，离收银机太远。
  assert.equal(await host('NS.debug.G.invHunt'), true);
  await tryInteract('challenge', -13.0, 11.3, true, /和胖小丑当面对质/);
  assert.deepEqual(await host('[NS.modes.state().act, NS.modes.state().boss.on, NS.debug.G.invHunt, NS.debug.G.blackout]'),
    [4, true, false, false]);
  await host('NS.net.publishState()');
  await eventually(() => guest.evaluate('NS.modes.state().act === 4 && NS.modes.state().boss.on'), 'guest sees the Boss');
  assert.equal(await guest.evaluate('document.querySelector("#err").textContent'), '');
  assert.deepEqual(guest.errors, []);
  console.log('OK  real host/guest WebSocket report and challenge, authority rejects invalid range/office/job count/weapon; inventory hunt cleared');
}

/* 正常流程通关：躲敌取枪 → 三阶段 Boss → 电驴逃亡 → 重开 → 检查点恢复 → 双人倒地救援。
   走位与交互全部用真实键鼠；只有「站到目标旁边」这一步用传送，每处都注明理由。 */
async function verifyEndgame(page) {
  const { evaluate, key, press, click, command, origin, devtools, sockets, connectPage } = page;
  const { face, go, walkTo, running, resumes } = makeWalker(evaluate, key, click);
  const teleport = (x, z, yaw, pitch = -0.13) =>
    evaluate(`Object.assign(NS.debug.P, { x: ${x}, z: ${z}, yaw: ${yaw}, pitch: ${pitch} }); void 0`);
  const modes = () => evaluate(`(() => {
    const s = NS.modes.state();
    return { act: s.act, hp: s.hp, hasGun: s.hasGun, hasKey: s.hasKey, cageOpen: s.cageOpen, doorKicked: s.doorKicked,
      scooterOn: s.scooterOn, finished: s.finished, bossOn: s.boss.on, bossHp: s.boss.hp, bossMax: s.boss.maxHp,
      phase: s.boss.phase, shield: s.boss.shield, domain: NS.market.domainOn(), bgm: NS.audio.getBgm() };
  })()`);
  const fire = () => command('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, x: 400, y: 300 })
    .then(() => command('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, x: 400, y: 300 }));
  /* 走到离目标最近的导航节点，再一点点凑近，直到交互提示真的出现。
     有些目标本身就摆在实心物体上（围笼里的武器台），从它身上直连不出任何路点，
     这时跳过路网那一段，像真人一样直接对着目标一步步凑过去。 */
  async function approach(x, z, prompt) {
    const node = await evaluate(`(() => {
      const D = NS.debug, i = D.nearestNode(${x}, ${z}, true);
      return i < 0 ? null : D.WP[D.WN[i]];
    })()`);
    if (node) await walkTo(node[0], node[1]);
    for (let step = 0; step < 10; step++) {
      const p = await evaluate('({ x: NS.debug.P.x, z: NS.debug.P.z })');
      const d = Math.hypot(p.x - x, p.z - z);
      if (d > 0.05) await face(x, z);
      const label = await evaluate('NS.debug.find("E")');
      if (label && prompt.test(label)) return label;
      if (d < 0.7) break;
      await go(p.x + (x - p.x) / d * 0.5, p.z + (z - p.z) / d * 0.5);
    }
    throw new Error('没等到提示 ' + prompt + '（目标 ' + JSON.stringify({ x, z }) + '）');
  }

  /* ---------- (8) 暂停：统一时钟必须真的停住 ---------- */
  /* 真实浏览器里按 Esc 会先让浏览器退出指针锁定，游戏在 pointerlockchange 里暂停；
     无头 CDP 的合成 Esc 不会触发浏览器的锁定退出，所以这里直接退出锁定来走同一条路径。 */
  assert.equal(await evaluate('document.pointerLockElement === document.querySelector("#c")'), true, '开局后应处于指针锁定');
  await evaluate('document.exitPointerLock(); void 0');
  await eventually(() => evaluate('NS.debug.G.paused'), 'releasing pointer lock pauses the game');
  assert.equal(await evaluate('getComputedStyle(document.querySelector("#pause")).display'), 'flex');
  const frozen = await evaluate('NS.time.state.realSec');
  await delay(800);
  assert.equal(await evaluate('NS.time.state.realSec'), frozen, '暂停时 NS.time 必须停住，不能另起一套时钟');
  await delay(200);
  await press('Escape');                                  // 解锁状态下 Esc 直接切换暂停
  assert.equal(await evaluate('NS.debug.G.paused'), false);
  await eventually(async () => (await evaluate('NS.time.state.realSec')) > frozen + 0.2, '恢复后时钟继续走');
  await press('Escape');
  assert.equal(await evaluate('NS.debug.G.paused'), true);
  await click('#resumebtn');
  assert.equal(await evaluate('NS.debug.G.paused'), false);
  console.log('OK  (8) releasing pointer lock and Escape both pause the unified clock; the resume button restarts it');

  /* ---------- 两件活 + 办公室汇报（沿导航图走到办公桌前按 E） ---------- */
  await evaluate(`(() => {
    NS.debug.G.min = 4; NS.market.update(0.05); NS.market.complete('restock_fresh');
    NS.debug.G.min = 12; NS.market.update(0.05); NS.market.complete('clean_fresh');
  })()`);
  assert.equal(await evaluate('NS.market.workDone()'), 2);
  await walkTo(11.9, -12.4);
  await face(12.0, -14.9);
  assert.match(await evaluate('NS.debug.find("E")'), /向老板汇报夜班工作/);
  await press('KeyE');
  let m = await modes();
  assert.deepEqual([m.act, m.bgm], [2, 'chase'], JSON.stringify(m));
  console.log('OK  (3) walked the nav graph to the office desk and reported; Act 2 starts on the chase track');

  /* ---------- (4a) 被追 → 脱离视线 → 敌人转入搜索 ---------- */
  assert.equal(await evaluate('NS.debug.startHunt()'), true);
  /* 王警卫从仓库出发巡逻，不一定马上逛到办公室；用游戏自带的"声东击西"把他引到玩家这里 */
  await evaluate('NS.debug.lureHunter(NS.debug.P.x, NS.debug.P.z, 60); void 0');
  try {
    await eventually(async () => {
      await running();                                  // 无头浏览器会丢指针锁定并暂停，等猎杀推进时得先把游戏救回来
      await evaluate('NS.debug.healPlayer(100)');       // 第二幕的小丑和轮椅讲师会一直咬人，这里只测猎杀实体能不能脱手
      return evaluate('NS.debug.G.hunt && NS.debug.G.hunt.state === "chase"');
    }, 'hunter spots the player', 60000);
  } catch (error) {
    const hunter = await evaluate(`(() => {
      const D = NS.debug, H = D.G.hunt;
      if (!H) return { hunt: null, player: [+D.P.x.toFixed(2), +D.P.z.toFixed(2)] };
      const p = H.h.group.position;
      return { state: H.state, t: +H.t.toFixed(1), dur: +H.dur.toFixed(1), at: [+p.x.toFixed(2), +p.z.toFixed(2)],
        cur: D.WN[H.cur], path: H.path.slice(0, 6).map(i => D.WN[i]), lure: H.lure, sees: H.sees,
        wait: +H.wait.toFixed(2), tattle: !!H.tattle, player: [+D.P.x.toFixed(2), +D.P.z.toFixed(2)],
        hp: NS.modes.state().hp, over: D.G.over };
    })()`);
    throw new Error(error.message + ' | ' + JSON.stringify(hunter), { cause: error });
  }
  const far = await evaluate('NS.debug.WP.dn8');
  await teleport(far[0], far[1], 0);        // 传送到 67 餐厅角落：只为立刻断开视线，走位本身不是被测对象
  await eventually(async () => {
    await running();
    return evaluate('NS.debug.G.hunt.state === "search"');
  }, 'hunter loses the player and searches', 15000);
  const hpAfterBreak = (await modes()).hp;
  await running();
  await delay(2500);
  const afterBreak = await evaluate(`(() => {
    const D = NS.debug, w = NS.npc && NS.npc.world ? NS.npc.world() : null;
    const near = w ? w.agents.filter(a => Math.hypot(a.x - D.P.x, a.z - D.P.z) < 6)
      .map(a => ({ id: a.id, d: +Math.hypot(a.x - D.P.x, a.z - D.P.z).toFixed(1), act: a.act && a.act.id })) : [];
    return { hp: NS.modes.state().hp, state: D.G.hunt.state, sees: D.G.hunt.sees, near: near };
  })()`);
  /* 第二幕还有轮椅讲师和小丑在追，掉血不一定来自王警卫；这里只断言"猎杀实体"本身已经脱手 */
  assert.equal(afterBreak.sees, false, '脱离视线之后它不该再看见玩家');
  assert.notEqual(afterBreak.state, 'chase', '脱离视线之后不该还在追击');
  console.log('    (脱手后 2.5 秒：HP ' + hpAfterBreak + ' → ' + afterBreak.hp + '，附近 NPC ' + JSON.stringify(afterBreak.near) + ')');
  assert.equal(await evaluate('NS.tension.level()'), 0, '猎杀期间压迫层必须熄火');
  console.log('OK  (4) the hunter gives up the chase and switches to searching once it loses sight');

  /* ---------- (4b) 躲藏：F 键进掩体，敌人没看见就不该被拖出来 ---------- */
  await evaluate('NS.debug.endHunt(); void 0');
  assert.equal(await evaluate('NS.debug.startHunt()'), true);
  await delay(400);
  const gondola = await evaluate('NS.debug.HIDE_SPOTS.find(h => h.id === "gondolaA").spot');
  await teleport(gondola.fx, gondola.fz, gondola.yaw);
  await delay(200);
  assert.match(await evaluate('NS.debug.find("F")'), /货架夹层/);
  await press('KeyF');
  assert.equal(await evaluate('!!NS.debug.G.hide'), true);
  assert.equal(await evaluate('NS.debug.G.hunt.sawHide'), false, '刚开猎杀、敌人还在远处时躲进去不该被看见');
  const hpHidden = (await modes()).hp;
  await running();
  await delay(4000);
  assert.ok((await modes()).hp >= hpHidden, '躲在夹层里不该掉血（设计里躲藏会慢慢回血）');
  await press('KeyF');
  assert.equal(await evaluate('!!NS.debug.G.hide'), false);
  await evaluate('NS.debug.endHunt(); void 0');
  console.log('OK  (4) F hides in the shelf crawlspace, the hunter has not seen it, and no damage lands while hidden');

  /* ---------- (4c) 撬开后仓围笼 + 抄起 M870 ---------- */
  /* 第二幕的小丑和轮椅讲师会一路追着咬；后面要验证的是撬锁、夺枪、Boss 与逃亡，
     所以从这儿起关掉「被抓 / 掉血」，并直接站到围笼旁边（走位已经在前面的步骤里验证过）。 */
  await evaluate('NS.debug.noCatch(true); NS.debug.healPlayer(100); void 0');
  const cage = await evaluate('({ x: NS.debug.W.cageDoor.pos.x, z: NS.debug.W.cageDoor.pos.z })');
  const cageNode = await evaluate(`(() => {
    const D = NS.debug, i = D.nearestNode(${cage.x}, ${cage.z}, true);
    return i < 0 ? null : D.WP[D.WN[i]];
  })()`);
  assert.ok(cageNode, '导航图上找不到靠近围笼的节点');
  await teleport(cageNode[0], cageNode[1], 0);
  await approach(cage.x, cage.z, /撬开后仓围笼铁锁/);
  await key('KeyE', true);
  try {
    await eventually(async () => {
      await running();
      return evaluate('NS.modes.state().cageOpen');
    }, 'hold E to pry the cage lock', 12000);
  } finally { await key('KeyE', false); }
  const gun = await evaluate('({ x: NS.debug.W.cageGunPos.x, z: NS.debug.W.cageGunPos.z })');
  await approach(gun.x, gun.z, /抄起 M870/);
  await press('KeyE');
  m = await modes();
  assert.deepEqual([m.act, m.hasGun, m.bgm], [3, true, 'armed'], JSON.stringify(m));
  assert.equal(await evaluate('NS.tension.level()'), 0, '拿到 M870 之后压迫层必须立刻熄火');
  assert.deepEqual(await evaluate('[...NS.debug.W.panels].map(p => p.color.r > 0.25)'),
    new Array(28).fill(true), '拿到枪之后全店 28 盏吊顶灯必须全亮');
  console.log('OK  (4) held E to pry the cage, pressed E for the M870; Act 3 starts on the armed track with every ceiling light back');

  /* ---------- (5) 收银台当面对质 → 三阶段 Boss ---------- */
  await teleport(-13.0, 11.3, Math.PI);                 // 收银台正前方（M.spots.cashier），面向收银机
  await delay(200);
  assert.match(await evaluate('NS.debug.find("E")'), /和胖小丑当面对质/);
  await press('KeyE');
  m = await modes();
  assert.deepEqual([m.act, m.bossOn, m.bossMax, m.phase, m.bgm], [4, true, 420, 1, 'boss'], JSON.stringify(m));

  /* 回归夹具持续贴近进攻，检验跨阶段截断、真实护罩和开窗，不把调试定位计作自然通关。 */
  await evaluate(`(() => {
    const v = window.__boss = { phases: {}, cues: {}, shield: false, domain: false, err: '' };
    v.timer = setInterval(() => {
      try {
        const st = NS.modes.state();
        v.cues[st.boss.action] = true;
        v.phases[st.boss.phase] = (v.phases[st.boss.phase] || 0) + 1;
        if (st.boss.shield) v.shield = true;
        if (NS.market.domainOn()) v.domain = true;
      } catch (error) { v.err = String(error); }
    }, 50);
    return true;
  })()`);

  const trail = [];
  let shots = 0, heals = 0;
  for (let i = 0; i < 80; i++) {
    await running();                                   // 无头浏览器随时会丢指针锁定并暂停，开枪和换弹前先救回来
    const s = await evaluate(`(() => {
      const D = NS.debug, c = NS.npc.get('clown'), st = NS.modes.state(), w = NS.weapons.state();
      const done = !st.boss.on;
      if (!done && c) {   // 站到小丑正面 2.4 米处并对准他：瞄准不是被测对象，命中链路是
        // 小丑会走回促销广场，站着不动就只剩 8 米外的随缘弹；所以每次都真的贴到 2.4 米，
        // 并挑一个站得下、且到小丑之间没有货架挡枪的方位。
        const base = Math.atan2(D.P.x - c.x, D.P.z - c.z);
        const offs = [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180];
        let spot = null;
        for (const deg of offs) {
          const a = base + deg * Math.PI / 180;
          const x = c.x + Math.sin(a) * 2.4, z = c.z + Math.cos(a) * 2.4;
          if (D.collides(x, z) || !D.clearWalk(x, z, c.x, c.z, 0.01, false, 0.1)) continue;
          spot = [x, z]; break;
        }
        if (spot) { D.P.x = spot[0]; D.P.z = spot[1]; }
        D.P.yaw = Math.atan2(D.P.x - c.x, D.P.z - c.z); D.P.pitch = -0.22;
      }
      return { done, phase: st.boss.phase, hp: st.boss.hp, mag: w.mag, reserve: w.reserve, reloading: w.reloading,
        playerHp: st.hp, shield: st.boss.shield, domain: NS.market.domainOn(),
        clown: c ? [+c.x.toFixed(1), +c.z.toFixed(1)] : null,
        clownState: c ? (c.active ? 'A' : '-') + (c.visible ? 'V' : '-') : 'none',
        at: [+D.P.x.toFixed(1), +D.P.z.toFixed(1)],
        solid: D.collides(D.P.x, D.P.z),
        reach: c ? D.clearWalk(D.P.x, D.P.z, c.x, c.z, 0.01, false, 0.1) : null,
        hits: w.stats.hits };
    })()`);
    trail.push(`${i}:P${s.phase}/${Math.round(s.hp)}/mag${s.mag}/pl${Math.round(s.playerHp)}` +
      `/at${s.at[0]},${s.at[1]}${s.solid ? '/SOLID' : ''}` +
      (s.clown ? `/c${s.clown[0]},${s.clown[1]}${s.clownState}/reach${s.reach ? 1 : 0}` : '/noClown') +
      `/hits${s.hits}`);
    if (s.done) break;
    if(s.shield){
      assert.equal(s.phase,2);
      assert.equal(s.domain,true);
      if(s.reloading){await delay(200);continue;}
      if(!s.mag){await press('KeyR');await delay(350);continue;}
      assert.equal(s.hp,280,'第一阶段不能溢出');
      await fire();shots++;
      await delay(460);
      assert.equal((await modes()).bossHp,280,'护罩必须挡住贴脸攻击');
      const bowl=await evaluate('NS.marketData.stations.bowl');
      await teleport(...bowl.stand,0);
      await face(bowl.point[0],bowl.point[2]);
      assert.match(await evaluate('NS.debug.find("E")'),/掀翻大碗/);
      await press('KeyE');
      assert.equal(await evaluate('NS.market.domainOn()'),false);
      assert.equal(await evaluate('NS.modes.state().boss.broken'),true);
      continue;
    }
    if (s.playerHp < 45) { await evaluate('NS.debug.healPlayer(60)'); heals++; }
    if (s.mag === 0 && !s.reloading) {
      if (s.reserve > 0) { await press('KeyR'); await delay(500); } else { await evaluate('NS.debug.refillAmmo()'); }
      continue;
    }
    if (s.reloading) { await delay(300); continue; }
    await delay(90);
    await fire(); shots++;
    await delay(760);
  }
  const sampled = await evaluate('(() => { clearInterval(window.__boss.timer); return window.__boss; })()');
  assert.equal(sampled.err, '');
  m = await modes();
  assert.deepEqual(Object.keys(sampled.phases).sort(), ['1', '2', '3'],
    `Boss 必须走完三个阶段（${shots} 枪）：` + trail.slice(-14).join(' '));
  for (const cue of ['line','rest','blast']) assert.ok(sampled.cues[cue], 'missing boss cue '+cue);
  assert.ok(shots>3, '不能三枪跳过三阶段');
  assert.ok(sampled.shield && sampled.domain, 'P2 必须开减伤护盾并展开 67 餐厅领域');
  assert.deepEqual([m.act, m.bossOn, m.hasKey, m.bgm], [5, false, true, 'escape'], JSON.stringify(m));
  console.log(`OK  (5) three boss phases with ${shots} real mouse shots (${heals} heals needed); the clown surrenders and hands over the key`);

  /* ---------- (5) 踹开正门 → 跨上小电驴 → 骑完 32 米 ---------- */
  const door = await evaluate('({ x: NS.debug.W.poi.frontdoor.x, z: NS.debug.W.poi.frontdoor.z })');
  await teleport(door.x, door.z - 1.6, Math.PI);      // 正门内侧：传送只为站位，踹门是真实按键
  await face(door.x, door.z);
  assert.match(await evaluate('NS.debug.find("E")'), /一脚踹开正门/);
  await press('KeyE');
  assert.equal((await modes()).doorKicked, true);
  const home = await evaluate('NS.debug.W.scooter.home');
  await teleport(home.x, home.z - 2.0, Math.PI);
  await face(home.x, home.z);
  assert.match(await evaluate('NS.debug.find("E")'), /跨上小电驴/);
  await press('KeyE');
  assert.equal((await modes()).scooterOn, true);
  await key('KeyW', true);
  try {
    await eventually(async () => {
      await running();
      return evaluate('NS.modes.state().finished');
    }, 'ride the scooter to the end', 20000);
  } finally { await key('KeyW', false); }
  assert.equal(await evaluate(`getComputedStyle(document.querySelector("#awards")).display !== "none" ||
    document.querySelector("#awards").classList.contains("show")`), true, '逃脱后必须弹出结算');
  console.log('OK  (5) kicked the front door, mounted the scooter and rode out; the awards screen came up');

  /* ---------- (8) 重新开始：结算页返回大厅 ---------- */
  await click('#awards-menu');
  await eventually(() => evaluate('Boolean(window.NS?.debug && !NS.debug.G.started) && !location.search'), 'back to a clean lobby');
  assert.equal(await evaluate('NS.modes.isActive()'), false);
  console.log('OK  (8) the awards menu returns to a clean lobby with no leftover story state');

  /* ---------- (8) 检查点：死亡 → 失败演出 → 回到上一个时段 ---------- */
  await click('[data-mode=story]');
  await click('#gobtn');
  await press('KeyE');
  await eventually(() => evaluate('NS.modes.isActive()'), 'fresh story run');
  const cp = JSON.parse(await evaluate('JSON.stringify(NS.debug.G.cp)'));
  assert.ok(cp && cp.mode && cp.mode.active, '开局必须立刻存一个检查点');
  await evaluate(`(() => {
    NS.debug.G.min = 4; NS.market.update(0.05); NS.market.complete('restock_fresh');
    Object.assign(NS.debug.P, { x: 4.3, z: -4.7, yaw: 1.2, pitch: -0.1 });   // 零食区北侧横通道的路点 s7_0
  })()`);
  assert.equal(await evaluate('NS.market.wallet()'), cp.rocket.snacks + 2, '干完一件活必须多两根辣条');
  assert.equal(await evaluate('NS.modes.damagePlayer(999, "clown", true); NS.modes.state().hp'), 0, '100 HP 归零才算倒地');
  await eventually(() => evaluate('NS.failShow.active()'), 'the failure show starts');
  await delay(5200);                                   // 失败演出的重试在 4.45 秒后才生效
  await click('.fs-btn');                              // 真实点击「回到上一个时段重试」
  await eventually(() => evaluate('location.search.includes("cp=1") && Boolean(window.NS?.debug)'), 'reload from the checkpoint', 30000);
  await click('#gobtn');
  const restored = await evaluate(`(() => {
    const D = NS.debug, s = NS.modes.state();
    return { min: D.G.min, act: s.act, x: D.P.x, z: D.P.z, wallet: NS.market.wallet(), over: D.G.over,
      active: NS.modes.isActive(), err: document.querySelector('#err').textContent };
  })()`);
  assert.equal(restored.err, '');
  assert.equal(restored.over, false);
  assert.equal(restored.active, true);
  assert.equal(restored.act, cp.mode.act);
  assert.equal(restored.wallet, cp.rocket.snacks, '检查点里的辣条余额必须原样恢复');
  assert.ok(Math.hypot(restored.x - cp.P.x, restored.z - cp.P.z) < 0.01, '必须回到检查点记录的位置');
  assert.ok(Math.abs(restored.min - cp.min) < 2, '必须回到检查点记录的时段');
  console.log('OK  (8) died, confirmed the failure show and came back from the checkpoint with position, wallet and act intact');

  /* ---------- (7) 双人联机：倒地 20 秒救援，两个方向都走一遍 ---------- */
  await command('Page.navigate', { url: new URL('/', origin).href });
  await eventually(() => evaluate('Boolean(window.NS?.debug && !NS.debug.G.started)'), 'fresh host lobby');
  const guestTab = await fetch(devtools + '/json/new?about:blank', { method: 'PUT' }).then(response => response.json());
  const guest = await connectPage(guestTab, origin, sockets);
  await verifyDownedRescue({ evaluate, command, click, key, press }, guest);
}

/* 房主倒地 → 客机按 E 拉起；客机倒地 → 房主按 E 拉起。救援距离、20 秒窗口和 WS 消息都走真实链路。 */
async function verifyDownedRescue(hostPage, guest) {
  const host = hostPage.evaluate;
  await host('NS.net.createRoom(); void 0');
  await eventually(() => host('NS.net.isActive() && NS.net.isHost()'), 'host room');
  await guest.evaluate('NS.net.joinRoom(location.host)');
  await eventually(() => host('NS.net.peerCount() === 1'), 'guest joins');
  await host(`(() => {
    NS.debug.rocketHost.startFromNet('story', false);
    NS.net.startMatch('story');
  })()`);
  await eventually(() => guest.evaluate('NS.net.isGuestMatch() && NS.modes.state().act === 1'), 'guest enters the match');
  /* 后台标签页随时会丢指针锁定并暂停；按键前先把这一侧救回来 */
  const wake = async page => {
    await page.command('Page.bringToFront');
    for (let i = 0; i < 8 && await page.evaluate('NS.debug.G.paused'); i++) {
      await page.click('#resumebtn');
      await delay(200);
    }
  };
  /* 站到对方身边：传送只为站位，拉人本身是真实按键。
     先把对方切到前台跑几帧，让它把自己的位置广播出去；坐标直接读对方页面上的真值，
     不读这一侧可能还停在旧值的对端记录。 */
  const standBy = async (mover, other) => {
    await wake(other);
    const at = await other.evaluate('({ x: NS.debug.P.x, z: NS.debug.P.z })');
    await wake(mover);
    await mover.evaluate(`Object.assign(NS.debug.P, { x: ${at.x + 1.1}, z: ${at.z}, yaw: 0, pitch: -0.13 }); void 0`);
  };
  /* 只认网络上报的位置（tx / tz）：对端那个被平滑过的 x / z 是这一侧逐帧插值出来的，
     而后台标签页拿不到帧。 */
  const sees = page => page.evaluate(`(() => {
    const me = NS.debug.P, other = NS.net.players()[1];
    return !!other && Math.hypot(other.tx - me.x, other.tz - me.z) < 2.6;
  })()`);
  /* 真人按 E 拉人；无头浏览器随时会把这一侧切到后台并暂停，按不动就救回来再按 */
  const rescueBy = async (rescuer, revived, what) => {
    for (let i = 0; i < 12; i++) {
      await wake(rescuer);
      await rescuer.press('KeyE');
      await delay(300);
      if (await revived()) return;
    }
    throw new Error('没等到' + what);
  };

  /* 房主倒地：客机按 E 拉起 */
  await host('NS.debug.damagePlayer(999, "clown", true); void 0');
  await eventually(() => host('NS.net.isDowned()'), 'host goes down');
  await eventually(() => guest.evaluate('NS.net.players().some(p => p.downed)'), 'guest sees the downed host');
  await standBy(guest, hostPage);
  await eventually(() => guest.evaluate('!!NS.net.nearestDownedPeer()'), 'guest is close enough to rescue');
  await eventually(() => sees(hostPage), 'host receives the guest standing next to them');
  await rescueBy(guest, () => host('!NS.net.isDowned()'), '客机把房主拉起来');
  assert.equal(await host('NS.modes.state().hp'), 35, '被拉起来之后是 35 HP');

  /* 客机倒地：房主按 E 拉起（走 hurt + rescue 两条消息） */
  const guestId = await host('NS.net.players()[1].id');
  await host(`NS.net.damagePeer(${JSON.stringify(guestId)}, 999, 0, 0, false); void 0`);
  await eventually(() => guest.evaluate('NS.net.isDowned()'), 'guest goes down');
  await standBy(hostPage, guest);
  await eventually(() => host('!!NS.net.nearestDownedPeer()'), 'host is close enough to rescue');
  await rescueBy(hostPage, () => guest.evaluate('!NS.net.isDowned()'), '房主把客机拉起来');
  assert.equal(await guest.evaluate('NS.modes.state().hp'), 35);
  assert.equal(await host('document.querySelector("#err").textContent'), '');
  assert.equal(await guest.evaluate('document.querySelector("#err").textContent'), '');
  assert.deepEqual(guest.errors, []);
  console.log('OK  (7) both players went down and were revived inside the 2.6 m / 20 s window over the real rescue messages');
}
