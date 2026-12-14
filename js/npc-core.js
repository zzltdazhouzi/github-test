/* 夜班 · 统一 NPC 框架
   —— 效用 AI + 感知（视野 / 听觉）+ 记忆 + 寻路 + 关系 / 情绪 / 敌意 + 经济 + 追逐 / 搜索 / 逃跑 / 埋伏 / 注意力转移
      + 对话 / 空间音频 / 动画事件 + 行为冷却 + 可复现调试模式。
   角色定义（动作的评分与行为函数、感知参数、出场时间表）在 js/npc-data.js；这里只提供机制。
   约定：角色朝 +Z（与 npc-models.js 一致），yaw = atan2(dx, dz)；时间一律用游戏内时间 host.now()。
   调试：地址加 ?seed=数字 可复现随机序列；NS.npc.debug() / NS.npc.log() 看状态与事件。 */
(function () {
  'use strict';
  var NS = (window.NS = window.NS || {});
  var V = NS.voiceData;

  /* ---------- 可复现随机 ---------- */
  var seedM = /[?&]seed=(\d+)/.exec(location.search);
  var seed = seedM ? +seedM[1] : 0, rs = seed || (Date.now() & 0x7fffffff);
  function rnd() { rs = (rs + 0x6D2B79F5) | 0; var t = Math.imul(rs ^ (rs >>> 15), 1 | rs); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  function rr(a, b) { return a + rnd() * (b - a); }
  function pick(arr) { return arr && arr.length ? arr[(rnd() * arr.length) | 0] : null; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function angDiff(a, b) { var d = a - b; return Math.atan2(Math.sin(d), Math.cos(d)); }

  var host = null, agents = [], byId = {}, log = [], time = 0, started = false, schedT = 0;
  var trail = [], trailT = 0, playerSlow = 1, slowUntil = 0;
  var soldiers = [], portals = [], portalSeq = 0;
  var convIndex = null, convSeq = 0;
  var _v3 = null;

  function data() { return NS.npcData || { chars: {}, schedule: [], convEffects: {} }; }
  function emit(ev, d) { if (host) host.emit(ev, d); }
  function dist(a, x, z) { return Math.hypot(a.x - x, a.z - z); }
  function los(x0, z0, x1, z1) { return !(host.W.shift&&host.W.shift.cutsSight(x0,z0,x1,z1))&&host.clearWalk(x0, z0, x1, z1, 0.04, false); }      // 视线：关着的门算挡
  function walk(x0, z0, x1, z1, r) { return host.clearWalk(x0, z0, x1, z1, r, true); }      // 走路：门可以推开
  function nodePos(name) { var p = host.WP[name]; return p ? { x: p[0], z: p[1] } : null; }

  /* ================= 感知（支持多人联机目标） ================= */
  function getTargets() {
    if (host && host.playersList) {
      var list = host.playersList();
      if (list && list.length) return list;
    }
    if (!host) return [];
    return [{
      id: 'mj', x: host.P.x, z: host.P.z,
      hidden: host.playerHidden(), crouch: !!(host.G && host.G.crouch),
      flashOn: !!(host.G && host.G.flashOn), downed: false
    }];
  }
  function targetNear(x, z) {
    var ts = getTargets(), best = null, bd = 1e9;
    for (var i = 0; i < ts.length; i++) {
      var t = ts[i];
      if (t.hidden || t.downed) continue;
      var d = Math.hypot(t.x - x, t.z - z);
      if (d < bd) { bd = d; best = t; }
    }
    return best;
  }
  function seesPoint(a, x, z, range, fov) {
    var d = dist(a, x, z);
    if (d > range) return false;
    if (d > 1.3 && fov < 6.28) {
      var rel = Math.abs(angDiff(Math.atan2(x - a.x, z - a.z), a.yaw));
      if (rel > fov / 2) return false;
    }
    return los(a.x, a.z, x, z);
  }
  function seesPlayer(a, w) {
    var s = a.def.sense || {}, ts = getTargets();
    var best = null, bd = 1e9;
    for (var i = 0; i < ts.length; i++) {
      var t = ts[i];
      if (t.hidden || t.downed) continue;
      var range = (s.sight || 8) * (t.crouch ? (s.crouchMul || 0.55) : 1) * (t.flashOn ? 1.25 : 1);
      if (NS.director && NS.director.darkAt && NS.director.darkAt(t.x,t.z) && !t.flashOn) range *= 0.57;
      var d = dist(a, t.x, t.z);
      if (d < bd && seesPoint(a, t.x, t.z, range, s.fov || 2.2)) { bd = d; best = t; }
    }
    if (best) { a.targetId = best.id; a.targetPos = { x: best.x, z: best.z }; return true; }
    return false;
  }
  function hears(a, x, z, radius) {
    var s = a.def.sense || {};
    var r = Math.max(radius * (los(a.x, a.z, x, z) ? 1 : (s.wallMul || 0.5)), s.minHear || 0);
    return dist(a, x, z) <= r;
  }
  function remember(a, id, x, z) { a.mem.seen[id] = { x: x, z: z, t: time }; }
  function lastSeen(a, id, maxAge) { var m = a.mem.seen[id]; return m && time - m.t <= (maxAge || 30) ? m : null; }

  /* 玩家的历史轨迹：每 1.5 秒采样一次，只保留最近几分钟。
     埋伏型角色只能读「至少 15 秒以前」的记录来挑等待点——不是实时坐标，也不用于追击。 */
  function sampleTrail(dt) {
    trailT -= dt; if (trailT > 0) return; trailT = 1.5;
    if (host.playerHidden()) return;
    var P = host.P, WN = host.WN, WP = host.WP, best = -1, bd = 1e9;
    for (var i = 0; i < WN.length; i++) { var p = WP[WN[i]], d = (p[0] - P.x) * (p[0] - P.x) + (p[1] - P.z) * (p[1] - P.z); if (d < bd) { bd = d; best = i; } }
    trail.push({ x: P.x, z: P.z, t: time, node: best >= 0 ? WN[best] : null });
    if (trail.length > 240) trail.shift();
  }
  function trailAged(minAge, maxAge) {
    return trail.filter(function (e) { return time - e.t >= minAge && time - e.t <= maxAge; });
  }

  /* ================= 寻路与移动 ================= */
  function plan(a, x, z) {
    a.goal = { x: x, z: z };
    var r = Math.min(0.3, a.radius);
    if (walk(a.x, a.z, x, z, r)) { a.path = [{ x: x, z: z }]; a.pathI = 0; return true; }
    var from = host.nearestNode(a.x, a.z, true), to = host.nearestNode(x, z, true);
    if (from < 0 || to < 0) { a.path = [{ x: x, z: z }]; a.pathI = 0; return false; }       // 走不通也先直走，step() 会在门口等门开
    var idx = host.findPath(from, to), pts = [], i, p;
    for (i = 0; i < idx.length; i++) { p = host.WP[host.WN[idx[i]]]; pts.push({ x: p[0], z: p[1] }); }
    pts.push({ x: x, z: z });
    a.path = pts; a.pathI = 0;
    return true;
  }
  /* 沿路径走一步。返回 'arrived' / 'moving' / 'blocked' */
  function step(a, speed, dt) {
    if (!a.path) return 'arrived';
    var affix=a.modeOwned&&NS.modes.waveAffix();
    if(affix==='nitro'&&a.id!=='clown')speed*=1.18;
    if(affix==='poodle_ambush'&&a.id==='poodle')speed*=1.27;
    while (a.pathI < a.path.length) {
      var t = a.path[a.pathI], dx = t.x - a.x, dz = t.z - a.z, d = Math.hypot(dx, dz);
      if (d < 0.14) { a.pathI++; continue; }
      if(affix==='wax_floor'&&speed>2.35&&time>(a.st.gripAt||0)&&Math.abs(angDiff(Math.atan2(dx,dz),a.yaw))>1.05){
        a.st.gripAt=time+9;a.slipUntil=time+1.25;
        emit('npc:slip',{id:a.id,x:a.x,z:a.z});
        return 'moving';
      }
      var st = Math.min(d, speed * dt), nx = a.x + dx / d * st, nz = a.z + dz / d * st;
      if (!walk(a.x, a.z, nx, nz, Math.min(0.28, a.radius * 0.85))) {
        a.stuck += dt;
        if (a.stuck > 0.7 && a.goal) {
          a.stuck = 0;
          if ((a.replans = (a.replans || 0) + 1) > 4) { a.replans = 0; return 'blocked'; }   // 连续 5 次重规划还是走不动：真的被挡住了
          plan(a, a.goal.x, a.goal.z);
        }
        return 'moving';
      }
      a.stuck = 0; a.replans = 0;
      a.x = nx; a.z = nz; a.speed = speed;
      a.yaw += angDiff(Math.atan2(dx, dz), a.yaw) * Math.min(1, dt * 8);
      return 'moving';
    }
    return 'arrived';
  }
  function face(a, x, z, k) { a.yaw += angDiff(Math.atan2(x - a.x, z - a.z), a.yaw) * Math.min(1, k === undefined ? 1 : k); }

  /* ================= 说话 ================= */
  function say(a, id, o) {
    o = o || {};
    if (!NS.voice || !V || !V.lines[id]) return null;
    var r = NS.voice.say(id, {
      x: a.x, z: a.z, prio: o.prio === undefined ? 1 : o.prio, force: o.force, queue: o.queue !== false, gain: o.gain, maxD: o.maxD,
      filter: o.filter, creep: o.creep, variant: o.variant, noCooldown: o.noCooldown,
      onStart: function (dur) { a.talkUntil = time + dur; }
    });
    if (r && !r.queued) a.talkUntil = Math.max(a.talkUntil, time + r.dur);
    return r;
  }
  function sayAt(id, x, z, o) {
    o = o || {};
    if (!NS.voice) return null;
    return NS.voice.say(id, { x: x, z: z, prio: o.prio, force: o.force, queue: o.queue, gain: o.gain, maxD: o.maxD, filter: o.filter, creep: o.creep, noCooldown: o.noCooldown });
  }
  function idleChatter(a, w) {
    if (!V || !V.idle || time < a.idleAt) return;
    var cfg = V.idle[a.id]; if (!cfg) return;
    a.idleAt = time + rr(cfg.gap[0], cfg.gap[1]);
    if ((a.act && a.act.quiet) || a.conv || a.talkUntil > time) return;
    var pool = cfg.ids.slice();
    if (cfg.rare && rnd() < 0.04) pool = cfg.rare.slice();
    if (!pool.length) return;
    say(a, pick(pool), { prio: 0 });
  }

  /* ================= 关系 / 情绪 ================= */
  function relAdd(a, id, d) { a.rel[id] = clamp((a.rel[id] || 0) + d, -100, 100); }
  function moodOf(a) { return a.anger >= 70 ? 'angry' : (a.fear >= 60 ? 'panicked' : (a.anger >= 35 ? 'annoyed' : 'calm')); }
  function angerAdd(a, d) { a.anger = clamp(a.anger + d, 0, 100); a.mood = moodOf(a); }
  function fearAdd(a, d) { a.fear = clamp(a.fear + d, 0, 100); a.mood = moodOf(a); }
  function decay(a, dt) {
    var k = a.def.calm === undefined ? 1.5 : a.def.calm;
    if (a.anger > 0) a.anger = Math.max(0, a.anger - dt * k);
    if (a.fear > 0) a.fear = Math.max(0, a.fear - dt * k * 2);
    a.mood = moodOf(a);
  }

  /* ================= 效用 AI ================= */
  function think(a, w) {
    var acts = a.def.actions || [], best = null, bs = 0, i, A, s;
    for (i = 0; i < acts.length; i++) {
      A = acts[i];
      if ((a.cd[A.id] || 0) > time) continue;
      if (A.when && !A.when(a, w)) continue;
      s = A.score(a, w);
      if (!s || s <= 0) continue;
      if (A === a.act) s += (A.stick === undefined ? 0.12 : A.stick);
      if (s > bs) { bs = s; best = A; }
    }
    if (best && best !== a.act) setAct(a, best, w);
  }
  function setAct(a, A, w) {
    if (a.act && a.act.stop) a.act.stop(a, w);
    a.act = A; a.actId = A.id; a.actT = 0; a.d = {}; a.path = null; a.goal = null; a.stuck = 0; a.replans = 0;
    a.pose = 'idle'; a.alert = false;
    if (A.commit) a.lockUntil = time + A.commit;
    log.push({ t: Math.round(time * 10) / 10, id: a.id, act: A.id });
    if (log.length > 400) log.shift();
    if (A.start) A.start(a, w);
  }
  function endAct(a, w) {
    var A = a.act; if (!A) return;
    if (A.cd) a.cd[A.id] = time + A.cd;
    a.act = null; a.actId = ''; a.d = {}; a.path = null; a.goal = null; a.pose = 'idle'; a.alert = false;
    a.thinkAt = 0; a.lockUntil = 0;      // 动作已经收尾：commit 锁必须跟着解除，否则角色会原地发呆到 commit 到期
  }
  function force(a, id, w) {
    var acts = a.def.actions || [];
    for (var i = 0; i < acts.length; i++) if (acts[i].id === id) { setAct(a, acts[i], w || world()); return true; }
    return false;
  }

  /* ================= 自主对话 ================= */
  function buildConvIndex() {
    convIndex = {};
    if (!V || !V.conversations) return;
    Object.keys(V.conversations).forEach(function (cid) {
      var c = V.conversations[cid], chars = [];
      c.steps.forEach(function (s) { if (chars.indexOf(s.char) < 0) chars.push(s.char); });
      var key = chars.slice().sort().join('|');
      (convIndex[key] = convIndex[key] || []).push({ id: cid, chars: chars, cd: c.cooldown || 60, last: -1e9, script: c });
    });
  }
  /* 对话对象统一成 { id, x, z, agent }：NPC 框架里的角色是 Agent，猎杀实体 / 浣熊是只有位置的「在场者」 */
  function actorOf(o) { return o && o.agent ? o : { id: o.id, x: o.x, z: o.z, agent: o }; }
  function tryConverse(a, o, w) {
    if (!convIndex) buildConvIndex();
    o = actorOf(o);
    if (a.conv || o.busy || a.talkUntil > time || (o.agent && o.agent.conv)) return false;
    var list = convIndex[[a.id, o.id].sort().join('|')];
    if (!list) return false;
    if (dist(a, o.x, o.z) > 4.2 || !los(a.x, a.z, o.x, o.z)) return false;
    var opts = list.filter(function (c) { return time - c.last >= c.cd; });
    if (!opts.length) return false;
    var c = pick(opts); c.last = time;
    startConvo(c, a, o, w);
    return true;
  }
  function startConvo(c, a, o, w) {
    var pos = {}; pos[a.id] = { x: a.x, z: a.z }; pos[o.id] = { x: o.x, z: o.z };
    a.conv = c.id; a.convAt = time; a.convWith = o.agent || null;
    if (o.agent) { o.agent.conv = c.id; o.agent.convAt = time; o.agent.convWith = a; }
    face(a, o.x, o.z, 1); if (o.agent) face(o.agent, a.x, a.z, 1);
    var h = NS.voice.converse(c.script, { id: c.id + ':' + (++convSeq), pos: pos, onDone: function () { if (a.convH === h) endConvo(a); } });
    a.convH = h; if (o.agent) o.agent.convH = h;
    log.push({ t: Math.round(time * 10) / 10, id: a.id, conv: c.id, with: o.id });
  }
  /* 结束一段对话：清掉双方的「正在说话」标记，发事件，跑对话后果 */
  function endConvo(a) {
    if (!a.conv) return;
    var o = a.convWith, cid = a.conv, h = a.convH, w = world(), actor = o ? { id: o.id, x: o.x, z: o.z, agent: o } : { id: a.id, x: a.x, z: a.z };
    if (h && h.cancel) h.cancel();
    a.conv = null; a.convH = null; a.convWith = null;
    if (o) { o.conv = null; o.convH = null; o.convWith = null; }
    emit('npc:talk', { a: a.id, b: o ? o.id : '', conv: cid, x: a.x, z: a.z });
    var fx = data().convEffects && data().convEffects[cid];
    if (fx) fx(a, actor, w);
  }
  /* 强制发起一段对话（行为里主动找某个人说话） */
  function converseWith(a, other, w, cid) {
    if (!convIndex) buildConvIndex();
    other = actorOf(other);
    if (a.conv || (other.agent && other.agent.conv)) return false;
    var key = [a.id, other.id].sort().join('|'), list = convIndex[key] || [], c = null;
    if (cid) { for (var i = 0; i < list.length; i++) if (list[i].id === cid) c = list[i]; }
    if (!c) { var opts = list.filter(function (x) { return time - x.last >= x.cd; }); c = pick(opts); }
    if (!c) return false;
    c.last = time; startConvo(c, a, other, w);
    return true;
  }
  function huntActor(w) {
    var H = w.hunt; if (!H || H.exec || H.tattle) return null;
    var p = H.h.group.position;
    return { id: H.who === 'guard' ? 'guard' : 'monster', x: p.x, z: p.z, busy: H.state === 'chase' };
  }
  function rocketActor() {
    var S = NS.Rocket && NS.Rocket.state(); if (!S || S.mode === 'shout' || NS.Rocket.available && !NS.Rocket.available()) return null;
    return { id: 'rocket', x: S.x, z: S.z };
  }
  function meet(a, w) {
    if (a.st.pursuing || a.st.warning || a.conv || time < (a.meetAt || 0)) return;
    a.meetAt = time + 0.5;
    var j, b;
    for (j = 0; j < agents.length; j++) {
      b = agents[j];
      if (b === a || b.conv || !b.active || b.st.pursuing || b.st.warning) continue;
      if (Math.hypot(a.x - b.x, a.z - b.z) < 4.2 && tryConverse(a, b, w)) return;
    }
    var others = [huntActor(w), rocketActor()];
    for (j = 0; j < others.length; j++) { if (others[j] && tryConverse(a, others[j], w)) return; }
  }

  /* ================= 角色 ================= */
  function Agent(id, def, o) {
    this.id = id; this.def = def; this.name = def.name;
    this.x = o.x; this.z = o.z; this.yaw = o.yaw || 0; this.speed = 0;
    this.model = NS.npcModels && NS.npcModels[def.model] ? NS.npcModels[def.model]() : null;
    this.radius = this.model ? this.model.radius : 0.34;
    this.act = null; this.actId = ''; this.actT = 0; this.d = {};
    this.thinkAt = 0; this.lockUntil = 0; this.path = null; this.pathI = 0; this.goal = null; this.stuck = 0;
    this.pose = 'idle'; this.alert = false; this.look = 0; this.talkUntil = 0; this.animDt = 0; this.frame = 0;
    this.mood = 'calm'; this.anger = 0; this.fear = 0; this.rel = {}; this.wallet = def.wallet || 0;
    this.cd = {}; this.mem = { seen: {}, heard: [] };
    this.visible = def.hiddenByDefault ? false : true; this.active = true; this.far = false;
    this.idleAt = time + rr(8, 25); this.conv = null; this.convH = null; this.ints = []; this.cart = [];
    this.caught = false;
    this.slime = 0; this.slipUntil = 0; this.stunUntil = 0; this.slipCd = 0;
    this.knockVx = 0; this.knockVz = 0; this.driftTilt = 0; this.portalCd = 0;
    this.targetId = 'mj'; this.targetPos = null;
    this.st = {}; this.keep = false;          // st：跨动作保留的角色状态（阶段、埋伏点……）；keep：离场后不被时间表清掉
  }
  function world() {
    return {
      P: host.P, G: host.G, time: time, hunt: host.hunt(), hidden: host.playerHidden(),
      agents: agents, byId: byId, market: NS.market || null, trail: trail,
      rnd: rnd, rr: rr, pick: pick, clamp: clamp, emit: emit, dist: dist, los: los, walk: walk,
      seesPlayer: seesPlayer, seesPoint: seesPoint, hears: hears, node: nodePos, trailAged: trailAged,
      wallet: wallet, pay: pay, earn: earn, catchPlayer: catchPlayer, soldiers: summonSoldiers, portal: openPortal,
      converseWith: converseWith, spawn: spawn, despawn: despawn
    };
  }
  function spawn(id, o) {
    o = o || {};
    var def = data().chars[id];
    if (!def || byId[id]) return byId[id] || null;
    var a = new Agent(id, def, o);
    if (a.model) { host.scene.add(a.model.group); a.model.group.position.set(a.x, 0, a.z); a.model.group.rotation.y = a.yaw; }
    agents.push(a); byId[id] = a;
    log.push({ t: Math.round(time * 10) / 10, id: id, ev: 'spawn' });
    if (def.onSpawn) def.onSpawn(a, world());
    return a;
  }
  function despawn(id) {
    var a = byId[id]; if (!a) return;
    if (a.convH) a.convH.cancel();
    if (a.convWith) { a.convWith.conv = null; a.convWith.convH = null; a.convWith.convWith = null; }
    if (a.act && a.act.stop) a.act.stop(a, world());
    a.ints.forEach(function (it) { host.delInt(it); });
    if (a.model) NS.disposeModel(a.model.group);
    agents.splice(agents.indexOf(a), 1); delete byId[id];
    log.push({ t: Math.round(time * 10) / 10, id: id, ev: 'despawn' });
  }
  /* near 型交互也带一个跟着角色走的位置：这样它参与「看向谁就选谁」的评分，
     不会被旁边的货架 / 收银机一直抢走（纯 near 型只在没有任何位置交互时才轮得到） */
  function addInt(a, o) {
    if (o.near && !o.pos && host.THREE) {
      o.pos = new host.THREE.Vector3(a.x, o.posY || 1.15, a.z);
      o.dyn = true;
      if (o.prio === undefined) o.prio = 2;
    }
    if(!o.shared)o.shared='npc-'+a.id+'-'+a.ints.length;
    if(!o.range){o.range=2.4;o.rangeMul=1;}
    var it = host.addInt(o); a.ints.push(it); return it;
  }

  /* 出场时间表：按游戏内分钟数决定谁在场。
     开场窗口内由 js/director.js 按现实对局时间接管（它负责把人带进场），这里只保留每秒一次的全局逻辑。 */
  function runSchedule() {
    var D = data(), G = host.G; if (!D.schedule) return;
    if (!NS.modes.state().night && !(NS.director && NS.director.active())) {
      for (var i = 0; i < D.schedule.length; i++) {
        var s = D.schedule[i], has = !!byId[s.id];
        if (!has && G.min >= s.from && G.min < s.to) {
          var a = spawn(s.id, { x: s.at[0], z: s.at[1], yaw: s.yaw || 0 });
          if (a && s.init) s.init(a, world());
        } else if (has && (G.min >= s.to || G.min < s.from - 0.01) && !byId[s.id].keep && !byId[s.id].modeOwned && !byId[s.id].directorOwned) despawn(s.id);
      }
    }
    if (D.onTick && !NS.modes.state().night) D.onTick(world());          // 角色数据每秒一次的全局逻辑（离场者返场、特殊事件）
  }

  /* ================= 事件（来自游戏其它部分） ================= */
  function onEvent(ev, d) {
    d = d || {};
    for (var i = 0; i < agents.length; i++) {
      var a = agents[i]; if (!a.active) continue;
      var w = world();
      if (ev === 'noise') {
        if (d.x === undefined || !hears(a, d.x, d.z, d.radius || 6)) continue;
        a.mem.heard.push({ x: d.x, z: d.z, t: time, by: d.by, kind: d.kind });
        if (a.mem.heard.length > 12) a.mem.heard.shift();
      } else if ((ev === 'item:broken' || ev === 'item:vanish') && d.x !== undefined && dist(a, d.x, d.z) > 14) continue;
      if (a.def.onEvent) a.def.onEvent(a, ev, d, w);
    }
    if (ev === 'shift:start') { started = true; }
  }

  /* ================= 讲解师的「兵」：短暂堵路的橄榄绿人影 ================= */
  function soldierMesh() {
    var THREE = host.THREE, g = new THREE.Group(), m = NS.lam({ color: 0x3f4a2c, flatShading: true }), d = NS.lam({ color: 0x1c1f16, flatShading: true }), s = NS.lam({ color: 0xb99a7c, flatShading: true });
    function bx(w, h, dd, mat, x, y, z) { var o = new THREE.Mesh(new THREE.BoxGeometry(w, h, dd), mat); o.position.set(x, y, z); g.add(o); return o; }
    bx(0.16, 0.82, 0.18, m, -0.1, 0.41, 0); bx(0.16, 0.82, 0.18, m, 0.1, 0.41, 0);
    bx(0.44, 0.62, 0.24, m, 0, 1.13, 0); bx(0.12, 0.6, 0.12, m, -0.3, 1.1, 0); bx(0.12, 0.6, 0.12, m, 0.3, 1.1, 0);
    bx(0.2, 0.22, 0.2, s, 0, 1.56, 0); bx(0.3, 0.12, 0.32, d, 0, 1.7, 0);
    bx(0.05, 0.05, 0.9, d, 0.12, 1.12, 0.22);
    g.traverse(function (o) { if (o.isMesh) { o.castShadow = true; } });
    return g;
  }
  function summonSoldiers(w, a, P) {
    var WN = host.WN, WP = host.WP, cands = [], i;
    for (i = 0; i < WN.length; i++) {
      var p = WP[WN[i]], dp = Math.hypot(p[0] - P.x, p[1] - P.z), da = Math.hypot(p[0] - a.x, p[1] - a.z);
      if (dp < 2.8 || dp > 6.5 || da < 1.5 || !los(p[0], p[1], P.x, P.z)) continue;
      cands.push({ x: p[0], z: p[1], s: dp + rnd() * 2 });
    }
    cands.sort(function (x, y) { return x.s - y.s; });
    for (i = 0; i < Math.min(2, cands.length); i++) {
      var c = cands[i], g = soldierMesh(), col = [c.x - 0.32, c.z - 0.32, c.x + 0.32, c.z + 0.32];
      g.position.set(c.x, 0, c.z); g.rotation.y = Math.atan2(P.x - c.x, P.z - c.z);
      host.scene.add(g); NS.nav.addCollider(col);
      soldiers.push({ g: g, col: col, until: time + rr(8, 11) });
    }
    if (cands.length) emit('npc:soldiers', { by: a.id, x: P.x, z: P.z });
    return cands.length;
  }
  function updateSoldiers() {
    for (var i = soldiers.length - 1; i >= 0; i--) {
      var s = soldiers[i];
      var left = s.until - time;
      if (left < 0.5) s.g.visible = Math.floor(left * 12) % 2 === 0;          // 消失前闪两下
      if (left <= 0) {
        host.scene.remove(s.g);
        NS.nav.removeCollider(s.col);
        soldiers.splice(i, 1);
      }
    }
  }

  /* ================= 奇异博士的传送门 ================= */
  function openPortal(a, tx, tz, o) {
    o = o || {};
    var THREE = host.THREE, g = new THREE.Group();
    var ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.04, 8, 28), new THREE.MeshBasicMaterial({ color: 0xffa040 }));
    var disc = new THREE.Mesh(new THREE.CircleGeometry(0.6, 28), new THREE.MeshBasicMaterial({ color: 0xff8a1f, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }));
    g.add(ring); g.add(disc); g.position.set(a.x, 1.05, a.z); g.rotation.y = a.yaw;
    host.scene.add(g);
    var p = { g: g, x: a.x, z: a.z, tx: tx, tz: tz, until: time + (o.dur || 20), by: a.id, used: false };
    p.uid=o.uid||'portal-'+(++portalSeq);
    p.int = host.addInt({shared:p.uid,range:1.5,rangeMul:1,remote:function(actor){
      if(p.used)return;
      p.used=true;
      NS.net.nightReply(actor.id,'换了一条走道','jump',[p.tx,p.tz]);
      if(o.onUse)o.onUse();
      emit('portal:use',{by:p.by,x:p.tx,z:p.tz});closePortal(p);
    },
      key: 'E', pos: new THREE.Vector3(p.x, 1.05, p.z), prio: 3,
      near: function () { return !p.used && Math.hypot(host.P.x - p.x, host.P.z - p.z) < 1.5; },
      enabled: function () { return !p.used; },
      label: function () { return '<b>E</b> 走进传送门'; },
      act: function () { usePortal(p, o); }
    });
    portals.push(p);
    if(!o.uid)emit('portal:open', { by: a.id, x: a.x, z: a.z });
    return p;
  }
  function usePortal(p, o) {
    if (p.used) return;
    p.used = true;
    var P = host.P, f = document.createElement('div');
    f.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;transition:opacity .22s;z-index:9000;pointer-events:none';
    document.body.appendChild(f);
    requestAnimationFrame(function () { f.style.opacity = 1; });
    setTimeout(function () {
      f.style.opacity = 0;
      setTimeout(function () { if (f.parentNode) f.parentNode.removeChild(f); }, 300);
      if (!host || host.G.over || (host.G.hunt && host.G.hunt.exec) || host.G.caughtBy) return;
      P.x = p.tx; P.z = p.tz;
      if (o.onUse) o.onUse();
      emit('portal:use', { by: p.by, x: p.tx, z: p.tz });
    }, 240);
    closePortal(p);
  }
  function closePortal(p) {
    host.delInt(p.int);
    NS.disposeModel(p.g);
    var i = portals.indexOf(p); if (i >= 0) portals.splice(i, 1);
  }
  function netFixtures() {
    return {
      portals:portals.map(function(p){return {id:p.uid,x:p.x,z:p.z,tx:p.tx,tz:p.tz,yaw:p.g.rotation.y,by:p.by,until:p.until};}),
      soldiers:soldiers.map(function(s){return [s.g.position.x,s.g.position.z,s.g.rotation.y,s.until];})
    };
  }
  function applyFixtures(data) {
    if(!data||!NS.net.isGuestMatch())return;
    portals.slice().forEach(function(p){if(!data.portals.some(function(v){return v.id===p.uid;}))closePortal(p);});
    data.portals.forEach(function(v){
      if(!portals.some(function(p){return p.uid===v.id;})){
        openPortal({x:v.x,z:v.z,id:v.by,yaw:v.yaw},v.tx,v.tz,{uid:v.id,dur:v.until-time});
      }
    });
    for(var j=soldiers.length-1;j>=0;j--){
      var s=soldiers[j];
      if(data.soldiers.some(function(v){return v[0]===s.g.position.x&&v[1]===s.g.position.z;}))continue;
      NS.disposeModel(s.g);NS.nav.removeCollider(s.col);soldiers.splice(j,1);
    }
    data.soldiers.forEach(function(v){
      var x=v[0],z=v[1];
      if(soldiers.some(function(s){return s.g.position.x===x&&s.g.position.z===z;}))return;
      var g=soldierMesh(),col=[x-0.32,z-0.32,x+0.32,z+0.32];
      g.position.set(x,0,z);g.rotation.y=v[2];host.scene.add(g);NS.nav.addCollider(col);
      soldiers.push({g:g,col:col,until:v[3]});
    });
  }
  function syncActor(a,d) {
    a.netStatus=d.status;a.alert=d.alert;a.actId=d.act||'';
    a.st.stage=d.stage;a.st.found=!!d.found;a.anger=d.anger||0;a.cd=d.cd||{};
    a.conv=d.talking?'remote':null;a.speed=d.speed||0;
    if(d.payment&&!a.netOffer) {
      a.netOffer=addInt(a,{key:'E',shared:'pay-'+a.id,range:2.1,rangeMul:1,
        enabled:function(){return a.active&&!a.conv;},
        near:function(){return dist(a,host.P.x,host.P.z)<2.1;},
        label:function(){return '<b>E</b> 给卸货工 2 包棍母辣条';},act:function(){}});
    }
    if(!d.payment&&a.netOffer){
      host.delInt(a.netOffer);
      a.ints=a.ints.filter(function(o){return o!==a.netOffer;});
      a.netOffer=null;
    }
    a.ints.forEach(function(o){if(o.dyn)o.pos.set(a.x,o.posY||1.15,a.z);});
  }


  function updatePortals() {
    for (var i = portals.length - 1; i >= 0; i--) {
      var p = portals[i];
      p.g.rotation.z += 0.04;
      // 追击中的敌人 / NPC 撞进传送门也会被直接传送走（喜剧反杀）
      for (var j = 0; j < agents.length; j++) {
        var a = agents[j];
        if (!a.active || !a.visible || a.id === 'strange' || time < (a.portalCd || 0)) continue;
        if (Math.hypot(a.x - p.x, a.z - p.z) < 0.92) {
          a.x = p.tx; a.z = p.tz; a.path = null; a.portalCd = time + 6;
          emit('portal:npc', { id: a.id, x: p.tx, z: p.tz });
        }
      }
      var H = host && host.hunt ? host.hunt() : null;
      if (H && H.h && H.h.group && time > (H.portalCd || 0)) {
        var hp = H.h.group.position;
        if (Math.hypot(hp.x - p.x, hp.z - p.z) < 0.95) {
          hp.x = p.tx; hp.z = p.tz; H.portalCd = time + 6;
          if (H.h.setPath) H.h.setPath([]);
          emit('portal:npc', { id: H.who || 'hunt', x: p.tx, z: p.tz });
        }
      }
      if (time > p.until) closePortal(p);
    }
  }

  /* ================= 武器命中、粘液、击退与闪光弹晕眩 ================= */
  function hitAgent(a, hit) {
    if (typeof a === 'string') a = byId[a];
    if (!a || !a.active) return false;
    hit = hit || {};
    var dmg = hit.damage || 0;
    var slm = hit.slime || 0;
    a.hitAt = time; a.hitSide = (a.hitN = (a.hitN || 0) + 1) % 2 ? 1 : -1;
    if (slm > 0) a.slime = clamp((a.slime || 0) + slm, 0, 1.25);
    if (hit.vx || hit.vz) {
      var scale = a.id === 'clown' ? 0.55 : (a.id === 'thanos' ? 0.3 : 1.0);
      a.knockVx = clamp((a.knockVx || 0) + (hit.vx || 0) * scale, -12, 12);
      a.knockVz = clamp((a.knockVz || 0) + (hit.vz || 0) * scale, -12, 12);
    }
    if (a.id === 'lecturer') {
      if (a.slime >= 0.72 && time > (a.slipCd || 0)) {
        a.slipUntil = time + 3.0; a.slipCd = time + 6.5; a.slime = 0.3;
        if (NS.audio && NS.audio.slipFall) NS.audio.slipFall(0);
        say(a, 'lecturer_spin', { prio: 2, force: true });
        emit('lecturer:spin', { x: a.x, z: a.z });
      }
    } else if (a.id === 'clown') {
      if (a.slime >= 1.0 && time > (a.slipCd || 0)) {
        a.stunUntil = time + 2.4; a.slipCd = time + 5.2; a.slime = 0.0;
        if (NS.audio && NS.audio.slipFall) NS.audio.slipFall(0);
        say(a, 'clown_slime', { prio: 3, force: true });
        emit('clown:slip', { x: a.x, z: a.z });
      }
    } else if (a.id === 'duck') {
      angerAdd(a, 16);
      if (time > (a.dropCd || 0)) {
        a.dropCd = time + 8;
        emit('npc:drop_snack', { id: 'duck', x: a.x, z: a.z });
      }
    } else if (a.id === 'poodle') {
      if (slm > 0.2) a.stunUntil = Math.max(a.stunUntil || 0, time + 1.8);
      angerAdd(a, 18);
    } else {
      angerAdd(a, 12);
    }
    emit('npc:hit', { id: a.id, damage: dmg, slime: a.slime, x: a.x, z: a.z });
    return true;
  }
  function stunNearby(x, z, radius, dur) {
    var n = 0;
    for (var i = 0; i < agents.length; i++) {
      var a = agents[i];
      if (!a.active || !a.visible) continue;
      if (dist(a, x, z) <= radius && (a.id === 'clown' || a.id === 'lecturer' || a.id === 'poodle')) {
        a.stunUntil = Math.max(a.stunUntil || 0, time + (dur || 4));
        n++;
      }
    }
    return n;
  }

  /* ================= 经济 ================= */
  function wallet() { return NS.market ? NS.market.wallet() : 0; }
  function pay(n, why) { return NS.market ? NS.market.spend(n, why) : false; }
  function earn(n, why) { return NS.market ? NS.market.earn(n, why) : 0; }
  function catchPlayer(a) {
    var t = a.targetId && a.targetId !== 'mj' ? a.targetId : 'mj';
    if (host.damageTarget) {
      var tp = t === 'mj' ? host.P : a.targetPos;
      var dx = tp ? (tp.x - a.x) : 0, dz = tp ? (tp.z - a.z) : 0;
      var dist = Math.max(0.3, Math.hypot(dx, dz));
      return host.damageTarget(t, a.id, 25, (dx / dist) * 4.5, (dz / dist) * 4.5, false);
    }
    if (a.caught) return false;
    a.caught = true;
    return host.caught(a.id);
  }

  /* ================= 每帧 ================= */
  function animate(a, dt) {
    if (!a.model) return;
    var g = a.model.group;
    g.visible = a.visible;
    if (!a.visible) return;
    g.position.set(a.x, 0, a.z); g.rotation.y = a.yaw;
    var pose = a.pose;
    if (a.speed > 0.05 && (pose === 'idle' || pose === 'talk')) pose = a.def.loco || (a.speed > 2.4 ? 'run' : 'walk');
    a.model.animate(dt, {
      pose: pose, speed: a.speed,
      talk: NS.voice && a.def.voice !== false ? NS.voice.mouth(a.id) : 0,
      alert: a.alert, look: a.look, slime: a.slime || 0, driftTilt: a.driftTilt || 0,
      hit: a.hitAt !== undefined ? clamp(1 - (time - a.hitAt) / 0.34, 0, 1) : 0,
      hitSide: a.hitSide || 1
    });
  }
  function update(dt) {
    if (!host) return;
    time = host.now();
    if (!started) { if (!host.G.started || host.G.over) return; started = true; }
    var w = world(), i, j, a;
    if (NS.net && NS.net.isGuestMatch()) {
      agents.forEach(function (npc) { animate(npc, dt); });
      portals.forEach(function(p){p.g.rotation.z+=dt*2;});
      return;
    }
    sampleTrail(dt);
    schedT -= dt; if (schedT <= 0) { schedT = 1; runSchedule(); }
    if (slowUntil && time > slowUntil) { playerSlow = 1; slowUntil = 0; }
    for (i = 0; i < agents.length; i++) {
      a = agents[i];
      if (!a.active) continue;
      a.far = dist(a, w.P.x, w.P.z) > 22;
      a.speed = 0;
      a.slime = Math.max(0, (a.slime || 0) - dt * 0.045);
      // 击退物理滑行
      if (Math.abs(a.knockVx) > 0.05 || Math.abs(a.knockVz) > 0.05) {
        var kx = a.x + a.knockVx * dt, kz = a.z + a.knockVz * dt;
        if (walk(a.x, a.z, kx, kz, Math.min(0.28, a.radius * 0.85))) { a.x = kx; a.z = kz; }
        var damp = Math.exp(-dt * 9);
        a.knockVx *= damp; a.knockVz *= damp;
      }
      for (j = 0; j < a.ints.length; j++) if (a.ints[j].dyn) a.ints[j].pos.set(a.x, a.ints[j].posY || 1.15, a.z);
      host.openDoors(a.x, a.z);
      decay(a, dt);
      if (NS.modes.state().night && NS.market.slippery && NS.market.slippery(a.x,a.z) && a.path && !a.st.spillCd) {
        a.slipUntil=time+1.7;a.st.spillCd=time+8;emit('npc:slip',{id:a.id,x:a.x,z:a.z});
      }
      if(a.st.spillCd && time>a.st.spillCd)delete a.st.spillCd;
      // 踩到白色粘液陷阱 / 拖把湿滑区：讲师原地狂转、小丑与贵宾犬打滑硬直！
      if ((a.id === 'lecturer' || a.id === 'clown' || a.id === 'poodle') && NS.weapons && NS.weapons.checkTraps && NS.weapons.checkTraps(a.x, a.z)) {
        if (NS.audio && NS.audio.slipFall) NS.audio.slipFall(0);
        if (a.id === 'lecturer') {
          a.slipUntil = Math.max(a.slipUntil || 0, time + 3.0);
          say(a, 'lecturer_spin', { prio: 2, force: true });
        } else {
          a.stunUntil = Math.max(a.stunUntil || 0, time + 2.6);
          if (a.id === 'clown') say(a, 'clown_slime', { prio: 3, force: true });
        }
      }
      if (time < (a.slipUntil || 0)) {
        a.yaw += dt * 11; a.pose = 'drift'; a.driftTilt = 0.25;
      } else if (time < (a.stunUntil || 0)) {
        a.pose = 'slip'; a.driftTilt = 0;
      } else {
        if (time >= a.thinkAt && time >= a.lockUntil) { think(a, w); a.thinkAt = time + (a.def.think || 0.45) * (a.far ? 2 : 1); }
        if (a.act && a.act.tick) { a.actT += dt; if (a.act.tick(a, w, dt) === true) endAct(a, w); }
      }
      if (a.conv) { a.speed = 0; a.pose = 'talk'; if (time - (a.convAt || 0) > 45) endConvo(a); }   // 兜底：对话句被顶掉也不会让角色一直「说」下去
      idleChatter(a, w);
      a.animDt += dt;
      if (!a.far || (a.frame++ % 3) === 0) { animate(a, a.animDt); a.animDt = 0; }
      if (!a.far) meet(a, w);
    }
    updateSoldiers();
    updatePortals();
  }

  /* ================= 存档 ================= */
  function snapshot() {
    return {
      v: 1,
      agents: agents.map(function (a) {
        var d = {};
        Object.keys(a.d).forEach(function (k) { var v = a.d[k]; if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') d[k] = v; });
        return { id: a.id, x: a.x, z: a.z, yaw: a.yaw, wallet: a.wallet, anger: a.anger, fear: a.fear, rel: a.rel, cd: a.cd, d: d, cart: a.cart, visible: a.visible, st: a.st, active: a.active, keep: !!a.keep,
          mem:a.mem, targetId:a.targetId, modeOwned: !!a.modeOwned, directorOwned: !!a.directorOwned, hp: a.hp, slime: a.slime, stunUntil: a.stunUntil, slipUntil: a.slipUntil };
      })
    };
  }
  function restore(s) {
    agents.slice().forEach(function (a) { despawn(a.id); });
    soldiers.forEach(function (x) { host.scene.remove(x.g); NS.nav.removeCollider(x.col); });
    soldiers = [];
    portals.slice().forEach(closePortal);
    playerSlow = 1; slowUntil = 0; trail = [];
    time = host.now(); schedT = 0; started = false;
    data().rumor=0;data().antDone=false;
    if (!s || !s.agents) return;
    s.agents.forEach(function (r) {
      var a = spawn(r.id, { x: r.x, z: r.z, yaw: r.yaw }); if (!a) return;
      a.wallet = r.wallet || 0; a.anger = r.anger || 0; a.fear = r.fear || 0; a.rel = r.rel || {}; a.cd = r.cd || {}; a.cart = r.cart || [];
      a.visible = r.visible !== false; a.mood = moodOf(a);
      a.st = r.st || {}; a.active = r.active !== false; a.keep = !!r.keep;
      a.mem=r.mem||a.mem; a.targetId=r.targetId||'mj'; a.modeOwned = !!r.modeOwned; a.directorOwned = !!r.directorOwned; a.hp = r.hp; a.slime = r.slime || 0;
      a.stunUntil = r.stunUntil || 0; a.slipUntil = r.slipUntil || 0;
      if (a.model) a.model.group.visible = a.visible;
      if (a.def.onRestore) a.def.onRestore(a, r.d || {}, world());
    });
  }

  /* ================= 对外 ================= */
  function posOf(id) {
    if (!host) return null;
    if (id === 'mj') return { x: host.P.x, z: host.P.z };
    var a = byId[id]; if (a) return { x: a.x, z: a.z };
    var H = host.hunt();
    if ((id === 'guard' || id === 'monster') && H) { var p = H.h.group.position; return { x: p.x, z: p.z }; }
    if (id === 'rocket' && NS.Rocket) { var S = NS.Rocket.state(); return { x: S.x, z: S.z }; }
    if (id === 'clown') { var bd = NS.marketData && NS.marketData.spots.bossDesk; return { x: bd[0], z: bd[1] }; }   // 不在场时：老板办公室
    return null;
  }
  function anyNear(x, z, r) { for (var i = 0; i < agents.length; i++) if (agents[i].active && Math.hypot(agents[i].x - x, agents[i].z - z) < r) return true; return false; }
  function atFrontDoor() {
    var S = NS.marketData && NS.marketData.spots, cx = S.doorIn[0], z0 = S.doorIn[1] - 0.7, z1 = S.doorOut[1] + 0.1;
    for (var i = 0; i < agents.length; i++) { var a = agents[i]; if (Math.abs(a.x - cx) < 1.4 && a.z > z0 && a.z < z1) return true; }
    return false;
  }
  function debug() {
    return agents.map(function (a) {
      return { id: a.id, x: Math.round(a.x * 100) / 100, z: Math.round(a.z * 100) / 100, yaw: Math.round(a.yaw * 100) / 100, act: a.actId, mood: a.mood,
        anger: Math.round(a.anger), fear: Math.round(a.fear), wallet: a.wallet, visible: a.visible, far: a.far, conv: a.conv, cart: a.cart.slice(),
        stage: a.st.stage || '', caught: !!a.caught, d: a.d, st: a.st };
    });
  }

  /* 给 js/npc-data.js 的行为函数用 */
  NS.npcApi = {
    rnd: rnd, rr: rr, pick: pick, clamp: clamp, angDiff: angDiff,
    dist: dist, dist2: function (a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }, los: los, walk: walk,
    seesPoint: seesPoint, seesPlayer: seesPlayer, hears: hears, remember: remember, lastSeen: lastSeen, trailAged: trailAged,
    targets:getTargets, hurt:function(id,by,amount,kx,kz){return host.damageTarget(id,by,amount,kx,kz,false);},
    go: plan, step: step, face: face, say: say, sayAt: sayAt,
    relAdd: relAdd, angerAdd: angerAdd, fearAdd: fearAdd, moodOf: moodOf,
    onCd: function (a, k) { return (a.cd[k] || 0) > time; }, cd: function (a, k, sec) { a.cd[k] = time + sec; },
    wait: function (a, sec) { a.d.until = time + sec; }, waiting: function (a) { return time < (a.d.until || 0); },
    addInt: addInt, delInt: function (a, it) { host.delInt(it); var i = a.ints.indexOf(it); if (i >= 0) a.ints.splice(i, 1); }, force: force, endAct: endAct, converseWith: converseWith, world: world,
    catchPlayer: catchPlayer, emit: emit, wallet: wallet, pay: pay, earn: earn,
    slowPlayer: function (k, sec) { if (k < playerSlow || time > slowUntil) playerSlow = k; slowUntil = time + sec; },
    spawn: spawn, despawn: despawn, soldierMesh: soldierMesh, targetNear: targetNear, hitAgent: hitAgent
  };

  NS.npc = {
    init: function (h) { host = h; },
    update: update, onEvent: onEvent, spawn: spawn, despawn: despawn,
    get: function (id) { return byId[id] || null; }, list: function () { return agents.slice(); },
    posOf: posOf, anyNear: anyNear, atFrontDoor: atFrontDoor, world: world,
    hitAgent: hitAgent, stunNearby: stunNearby,
    /* 客机自己不做命中结算：房主把命中次数同步过来，这里补一次受击抽动 */
    flinch: function (id, n) {
      var a = byId[id]; if (!a || !n || n === a.hitN) return;
      a.hitN = n; a.hitAt = time; a.hitSide = n % 2 ? 1 : -1;
    },
    snapshot: snapshot, restore: restore, debug: debug, log: function () { return log.slice(-120); },
    force: function (id, act) { var a = byId[id]; return a ? force(a, act) : false; },
    say: function (id, line, o) { var a = byId[id]; return a ? say(a, line, o) : sayAt(line, posOf(id) ? posOf(id).x : 0, posOf(id) ? posOf(id).z : 0, o); },
    sayAt: sayAt, soldiers: summonSoldiers, portal: openPortal,
    netFixtures:netFixtures,applyFixtures:applyFixtures,syncActor:syncActor,
    portalList: function () { return portals.map(function (p) { return { x: p.x, z: p.z, tx: p.tx, tz: p.tz, by: p.by, used: p.used, left: Math.round((p.until - time) * 10) / 10 }; }); },
    slow: function () { return playerSlow; }, seed: seed,
    stats: function () { return { agents: agents.length, soldiers: soldiers.length, portals: portals.length, trail: trail.length }; }
  };
})();
