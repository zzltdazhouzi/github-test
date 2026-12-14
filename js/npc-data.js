/* 夜班 · 67超市：NPC 角色定义与行为
   机制在 js/npc-core.js（通过 NS.npcApi 调用）；这里只写「谁、感知参数、什么时候做什么、怎么做」。
   坐标一律来自 js/market-data.js（路点 M.nodes、站位 M.spots、货架 M.shelves），不在这里写死数字。
   约定：
     · 追人只追「最后看见 / 听见的记录」（N.lastSeen），不读玩家实时坐标；跟丢就停。
     · 贵宾犬只读 15 秒以前的历史轨迹（N.trailAged）来挑等待点，不做无条件追踪。
     · 跨动作保留的状态放在 a.st（阶段、埋伏点、离场时间……），动作内的临时变量放在 a.d。 */
(function () {
  'use strict';
  var NS = window.NS, N = NS.npcApi, M = NS.marketData, V = NS.voiceData;
  var D = { chars: {}, schedule: [], convEffects: {}, onTick: null, rumor: 0, antDone: false };
  var S = M.spots, shelfById = {};
  (M.shelves || []).forEach(function (s) { shelfById[s.id] = s; });

  /* ================= 小工具 ================= */
  /* 朝目标走一步；目标挪动超过 0.6 米才重新规划。返回 'arrived' / 'moving' / 'blocked' */
  function moveTo(a, x, z, speed, dt) {
    var g = a.d.g;
    if (!g || !a.path || Math.abs(g.x - x) + Math.abs(g.z - z) > 0.6) { N.go(a, x, z); a.d.g = { x: x, z: z }; }
    return N.step(a, speed, dt);
  }
  /* 追「最后看见玩家的位置」（支持多人联机目标）；看不见时不更新记录；没有记录返回 null */
  function seenMove(a, w, speed, dt) {
    if (N.seesPlayer(a, w)) {
      var tp = a.targetPos || w.P;
      N.remember(a, 'mj', tp.x, tp.z);
    }
    var m = N.lastSeen(a, 'mj', 4);
    return m ? moveTo(a, m.x, m.z, speed, dt) : null;
  }
  function canGrab(a, w, r) {
    if (!N.seesPlayer(a, w)) return false;
    var tp = a.targetPos || w.P;
    return N.dist(a, tp.x, tp.z) < r;
  }
  function idleAct(score, sec) {
    return {
      id: 'idle', quiet: true, score: function () { return score; },
      start: function (a) { N.wait(a, N.rr(sec[0], sec[1])); },
      tick: function (a) { return !N.waiting(a); }
    };
  }
  /* 巡游路点：按语义区域从地图数据里取，不写死路点名 */
  function nodesOf(zoneIds) {
    var out = [];
    zoneIds.forEach(function (id) {
      var z = M.zone(id); if (!z) return;
      (z.nodes || []).forEach(function (n) { if (out.indexOf(n) < 0) out.push(n); });
    });
    return out;
  }
  function roamAct(id, names, o) {
    o = o || {};
    return {
      id: id, quiet: o.quiet !== false, cd: o.cd || 0,
      score: function (a, w) { return o.when && !o.when(a, w) ? 0 : (o.score === undefined ? 0.3 : o.score); },
      start: function (a) { a.d.i = 0; a.d.n = N.pick(names); a.d.w = 0; },
      tick: function (a, w, dt) {
        var legs = o.legs || 3;
        if (a.d.w) {
          if (!N.waiting(a)) { a.d.w = 0; a.d.i++; if (a.d.i >= legs) return true; a.d.n = N.pick(names); }
          return;
        }
        var p = a.d.n ? w.node(a.d.n) : null;
        if (!p) { a.d.i++; return a.d.i >= legs; }
        var r = moveTo(a, p.x, p.z, a.def.speed.walk, dt);
        if (r === 'moving') return;
        a.d.i++;
        if (r === 'blocked') { if (a.d.i >= legs) return true; a.d.n = N.pick(names); return; }
        a.d.w = 1; N.wait(a, N.rr(1, 3.5));
        if (o.onArrive) o.onArrive(a, w, a.d.n);
      }
    };
  }
  /* 离场：不出现在场上（不可见、不参与感知），到点再回来 */
  function leaveStore(a, w, back) {
    a.active = false; a.visible = false; a.keep = true;
    if (a.model) a.model.group.visible = false;
    a.st.stage = 'out'; a.st.backAt = w.time + (back === undefined ? N.rr(110, 190) : back);
    w.emit('npc:leave', { id: a.id, x: a.x, z: a.z });
  }
  function schedOf(id) { for (var i = 0; i < D.schedule.length; i++) if (D.schedule[i].id === id) return D.schedule[i]; return null; }
  /* 临时给玩家的「付辣条」交互 */
  function offerPay(a, w, n, label) {
    revokePay(a);
    a.payInt = N.addInt(a, {shared:'pay-'+a.id,range:2.1,rangeMul:1,
      key: 'E', posY: 0.95,
      near: function () { return a.active && N.dist(a, w.P.x, w.P.z) < 2.1; },
      enabled: function () { return a.active && !a.conv; },
      label: function () { return label; },
      act: function () {
        if (!N.pay(n, a.id)) { w.emit('wallet:short', { need: n, by: a.id }); return; }
        revokePay(a);
        if (a.onPaid) a.onPaid(w);
      }
    });
  }
  function revokePay(a) { if (a.payInt) { N.delInt(a, a.payInt); a.payInt = null; } }

  /* ================= 导演专用动作（score 恒为 0：只会由 NS.director 用 NS.npc.force 触发） =================
     它们的共同点：都是「角色自己走过去做一件事」，而不是把角色摆到玩家面前。
     commit 只是一道保险（最长占用时长），真正的收尾由 tick 返回 true 或导演写 a.d.release 决定。 */
  function directorAct(id, commit, o) {
    return { id: id, quiet: true, commit: commit, score: function () { return 0; }, start: o.start, tick: o.tick, stop: o.stop };
  }
  /* 走到某个角色身边，贴脸发起指定对话；对方正在说话就等 */
  function confrontAct(id, targetId, convId, commit) {
    return directorAct(id, commit || 50, {
      start: function (a) { a.d.done = 0; },
      tick: function (a, w, dt) {
        if (a.conv) { a.d.done = 1; return; }
        if (a.d.done) return true;
        var t = w.byId[targetId];
        if (!t || !t.active || t.st.stage === 'out') return true;
        if (N.dist2(a, t) > 2.5) { if (moveTo(a, t.x, t.z, a.def.speed.walk, dt) === 'moving') return; }
        else N.face(a, t.x, t.z, 1);
        if (N.converseWith(a, t, w, convId)) a.d.done = 1;
        if (a.actT > (commit || 50) - 4) return true;
      }
    });
  }

  /* ================= 讲解师：声音纠缠 + 轮椅涡轮飘移疯咬型 ================= */
  /* 讲解台词按货架对号；没有对应台词的货架不选，免得站在苹果堆前讲矿泉水 */
  var LECT = { dr_milk: 4, sn_chips: 2, fz_dump: 6, fr_apple: 7, fz_ice: 9, un_box: 10, un_can: 11 };
  var lecture = {
    id: 'lecture', cd: 5, stick: 0.2,
    score: function (a, w) {
      if (NS.modes && NS.modes.lecturerTurbo && NS.modes.lecturerTurbo()) return 0;
      return w.hunt ? 0 : (a.anger < 40 ? 0.5 : 0.2);
    },
    start: function (a) {
      a.d.s = N.pick((M.shelves || []).filter(function (s) { return LECT[s.id]; }));
      a.d.said = 0;
    },
    tick: function (a, w, dt) {
      var s = a.d.s; if (!s) return true;
      var r = moveTo(a, s.stand[0], s.stand[1], a.def.speed.walk, dt);
      if (r === 'moving') return;
      if (r === 'blocked') return true;
      a.yaw = s.yaw; a.pose = 'talk';
      if (!a.d.said) { a.d.said = 1; N.say(a, 'lecturer_item_' + LECT[s.id], { prio: 1 }); N.wait(a, 7); return; }
      return !N.waiting(a);
    }
  };
  var turboDrift = {
    id: 'turboDrift', cd: 2, commit: 3, stick: 0.5,
    score: function (a, w) {
      if (!NS.modes || !NS.modes.lecturerTurbo || !NS.modes.lecturerTurbo()) return 0;
      return N.seesPlayer(a,w) || N.lastSeen(a,'rush',3) ? 1.15 : 0;
    },
    start: function (a) {
      a.alert = true; a.d.driftCd = 0; a.d.biteCd = 0; a.pose = 'drift';
      if (NS.audio && NS.audio.tireScreech) NS.audio.tireScreech(0);
      N.say(a, 'lecturer_drift', { prio: 2, force: true });
    },
    tick: function (a, w, dt) {
      if (!NS.modes || !NS.modes.lecturerTurbo || !NS.modes.lecturerTurbo()) { a.driftTilt = 0; return true; }
      var sees=N.seesPlayer(a,w);
      if (sees) N.remember(a,'rush',a.targetPos.x,a.targetPos.z);
      var last=N.lastSeen(a,'rush',3);
      if (!last) { a.alert=false; return true; }
      var t={id:a.targetId,x:last.x,z:last.z};
      var r = moveTo(a, t.x, t.z, 4.45, dt);
      var d = Math.hypot(t.x - a.x, t.z - a.z);
      a.d.driftCd -= dt; a.d.biteCd -= dt;
      if (a.d.driftCd <= 0 && d < 7 && d > 2.2) {
        a.d.driftCd = 3.2;
        if (NS.audio && NS.audio.tireScreech) NS.audio.tireScreech(0);
      }
      a.driftTilt = Math.sin(w.time * 7) * 0.22;
      a.pose = d < 2.2 ? 'bite' : 'drift';
      if (sees && d < 1.35 && a.d.biteCd <= 0 && a.actT > 0.75) {
        a.d.biteCd = 2.0;
        if (NS.audio && NS.audio.lecturerBite) NS.audio.lecturerBite();
        N.say(a, 'lecturer_bite', { prio: 2, force: true });
        if (NS.modes && NS.modes.onLecturerBite) NS.modes.onLecturerBite(a, t);
        else N.catchPlayer(a);
        return true;
      }
      if (r === 'blocked') return true;
    }
  };
  var entangle = {
    id: 'entangle', cd: 16, commit: 2.5, stick: 0.3,
    score: function (a, w) { return w.hidden || w.hunt || N.onCd(a, 'entangle') ? 0 : (N.seesPlayer(a, w) ? 0.95 : 0); },
    start: function (a) { a.alert = true; a.d.held = 0; a.d.lost = 0; a.d.sold = 0; N.say(a, 'lecturer_chase_1', { prio: 2, force: true }); },
    tick: function (a, w, dt) {
      var sees = N.seesPlayer(a, w);
      a.d.lost = sees ? 0 : a.d.lost + dt;
      if (a.d.lost > 5) {                                   // 脱身：叫兵堵路
        if (!a.d.sold) { a.d.sold = 1; N.say(a, 'lecturer_soldiers', { prio: 2 }); w.soldiers(w, a, w.P); }
        return true;
      }
      var r = seenMove(a, w, a.def.speed.run, dt);
      if (!r) return true;
      a.pose = 'drift'; a.alert = true; a.driftTilt = 0.14;
      if (canGrab(a, w, 1.7)) {
        a.pose = 'bite';
        N.slowPlayer(0.45, 1.0);                             // 纠缠：贴身时玩家走不快
        a.d.held += dt;
        if (a.d.held >= 1.4) {
          if (NS.audio && NS.audio.lecturerBite) NS.audio.lecturerBite();
          N.catchPlayer(a); return true;
        }
      } else a.d.held = Math.max(0, a.d.held - dt * 0.5);
      if (a.actT > 22 || r === 'blocked') { a.driftTilt = 0; return true; }
    }
  };
  var lectHold = {
    id: 'hold', quiet: true, score: function (a, w) { return w.hunt && !(NS.modes && NS.modes.lecturerTurbo && NS.modes.lecturerTurbo()) ? 0.7 : 0; },
    start: function (a) { N.say(a, 'lecturer_anomaly_1', { prio: 1 }); N.wait(a, 6); },
    tick: function (a, w, dt) {
      if (!w.hunt) return true;
      if (N.dist(a, w.P.x, w.P.z) < 5) N.face(a, w.P.x, w.P.z, Math.min(1, dt * 3));
      return a.actT > 8 && !N.waiting(a);
    }
  };
  D.chars.lecturer = {
    name: '讲解师', model: 'lecturer', voice: true,
    sense: { sight: 8.5, fov: 2.6, wallMul: 0.55, minHear: 2.5, crouchMul: 0.6 },
    think: 0.35, loco: 'walk', speed: { walk: 1.35, run: 2.4 }, calm: 1.2,
    actions: [turboDrift, entangle, lectHold, lecture, roamAct('roam', nodesOf(['fresh', 'frozen']), { score: 0.28 }), idleAct(0.05, [2, 5])],
    onSpawn: function (a) { a.st.stage = a.st.stage || 'in'; },
    onEvent: function (a, ev, d) {
      if (ev === 'item:broken' && N.dist(a, d.x, d.z) < 9) N.say(a, 'lecturer_anomaly_2', { prio: 1 });
      else if (ev === 'npc:anger' && d.id === 'thanos') N.say(a, 'lecturer_thanos', { prio: 1 });
    }
  };

  /* ================= 贵宾犬：埋伏型 ================= */
  var stalk = {
    id: 'stalk', cd: 10,
    score: function (a, w) { return a.st.ambushing ? 0 : (w.hunt ? 0 : 0.55); },
    stop: function (a) { a.st.spot = null; },                         // 半路被别的事打断：埋伏点作废，下次重新挑
    start: function (a, w) {
      /* 只读 15 秒以前的历史轨迹：挑玩家常走、现在又不在眼前的点 */
      var old = N.trailAged(15, 240), P = w.P, cnt = {}, i, e, best = null, bs = -1e9;
      for (i = 0; i < old.length; i++) if (old[i].node) cnt[old[i].node] = (cnt[old[i].node] || 0) + 1;
      for (i = 0; i < old.length; i++) {
        e = old[i];
        var dp = Math.hypot(e.x - P.x, e.z - P.z);
        if (dp < 5 || w.los(P.x, P.z, e.x, e.z)) continue;
        var s = (e.node ? cnt[e.node] : 1) * 2 + Math.min(dp, 14) * 0.2 + N.rnd() * 2;
        if (s > bs) { bs = s; best = e; }
      }
      a.st.spot = best ? { x: best.x, z: best.z } : null;
      a.st.ambushing = 0;
      a.d.hum = 0;
      if (!best) N.wait(a, 10);
    },
    tick: function (a, w, dt) {
      var s = a.st.spot;
      if (!s) return !N.waiting(a);
      if (w.time > a.d.hum) { a.d.hum = w.time + N.rr(9, 15); N.say(a, 'poodle_hum', { prio: 0 }); }   // 歌声提示位置
      var r = moveTo(a, s.x, s.z, a.def.speed.walk, dt);
      if (r === 'moving') { a.pose = 'hide'; return; }
      if (r === 'blocked') { a.st.spot = null; return true; }
      a.st.ambushing = 1; a.st.spot = null; a.st.spotT = w.time; a.st.wasNear = 0; a.st.returned = 0;
      return true;
    }
  };
  var ambush = {
    id: 'ambush', quiet: true, stick: 0.4,
    score: function (a) { return a.st.ambushing ? 0.8 : 0; },
    start: function (a, w) { a.pose = 'ambush'; a.d.hum = w.time + N.rr(2, 5); },
    tick: function (a, w, dt) {
      if (w.hunt) { a.st.ambushing = 0; a.st.spot = null; return true; }
      var d = N.dist(a, w.P.x, w.P.z);
      if (d < 3.4 && N.seesPlayer(a, w)) {                       // 玩家走进埋伏圈：交给 lunge
        if (N.onCd(a, 'lunge')) return;                          // 扑击冷却中：继续蹲着（保留歌声与计时），冷却一结束就扑
        return true;
      }
      if (d > 7) { if (a.st.wasNear) a.st.returned = 1; a.st.wasNear = 0; }
      else if (d < 4.5) a.st.wasNear = 1;
      if (w.time > a.d.hum) {
        a.d.hum = w.time + N.rr(9, 16);
        N.say(a, 'poodle_wait', { variant: d < 6 ? 1 : d < 10 ? 2 : d < 15 ? 3 : 4, prio: 1 });   // 距离决定变体
      }
      if (w.time - a.st.spotT > 75) { a.st.ambushing = 0; a.st.spot = null; return true; }           // 等太久，换地方
    }
  };
  var lunge = {
    id: 'lunge', cd: 14, commit: 3.2,
    score: function (a, w) { return (a.st.ambushing || a.st.returned) && !w.hidden && !w.hunt && N.seesPlayer(a, w) ? 1 : 0; },
    start: function (a) {
      var back = a.st.returned;
      a.st.ambushing = 0; a.st.returned = 0; a.st.spot = null; a.alert = true; a.pose = 'chase';   // 扑出去了：埋伏点作废，回头重新挑
      N.say(a, back ? 'poodle_leave' : 'poodle_wait', { prio: 2, force: true, variant: 1 });
    },
    tick: function (a, w, dt) {
      var r = seenMove(a, w, a.def.speed.run, dt);
      a.pose = 'chase'; a.alert = true;
      if (!r) { a.st.spot = null; return true; }
      if (canGrab(a, w, 0.95)) { N.catchPlayer(a); return true; }
      if (a.actT > 3.2) { a.st.spot = null; return true; }
    }
  };
  /* 开场两分钟里的「短暂不安」：挑一个玩家背后、看不见的拐角站过去，哼两声再走开。
     不扑人、不贴脸——它的作用是让玩家第一次意识到「这里还有别的东西在看着我」。 */
  var unease = directorAct('unease', 46, {
    start: function (a, w) {
      /* 找落脚点：优先「玩家背后 + 玩家看不见」，实在没有就放宽到「背后」，再没有就挑个够远的。
         宁可位置没那么完美，也不能因为找不到点就整段不演。 */
      var P = w.P, bx = Math.sin(P.yaw), bz = Math.cos(P.yaw), names = Object.keys(M.nodes || {}), best = null;
      for (var pass = 0; pass < 3 && !best; pass++) {
        var bs = -1e9;
        for (var i = 0; i < names.length; i++) {
          var n = M.nodes[names[i]], dx = n[0] - P.x, dz = n[1] - P.z, d = Math.hypot(dx, dz);
          if (d < 5.5 || d > (pass === 2 ? 16 : 12)) continue;
          if (pass < 2 && w.los(n[0], n[1], P.x, P.z)) continue;
          var s = pass === 2 ? d : (dx * bx + dz * bz) / d;      // 越在玩家背后分越高
          if (s > bs) { bs = s; best = { x: n[0], z: n[1] }; }
        }
      }
      a.st.unease = best; a.d.s = 0;
    },
    tick: function (a, w, dt) {
      if (w.hunt) return true;
      var s = a.st.unease;
      if (!s) return true;
      if (a.d.s === 0) {
        var r = moveTo(a, s.x, s.z, a.def.speed.walk, dt);
        if (r === 'moving') { a.pose = 'hide'; return; }
        a.d.s = 1; a.d.t = w.time; a.pose = 'ambush';           // 走不到也照样在原地哼：被挡住不算演砸
        N.say(a, 'poodle_hum', { prio: 1, force: true });
        return;
      }
      a.pose = 'ambush';
      if (!a.d.said && w.time - a.d.t > 2.4) { a.d.said = 1; N.say(a, 'poodle_wait', { variant: 2, prio: 1 }); }
      if (w.time - a.d.t > 9) return true;
    },
    stop: function (a) { a.st.unease = null; N.cd(a, 'stalk', 150); }   // 走开以后先闲逛一阵，别马上又去埋伏
  });
  D.chars.poodle = {
    name: '贵宾犬', model: 'poodle', voice: true,
    sense: { sight: 6, fov: 2.6, wallMul: 0.5, minHear: 1.5, crouchMul: 0.7 },
    think: 0.5, loco: 'walk', speed: { walk: 1.5, run: 3.5 }, calm: 2,
    actions: [lunge, ambush, stalk, unease, roamAct('roam', nodesOf(['frozen', 'fresh', 'service', 'cashier']), { score: 0.25, when: function (a) { return !a.st.ambushing; } }), idleAct(0.04, [2, 4])],
    onSpawn: function (a) { a.st.stage = a.st.stage || 'in'; }
  };

  /* ================= 大禹治水鸭：讨薪型 ================= */
  var seekBoss = {
    id: 'seekBoss', cd: 70, stick: 0.25,
    score: function (a) { return N.onCd(a, 'seekBoss') ? 0 : 0.55; },
    start: function (a) { a.d.s = 0; },
    tick: function (a, w, dt) {
      if (a.conv) return;
      var c = w.byId.clown;
      if (a.d.s === 0) {
        var r = moveTo(a, S.bossFront[0], S.bossFront[1], a.def.speed.walk, dt);
        if (r === 'moving') return;
        if (r === 'blocked') return true;
        a.d.s = 1;
        N.face(a, c ? c.x : S.bossFront[0], c ? c.z : S.bossFront[1] - 2, 1);
        if (c && c.active && N.dist2(a, c) < 7 && N.converseWith(a, c, w, 'duck_clown_1')) { a.d.s = 1; N.wait(a, 3); return; }
        N.say(a, 'duck_ask_pay', { prio: 1 }); N.wait(a, 5);
        return;
      }
      if (!N.waiting(a)) { N.angerAdd(a, 20); N.say(a, 'duck_ask_pay_2', { prio: 1 }); return true; }
    }
  };
  var countTill = {
    id: 'countTill', cd: 90,
    score: function (a) { return N.onCd(a, 'countTill') ? 0 : 0.42; },
    start: function (a) { a.d.s = 0; },
    tick: function (a, w, dt) {
      if (a.d.s === 0) {
        var r = moveTo(a, S.duckTill[0], S.duckTill[1], a.def.speed.walk, dt);
        if (r === 'moving') return;
        if (r === 'blocked') return true;
        a.d.s = 1; a.pose = 'eat';
        N.say(a, 'duck_3k', { prio: 0 }); N.wait(a, N.rr(8, 14));
        return;
      }
      a.pose = 'eat';
      return !N.waiting(a);
    }
  };
  var askMj = {
    id: 'askMj', cd: 50, commit: 1.5,
    score: function (a, w) {
      if(NS.modes.state().night&&NS.modes.state().run.links.duck>0)return 0;
      if (w.hidden || w.hunt || N.onCd(a, 'askMj') || a.anger < 30 || N.wallet() < 2) return 0;
      return N.dist(a, w.P.x, w.P.z) < 7 && w.los(a.x, a.z, w.P.x, w.P.z) ? 0.85 : 0;
    },
    start: function (a) { a.d.s = 0; },
    tick: function (a, w, dt) {
      if (a.anger < 30) return true;                                     // 已经拿到辣条
      if (a.d.s === 0) {
        var r = seenMove(a, w, a.def.speed.walk, dt);
        if (!r || r === 'blocked' || a.actT > 7) { a.st.refused = 1; N.angerAdd(a, 15); return true; }
        if (canGrab(a, w, 2.0)) {
          a.d.s = 1; a.d.t = w.time;
          N.face(a, w.P.x, w.P.z, 1);
          N.say(a, 'duck_ask_mj', { prio: 2, force: true });
          a.onPaid = function () { if(NS.modes.state().night)NS.modes.nights.link('duck',1);N.angerAdd(a, -100); N.relAdd(a, 'mj', 20); N.say(a, 'duck_paid', { prio: 1 }); a.st.refused = 0; };
          offerPay(a, w, 2, '<b>E</b> 给鸭子 2 包棍母辣条');
        }
        return;
      }
      N.face(a, w.P.x, w.P.z, Math.min(1, dt * 4));
      if (w.time - a.d.t > 9 || N.dist(a, w.P.x, w.P.z) > 5) { revokePay(a); a.st.refused = 1; N.angerAdd(a, 25); return true; }
    },
    stop: function (a) { revokePay(a); }
  };
  var duckChase = {
    id: 'chase', cd: 40, commit: 2,
    score: function (a, w) {
      if (w.hidden || w.hunt) return 0;
      if(NS.modes.state().night&&(NS.modes.state().run.links.duck>0 || w.agents.some(function(other){return other!==a&&other.st.pursuing;})))return 0;
      if (a.act === duckChase) return a.actT < 14 ? 0.9 : 0;          // 追到一半别被自己打断
      return a.st.refused && !N.onCd(a, 'chase') ? 0.9 : 0;
    },
    start: function (a,w) {
      a.st.refused=0;a.alert=true;
      var shift=NS.modes.state().night;
      if(shift){a.st.intent='举起欠薪单';w.emit('pursuit:warn',{id:a.id,x:a.x,z:a.z,target:a.targetId||'mj'});}
      N.say(a,'duck_angry',{prio:2,force:!shift});
    },
    stop:function(a){a.st.intent='';a.alert=false;},
    tick: function (a, w, dt) {
      if(NS.modes.state().night){
        if(a.actT<1.65){a.pose='talk';return;}
        a.st.intent='追讨垫款';
      }
      var r = seenMove(a, w, a.def.speed.run, dt);
      a.pose = 'chase'; a.alert = true;
      if (!r) return true;
      if (canGrab(a, w, 0.9)) {
        if(NS.modes.state().night){N.hurt(a.targetId||'mj','duck',10,0,0);NS.market.noise(a.x,a.z,10,4,'wages');}
        else N.catchPlayer(a);
        return true;
      }
      if (a.actT > 14) return true;
    }
  };
  /* 开场两分钟里的讨薪：追着老板走到卖场里当面要工资条（不是站在办公室里自言自语） */
  var wageRun = confrontAct('wageRun', 'clown', 'duck_clown_1', 55);
  D.chars.duck = {
    name: '大禹治水鸭', model: 'duck', voice: true,
    sense: { sight: 6.5, fov: 2.4, wallMul: 0.55, minHear: 2, crouchMul: 0.6 },
    think: 0.45, loco: 'walk', speed: { walk: 1.35, run: 2.9 }, calm: 1.0,
    actions: [duckChase, askMj, wageRun, seekBoss, countTill, roamAct('roam', nodesOf(['dock', 'corridor', 'cashier']), { score: 0.25 }), idleAct(0.05, [2, 5])],
    onSpawn: function (a) { a.st.stage = a.st.stage || 'in'; },
    onEvent: function (a, ev) {
      if (ev === 'wage:settle') { N.angerAdd(a, 30); N.say(a, 'duck_salary', { prio: 1 }); }
      else if (ev === 'task:done') N.angerAdd(a, 6);
    }
  };

  /* ================= 顾客流程（灭霸 / 钢铁侠 / 奇异博士共用） ================= */
  function shopShelves(w) {
    var all = M.shelves || [];
    var ok = all.filter(function (s) { return (s.zone === 'fresh' || s.zone === 'frozen') && (!w.market || w.market.itemState(s.id) === 'ok'); });
    return ok.length ? ok : all;
  }
  function queueIndex(a, w) {
    var n = 0;
    w.agents.forEach(function (b) { if (b !== a && b.active && (b.st.stage === 'queue' || b.st.stage === 'pay')) n++; });
    return Math.min(n, S.queue.length - 1);
  }
  function customerActs(cfg) {
    return [
      { id: 'enter', commit: 1.5, score: function (a) { return (a.st.stage === 'out' || a.st.stage === 'in') ? 0.95 : 0; },
        start: function (a) {
          if (a.st.stage !== 'out') return;                      // 进门走到一半被打断：接着走完，别把人晾在原地
          a.visible = true; a.active = true; a.x = S.doorOut[0]; a.z = S.doorOut[1]; a.yaw = Math.PI; a.st.stage = 'in';
        },
        tick: function (a, w, dt) { if (moveTo(a, S.doorIn[0], S.doorIn[1], a.def.speed.walk, dt) === 'moving') return; a.st.stage = 'shop'; return true; } },
      { id: 'shop', quiet: true, score: function (a) { return a.st.stage === 'shop' ? 0.7 : 0; },
        start: function (a, w) { a.d.s = N.pick(shopShelves(w)); a.d.said = 0; a.d.left = 1; },
        tick: function (a, w, dt) {
          var s = a.d.s; if (!s) { a.st.stage = 'queue'; return true; }
          var r = moveTo(a, s.stand[0], s.stand[1], a.def.speed.walk, dt);
          if (r === 'moving') return;
          if (r === 'blocked') { a.st.stage = 'queue'; return true; }
          a.yaw = s.yaw;
          if (!a.d.said) { a.d.said = 1; N.say(a, N.pick(cfg.shop), { prio: 0 }); N.wait(a, N.rr(2.5, 5)); return; }
          if (N.waiting(a)) return;
          a.cart.push(s.id);
          if (a.d.left > 0) {                                   // 再逛一个货架：顾客在店里待够久，玩家才看得见、也才有时间被找上门
            a.d.left--;
            var rest = shopShelves(w).filter(function (x) { return x !== s; });
            a.d.s = rest.length ? N.pick(rest) : null; a.d.said = 0;
            return;
          }
          a.st.stage = 'queue'; return true;
        } },
      { id: 'queue', score: function (a) { return a.st.stage === 'queue' ? 0.75 : 0; },
        start: function (a, w) { a.d.i = queueIndex(a, w); a.d.said = 0; },
        tick: function (a, w, dt) {
          var q = S.queue[a.d.i] || S.queue[0], r = moveTo(a, q[0], q[1], a.def.speed.walk, dt);
          if (r === 'moving') return;
          if (!a.d.said && r === 'arrived') { a.d.said = 1; N.say(a, cfg.queue, { prio: 0 }); }
          a.st.stage = 'pay'; return true;
        } },
      { id: 'pay', commit: 1, score: function (a) { return a.st.stage === 'pay' ? 0.8 : 0; },
        start: function (a, w) { a.d.t = w.time; N.face(a, S.cashier[0], S.cashier[1], 1); },
        tick: function (a, w) {
          var m = w.market;
          if (m && m.manned()) {
            var total = 0;
            a.cart.forEach(function (id) { if (shelfById[id]) total += shelfById[id].price; });
            N.say(a, cfg.pay, { prio: 1 });
            m.sale(a.id, total, a.cart.slice());
            a.cart = []; a.st.stage = 'leave'; return true;
          }
          if (w.time - a.d.t > 24) { N.angerAdd(a, cfg.angryN || 25); N.say(a, cfg.angry, { prio: 1 }); a.st.stage = 'leave'; return true; }
        } },
      { id: 'leave', score: function (a) { return a.st.stage === 'leave' ? 0.85 : 0; },
        start: function (a) { a.d.s = 0; },
        tick: function (a, w, dt) {
          if (a.d.s === 0) { if (moveTo(a, S.doorIn[0], S.doorIn[1], a.def.speed.walk, dt) === 'moving') return; a.d.s = 1; return; }
          if (moveTo(a, S.doorOut[0], S.doorOut[1], a.def.speed.walk, dt) === 'moving') return;
          leaveStore(a, w, N.rr(cfg.back[0], cfg.back[1]));
          return true;
        } }
    ];
  }
  function customerSpawn(a, w) { a.st.stage = a.st.stage || 'out'; a.st.backAt = a.st.backAt || 0; }

  /* ================= 灭霸：特殊顾客（打响指 / 被欺负 / 可收买） ================= */
  var snap = {
    id: 'snap', cd: 90, commit: 3.2,
    score: function (a, w) { return a.anger >= 70 && !N.onCd(a, 'snap') && a.st.stage !== 'out' && !w.hidden ? 1 : 0; },
    start: function (a, w) { a.pose = 'snap'; N.say(a, 'thanos_snap_warn', { prio: 3, force: true }); w.emit('npc:anger', { id: 'thanos' }); },
    tick: function (a, w, dt) {
      a.pose = 'snap';
      if (a.actT >= 2.4 && !a.d.done) {
        a.d.done = 1;
        if (w.market) w.market.vanishNear(a.x, a.z, 3, 'thanos');
        N.say(a, 'thanos_snap_done', { prio: 2 });
        N.angerAdd(a, -50);
      }
      return a.actT > 3.2;
    }
  };
  var bully = {
    id: 'bully', commit: 2,
    score: function (a) { return a.st.bullied && a.st.stage !== 'out' ? 1 : 0; },
    start: function (a) { a.d.s = 0; },
    stop: function (a) { a.st.bullied = 0; },
    tick: function (a, w, dt) {
      if (a.d.s === 0) { if (moveTo(a, S.doorIn[0], S.doorIn[1], a.def.speed.run, dt) === 'moving') return; a.d.s = 1; return; }
      if (moveTo(a, S.doorOut[0], S.doorOut[1], a.def.speed.run, dt) === 'moving') return;
      a.st.bullied = 0;
      leaveStore(a, w, N.rr(180, 260));
      return true;
    }
  };
  var thanosActs = customerActs({ shop: ['thanos_shop_1', 'thanos_shop_2'], queue: 'thanos_queue', pay: 'thanos_pay', angry: 'thanos_queue', angryN: 30, back: [150, 240] });
  thanosActs.unshift(snap, bully);  D.chars.thanos = {
    name: '灭霸', model: 'thanos', voice: true,
    sense: { sight: 6, fov: 2.4, wallMul: 0.6, minHear: 2 }, think: 0.45, loco: 'walk', speed: { walk: 1.2, run: 2.6 }, calm: 0.25,   // 灭霸记仇：怒气消得慢
    actions: thanosActs,
    onSpawn: function (a, w) {
      customerSpawn(a, w);
      N.addInt(a, {
        key: 'E',
        near: function () { return a.active && N.dist(a, w.P.x, w.P.z) < 1.8; },
        enabled: function () { return a.active && a.st.stage !== 'out' && !a.conv && a.anger < 40; },
        label: function () { return '<b>E</b> 碰一下无限手套'; },
        act: function () { N.say(a, N.rnd() < 0.5 ? 'thanos_glove' : 'thanos_glove_credit', { prio: 2, force: true }); N.angerAdd(a, 12); }
      });
      N.addInt(a, {
        key: 'E',
        near: function () { return a.active && N.dist(a, w.P.x, w.P.z) < 2.2; },
        enabled: function () { return a.active && a.st.stage !== 'out' && !a.conv && a.anger >= 40; },
        label: function () { return '<b>E</b> 给他 3 包棍母辣条（手里 ' + N.wallet() + ' 包）'; },
        act: function () {
          if (!N.pay(3, 'thanos')) { N.say(a, 'thanos_glove', { prio: 1 }); return; }
          N.angerAdd(a, -100); N.relAdd(a, 'mj', 30); N.cd(a, 'snap', 120);
          N.say(a, 'thanos_glove_drop', { prio: 2, force: true });
        }
      });
    },
    onEvent: function (a, ev, d) {
      if (ev === 'antman:rumor' && !N.onCd(a, 'rumor')) { N.cd(a, 'rumor', 40); N.say(a, 'thanos_ask_antman', { prio: 1 }); }
      else if (ev === 'antman:cameo') N.say(a, 'thanos_antman_nervous', { prio: 2, force: true });
      else if (ev === 'item:broken' && d.by !== 'thanos') N.angerAdd(a, 8);
    }
  };

  /* ================= 钢铁侠：技术型顾客 ================= */
  var bribe = {
    id: 'bribe', cd: 200, commit: 1,
    score: function (a, w) {
      var t = w.byId.thanos;
      if (!t || !t.active || t.anger < 60 || N.onCd(a, 'bribe') || a.st.stage === 'out' || N.dist2(a, t) > 8 || !w.los(a.x, a.z, t.x, t.z)) return 0;
      if (a.st.bribeEp !== t.st.ep) { a.st.bribeEp = t.st.ep; a.st.bribeOk = N.rnd() < 0.5; }   // 灭霸每次发火，他只有一半概率出手劝
      return a.st.bribeOk ? 0.95 : 0;
    },
    start: function (a, w) { N.converseWith(a, w.byId.thanos, w, 'iron_thanos_bribe'); },
    tick: function (a) { return !a.conv && a.actT > 1.5; }
  };
  var repair = {
    id: 'repair', cd: 15, commit: 2,
    score: function (a, w) {
      if (a.st.stage === 'out' || w.hunt || !w.market) return 0;
      if (a.act === repair && a.actT < 45) return 0.88;                 // 修到一半别被自己打断
      if (a.st.fixReq && w.market.broken(a.st.fixReq)) return 0.88;
      return a.rel.mj >= 30 && w.market.firstBroken() ? 0.6 : 0;
    },
    start: function (a, w) { a.d.f = a.st.fixReq || w.market.firstBroken(); a.d.s = 0; a.st.fixReq = null; },
    tick: function (a, w, dt) {
      var f = a.d.f;
      if (!f || !w.market.broken(f)) return true;
      var p = w.market.facPos(f); if (!p) return true;
      if (a.d.s === 0) {
        if (moveTo(a, p.x, p.z, a.def.speed.walk, dt) === 'moving') return;
        a.d.s = 1; N.say(a, 'iron_jarvis_cmd', { prio: 1 }); N.wait(a, 6);
        return;
      }
      a.pose = 'repair';
      if (!N.waiting(a)) { w.market.repair(f, 'ironman'); N.say(a, 'iron_repair', { prio: 2 }); return true; }
    }
  };
  var ironActs = customerActs({ shop: ['iron_shop'], queue: 'iron_jarvis_cmd', pay: 'iron_shop', angry: 'iron_jarvis_no', back: [150, 230] });
  ironActs.unshift(bribe, repair, confrontAct('tease', 'thanos', 'iron_thanos_1', 50));
  D.chars.ironman = {
    name: '钢铁侠', model: 'ironman', voice: true,
    sense: { sight: 7, fov: 2.4, wallMul: 0.6, minHear: 2 }, think: 0.45, loco: 'walk', speed: { walk: 1.35, run: 2.8 }, calm: 1.5,
    actions: ironActs,
    onSpawn: function (a, w) {
      customerSpawn(a, w);
      N.addInt(a, {
        key: 'E',
        near: function () { return a.active && N.dist(a, w.P.x, w.P.z) < 2.2; },
        enabled: function () { return a.active && a.st.stage !== 'out' && !a.conv && !!w.market && !!w.market.firstBroken(); },
        label: function () { return '<b>E</b> 请他修设施（2 包棍母辣条）'; },
        act: function () {
          if (!N.pay(2, 'repair')) { N.say(a, 'iron_offer', { prio: 1 }); return; }
          a.st.fixReq = w.market.firstBroken();
          N.cd(a, 'repair', 0);
          N.say(a, 'iron_offer', { prio: 1 });
        }
      });
      N.addInt(a, {
        key: 'E', posY: 1.45, prio: 1,
        near: function () { return a.active && N.dist(a, w.P.x, w.P.z) < 2.4; },
        enabled: function () { return a.active && a.st.stage !== 'out' && !a.conv && !N.onCd(a, 'flash') && (!w.market || !w.market.firstBroken()); },
        label: function () { return '<b>E</b> 请他开强光引开追兵（2 包棍母辣条）'; },
        act: function (actor) {
          var source=actor||w.P;
          if (!N.pay(2, 'flash')) { N.say(a, 'iron_jarvis_no', { prio: 1 }); return; }
          N.cd(a, 'flash', 25);
          N.say(a, 'iron_repair', { prio: 2, force: true });
          if (NS.audio && NS.audio.bossShockwave) NS.audio.bossShockwave();
          if (NS.npc && NS.npc.stunNearby) NS.npc.stunNearby(source.x,source.z,14,4.5);
          if (NS.modes && NS.modes.stunEnemies) NS.modes.stunEnemies(4.5);
          w.emit('iron:flash',{x:source.x,z:source.z});
        }
      });
    }
  };

  /* ================= 奇异博士：空间异常型中立 NPC ================= */
  var SAFE = nodesOf(['lounge', 'dock', 'frozen', 'warehouse', 'cashier']);
  var portal = {
    id: 'portal', cd: 60, commit: 2,
    score: function (a, w) {
      if (a.st.stage === 'out' || N.onCd(a, 'portal') || w.hidden) return 0;
      if (a.st.portalReq) return 0.9;
      var H = w.hunt;
      if (H && !H.exec && H.state === 'chase' && N.dist(a, w.P.x, w.P.z) < 6) {
        if (a.st.rollFor !== H) { a.st.rollFor = H; a.st.rollOk = N.rnd() < 0.35; }      // 每轮猎杀只掷一次骰子
        return a.st.rollOk ? 0.92 : 0;
      }
      return 0;
    },
    start: function (a, w) {
      var H = w.hunt, hp = H ? H.h.group.position : null, best = null, bs = -1;
      a.st.portalReq = 0;
      SAFE.forEach(function (n) {
        var p = w.node(n); if (!p) return;
        if (Math.hypot(p.x - w.P.x, p.z - w.P.z) < 5) return;
        var s = hp ? Math.hypot(p.x - hp.x, p.z - hp.z) : N.rnd() * 10;
        if (s > bs) { bs = s; best = p; }
      });
      if (!best) return;
      N.say(a, 'strange_portal', { prio: 2, force: true });
      w.portal(a, best.x, best.z, { dur: 18 });
    },
    tick: function (a) { return a.actT > 2; }
  };
  var strangeActs = customerActs({ shop: ['strange_shop'], queue: 'strange_anomaly', pay: 'strange_thanks', angry: 'strange_worldline', back: [160, 250] });
  strangeActs.unshift(portal, confrontAct('tease', 'thanos', 'strange_thanos_1', 50));
  D.chars.strange = {
    name: '奇异博士', model: 'strange', voice: true,
    sense: { sight: 7, fov: 2.4, wallMul: 0.6, minHear: 2 }, think: 0.45, loco: 'walk', speed: { walk: 1.25, run: 2.6 }, calm: 1.5,
    actions: strangeActs,
    onSpawn: function (a, w) {
      customerSpawn(a, w);
      a.st.anomAt = w.time + N.rr(50, 90);
      N.addInt(a, {
        key: 'E',
        near: function () { return a.active && N.dist(a, w.P.x, w.P.z) < 2.2; },
        enabled: function () { return a.active && a.st.stage !== 'out' && !a.conv && !N.onCd(a, 'portal'); },
        label: function () { return '<b>E</b> 请他开传送门（2 包棍母辣条）'; },
        act: function () {
          if (!N.pay(2, 'portal')) { N.say(a, 'strange_portal_cost', { prio: 1 }); return; }
          a.st.portalReq = 1;
        }
      });
    },
    onEvent: function (a, ev, d) {
      if (ev === 'portal:use' && d.by === 'strange') { N.say(a, 'strange_worldline', { prio: 2 }); a.st.stage = 'leave'; }
    }
  };
  /* 空间异常：把场上另外两个角色的位置对调 */
  function anomaly(a, w) {
    if (a.st.stage === 'out' || w.hunt || a.conv || w.time < (a.st.anomAt || 0)) return;
    a.st.anomAt = w.time + N.rr(80, 140);
    var c = w.agents.filter(function (b) {
      return b !== a && b.active && b.visible && !b.conv && b.st.stage !== 'out' && b.id !== 'clown' && b.id !== 'antman' && N.dist(b, w.P.x, w.P.z) > 2;
    });
    if (c.length < 2) { N.say(a, 'strange_anomaly', { prio: 1 }); return; }
    var x = c.splice((N.rnd() * c.length) | 0, 1)[0], y = c[(N.rnd() * c.length) | 0];
    var tx = x.x, tz = x.z;
    x.x = y.x; x.z = y.z; y.x = tx; y.z = tz;
    x.path = y.path = null; x.d = {}; y.d = {};
    N.say(a, 'strange_anomaly', { prio: 2, force: true });
    w.emit('npc:anomaly', { by: 'strange', a: x.id, b: y.id });
  }

  /* ================= 蚁人：隐藏事件角色（不进货表） ================= */
  var antHide = {
    id: 'hide', quiet: true, stick: 0.3,
    score: function (a, w) { return a.st.found ? 0 : (w.byId.thanos && w.byId.thanos.active ? 0.9 : 0); },   // 被玩家发现后让位给 antRun（否则 stick 加成会一直压住它）
    start: function (a) { a.pose = 'hide'; a.d.said = 0; },
    tick: function (a, w, dt) {
      var t = w.byId.thanos; if (!t || !t.active) return true;
      var bx = t.x - Math.sin(t.yaw) * 0.5, bz = t.z - Math.cos(t.yaw) * 0.5;      // 跟在灭霸身后半米
      var d = Math.hypot(bx - a.x, bz - a.z);
      if (d > 0.15) moveTo(a, bx, bz, Math.min(3.2, d / Math.max(dt, 0.016)), dt);
      a.pose = 'hide'; a.yaw = t.yaw;
      if (!a.d.said && !w.hidden && N.dist(a, w.P.x, w.P.z) < 2.6) { a.d.said = 1; N.say(a, 'antman_porridge', { prio: 2 }); }
    }
  };
  var antRun = {
    id: 'run', commit: 4,
    score: function (a) { return a.st.found ? 1.2 : 0; },
    start: function (a, w) { N.say(a, 'antman_msg', { prio: 3, force: true }); w.emit('antman:cameo', { by: 'antman', x: a.x, z: a.z }); D.antDone = true; },
    tick: function (a, w, dt) {
      var t = w.byId.thanos; if (!t) return true;
      if (moveTo(a, t.x, t.z, a.def.speed.run, dt) === 'moving' && a.actT < 4) return;
      w.despawn(a.id);                       // 跑回灭霸身体里
      return true;
    }
  };
  D.chars.antman = {
    name: '蚁人', model: 'antman', voice: true,
    sense: { sight: 3, fov: 6.28, wallMul: 1, minHear: 0 }, think: 0.3, loco: 'walk', speed: { walk: 1.6, run: 3.2 }, calm: 2,
    actions: [antRun, antHide],
    onSpawn: function (a, w) {
      N.addInt(a, {
        key: 'E', posY: 0.45,
        near: function () { return a.active && N.dist(a, w.P.x, w.P.z) < 1.7; },
        enabled: function () { return a.active && !a.st.found; },
        label: function () { return '<b>E</b> 凑近看那个小人影'; },
        act: function () { a.st.found = 1; }
      });
    }
  };
  function antmanCheck(w) {
    if (D.antDone || w.byId.antman || D.rumor < 1 || w.hunt) return;
    var t = w.byId.thanos;
    if (!t || !t.active || t.st.stage === 'out') return;
    var a = w.spawn('antman', { x: t.x + 0.4, z: t.z + 0.4, yaw: t.yaw });
    if (a) w.emit('antman:spawn', { x: a.x, z: a.z });
  }

  /* ================= 小丑：老板 / 幕后 Boss ================= */
  /* 巡视路线：办公室 → 卸货区（顺便给货车打广告）→ 卖场一圈 → 回办公室 */
  var ROUND = ['of1', 'h_11', 'h_13', 'dk1', 'h_13', 'h_11', 's9_0', 's9_2', 's6_2', 's6_4', 'en1', 'sv0', 'dn3',
    's11_4', 's11_0', 's8_2', 's6_2', 's4_2', 's2_0', 'h_2', 'h_11', 'of1'];
  var desk = {
    id: 'desk', quiet: true, stick: 0.3,
    score: function (a, w) {
      if (NS.modes && NS.modes.clownControlled && NS.modes.clownControlled()) return 0;
      return w.market && w.market.domainOn() ? 0 : 0.5;
    },
    start: function (a) { N.wait(a, N.rr(8, 16)); },
    tick: function (a, w, dt) {
      if (NS.modes && NS.modes.clownControlled && NS.modes.clownControlled()) return true;
      if (Math.hypot(a.x - S.bossDesk[0], a.z - S.bossDesk[1]) > 0.5) { moveTo(a, S.bossDesk[0], S.bossDesk[1], a.def.speed.walk, dt); return; }
      a.yaw += N.angDiff(0, a.yaw) * Math.min(1, dt * 3);                 // 面朝办公室门口
      return !N.waiting(a);
    }
  };
  var round = {
    id: 'round', quiet: true, cd: 170,
    score: function (a, w) {
      if (NS.modes && NS.modes.clownControlled && NS.modes.clownControlled()) return 0;
      return w.time < 140 || w.hunt || N.onCd(a, 'round') || (w.market && w.market.domainOn()) ? 0 : 0.6;
    },
    start: function (a) { a.d.i = 0; a.d.said = 0; a.d.hi = 0; },
    tick: function (a, w, dt) {
      if (NS.modes && NS.modes.clownControlled && NS.modes.clownControlled()) return true;
      if (a.d.i >= ROUND.length) return true;
      var name = ROUND[a.d.i], p = w.node(name);
      if (!p) { a.d.i++; return; }
      var r = moveTo(a, p.x, p.z, a.def.speed.walk, dt);
      if (r === 'moving') return;
      a.d.i++;
      if (r === 'blocked') return;
      if (name === 'dk1' && !a.d.said) { a.d.said = 1; N.say(a, 'clown_van_ad', { prio: 1, filter: 'speaker' }); }
      if (!a.d.hi && N.seesPlayer(a, w) && N.dist(a, w.P.x, w.P.z) < 4) { a.d.hi = 1; N.say(a, 'clown_friend', { prio: 1 }); }
    }
  };
  var bossAct = {
    id: 'boss', commit: 2,
    score: function (a, w) {
      if (NS.modes && NS.modes.clownControlled && NS.modes.clownControlled()) return 1.5;
      return w.market && w.market.domainOn() ? 1 : 0;
    },
    start: function (a) {
      if (NS.modes && NS.modes.clownControlled && NS.modes.clownControlled()) return;
      if (Math.hypot(a.x - S.bossStand[0], a.z - S.bossStand[1]) > 12) { a.x = S.bossStand[0]; a.z = S.bossStand[1]; a.path = null; }   // 老板直接出现在卖场
      N.say(a, 'clown_boss_taunt_1', { prio: 3, force: true });
    },
    tick: function (a, w, dt) {
      if (NS.modes && NS.modes.clownControlled && NS.modes.clownControlled()) {
        return NS.modes.tickClown(a, w, dt, moveTo, N);
      }
      if (!w.market || !w.market.domainOn()) return true;
      if (Math.hypot(a.x - S.bossStand[0], a.z - S.bossStand[1]) > 0.6) { moveTo(a, S.bossStand[0], S.bossStand[1], a.def.speed.run, dt); return; }
      N.face(a, S.food[0], S.food[1], Math.min(1, dt * 4));
    }
  };
  /* 开场两分钟：老板亲自走到收银区派活（第一份工作就是收银，台词当面说比电话里清楚）。
     坐标读 S.dispatchStand（收银台之间），没配就退回老板自己的站位。
     a.d.release 由导演在鸭子讨完薪之后写入；没人来讨薪就等 commit 到期自己回办公室。 */
  var dispatch = directorAct('dispatch', 75, {
    start: function (a) { a.d.s = 0; },
    tick: function (a, w, dt) {
      if (a.conv) return;                                    // 正被鸭子堵着：站着别动
      var stand = S.dispatchStand || S.bossStand;
      if (a.d.s === 0) {
        if (N.dist(a, w.P.x, w.P.z) <= 3.2) { a.d.s = 1; return; }   // 留出说话的距离：贴脸站着会挡住玩家看卖场的视线
        var r = moveTo(a, stand[0], stand[1], a.def.speed.walk, dt);
        if (r === 'moving') return;
        if (r === 'blocked') return true;
        a.d.s = 1;
        return;
      }
      N.face(a, w.P.x, w.P.z, Math.min(1, dt * 3));
      if (a.d.release) return true;
    }
  });
  D.chars.clown = {
    name: '小丑', model: 'clown', voice: true,
    sense: { sight: 9, fov: 3.0, wallMul: 0.7, minHear: 3 }, think: 0.6, loco: 'walk', speed: { walk: 1.2, run: 2.2 }, calm: 3,
    actions: [bossAct, dispatch, round, desk, idleAct(0.05, [3, 6])],
    onSpawn: function (a) { a.st.stage = a.st.stage || 'in'; }
  };

  /* ================= 达里奥：只留接口（原梗未核实，不编造行为与台词） ================= */
  D.chars.dario = {
    name: '达里奥', model: 'dario', voice: false, needsSource: true, hiddenByDefault: true,
    sense: { sight: 6, fov: 2.2, wallMul: 0.5, minHear: 2 }, think: 0.5, loco: 'walk', speed: { walk: 1.3, run: 2.6 }, calm: 1.5,
    actions: [idleAct(0.05, [3, 6])],
    onSpawn: function (a) { a.st.stage = a.st.stage || 'in'; }
  };

  /* ================= 出场时间表（单位：游戏内分钟） =================
     开场前 150 秒由 js/director.js 按现实时间接管（见 D.cast）；之后回到这张表。
     坐标一律取自 M.nodes / M.spots，不写死数字。 */
  function asCustomer(a) { a.st.stage = a.st.stage || 'out'; }
  function nodeOf(name) { return M.nodes[name]; }
  D.schedule = [
    { id: 'clown',    from: 0,   to: 360, at: S.bossDesk, yaw: 0 },
    { id: 'duck',     from: 40,  to: 335, at: nodeOf('dk2'),  yaw: -1.5708 },      // 卸货区
    { id: 'lecturer', from: 60,  to: 345, at: nodeOf('s11_2'), yaw: 1.5708 },      // 生鲜区
    { id: 'thanos',   from: 70,  to: 348, at: S.doorOut, yaw: 3.1416, init: asCustomer },
    { id: 'ironman',  from: 100, to: 348, at: S.doorOut, yaw: 3.1416, init: asCustomer },
    { id: 'poodle',   from: 120, to: 350, at: nodeOf('s11_0'), yaw: -1.5708 },     // 冷冻区
    { id: 'strange',  from: 150, to: 348, at: S.doorOut, yaw: 3.1416, init: asCustomer }
  ];

  /* ================= 开场导演的节目单（js/director.js 读；单位：现实秒） =================
     at 是「最早」发生时间，deadline 之前条件不满足就整段跳过——宁可少演一段，也不要一堆人同时开口。 */
  D.cast = [
    { id: 'boss_dispatch', at: 0.5,  deadline: 20,  voice: true,  entry: { clown: 'doorIn' } },
    { id: 'duck_wage',     at: 7,    deadline: 32,  voice: true,  entry: { duck: 'stock' } },
    { id: 'thanos_shop',   at: 26,   deadline: 44,  voice: false, entry: { thanos: 'doorOut' } },
    { id: 'iron_tease',    at: 36,   deadline: 64,  voice: true,  entry: { ironman: 'doorOut' }, after: ['thanos_shop'] },
    { id: 'strange_tease', at: 54,   deadline: 86,  voice: true,  entry: { strange: 'doorOut' }, after: ['thanos_shop'] },
    { id: 'jarvis_rebel',  at: 88,   deadline: 111, voice: true,  after: ['iron_tease'] },
    { id: 'poodle_unease', at: 104,  deadline: 118, voice: true,  entry: { poodle: 's11_0' } }
  ];
  D.directorWindow = 150;          // 现实秒：超过这个时间把出场权交还给 D.schedule

  /* ================= 对话后果：对话本身改变角色关系与行为 ================= */
  function pick(w, id) { return w.byId[id] || null; }
  D.convEffects = {
    iron_thanos_1: function (a, o, w) { var t = pick(w, 'thanos'); if (t) N.angerAdd(t, 18); D.rumor++; w.emit('antman:rumor', { by: 'ironman' }); },
    iron_thanos_2: function (a, o, w) { var t = pick(w, 'thanos'); if (t) N.angerAdd(t, 22); },
    strange_thanos_1: function (a, o, w) {                                  // 被奇异博士当面捉弄：一半概率忍气吞声跑了，一半概率当场发飙
      var t = pick(w, 'thanos'); if (!t) return;
      if (N.rnd() < 0.5) { N.angerAdd(t, 40); N.say(t, 'thanos_bullied', { prio: 2, force: true }); } else { N.angerAdd(t, 35); t.st.bullied = 1; }
    },
    iron_strange_1: function (a, o, w) { D.rumor++; w.emit('antman:rumor', { by: 'ironman' }); },
    iron_thanos_3: function (a, o, w) { D.rumor++; w.emit('antman:rumor', { by: 'ironman' }); },
    iron_thanos_bribe: function (a, o, w) { var t = pick(w, 'thanos'); if (t) { N.angerAdd(t, -100); N.relAdd(t, 'ironman', 25); N.cd(t, 'snap', 120); } },
    duck_clown_1: function (a, o, w) { var d = pick(w, 'duck'); if (d) N.angerAdd(d, 25); },
    duck_guard_1: function (a, o, w) { var d = pick(w, 'duck'); if (d) N.angerAdd(d, 15); },
    rocket_thanos_1: function (a, o, w) { var t = pick(w, 'thanos'); if (t) N.relAdd(t, 'rocket', -20); },
    duck_poodle_1: function (a, o, w) { var d = pick(w, 'duck'); if (d) N.angerAdd(d, 8); },
    strange_duck_1: function () {},
    lecturer_iron_1: function () {},
    lecturer_guard_1: function () {},
    guard_poodle_1: function () {}
  };

  /* ================= 每秒一次的全局逻辑 ================= */
  D.onTick = function (w) {
    var G = w.G, i, a;
    for (i = 0; i < w.agents.length; i++) {
      a = w.agents[i];
      if (!a.active) {
        if (a.keep && a.st.stage === 'out') {
          var s = schedOf(a.id);
          if (!s || G.min >= s.to) w.despawn(a.id);
          else if (w.time >= (a.st.backAt || 0)) { a.active = true; a.visible = true; a.st.stage = 'out'; }
        }
        continue;
      }
      if (a.id === 'strange') anomaly(a, w);
    }
    var t = w.byId.thanos;                                            // 灭霸：气到 40 以上又没人哄（付 3 包收买），越想越气，直到打响指
    if (t && t.active && t.st.stage !== 'out' && t.anger >= 40 && t.anger < 70 && !t.conv && !N.onCd(t, 'snap')) {
      if (!t.st.simmering) { t.st.simmering = 1; t.st.ep = (t.st.ep || 0) + 1; }   // ep：这是第几次发火
      t.st.simmer = (t.st.simmer || 0) + 1;
      if (t.st.simmer >= 3) { t.st.simmer = 0; N.angerAdd(t, 2); }
    } else if (t) { t.st.simmer = 0; if (t.anger < 40) t.st.simmering = 0; }
    antmanCheck(w);
  };

  NS.npcData = D;
})();
