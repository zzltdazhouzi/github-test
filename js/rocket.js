/* 夜班 · 火箭浣熊（中立 NPC）
   行为、情报、关系、捣乱与"叫名字救场"的编排都在这里；坐标与参数来自 rocket-data.js，
   怪物状态机与存档接点由 game.js 通过 host 暴露。合并边界：不要在这里改世界几何。 */
(function () {
  'use strict';
  var NS = (window.NS = window.NS || {});
  var THREE = window.THREE;
  var D = NS.rocketData, CFG = D.CFG, LINES = D.LINES, MONSTER = D.MONSTER, ASSETS = D.ASSETS;
  var audio = NS.rocketAudio;

  var host = null, MAP = null, model = null, items = {}, snacks = {}, speaker = null;
  var S = null;      // 可存档状态
  var R = null;      // 运行时状态（不存档）
  var INT = {};

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function pick(a) { return a[(Math.random() * a.length) | 0]; }
  function now() { return host.now(); }
  function dist(x1, z1, x2, z2) { return Math.hypot(x1 - x2, z1 - z2); }
  function distP() { return dist(S.x, S.z, host.P.x, host.P.z); }
  function tier() {
    var t = CFG.rel.tiers, r = 0;
    for (var i = 0; i < t.length; i++) if (S.rel >= t[i].min) r = i;
    return t[r];
  }

  /* ================= 默认状态 ================= */
  function defaults() {
    var d = MAP.spots.dance;
    return {
      v: 1, rel: CFG.rel.start, snacks: 0, met: false, metT: -1, intro: false,
      x: d.x, z: d.z, yaw: d.yaw, mode: 'dance',
      taken: {}, rewarded: {},
      intel: null, lastReportT: -999, lastAskT: -999, lastHour: null,
      cdUntil: 0, quietUntil: 0, protectUntil: 0, stayUntil: 0, nextMischief: 0,
      mischief: null, rescueCount: 0
    };
  }
  function runtime() {
    return {
      path: [], pi: 0, stuckT: 0, thinkT: 0, anim: 'idle', animT: 0, speed: 0, replan: 0, stepAcc: 0,
      talkUntil: 0, holdUntil: 0, modeT: 0, look: 0, pending: null, timers: [],
      lockT: -1, autoFor: null, fleeUntil: 0, alertUntil: 0, calmT: 0, visT: 0,
      animOverride: null, lastZone: null, reportAt: 0, hudDirty: true
    };
  }

  /* ================= 道具：音箱、棍母辣条、可捣乱商品 ================= */
  function lam(p) { p.flatShading = true; return NS.lam(p); }
  function labelTex(text, bg, fg, w, h) {
    var c = document.createElement('canvas'); c.width = w || 128; c.height = h || 128;
    var g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '700 ' + Math.round(c.height * 0.34) + 'px "Microsoft YaHei","PingFang SC",sans-serif';
    g.fillText(text, c.width / 2, c.height / 2);
    var t = new THREE.CanvasTexture(c);
    t.anisotropy = 4;
    return t;
  }
  function buildSpeaker() {
    var sp = MAP.spots.dance.speaker, g = new THREE.Group();
    var body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.13), lam({ color: 0x23262b }));
    body.position.y = 0.1; g.add(body);
    [-0.09, 0.09].forEach(function (x) {
      var cone = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.05, 0.02, 14), lam({ color: 0x0d0e10 }));
      cone.rotation.x = Math.PI / 2; cone.position.set(x, 0.1, 0.066); g.add(cone);
    });
    var led = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.012, 0.006), new THREE.MeshBasicMaterial({ color: 0x39ff88 }));
    led.position.set(0, 0.17, 0.067); g.add(led);
    var handle = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.03), lam({ color: 0x3a3f46 }));
    handle.position.y = 0.215; g.add(handle);
    g.position.set(sp.x, sp.y, sp.z); g.rotation.y = sp.yaw || 0;
    g.traverse(function (m) { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    host.scene.add(g);
    return g;
  }
  function buildSnack(s) {
    var g = new THREE.Group();
    var pack = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.17, 0.028), lam({ map: labelTex('棍母辣条', '#b3261e', '#ffe9b0', 128, 160) }));
    pack.rotation.x = -Math.PI / 2; pack.position.y = 0.016; g.add(pack);
    g.traverse(function (m) { if (m.isMesh) { m.castShadow = true; } });
    g.position.set(s.x, s.y, s.z); g.rotation.y = (s.x * 7 + s.z * 3) % 3;
    host.scene.add(g);
    return g;
  }
  /* 可捣乱商品：直接复用 world.js 摆好的那件模型与 NS.market 的商品状态机，
     浣熊只负责把它从货架上扒下来；碎没碎、扣多少货损都由市场系统说了算。 */
  function buildItems() {
    MAP.spots.mischief.forEach(function (sp) {
      var w = host.W && host.W.marketItems ? host.W.marketItems[sp.id] : null;
      if (!w) return;
      items[sp.id] = { spot: sp, mesh: w.mesh, state: 'rest', t: 0, from: null };
    });
  }
  function syncSnacks() {
    MAP.snacks.forEach(function (s) {
      if (S.taken[s.id]) { if (snacks[s.id]) { host.scene.remove(snacks[s.id]); delete snacks[s.id]; } }
      else if (!snacks[s.id]) snacks[s.id] = buildSnack(s);
    });
  }
  /* 落点被货架 / 墙占住时，往旁边挪一点 */
  function freeNear(x, z) {
    if (!host.collides(x, z)) return [x, z];
    for (var r = 0.15; r <= 1.2; r += 0.15) {
      for (var a = 0; a < 6.28; a += 0.52) {
        var nx = x + Math.cos(a) * r, nz = z + Math.sin(a) * r;
        if (host.inWorld(nx, nz) && !host.collides(nx, nz)) return [nx, nz];
      }
    }
    return [x, z];
  }

  /* ================= 模型 ================= */
  function buildModel() {
    if (!NS.makeRocket) { host.err('缺少 rocket-model.js（NS.makeRocket）'); return null; }
    var m = NS.makeRocket({ scale: 1 });
    host.scene.add(m.group);
    return m;
  }

  /* ================= 台词 ================= */
  function monsterNear(d) {
    var H = host.hunt();
    if (!H) return false;
    var p = H.h.group.position;
    return dist(p.x, p.z, host.P.x, host.P.z) < d;
  }
  /* 说话渠道：近处轻声开口；玩家躲藏 / 屏息 / 贴近怪物 / 离得远时改发短信（不出声，不暴露玩家） */
  function sayLine(id, o) {
    o = o || {};
    var L = LINES[id];
    if (!L) return null;
    var text = L.text.replace('{zone}', o.zoneName || '');
    var quiet = !o.forceVoice && (host.playerHidden() || host.breathHeld() || monsterNear(9) || distP() > 8);
    if (quiet) {
      host.phone('火箭浣熊', text);
      return { via: 'sms', dur: 0 };
    }
    var r = audio.say(id, {
      x: o.x === undefined ? S.x : o.x, z: o.z === undefined ? S.z : o.z, zone: o.zone, gain: o.gain, maxD: o.maxD,
      queue: o.queue, prio: o.prio, force: o.force, subtitle: false,
      onStart: function (dur) {                                   // 字幕按实际音频时长显示，留一点尾；排队中的台词等真正开口再出字幕
        host.sub(text, false, Math.round((dur + 0.7) * 1000));
        R.talkUntil = Math.max(R.talkUntil, now() + dur);
      }
    });
    if (!r) return null;
    if (!r.queued) R.talkUntil = Math.max(R.talkUntil, now() + r.dur);
    return { via: 'voice', dur: r.dur, queued: !!r.queued };
  }
  /* 怪物的回话：和浣熊的喊话排在同一条队列里，不互相顶掉 */
  function monsterLine(id, o) {
    var H = host.hunt();
    if (!H) return null;
    o = o || {};
    var p = H.h.group.position, text = LINES[id].text;
    return audio.say(id, {
      x: p.x, z: p.z, maxD: 18, gain: 1.1, prio: LINES[id].prio, queue: o.queue, force: o.force, subtitle: false,
      onStart: function (dur) { host.sub(text, true, Math.round((dur + 0.6) * 1000)); }
    });
  }
  /* 怪物真的走远了才吐槽（脱险后的那句） */
  function afterRescue() {
    if (S.mode === 'shout') setMode('idle');
    sayLine(Math.random() < 0.5 ? 'after_rescue_1' : 'after_rescue_2', { queue: true, forceVoice: !host.playerHidden() });
  }

  /* ================= 感知与情报 ================= */
  function zoneOf(x, z) {
    var zs = MAP.zones;
    for (var i = 0; i < zs.length; i++) {
      for (var k = 0; k < zs[i].rects.length; k++) {
        var r = zs[i].rects[k];
        if (x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3]) return zs[i];
      }
    }
    return null;
  }
  function zoneName(id) {
    for (var i = 0; i < MAP.zones.length; i++) if (MAP.zones[i].id === id) return MAP.zones[i].name;
    return '那边';
  }
  function perceive() {
    var H = host.hunt();
    if (!H || H.exec) return null;
    if (H.t < H.warning) {                                   // 灯灭、电流声：只知道要出事，不知道在哪
      return host.inWarehouse(S.x, S.z) ? null : { kind: 'sign', zone: zoneOf(S.x, S.z) ? zoneOf(S.x, S.z).id : 'warehouse' };
    }
    var p = H.h.group.position, d = dist(S.x, S.z, p.x, p.z);
    var los = d < CFG.intel.sightRange && host.clearWalk(S.x, S.z, p.x, p.z, 0.05, true);
    if (los) return { kind: 'saw', zone: zoneOf(p.x, p.z) ? zoneOf(p.x, p.z).id : null, d: d, x: p.x, z: p.z };
    var hr = CFG.intel.hearRange * (host.clearWalk(S.x, S.z, p.x, p.z, 0.05, true) ? 1 : CFG.intel.wallFactor);
    if (d < hr) return { kind: 'heard', zone: zoneOf(p.x, p.z) ? zoneOf(p.x, p.z).id : null, d: d, x: p.x, z: p.z };
    return null;
  }
  function noteIntel(obs) {
    if (!obs) return;
    var t = now(), prev = S.intel;
    var changed = !prev || prev.zone !== obs.zone || prev.kind !== obs.kind;
    S.intel = { zone: obs.zone, kind: obs.kind, t: t, until: t + CFG.intel.expireAfter };
    if (changed && S.rel >= CFG.intel.wantRel && t - S.lastReportT >= CFG.intel.minGap && !R.pending) {
      var delay = CFG.intel.reportDelay[0] + Math.random() * (CFG.intel.reportDelay[1] - CFG.intel.reportDelay[0]);
      R.pending = { at: t + delay, kind: obs.kind, zone: obs.zone };
    }
  }
  /* 选一条情报：自动报告与玩家提问共用。asked=true 时可以说旧信息或"没发现" */
  function pickReport(asked) {
    var t = now(), I = S.intel, H = host.hunt();
    if (I && t > I.until) I = S.intel = null;                 // 过期撤下
    if (H && !H.exec && H.t >= H.warning) {
      var p = H.h.group.position, dp = dist(p.x, p.z, host.P.x, host.P.z);
      if (dp < 6.5 && !host.playerHidden()) return { id: 'intel_urgent', zone: I ? I.zone : null };
      if (dp < 12 && I) return { id: 'intel_approach', zone: I.zone };
    }
    if (!I) return asked ? { id: 'intel_none' } : null;
    if (I.kind === 'sign') return { id: 'intel_sign', zone: I.zone };
    if (t - I.t > CFG.intel.staleAfter) return asked ? { id: 'intel_old', zone: I.zone } : null;   // 变旧：只在被问时说明
    if (I.kind === 'heard') return { id: 'intel_heard', zone: I.zone };
    return { id: Math.random() < 0.5 ? 'intel_zone_1' : 'intel_zone_2', zone: I.zone };
  }
  function flushReport() {
    var pd = R.pending;
    if (!pd || now() < pd.at) return;
    R.pending = null;
    var rep = pickReport(false);
    if (!rep) return;
    if (S.rel < CFG.intel.wantRel) return;
    S.lastReportT = now();
    sayLine(rep.id, { zone: rep.zone, zoneName: rep.zone ? zoneName(rep.zone) : '' });
  }

  /* ================= 关系 ================= */
  function addRel(v) { S.rel = clamp(S.rel + v, 0, CFG.rel.max); R.hudDirty = true; }
  function hourly() {
    if(NS.modes&&NS.modes.state().night)return;
    var h = Math.floor(host.G.min / 60);
    if (S.lastHour === null || S.lastHour === undefined) { S.lastHour = h; return; }   // 第一次：以当前时钟为基准，不补扣（调试入口 / 旧存档都一样）
    if (h > S.lastHour) { S.lastHour = h; addRel(-CFG.rel.hourlyDecay); }
  }

  /* ================= 移动 ================= */
  function planTo(x, z) {
    var from = host.nearestNode(S.x, S.z, true), to = host.nearestNode(x, z, true);
    var pts = [];
    if (from >= 0 && to >= 0) {
      var idx = host.findPath(from, to);
      for (var i = 0; i < idx.length; i++) pts.push(host.WP[host.WN[idx[i]]]);
    }
    pts.push([x, z]);
    R.path = pts; R.pi = 0; R.stuckT = 0;
  }
  function stopMove() { R.path = []; R.pi = 0; R.speed = 0; }
  function stepMove(dt, speed) {
    if (R.pi >= R.path.length) { R.speed = 0; return true; }
    var t = R.path[R.pi], dx = t[0] - S.x, dz = t[1] - S.z, d = Math.hypot(dx, dz);
    if (d < 0.08) { R.pi++; return R.pi >= R.path.length; }
    var st = Math.min(d, speed * dt), nx = S.x + dx / d * st, nz = S.z + dz / d * st;
    if (!host.clearWalk(S.x, S.z, nx, nz, CFG.move.radius, false)) {
      host.openDoors(S.x, S.z);                               // 门关着就自己推开（和怪物一样），不穿门
      if (!host.clearWalk(S.x, S.z, nx, nz, CFG.move.radius, false)) {
      R.stuckT += dt; R.speed = 0;
      if (R.stuckT > CFG.move.stuckSec) {                      // 卡住：重规划，必要时放弃
        var goal = R.path[R.path.length - 1];
        if (R.replan++ < 2) planTo(goal[0], goal[1]); else { stopMove(); R.replan = 0; return true; }
      }
      return false;
      }
    }
    R.stuckT = 0;
    S.x = nx; S.z = nz;
    S.yaw += Math.atan2(Math.sin(Math.atan2(dx, dz) - S.yaw), Math.cos(Math.atan2(dx, dz) - S.yaw)) * Math.min(1, dt * 9);
    R.speed = speed;
    R.stepAcc = (R.stepAcc || 0) + st;
    if (R.stepAcc > 0.42) {                                    // 脚步：跑起来会带一点动静
      R.stepAcc = 0;
      var sp = spatialToPlayer(S.x, S.z, 12, 0.5);
      if (sp.gain > 0.02) audio.sfx.step(sp.pan, sp.gain * (speed > 2 ? 0.9 : 0.5));
      if (speed > 2) host.noise(S.x, S.z, 4, 3, 'step');
    }
    return false;
  }
  function spatialToPlayer(x, z, maxD, wall) {
    var P = host.P, d = dist(x, z, P.x, P.z), k = clamp(1 - d / maxD, 0, 1);
    var g = k * k * (3 - 2 * k);
    if (!host.clearWalk(P.x, P.z, x, z, 0.04, true)) g *= wall;
    return { gain: g, pan: host.panOf(x, z), d: d };
  }
  /* 与玩家的软碰撞：只推它自己，不推玩家 */
  function softPush() {
    var P = host.P, dx = S.x - P.x, dz = S.z - P.z, d = Math.hypot(dx, dz);
    if (d < CFG.move.softPush && d > 0.001 && !host.playerHidden()) {
      var push = (CFG.move.softPush - d) * 0.5, nx = S.x + dx / d * push, nz = S.z + dz / d * push;
      if (host.inWorld(nx, nz) && !host.collides(nx, nz)) { S.x = nx; S.z = nz; }
    }
  }

  /* ================= 模式切换 ================= */
  function setMode(m) {
    if (S.mode === m) return;
    S.mode = m; R.modeT = 0; R.replan = 0;
    if (m === 'dance') audio.musicStart(MAP.spots.dance.speaker);
    else if (audio.musicOn()) audio.musicStop();
    if (m !== 'dance') host.setRadioDuck(0);
  }
  function wander() {
    var zs = MAP.zones.filter(function (z) { return z.dept !== false && z.nodes && z.nodes.length; });   // 只在店里逛
    if (!zs.length) return;
    var z = pick(zs);
    var n = pick(z.nodes), p = host.WP[n];
    if (!p) return;
    var f = freeNear(p[0] + (Math.random() - 0.5) * 0.8, p[1] + (Math.random() - 0.5) * 0.8);
    planTo(f[0], f[1]);
    setMode('wander');
  }
  function flee() {
    var H = host.hunt(), mp = H ? H.h.group.position : host.P;
    var best = null, bd = -1;
    MAP.spots.safe.forEach(function (s) {
      var p = host.WP[s.node];
      if (!p) return;
      var dm = dist(p[0], p[1], mp.x, mp.z);
      if (dm > bd) { bd = dm; best = p; }
    });
    if (!best) return;
    planTo(best[0], best[1]);
    setMode('flee');
    R.fleeUntil = now() + 8;
  }

  /* ================= 捣乱 ================= */
  function itemOk(id) { return !!(NS.market && NS.market.itemState(id) === 'ok'); }
  function pickMischief() {
    var free = MAP.spots.mischief.filter(function (sp) { return items[sp.id] && itemOk(sp.id); });
    if (!free.length) return null;
    var H = host.hunt();
    if (H) {
      /* 猎杀期间只在怪物没追人、没看见人、也没在告老师时才可能惹事；离怪物太近不惹 */
      if (H.exec || H.tattle || H.state === 'chase' || H.sees) return null;
      var p = H.h.group.position;
      if (dist(S.x, S.z, p.x, p.z) < CFG.mischief.huntSafeDist) return null;
    }
    return pick(free);
  }
  function startMischief() {
    if (S.mode === 'flee' || S.mode === 'shout') return false;
    var sp = pickMischief();
    if (!sp) return false;
    var f = freeNear(sp.stand[0], sp.stand[1]);
    S.mischief = { id: sp.id, phase: 'go', t: 0 };
    planTo(f[0], f[1]);
    setMode('mischief');
    return true;
  }
  function dropItem(sp) {
    var it = items[sp.id];
    if (!it || it.state !== 'rest' || !itemOk(sp.id)) return;
    it.state = 'fall'; it.t = 0;
    it.from = [it.mesh.position.x, it.mesh.position.y, it.mesh.position.z];
    it.mesh.visible = true;
  }
  function impact(sp) {
    var it = items[sp.id], kind = sp.kind;
    if (!it || it.state !== 'fall') return;                      // 同一物品只结算一次：碎裂表现、声音和声音事件都只发一次
    it.state = 'broken';
    if (NS.market) NS.market.breakItem(sp.id, 'rocket');         // 货损、碎渣与「谁弄坏的」都由市场系统记账
    var sp2 = spatialToPlayer(sp.floor[0], sp.floor[1], 18, 0.7);
    if (sp2.gain > 0.01 && audio.sfx[kind]) audio.sfx[kind](sp2.pan, clamp(sp2.gain * 1.4, 0.15, 1));
    host.noise(sp.floor[0], sp.floor[1], CFG.mischief.noise[kind] || 5, CFG.mischief.investigate, kind);   // 真实位置的一次声音事件
  }
  function updateMischief(dt) {
    var M = S.mischief;
    if (!M) return;
    var sp = null;
    MAP.spots.mischief.forEach(function (s) { if (s.id === M.id) sp = s; });
    if (!sp) { S.mischief = null; setMode('idle'); return; }
    M.t += dt;
    if (M.phase === 'go') {
      if (stepMove(dt, CFG.move.walk * 1.15) || dist(S.x, S.z, sp.stand[0], sp.stand[1]) < 0.25) {
        stopMove(); M.phase = 'tele'; M.t = 0;
        S.yaw = sp.yaw;                                        // 动作由 animate() 按前兆进度选：先翻货架，再伸手拿
      }
    } else if (M.phase === 'tele') {
      S.yaw = sp.yaw;
      if (M.t >= CFG.mischief.telegraph) { M.phase = 'drop'; M.t = 0; dropItem(sp); }
    } else if (M.phase === 'drop') {
      if (M.t >= 0.5) {
        impact(sp);
        M.phase = 'after'; M.t = 0;
        if (distP() < 5.5 && !host.playerHidden()) sayLine('mischief_caught', { forceVoice: true });
      }
    } else if (M.t > 1.2) {
      S.mischief = null;
      S.nextMischief = now() + CFG.mischief.calmGap[0] + Math.random() * (CFG.mischief.calmGap[1] - CFG.mischief.calmGap[0]);
      setMode('idle');
    }
  }
  function updateItems(dt) {
    Object.keys(items).forEach(function (id) {
      var it = items[id];
      if (it.state !== 'fall') return;
      it.t += dt;
      var k = Math.min(1, it.t / 0.42), sp = it.spot;
      it.mesh.position.set(
        it.from[0] + (sp.floor[0] - it.from[0]) * k,
        it.from[1] + (0 - it.from[1]) * k * k + Math.sin(k * Math.PI) * 0.08,
        it.from[2] + (sp.floor[1] - it.from[2]) * k);
      it.mesh.rotation.x = k * 2.4; it.mesh.rotation.z = k * 1.7;
      if (k >= 1) impact(sp);
    });
  }

  /* ================= 救场：叫出浮木名字 ================= */
  function rescueGate() {
    var H = host.hunt();
    if (!H) return { ok: false, reason: 'nohunt', line: 'refuse_busy' };
    if (H.exec || H.state === 'drag') return { ok: false, reason: 'grab', line: 'refuse_grab' };
    if (H.tattle) return { ok: false, reason: 'busy', line: 'refuse_busy' };
    if (H.tattleUsed) return { ok: false, reason: 'used', line: 'refuse_used' };
    if (S.rel < CFG.rescue.needRel) return { ok: false, reason: 'rel', line: 'refuse_rel' };
    if (now() < S.cdUntil) return { ok: false, reason: 'cd', line: 'refuse_cd' };
    if (S.mode === 'shout') return { ok: false, reason: 'busy', line: 'refuse_busy' };   // 正在喊：不能同时开两场
    var g = host.tattleGate({ x: S.x, z: S.z, range: CFG.rescue.shoutRange, wall: CFG.rescue.wallFactor, minExitDist: CFG.rescue.minExitDist });
    if (!g.ok) return { ok: false, reason: g.reason, line: g.reason === 'far' ? 'refuse_far' : 'refuse_busy' };
    return { ok: true, exit: g.exit, dist: g.dist };
  }
  function requestRescue(by) {
    var t = now();
    if (R.lockT === t) return false;                            // 同一帧的主动请求与自主救场合并成一次（按模拟时间判帧）
    R.lockT = t;
    var g = rescueGate();
    /* 拒绝也要让玩家看见原因：处决已开始时立刻顶掉别的话，其余排在当前台词后面 */
    if (!g.ok) { sayLine(g.line, { forceVoice: !host.playerHidden(), force: g.reason === 'grab', queue: g.reason !== 'grab' }); return false; }
    if (!host.tattleStart(g.exit, by)) { sayLine('refuse_busy', { forceVoice: true }); return false; }
    /* 成功介入：这时才结算代价与冷却 */
    addRel(-CFG.rescue.cost);
    S.cdUntil = now() + CFG.rescue.cooldown;
    S.rescueCount++;
    S.protectUntil = now() + CFG.mischief.protectAfterEscape;
    if (S.mischief) S.mischief = null;
    stopMove();
    setMode('shout');
    R.anim = 'shout'; R.animT = 0;
    var H = host.hunt(), p = H.h.group.position;
    S.yaw = Math.atan2(p.x - S.x, p.z - S.z);
    var r = sayLine('call_name', { forceVoice: true, force: true, gain: 1.25, maxD: 22 });   // 喊名字顶掉别的台词
    host.after((r ? r.dur : 2.8) + 0.3, function () { if (S.mode === 'shout') setMode('idle'); });
    return true;
  }
  function maybeAutoRescue() {
    var H = host.hunt();
    if (!H || H.exec || H.tattle || H.tattleUsed || R.autoFor === H) return;
    if (S.rel < CFG.rescue.autoRel) return;
    if (H.state !== 'chase' || !H.sees) return;
    var p = H.h.group.position;
    if (dist(p.x, p.z, host.P.x, host.P.z) > 7.5) return;
    if (dist(S.x, S.z, p.x, p.z) > CFG.rescue.shoutRange) return;
    R.autoFor = H;                                             // 每轮猎杀只掷一次
    if (!rescueGate().ok) return;                              // 条件不够就安静地算了，不莫名其妙喊"帮不了"
    if (Math.random() < CFG.rescue.autoChance) requestRescue('auto');
  }

  /* 交互提示每帧都要用：救场条件缓存 0.25 秒，别每帧重新寻路 */
  var gateCache = { t: -1, res: null, hunt: null };
  function gateForLabel() {
    var t = now(), H = host.hunt();
    if (gateCache.res && H === gateCache.hunt && t - gateCache.t < 0.25) return gateCache.res;
    var res = rescueGate();
    gateCache.t = t; gateCache.res = res; gateCache.hunt = H;
    return res;
  }

  /* ================= 玩家交互 ================= */
  function talk() {
    if (S.mode === 'flee' || S.mode === 'shout') { host.sub('它现在顾不上你。'); return; }
    if (!S.intro) {                                            // 第一次开口：招呼 + 辣条规则（走近看见它只算"相遇"，不强制对话）
      S.intro = true;
      if (!S.met) { S.met = true; S.metT = now(); }
      R.hudDirty = true;
      setMode('talk');
      /* 玩家主动搭话：回话按「重要」级（prio 2）走，压过闲聊与小丑的例行电话，但让位给紧急句 */
      var r = sayLine('meet_1', { forceVoice: true, queue: true, prio: 2 });
      host.after((r ? r.dur : 3) + 0.4, function () { if (!host.hunt()) sayLine('meet_2', { forceVoice: true, queue: true, prio: 2 }); });
      return;
    }
    if (now() - S.lastAskT < CFG.intel.askCooldown) { host.sub('它刚说过，等一下再问。'); return; }
    S.lastAskT = now();
    setMode('talk');
    if (S.rel < 30 && Math.random() < 0.6) { sayLine('rel_low', { forceVoice: true, prio: 2 }); return; }
    var rep = pickReport(true);
    sayLine(rep.id, { zone: rep.zone, zoneName: rep.zone ? zoneName(rep.zone) : '', forceVoice: distP() < 6, prio: 2 });
    host.after(0.2, function () { host.sub('交情：' + tier().label + '（' + Math.round(S.rel) + ' / 100）', false, 2600); });
  }
  function giveSnack() {
    if (S.mode === 'flee' || S.mode === 'shout') { host.sub('它现在顾不上你。'); return; }
    if (S.snacks <= 0) { host.sub('手里没有棍母辣条。'); return; }
    if (!NS.market.spend(1,'给火箭的辣条')) return;
    var before = tier().id;
    addRel(CFG.rel.perSnack);
    setMode('talk');
    R.animOverride = { name: 'take', until: now() + 1.05 };   // 接辣条的一次性动作
    R.holdUntil = now() + 2.4;
    S.stayUntil = now() + 40;                                  // 收下辣条后会在附近待一会儿
    S.protectUntil = Math.max(S.protectUntil, now() + 12);
    var r = sayLine(pick(['snack_1', 'snack_2', 'snack_3']), { forceVoice: true, queue: true, prio: 2 });   // 排队：它正在说话时也不会把道谢吞掉
    if (tier().id !== before) {
      host.after((r ? r.dur : 2.6) + 0.4, function () { sayLine(S.rel >= 75 ? 'rel_up_2' : 'rel_up_1', { forceVoice: true, queue: true, prio: 2 }); });
    }
  }
  function askQuiet() {
    if (S.rel < CFG.mischief.quietNeedRel) { sayLine('quiet_refuse', { forceVoice: true, prio: 2 }); return; }
    S.quietUntil = now() + CFG.mischief.quietDuration;
    if (S.mischief && S.mischief.phase === 'tele') { S.mischief = null; setMode('idle'); }
    sayLine('quiet_ok', { forceVoice: true, prio: 2 });
  }
  function takeSnack(s) {
    if (S.taken[s.id]) return;
    if (S.snacks >= CFG.snack.maxCarry) { host.sub('棍母辣条已经拿满了（' + CFG.snack.maxCarry + ' 包）。'); return; }
    if (!NS.market.earn(1,'拾取辣条','snack:'+s.id)) return;
    S.taken[s.id] = true;
    syncSnacks();
    host.A.click();
    host.sub('捡到一包棍母辣条（' + S.snacks + ' / ' + CFG.snack.maxCarry + '）', false, 2600);
  }
  function onTaskDone(id) {
    var n = CFG.snack.taskRewards[id];
    if (!n || S.rewarded[id]) return;
    S.rewarded[id] = true;
    if (S.snacks >= CFG.snack.maxCarry) { host.phone('火箭浣熊', '那包辣条我给你留着，下回记得来拿。'); return; }
    NS.market.earn(n,'火箭奖励','rocket:'+id);
    host.phone('火箭浣熊', '活儿干得不错。这包棍母辣条算我的，收银台底下拿的。');
  }
  function giveSnacks(n, why) {
    NS.market.earn(n || 1, why || '火箭赠送');
    paintHud();
    return S.snacks;
  }
  function rocketService(tierIdx) {
    var cost = tierIdx === 3 ? 3 : (tierIdx === 2 ? 2 : 1);
    if ((S.snacks || 0) < cost) { host.sub('棍母辣条不够（需要 ' + cost + ' 包）！', false, 2000); return false; }
    if (!NS.market.spend(cost,'火箭支援')) return false;
    paintHud();
    if (tierIdx === 1) {
      if (NS.npc && NS.npc.stunNearby) NS.npc.stunNearby(host.P.x, host.P.z, 18, 5);
      if (NS.modes && NS.modes.stunEnemies) NS.modes.stunEnemies(4.0);
      host.sub('火箭大喊：“来打我呀笨蛋！” 追兵被成功引开 10 秒！', false, 3000);
    } else if (tierIdx === 2) {
      if (NS.weapons) NS.weapons.supply('火箭军火补给（+12发）');
    } else if (tierIdx === 3) {
      if (NS.weapons && NS.weapons.overclock) NS.weapons.overclock(30);
    }
    return true;
  }

  function registerInteractions() {
    var pos = new THREE.Vector3();
    function near() { return enabledTonight() && distP() < 2.5 && !host.playerHidden(); }
    function labelE() { return '<b>E</b> 跟它说话（' + tier().label + '）'; }
    function labelF() { return S.snacks > 0 ? '<b>F</b> 给它一包棍母辣条（还有 ' + S.snacks + ' 包）' : '<b>F</b> 给它棍母辣条（没有）'; }
    function labelG() {
      var g = gateForLabel();
      if (g.ok) return '<b>G</b> 请它喊名字';
      var why = { nohunt: '现在没危险', grab: '来不及了', used: '这轮用过了', rel: '交情不够', cd: '它刚喊过', busy: '它开不了口', far: '它够不着', noexit: '没地方去' }[g.reason] || '现在不行';
      return '<b>G</b> 请它喊名字（' + why + '）';
    }
    function labelX() { return '<b>X</b> 劝它安静点'; }
    INT.e = host.addInt({ shared:'rocket-e', range:2.5,rangeMul:1,key: 'E', pos: pos, near: near, enabled: function () { return true; }, label: labelE, act: talk });
    INT.f = host.addInt({ shared:'rocket-f', range:2.5,rangeMul:1,key: 'F', pos: pos, near: near, enabled: function () { return S.snacks > 0; }, label: labelF, act: giveSnack });
    INT.g = host.addInt({ shared:'rocket-g', range:2.5,rangeMul:1,key: 'G', pos: pos, near: near, enabled: function () { return true; }, label: labelG, act: function () { requestRescue('player'); } });
    INT.x = host.addInt({ shared:'rocket-x', range:2.5,rangeMul:1,key: 'X', pos: pos, near: near, enabled: function () { return true; }, label: labelX, act: askQuiet });
    INT.svc = host.addInt({shared:'rocket-svc', range:2.6, rangeMul:1,
      remote:function(actor){
        var price=S.snacks>=3?3:2;
        if(NS.market.spend(price,'浣熊支援'))NS.net.nightReply(actor.id,'浣熊送来了补给',price===3?'boost':'supply');
      },
      key: 'E', pos: pos, prio: 4,
      near: function () { return distP() < 2.6 && !host.playerHidden() && !!(NS.weapons && NS.weapons.state && NS.weapons.state().unlocked); },
      enabled: function () { return !!(NS.weapons && NS.weapons.state && NS.weapons.state().unlocked) && (S.snacks || 0) >= 2; },
      label: function () { return (S.snacks || 0) >= 3 ? '<b>E</b> 3包辣条：超频霰弹枪30秒（或F喂1包）' : '<b>E</b> 2包辣条：补满粘液奶弹'; },
      act: function () { rocketService((S.snacks || 0) >= 3 ? 3 : 2); }
    });
    INT.pos = pos;
    MAP.snacks.forEach(function (s) {
      var v = new THREE.Vector3(s.x, s.y + 0.05, s.z);
      INT['s_' + s.id] = host.addInt({shared:'snack-'+s.id,
        key: 'E', pos: v, range: 2.3, angle: 1.05,
        enabled: function () { return !S.taken[s.id]; },
        label: function () { return '<b>E</b> 捡起棍母辣条'; },
        act: function () { takeSnack(s); }
      });
    });
  }

  /* ================= 每帧 ================= */
  var _vis = new THREE.Vector3();
  function visibleOnScreen() {
    _vis.set(S.x, 0.5, S.z).project(host.camera);
    return _vis.z < 1 && Math.abs(_vis.x) < 1.15 && Math.abs(_vis.y) < 1.15;
  }
  function think() {
    var t = now(), H = host.hunt();
    if (!S.met && distP() < 4.2 && host.clearWalk(S.x, S.z, host.P.x, host.P.z, 0.05, true)) {
      S.met = true; S.metT = t; R.hudDirty = true;          // 第一次见面有明确记忆（走近看见它就算相遇，不强制对话）
    }
    var n=NS.modes.state().night;
    if(n&&NS.time.state.day===2&&!n.done.meet)return;
    if (S.intel && t > S.intel.until) S.intel = null;          // 过期就撤下，不留幽灵情报
    var obs = perceive();
    noteIntel(obs);
    flushReport();
    hourly();
    maybeAutoRescue();
    /* 危险靠近：打断舞蹈 / 闲逛，先警觉再撤离 */
    if (H && !H.exec && S.mode !== 'flee' && S.mode !== 'shout') {
      var p = H.h.group.position, dm = dist(S.x, S.z, p.x, p.z);
      var danger = H.t >= H.warning && dm < CFG.alert.dangerDist && host.clearWalk(S.x, S.z, p.x, p.z, 0.05, true);
      if (danger || (H.t < H.warning && !host.inWarehouse(S.x, S.z) && S.mode === 'dance')) {
        if (S.mischief) S.mischief = null;
        stopMove();
        if (t >= R.alertUntil) {                               // 一次警觉只安排一次撤离，不重复喊
          R.alertUntil = t + 1.4;
          R.animOverride = { name: 'alert', until: t + 1.4 };
          sayLine('alert', { forceVoice: distP() < 7 });
          setMode('idle');                                     // 收住舞步，舞曲也停
          if (danger) {
            host.after(0.5, function () {
              if (host.hunt() && S.mode !== 'shout' && S.mode !== 'flee') { sayLine('flee', { queue: true }); flee(); }   // 排队：先把"有动静"说完再喊
            });
          }
        }
        return;
      }
    }
    if (S.mode === 'flee') {
      if (!H || (H.t >= H.warning && dist(S.x, S.z, H.h.group.position.x, H.h.group.position.z) > 13) || t > R.fleeUntil + 20) {
        R.calmT += 0.2;
        if (R.calmT > 5) { R.calmT = 0; setMode('idle'); }
      } else R.calmT = 0;
      return;
    }
    if (S.mode === 'idle') {
      if (t < S.stayUntil) return;
      if (t < S.quietUntil) { if (R.modeT > 9) wander(); return; }
      if (t >= S.nextMischief && (!H || !H.exec)) {
        /* 高关系时更少惹事；刚脱险、刚收下辣条时不捣乱；猎杀期间只在安全时才考虑 */
        var chance = (S.rel >= 75 ? 0.35 : S.rel >= 50 ? 0.65 : 0.9) * (H ? CFG.mischief.huntChance : 1);
        if (t > S.protectUntil && Math.random() < chance) { if (startMischief()) return; }
        S.nextMischief = t + CFG.mischief.calmGap[0] + Math.random() * (CFG.mischief.calmGap[1] - CFG.mischief.calmGap[0]);
      }
      if (R.modeT > 5 + Math.random() * 4) {
        var d = MAP.spots.dance;
        if (dist(S.x, S.z, d.x, d.z) < 0.6 && !H) { S.yaw = d.yaw; setMode('dance'); }
        else if (Math.random() < 0.35 && !H) { planTo(d.x, d.z); setMode('wander'); }
        else wander();
      }
      return;
    }
    if (S.mode === 'talk' && R.modeT > 2.2 && t > R.talkUntil) { setMode('idle'); return; }
    if (S.mode === 'dance' && R.modeT > 24 + Math.random() * 20 && !H) { setMode('idle'); }
  }
  function animate(dt) {
    var tele = S.mode === 'mischief' && S.mischief && S.mischief.phase === 'tele';
    var a = S.mode === 'dance' ? 'dance' : S.mode === 'flee' ? 'flee' : S.mode === 'shout' ? 'shout'
      : S.mode === 'talk' ? 'talk' : tele ? (S.mischief.t < CFG.mischief.telegraph * 0.45 ? 'rummage' : 'reach')
      : R.speed > 2 ? 'run' : R.speed > 0.2 ? 'walk' : 'idle';
    if (R.animOverride && now() < R.animOverride.until) a = R.animOverride.name;
    if (a !== R.anim) { R.anim = a; R.animT = 0; }
    var look = 0;
    if (S.mode === 'talk' || distP() < 3.5) {
      var want = Math.atan2(host.P.x - S.x, host.P.z - S.z) - S.yaw;
      look = clamp(Math.atan2(Math.sin(want), Math.cos(want)), -1, 1);
      if (S.mode !== 'dance' && R.speed < 0.1 && !host.playerHidden()) {
        S.yaw += look * Math.min(1, dt * 4);
      }
    }
    if (model) {
      var beat = 60 / (ASSETS.danceMusic.bpm || 96), tAnim = R.animT;
      if (a === 'dance') {                                   // 跟着舞曲的实际节拍跳：相位由音频时钟给出
        var bp = audio.musicBeat();
        if (bp !== null) tAnim = bp * beat;
      }
      model.animate(dt, {
        anim: R.anim, speed: R.speed, t: tAnim, beat: beat,
        talk: audio.mouth(), look: look
      });
      model.setHeld(now() < R.holdUntil);
      model.group.position.set(S.x, 0, S.z);
      model.group.rotation.y = S.yaw;
    }
    R.animT += dt;
  }
  function enabledTonight() {
    var ms = NS.modes && NS.modes.state();
    return !ms || !ms.night || NS.time.state.day >= 3 || !!ms.night.done.tape;
  }
  function update(dt) {
    if (!host) return;
    if (model) model.group.visible = enabledTonight();
    if (!enabledTonight() && !R.mutedShift) { audio.musicStop(); R.mutedShift=true; host.setRadioDuck(0); }
    if (R.mutedShift && enabledTonight()) { R.mutedShift=false; if (S.mode==='dance') audio.musicStart(MAP.spots.dance.speaker); }
    if (speaker) speaker.visible = enabledTonight();
    if (!enabledTonight()) {
      if (R.hudDirty) { paintHud(); R.hudDirty=false; }
      return;
    }
    if (NS.net.isGuestMatch()) { animate(dt); INT.pos.set(S.x,0.7,S.z);return; }
    audio.preload();
    var on = visibleOnScreen();
    R.visT = on ? 0 : R.visT + dt;
    var thinkDt = R.visT > 2 ? 1 / CFG.perf.offscreenHz : 1 / CFG.perf.thinkHz;
    R.thinkT -= dt;
    if (R.thinkT <= 0) { R.thinkT += thinkDt; think(); }
    R.modeT += dt;
    /* 移动 */
    if (S.mode === 'wander') {
      if (stepMove(dt, CFG.move.walk) || R.pi >= R.path.length) { stopMove(); setMode('idle'); }
    } else if (S.mode === 'flee') {
      if (stepMove(dt, CFG.move.run) || R.pi >= R.path.length) stopMove();
    } else if (S.mode === 'mischief') {
      updateMischief(dt);
    } else if (S.mode === 'dance' || S.mode === 'talk' || S.mode === 'idle' || S.mode === 'shout') {
      R.speed = 0;
    }
    softPush();
    updateItems(dt);
    animate(dt);
    audio.update();
    INT.pos.set(S.x, model ? model.headY * 0.8 : 0.7, S.z);
    if (R.hudDirty) { R.hudDirty = false; paintHud(); }
  }
  function paintHud() {
    var html = S.snacks > 0 ? '棍母辣条 ×' + S.snacks : '';
    if (S.met) html += (html ? '　' : '') + '浣熊：' + tier().label;
    host.hud(html);
  }

  /* ================= 存档 / 恢复 / 结束 ================= */
  function clearTimers() { R.timers.length = 0; }
  function after(sec, fn) { host.after(sec, fn); }
  function snapshot() {
    var c = JSON.parse(JSON.stringify(S));
    c.mischief = null;                                          // 半途的捣乱不进存档：恢复后不接着演
    return c;
  }
  /* 恢复时把还在半空的商品放回货架：不出现"存档里没碎、回来却碎了"的混合时点 */
  function resetItem(id) {
    var it = items[id];
    if (!it) return;
    it.mesh.position.set(it.spot.item[0], it.spot.item[1], it.spot.item[2]);
    it.mesh.rotation.set(0, 0, 0);
    it.state = 'rest'; it.t = 0; it.from = null;
  }
  function restore(data) {
    audio.stopAll(); audio.musicStop(); host.setRadioDuck(0);
    var keep = R;
    S = data && data.v === 1 ? JSON.parse(JSON.stringify(data)) : defaults();
    if (!S.taken) S.taken = {}; if (!S.rewarded) S.rewarded = {};
    if (S.intro === undefined) S.intro = !!S.met;           // 旧版本存档：已经见过就不再重播招呼
    S.mischief = null;
    R = runtime();
    if (keep) { R.autoFor = keep.autoFor; }
    Object.keys(items).forEach(function (id) { if (items[id].state === 'fall') resetItem(id); else items[id].state = 'rest'; });
    syncSnacks();
    if (S.mode === 'dance') audio.musicStart(MAP.spots.dance.speaker);
    if (model) { model.setHeld(false); model.group.position.set(S.x, 0, S.z); model.group.rotation.y = S.yaw; }
    paintHud();
  }
  function onOver() { audio.stopAll(); audio.musicStop(); host.setRadioDuck(0); }
  function onPause(on) { if (on) audio.pause(true); else audio.resume(); }

  function init(h) {
    host = h;
    MAP = (host.W && host.W.rocketMap) || D.MAP;
    if (LINES.call_name.text.indexOf(MONSTER.floatName) < 0) host.err('叫名台词里没有浮木名字：' + MONSTER.floatName);
    audio.init(host);
    speaker = buildSpeaker();
    buildItems();
    model = buildModel();
    S = defaults(); R = runtime();
    syncSnacks();
    registerInteractions();
    if (S.mode === 'dance') audio.musicStart(MAP.spots.dance.speaker);
    paintHud();
  }

  NS.Rocket = {
    available:enabledTonight,
    guide:function(stand){
      if(!enabledTonight()||S.mode==='flee'||S.mode==='mischief'||S.mode==='shout')return false;
      planTo(stand[0],stand[1]);setMode('wander');S.stayUntil=now()+13;return true;
    },
    mischief:function(){return enabledTonight()&&S.mode!=='mischief'&&startMischief();},
    init: init, update: update, snapshot: snapshot, restore: restore, onOver: onOver, onPause: onPause,
    onTaskDone: onTaskDone, monsterLine: monsterLine, afterRescue: afterRescue,
    /* 调试 / 自动化验证用 */
    enabledTonight:enabledTonight,
    network:function(){
      return {x:S.x,z:S.z,yaw:S.yaw,mode:S.mode,snacks:S.snacks,rel:S.rel,met:S.met,taken:S.taken,intel:S.intel,
        quietUntil:S.quietUntil,cdUntil:S.cdUntil,protectUntil:S.protectUntil};
    },
    applyNetwork:function(d){
      if(!d)return;
      var dirty=S.snacks!==d.snacks||S.rel!==d.rel||S.met!==d.met;
      Object.assign(S,d);syncSnacks();
      if(dirty)paintHud();
    },
    state: function () { return S; },
    runtime: function () { return R; },
    model: function () { return model; },
    map: function () { return MAP; },
    gate: rescueGate, requestRescue: requestRescue, talk: talk, giveSnack: giveSnack, giveSnacks: giveSnacks, rocketService: rocketService, askQuiet: askQuiet,
    startMischief: startMischief, setMode: setMode, flee: flee, wander: wander,
    tier: tier, intel: function () { return S.intel; }, items: function () { return items; },
    audio: function () { return audio; }
  };
})();
