/* 夜班 · 67超市：经营系统
   经济（棍母辣条）/ 工作（小丑派活、限时、报酬）/ 商品（打碎、消失、被买走、补货）/ 设施（照明、监控、电子门）/
   67餐厅领域（老板 Boss 遭遇：必须吃完、不许离开卖场、吃完没奖励、浪费有惩罚）。
   货币只有一个来源：火箭浣熊模块里的「棍母辣条」计数（NS.Rocket.state().snacks），这里只做增减与记录。
   坐标、货架、工作、站位全部来自 js/market-data.js。 */
(function () {
  'use strict';
  var NS = window.NS, M = NS.marketData, S = M.spots;
  var host = null;
  var fx = NS.marketFx || { setBroken: function () {}, setVanished: function () {}, setSpill: function () {}, setDoor: function () {} };
  var items = {}, spills = {}, fac = { light: false, cctv: false, door: false }, jobs = {};
  var carryMesh = null, food = null;
  var st = { loss: 0, done: 0, fails: 0, assigned: 0, seq: 0, settled: false, fined: 0, pi: 0, carry: null,
    bossMood: 0, domain: null, domainDone: false, domainTried: false, pa: 0 };
  var paid = new Set();
  var kinds = {};                    // 做过哪几类活（第一次做某类活时多给 25 秒）

  var JOBS = {};
  (M.jobs || []).forEach(function (j) { JOBS[j.id] = j; });
  JOBS.fix_door = { id: 'fix_door', name: '维修电子门', kind: 'fix', to: 'cctvDoor', pay: 2, sec: 70, zone: 'cctv', fac: 'door' };   // 70 秒：同样可以请钢铁侠修
  if (JOBS.fix_light) JOBS.fix_light.fac = 'light';
  if (JOBS.fix_cctv) JOBS.fix_cctv.fac = 'cctv';
  var FAC = {
    light: { poi: 'breaker2', name: '照明' },
    cctv:  { poi: 'cctvDesk', name: '监控' },
    door:  { poi: 'cctvDoor', name: '电子门' }
  };
  var LINE = {
    restock_fresh: 'clown_task_1', replenish_frozen: 'clown_task_2', serve: 'clown_task_3', unload: 'clown_task_4',
    clean_fresh: 'clown_task_clean', clean_frost: 'clown_task_clean', fix_light: 'clown_task_fix', fix_cctv: 'clown_task_fix',
    fix_door: 'clown_task_door', settle: 'clown_task_settle'
  };
  /* 派活只看班次分钟，可在后续剧情里为不同日期添加独立日程。
     第一份活在开场 3 秒（标准难度）就派下来：老板已经站在卖场里当面交代了，不需要玩家先干等。 */
  var PLAN = [
    { min: 1, job: 'restock_fresh' }, { min: 8, job: 'clean_fresh' }, { min: 70, job: 'replenish_frozen' },
    { min: 105, job: 'serve' }, { min: 140, job: 'unload' }, { min: 175, job: 'fix_light' }
  ];
  /* 卖场矩形（67餐厅领域要求玩家留在卖场里）：取自地图数据，四周各留出门洞厚度 */
  var FLOOR = (M.walkBase && M.walkBase[0]) || [-7.7, -6.3, 7.7, 6.4];

  /* ---------- 坐标 ---------- */
  function posOf(name) {
    if (M.poi[name]) return { x: M.poi[name][0], y: M.poi[name][1], z: M.poi[name][2] };
    if (name === 'stock') return { x: S.stock[0], y: 0.9, z: S.stock[1] };
    if (name === 'register') return { x: S.cashier[0], y: 1.0, z: S.cashier[1] };
    for (var i = 0; i < (M.doors || []).length; i++) {
      var d = M.doors[i];
      if (d.id === name) return { x: (d.col[0] + d.col[2]) / 2, y: 1.1, z: (d.col[1] + d.col[3]) / 2 };
    }
    return null;
  }
  function v3(p) { return new host.THREE.Vector3(p.x, p.y, p.z); }
  function zoneName(id) { for (var i = 0; i < M.zones.length; i++) if (M.zones[i].id === id) return M.zones[i].name; return '仓库'; }

  /* ---------- 货币 ---------- */
  function rocketState() { return NS.Rocket && NS.Rocket.state ? NS.Rocket.state() : null; }
  function touchHud() { var R = NS.Rocket && NS.Rocket.runtime ? NS.Rocket.runtime() : null; if (R) R.hudDirty = true; }
  function wallet() { var s = rocketState(); return s ? (s.snacks || 0) : 0; }
  function spend(n, why) {
    var s = rocketState();
    if (!s || (s.snacks || 0) < n) return false;
    s.snacks -= n; touchHud();
    host.emit('wallet', { delta: -n, why: why });
    return true;
  }
  function earn(n, why, txId) {
    var s = rocketState();
    if (!s || !Number.isFinite(n) || n <= 0 || (txId && paid.has(txId))) return 0;
    if (txId) paid.add(txId);
    var before = s.snacks || 0;
    var capacity = NS.rocketData.CFG.snack.maxCarry;
    s.snacks = before + Math.max(0, Math.min(n, capacity - before)); touchHud();
    host.emit('wallet', { delta: s.snacks - before, why: why });
    return s.snacks - before;
  }

  /* ---------- 说话 ---------- */
  /* 例行电话 / 广播：prio 1、排队，不抢占正在说的台词（电话提示条照常立刻弹出）；
     强制事件（67餐厅领域）：prio 3 + 强制，必须压过一切常规台词 */
  function bossSay(line, filter, urgent) {
    if (NS.npc) NS.npc.say('clown', line, { filter: filter || undefined, prio: urgent ? 3 : 1, force: !!urgent, queue: !urgent, noCooldown: true });
  }
  function pa(line, urgent) {
    if (NS.voice) NS.voice.say(line, { filter: 'speaker', prio: urgent ? 3 : 2, force: !!urgent, queue: !urgent, noCooldown: true });
    host.emit('pa', { line: line });
  }
  function callBoss(line) {
    var t = NS.voice && NS.voice.text ? NS.voice.text(line) : '';
    var c = NS.npc && NS.npc.get ? NS.npc.get('clown') : null;
    var face = c && c.active && host.P && Math.hypot(c.x - host.P.x, c.z - host.P.z) < 7;   // 老板就站在面前：不弹手机消息
    if (t && !face) host.phone('小丑', t);
    bossSay(line, 'phone');
    host.emit('task:assign', { line: line });
  }

  /* ---------- 商品 ---------- */
  function itemState(id) { return items[id] ? items[id].state : 'gone'; }
  function setItem(id, state) {
    var it = items[id]; if (!it) return;
    it.state = state;
    fx.setBroken(id, state === 'broken');
    fx.setVanished(id, state === 'taken' || state === 'vanished');
  }
  /* 弄出动静：猎杀实体听得见就过去调查；它不在场时也把事件发给其他 NPC */
  function noise(x, z, radius, dur, kind) {
    var heard = host.noise ? host.noise(x, z, radius, dur, kind) : false;
    if (!heard) host.emit('noise', { x: x, z: z, by: kind, radius: radius, kind: kind });
  }
  function breakItem(id, by) {
    var it = items[id]; if (!it || it.state !== 'ok') return false;
    setItem(id, 'broken'); st.loss += it.def.price;
    noise(it.def.floor[0], it.def.floor[1], 7, 8, 'item');
    host.emit('item:broken', { id: id, x: it.def.floor[0], z: it.def.floor[1], by: by || 'unknown' });
    return true;
  }
  function vanish(id, by) {
    var it = items[id]; if (!it || it.state !== 'ok') return false;
    setItem(id, 'vanished'); st.loss += it.def.price;
    host.emit('item:vanish', { id: id, x: it.def.item[0], z: it.def.item[2], by: by || 'unknown' });
    return true;
  }
  function take(id) { var it = items[id]; if (!it || it.state !== 'ok') return false; setItem(id, 'taken'); return true; }
  function vanishNear(x, z, n, by) {
    var list = Object.keys(items).filter(function (k) { return items[k].state === 'ok'; })
      .map(function (k) { var d = items[k].def; return { id: k, d: Math.hypot(d.item[0] - x, d.item[2] - z) }; })
      .sort(function (a, b) { return a.d - b.d; });
    var c = 0;
    for (var i = 0; i < list.length && c < n; i++) if (vanish(list[i].id, by)) c++;
    return c;
  }
  function restock(zone) {
    var n = 0;
    Object.keys(items).forEach(function (k) { if (items[k].def.zone === zone && items[k].state !== 'ok') { setItem(k, 'ok'); n++; } });
    return n;
  }

  /* ---------- 设施 ---------- */
  function broken(f) { return !!fac[f]; }
  function firstBroken() { var k = ['light', 'cctv', 'door']; for (var i = 0; i < k.length; i++) if (fac[k[i]]) return k[i]; return null; }
  function facPos(f) {                                 // 维修位旁的路点：按设施交互点几何取最近节点，不写死节点名
    var d = FAC[f] && FAC[f].poi, p = d && posOf(d);
    if (!p || !host.WN || !host.WP) return null;
    var best = null, bd = Infinity;
    for (var i = 0; i < host.WN.length; i++) {
      var w = host.WP[host.WN[i]], dd = Math.pow(w[0] - p.x, 2) + Math.pow(w[1] - p.z, 2);
      if (dd < bd) { bd = dd; best = w; }
    }
    return best ? { x: best[0], z: best[1] } : null;
  }
  function applyFac() {
    if (!host) return;
    (host.W.marketDoors || []).forEach(function (d) { if (d.id === 'cctvDoor') d.locked = !!fac.door; });
    host.G.cctvDown = !!fac.cctv;                                    // game.js 的 openCCTV() 会拒绝
    (host.W.lights.ceil || []).forEach(function (pl) { if (pl.userData && pl.userData.mkt) pl.userData.mktDim = fac.light ? 0.2 : 1; });
  }
  function breakFac(f, by) {
    if (!FAC[f] || fac[f]) return false;
    fac[f] = true; applyFac();
    host.emit('repair:need', { id: f, by: by || 'unknown' });
    return true;
  }
  function repair(f, by) {
    if (!FAC[f] || !fac[f]) return false;
    fac[f] = false; applyFac();
    host.emit('repair:done', { id: f, by: by || 'unknown' });
    if (by && by !== 'mj') {                                   // 别人（钢铁侠）修好了：对应的维修单直接算完成
      Object.keys(JOBS).forEach(function (id) { if (JOBS[id].kind === 'fix' && JOBS[id].fac === f && jobs[id].state === 'active') complete(id); });
    }
    return true;
  }
  function ironmanNear() {
    var a = NS.npc && NS.npc.get ? NS.npc.get('ironman') : null;
    return !!(a && a.active && a.st.stage !== 'out' && Math.hypot(a.x - host.P.x, a.z - host.P.z) < 7);
  }

  /* ---------- 工作 ---------- */
  function anyActive() { for (var k in jobs) if (jobs[k].state === 'active') return true; return false; }

  /* 限时按「实际要走的路 + 交互耗时 + 危险程度 + 是不是第一次做这类活」算出来，
     而不是所有人共用一个写死的秒数。拿不到寻路接口（单测桩 / 无导航）时退回数据表里的固定值。 */
  function pathLen(ax, az, bx, bz) {
    if (!host.findPath || !host.nearestNode || !host.WP || !host.WN) return -1;
    var a = host.nearestNode(ax, az), b = host.nearestNode(bx, bz);
    if (!(a >= 0) || !(b >= 0)) return -1;
    var idx = [a].concat(host.findPath(a, b) || []), len = 0, px = ax, pz = az;
    for (var i = 0; i < idx.length; i++) {
      var p = host.WP[host.WN[idx[i]]];
      if (!p) return -1;
      len += Math.hypot(p[0] - px, p[1] - pz); px = p[0]; pz = p[1];
    }
    return len + Math.hypot(bx - px, bz - pz);
  }
  function stopXZ(name) {
    if (name === 'stock') return S.stock;
    if (name === 'register') return S.cashier;
    var p = M.poi[name];
    if (p) return [p[0], p[2]];
    for (var i = 0; i < (M.doors || []).length; i++) {
      var d = M.doors[i];
      if (d.id === name) return [(d.col[0] + d.col[2]) / 2, (d.col[1] + d.col[3]) / 2];
    }
    return null;
  }
  var INTERACT_SEC = { carry: 5, clean: 7, fix: 16, serve: 62 };
  function limitFor(j) {
    if (!j.sec || j.kind === 'settle') return j.sec;
    if (!host.P || !host.findPath) return j.sec;
    var stops = [];
    if (j.from) stops.push(stopXZ(j.from));
    if (j.to) stops.push(stopXZ(j.to));
    if (!stops.length || stops.some(function (s) { return !s; })) return j.sec;
    var dist = 0, x = host.P.x, z = host.P.z;
    for (var i = 0; i < stops.length; i++) {
      var L = pathLen(x, z, stops[i][0], stops[i][1]);
      if (L < 0) return j.sec;
      dist += L; x = stops[i][0]; z = stops[i][1];
    }
    var first = !kinds[j.kind];
    var danger = host.G && host.G.hunt ? 22 : (NS.modes && NS.modes.state().act >= 2 ? 9 : 0);
    var limit = Math.round(dist / 2.2 * 1.8 + (INTERACT_SEC[j.kind] || 8) + danger + (first ? 25 : 0));
    return Math.max(Math.round(j.sec * 0.75), Math.min(240, limit));
  }

  function assign(id) {
    var j = JOBS[id], s = jobs[id];
    if (!j || !s || s.state === 'active') return false;
    s.state = 'active'; s.t = 0; s.nag = false; s.grace = false; s.left = -1; s.free = false;
    s.limit = limitFor(j);
    kinds[j.kind] = 1;
    s.txId = 'work:' + id + ':' + (++st.seq);
    if (id === 'settle') { host.addTask('mkt_settle', '去老板办公室结算工资'); callBoss(LINE.settle); return true; }
    st.assigned++;
    if (j.kind === 'clean') { spills[j.to] = true; fx.setSpill(j.to, true); }
    if (j.fac) breakFac(j.fac, 'clown');
    host.addTask('mkt_' + id, j.name);
    callBoss(LINE[id] || 'clown_task_1');
    return true;
  }
  function complete(id) {
    var j = JOBS[id], s = jobs[id];
    if (!j || !s || s.state !== 'active' || id === 'settle') return;
    s.state = 'done'; st.done++;
    host.doneTask('mkt_' + id);
    var reward = earn(j.pay, 'job', s.txId);
    if (reward > 0 && NS.modes) NS.modes.onJobPaid(reward);
    if (j.kind === 'clean') { spills[j.to] = false; fx.setSpill(j.to, false); }
    if (j.kind === 'carry') restock(id === 'unload' ? 'unloading' : j.zone);
    bossSay('clown_task_done', 'phone');
    host.sub('完成：' + j.name + (reward ? '　+' + reward + ' 包棍母辣条' : ''), false, 3200);
  }
  function fail(id, why) {
    var j = JOBS[id], s = jobs[id];
    if (!j || !s || s.state !== 'active') return;
    s.state = 'failed';
    if (id !== 'settle') st.fails++;
    if (why === 'timeout') {
      st.bossMood = Math.min(100, st.bossMood + 12);
      spend(1, '迟交扣绩效');
    }
    if (st.carry === id) { st.carry = null; if (carryMesh) carryMesh.visible = false; }
    if (j.kind === 'clean') { spills[j.to] = false; fx.setSpill(j.to, false); }
    host.removeTask('mkt_' + id);
    host.emit('task:fail', { id: id, why: why });
    bossSay('clown_task_fail', 'phone');
    host.sub((why === 'timeout' ? '宽限结束：' : '搞砸了：') + j.name, false, 3000);
  }
  function canSettle() {
    var G = host.G;
    if (NS.modes && NS.modes.isActive && NS.modes.isActive()) return false;
    return !st.domain && !G.hunt && !G.over && (st.done > 0 || st.loss > 0) && (!st.settled || st.loss > st.fined);
  }
  function settle() {
    var fine = 0, bonus = 0;
    if (st.loss > st.fined) {
      fine = Math.min(wallet(), st.loss - st.fined);
      if (fine > 0) spend(fine, 'loss');
      st.fined = st.loss;
      bossSay('clown_wage');
    } else { bonus = 2; earn(bonus, 'bonus'); bossSay('clown_wage_bonus'); }
    st.settled = true;
    if (jobs.settle && jobs.settle.state === 'active') jobs.settle.state = 'done';   // 这一单结完了，别让「上一件没干完」一直卡着派活
    host.removeTask('mkt_settle');
    host.emit('wage:settle', { fine: fine, bonus: bonus });
    host.sub('工资结算：' + (fine > 0 ? '货损扣 ' + fine + ' 包' : '全勤奖励 +' + bonus + ' 包') + '棍母辣条', false, 4200);
  }

  /* ---------- 收银 ---------- */
  function manned() {
    var P = host.P, c = S.cashier, H = host.G.hunt;
    return !host.playerHidden() && !(H && H.exec) && Math.hypot(P.x - c[0], P.z - c[1]) < 2.4;
  }
  function sale(who, total, cart) {
    (cart || []).forEach(take);
    var tip = earn(M.prices.service, 'tip');
    host.emit('sale', { who: who, total: total, tip: tip });
    host.sub('顾客结账：服务费 +' + tip + ' 包棍母辣条', false, 2600);
  }

  /* ---------- 67餐厅领域（老板 Boss 遭遇） ---------- */
  function buildFood() {
    if (food) return;
    var THREE = host.THREE, g = new THREE.Group();
    function box(w, h, d, col, x, y, z) { var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), NS.lam({ color: col })); m.position.set(x, y, z); g.add(m); return m; }
    box(0.62, 0.03, 0.44, 0x6b4a2f, 0, 0.015, 0);                                   // 托盘
    var bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.11, 0.1, 16), NS.lam({ color: 0xe8e4da }));
    bowl.position.y = 0.08; g.add(bowl);
    var nd = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.03, 16), NS.lam({ color: 0x8a5a2b }));
    nd.position.y = 0.125; g.add(nd);
    box(0.02, 0.02, 0.3, 0x9a7b4f, 0.1, 0.15, 0); box(0.02, 0.02, 0.3, 0x9a7b4f, 0.14, 0.15, 0);   // 筷子
    g.position.set(S.food[0], 0, S.food[1]);
    host.scene.add(g);
    food = { g: g, noodle: nd };
  }
  function removeFood() { if (food) { NS.disposeModel(food.g); food = null; } }
  function startDomain(bossMode) {
    st.domain = { on: true, t: 0, left: bossMode ? 35 : 80, bites: 0, need: 5, out: 0, warned: false, biteCd: 0, bossMode: !!bossMode, bowlHp: 80, maxBowlHp: 80 };
    st.domainTried = true;
    buildFood();
    host.addTask('mkt_domain', bossMode ? '67餐厅领域：拿霰弹枪轰碎巨型拌面或按E掀翻破盾！' : '67餐厅：把拌面吃完（不许离开卖场）', true);
    host.emit('boss:domain', { bossMode: !!bossMode });
    pa('clown_welcome_67', true);
    if (NS.voice) NS.voice.say('clown_noodle', { x: S.food[0], z: S.food[1], prio: 3, force: true, noCooldown: true });
  }
  function damageBowl(dmg) {
    if (!st.domain || !st.domain.bossMode) return false;
    st.domain.bowlHp = Math.max(0, st.domain.bowlHp - (dmg || 20));
    scaleBowl();
    if (st.domain.bowlHp <= 0) {
      endDomain('flipped');
    }
    return true;
  }
  function scaleBowl() {
    if (!food) return;
    var sc = Math.max(0.2, st.domain.bowlHp / st.domain.maxBowlHp);
    food.noodle.scale.set(sc, sc, sc);
  }
  function applyDomain(saved) {
    st.domain = saved ? Object.assign({}, saved) : null;
    if (st.domain) { buildFood(); scaleBowl(); }
    else { removeFood(); host.removeTask('mkt_domain'); }
  }
  function flipBowl() {
    if (!st.domain) return;
    if (NS.net && NS.net.isGuestMatch()) { NS.net.sendInteract('bowl'); return; }
    endDomain('flipped');
  }
  function endDomain(how) {
    if (!st.domain) return;
    var wasBoss = !!st.domain.bossMode;
    st.domain = null; removeFood(); host.removeTask('mkt_domain');
    if (how === 'done' || how === 'flipped') {
      st.domainDone = true;
      bossSay('clown_domain_done');
      host.emit('boss:domainEnd', { ok: true, how: how });
      if (how === 'flipped') {
        if (NS.audio && NS.audio.doorKick) NS.audio.doorKick();
        host.sub('你一脚掀翻了67大碗面！Boss破防！', false, 3600);
        if (NS.modes && NS.modes.onDomainBroken) NS.modes.onDomainBroken();
      } else {
        host.sub('吃完了。没有任何奖励。', false, 4200);
        if (wasBoss && NS.modes && NS.modes.onDomainBroken) NS.modes.onDomainBroken();
      }
      return;
    }
    host.emit('boss:domainEnd', { ok: false, by: how });
    if (wasBoss) {
      if (NS.modes && NS.modes.onDomainTimeout) NS.modes.onDomainTimeout();
      return;
    }
    if (how === 'guard' && NS.voice) NS.voice.say('clown_must_eat', { prio: 9, force: true, noCooldown: true, subtitle: false });
    host.caught(how);                                             // 浪费有惩罚 / 离开卖场：王警卫来「陪」
  }
  function bite() {
    var d = st.domain;
    if (!d || d.biteCd > 0) return;
    d.bites++; d.biteCd = 1.5;
    if (food) { var k = 1 - 0.17 * d.bites; food.noodle.scale.set(k, 1, k); }
    host.A.click();
    host.emit('boss:bite', { n: d.bites });
    if (d.bites === 2) bossSay('clown_domain_warn', undefined, true);
    if (d.bites >= d.need) endDomain('done');
  }
  function inSalesFloor(P) { return P.x >= FLOOR[0] && P.x <= FLOOR[2] && P.z >= FLOOR[1] + 0.2 && P.z <= FLOOR[3] - 0.3; }
  function updateDomain(dt) {
    var d = st.domain, P = host.P;
    d.t += dt; d.left -= dt; d.biteCd -= dt;
    if (!inSalesFloor(P)) {
      d.out += dt;
      if (!d.warned && d.out > 1.5) { d.warned = true; bossSay('clown_must_eat', undefined, true); host.emit('boss:warn', {}); }
      if (d.out > 7) { endDomain('guard'); return; }
    } else { d.out = Math.max(0, d.out - dt * 2); d.warned = false; }
    if (d.left <= 0) { endDomain('clown'); return; }
    if (d.bossMode) {
      host.setTaskText('mkt_domain', '67餐厅领域：轰碎或按 E 掀翻大碗面破盾（剩 ' + Math.ceil(d.left) + ' 秒）');
    } else {
      host.setTaskText('mkt_domain', '67餐厅：把拌面吃完（' + d.bites + ' / ' + d.need + '，剩 ' + Math.ceil(d.left) + ' 秒）');
    }
  }

  /* ---------- 交互 ---------- */
  function regInts() {
    Object.keys(JOBS).forEach(function (id) {
      var j = JOBS[id], s = jobs[id];
      function on() { return s.state === 'active'; }
      if (j.kind === 'carry') {
        var from = posOf(j.from), to = posOf(j.to);
        if (from) host.addInt({
          key: 'E', pos: v3(from), range: 2.2, angle: 0.8,
          enabled: function () { return on() && !st.carry; },
          label: function () { return '<b>E</b> 搬起货箱（' + j.name + '）'; },
          act: function () {
            st.carry = id; if (carryMesh) carryMesh.visible = true;
            host.A.click();
            host.sub('搬起货箱，送去' + zoneName(j.zone) + '。', false, 3000);
          }
        });
        if (to) host.addInt({
          key: 'E', pos: v3(to), range: 2.2, angle: 0.8,
          enabled: function () { return on() && st.carry === id; },
          label: function () { return '<b>E</b> 放下货箱（' + j.name + '）'; },
          act: function () { st.carry = null; if (carryMesh) carryMesh.visible = false; complete(id); }
        });
      } else if (j.kind === 'clean' || j.kind === 'fix' || j.kind === 'serve') {
        var p = posOf(j.to); if (!p) return;
        host.addInt({
          key: 'E', pos: v3(p), range: j.kind === 'clean' ? 2.8 : 2.2, angle: 0.85, prio: 3,
          enabled: function () { return on() && (j.kind !== 'fix' || fac[j.fac]); },
          label: function () { return '<b>E</b> 长按 ' + (j.kind === 'clean' ? '清理' : j.kind === 'fix' ? '维修' : '清点零钱') + '（' + j.name + '）'; },
          hold: function () { return j.kind === 'clean' ? 4 : j.kind === 'serve' ? 6 : (j.needs === 'ironman' && !ironmanNear() ? 14 : 7); },
          done: function () { if (j.kind === 'fix') repair(j.fac, 'mj'); complete(id); }
        });
      }
    });
    var desk = posOf('bossDesk');
    if (desk) host.addInt({
      key: 'E', near: function () { return Math.hypot(host.P.x - desk.x, host.P.z - desk.z) < 3.4; },
      enabled: canSettle,
      label: function () { return '<b>E</b> 长按 结算工资' + (st.loss > st.fined ? '（货损 ' + (st.loss - st.fined) + ' 包）' : ''); },
      hold: function () { return 3; },
      done: settle
    });
    host.addInt({
      key: 'E', near: function () { return !!st.domain && Math.hypot(host.P.x - S.food[0], host.P.z - S.food[1]) < 2.0; },
      enabled: function () { return !!st.domain && (st.domain.bossMode || st.domain.biteCd <= 0); },
      label: function () {
        if (st.domain && st.domain.bossMode) return '<b>E</b> 一脚掀翻大碗面（破除Boss领域！）';
        return '<b>E</b> 吃一口拌面（' + st.domain.bites + ' / ' + st.domain.need + '）';
      },
      act: function () { if (st.domain && st.domain.bossMode) flipBowl(); else bite(); }
    });
  }

  /* ---------- 存档 ---------- */
  function domainSnapshot() { return st.domain ? Object.assign({}, st.domain) : null; }
  function snapshot() {
    var it = {}, sp = {}, jb = {}, fc = {};
    Object.keys(items).forEach(function (k) { it[k] = items[k].state; });
    Object.keys(spills).forEach(function (k) { sp[k] = !!spills[k]; });
    Object.keys(jobs).forEach(function (k) {
      var job = jobs[k];
      jb[k] = { s: job.state, t: job.t, n: job.nag, g: job.grace, tx: job.txId, l: job.limit || 0 };
    });
    Object.keys(fac).forEach(function (k) { fc[k] = !!fac[k]; });
    return { v: 2, loss: st.loss, done: st.done, fails: st.fails, assigned: st.assigned, seq: st.seq, settled: st.settled, fined: st.fined, pi: st.pi, pa: st.pa,
      bossMood: st.bossMood, paid: Array.from(paid), kinds: Object.keys(kinds),
      items: it, spills: sp, jobs: jb, fac: fc, carry: st.carry, domain: domainSnapshot(), domainDone: st.domainDone, domainTried: st.domainTried };
  }
  function restore(c) {
    c = c || {};
    st.loss = c.loss || 0; st.done = c.done || 0; st.fails = c.fails || 0; st.assigned = c.assigned || 0;
    st.seq = c.seq === undefined ? st.assigned : c.seq;
    var previousSettle = c.jobs && c.jobs.settle;
    if (c.seq === undefined && previousSettle && previousSettle.s !== 'idle' && previousSettle.s) {
      st.assigned = Math.max(st.done, st.assigned - 1);
    }
    st.bossMood = c.bossMood || 0;
    paid = new Set(Array.isArray(c.paid) ? c.paid : []);
    kinds = {};
    (Array.isArray(c.kinds) ? c.kinds : []).forEach(function (k) { kinds[k] = 1; });
    st.settled = !!c.settled; st.fined = c.fined || 0; st.pi = c.pi || 0; st.pa = c.pa || 0;
    st.domainDone = !!c.domainDone; st.domainTried = !!c.domainTried;
    st.carry = c.carry && c.jobs && c.jobs[c.carry] && c.jobs[c.carry].s === 'active' ? c.carry : null;
    if (carryMesh) carryMesh.visible = !!st.carry;
    applyDomain(c.domain);
    Object.keys(items).forEach(function (k) { setItem(k, (c.items && c.items[k]) || 'ok'); });
    Object.keys(spills).forEach(function (k) { spills[k] = false; });
    Object.keys(jobs).forEach(function (k) {
      var r = (c.jobs && c.jobs[k]) || {};
      jobs[k].state = r.s || 'idle'; jobs[k].t = r.t || 0; jobs[k].nag = !!r.n; jobs[k].left = -1;
      jobs[k].limit = r.l || JOBS[k].sec; jobs[k].free = false;
      jobs[k].grace = !!r.g; jobs[k].txId = r.tx || (r.s === 'active' ? 'work:' + k + ':' + st.seq : null);
      if (r.s === 'active' && JOBS[k].kind === 'clean') spills[JOBS[k].to] = true;
    });
    Object.keys(spills).forEach(function (k) { fx.setSpill(k, spills[k]); });
    Object.keys(fac).forEach(function (k) { fac[k] = !!(c.fac && c.fac[k]); });
    applyFac();
    Object.keys(jobs).forEach(function (k) { if (jobs[k].state === 'active' && k !== 'settle') host.addTask('mkt_' + k, JOBS[k].name); });
  }

  /* ---------- 每帧 ---------- */
  function update(taskDt, worldDt) {
    if (!host || !host.G.started || host.G.over) return;
    var G = host.G, clock = NS.time.state;
    var mode = NS.modes && NS.modes.state();
    var tutorialDone = G.flags.tutorialDone !== false;
    var protect = !!(NS.onboarding && NS.onboarding.jobProtected && NS.onboarding.jobProtected());
    var regularWork = !mode || !mode.active || (mode.mode === 'story' && mode.act === 1);
    var p = PLAN[st.pi];
    if (taskDt > 0 && regularWork && !st.domain && tutorialDone && clock.day === 1 && p &&
        clock.shiftMin + 1e-9 >= p.min && !anyActive() && assign(p.job)) {
      st.pi++;
    }
    for (var id in jobs) {
      var s = jobs[id], j = JOBS[id], limit = s.limit || j.sec;
      if (s.state !== 'active' || !j.sec || taskDt <= 0) continue;
      /* 带班期间的第一份工作：不计时、不催、不扣钱（读地图、学按键不该被罚） */
      if (protect) {
        if (!s.free) { s.free = true; host.setTaskText('mkt_' + id, j.name + '（带班中 · 不限时）'); }
        s.left = -1;
        continue;
      }
      if (s.free) { s.free = false; s.left = -1; }
      s.t += taskDt;
      if (s.t >= limit + 15) { fail(id, 'timeout'); continue; }
      if (s.t >= limit && !s.grace) {
        s.grace = true; s.nag = true; s.left = -1;
        host.phone('小丑', '还没做完？再给你 15 秒，赶紧交活。');
        host.emit('task:grace', { id: id });
      } else if (!s.nag && s.t >= limit * 0.65) {
        s.nag = true; callBoss('clown_task_urgent'); host.emit('task:urgent', { id: id });
      }
      var left = Math.ceil((s.grace ? limit + 15 : limit) - s.t);
      if (left !== s.left) {
        s.left = left;
        host.setTaskText('mkt_' + id, j.name + '（' + (s.grace ? '宽限 ' : '剩 ') + left + ' 秒）');
      }
    }
    if (st.domain && !(NS.net && NS.net.isGuestMatch())) updateDomain(worldDt === undefined ? taskDt : worldDt);
    if (regularWork && !st.pa && G.min >= 330) { st.pa = 1; pa('clown_pa_closing'); }
  }

  function init(h) {
    host = h;
    (M.shelves || []).forEach(function (s) { items[s.id] = { def: s, state: 'ok' }; });
    Object.keys(JOBS).forEach(function (id) { if (JOBS[id].kind === 'clean') spills[JOBS[id].to] = false; });
    Object.keys(JOBS).forEach(function (id) { jobs[id] = { state: 'idle', t: 0, nag: false, grace: false, left: -1, txId: null, limit: JOBS[id].sec, free: false }; });
    kinds = {};
    carryMesh = new host.THREE.Mesh(new host.THREE.BoxGeometry(0.42, 0.3, 0.4), NS.lam({ color: 0xb58d5c }));
    carryMesh.position.set(0.32, -0.42, -0.66); carryMesh.visible = false;
    host.camera.add(carryMesh);
    regInts();
  }

  NS.market = {
    init: init, update: update, snapshot: snapshot, restore: restore,
    wallet: wallet, spend: spend, earn: earn, noise: noise,
    payNight: function (id, amount) {
      var token = 'shift:' + NS.time.state.day + ':' + id;
      if (paid.has(token)) return 0;
      var value = earn(amount, '夜班工作', token);
      st.done++; st.assigned++;
      NS.modes.onJobPaid(value);
      return value;
    },
    showCargo: function (on) { if (carryMesh) carryMesh.visible = !!on; },
    slippery:function(x,z){
      return Object.keys(spills).some(function(k){var p=M.poi[k];return spills[k]&&p&&Math.hypot(x-p[0],z-p[2])<0.96;});
    },
    showSpill: function (id,on) { spills[id] = !!on; fx.setSpill(id,!!on); },
    loss: function () { return st.loss; },
    workDone: function () { return st.done; }, workTotal: function () { return st.assigned; },
    bossMood: function () { return st.bossMood; },
    items: function () { return items; }, itemState: itemState, setItem: setItem, breakItem: breakItem, vanish: vanish, vanishNear: vanishNear, take: take, restock: restock,
    broken: broken, firstBroken: firstBroken, facPos: facPos, breakFac: breakFac, repair: repair,
    manned: manned, sale: sale, assign: assign, complete: complete, fail: fail, jobs: function () { return jobs; },
    domainOn: function () { return !!(st.domain && st.domain.on); },
    domainSnapshot: domainSnapshot, applyDomain: applyDomain, startDomain: startDomain, flipBowl: flipBowl, damageBowl: damageBowl, foodPos: function () { return S.food; }, endDomain: endDomain, settle: settle,
    debug: function () { return { st: st, fac: fac, jobs: jobs, items: items, spills: spills }; }
  };
})();
