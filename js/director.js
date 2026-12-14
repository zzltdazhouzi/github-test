/* 夜班 · 67超市：开场登场导演
   —— 用现实对局时间（NS.time）、剧情状态与条件事件决定「谁在什么时候做什么」，
      取代过去按游戏内分钟数排的出场表（标准难度下灭霸要 210 秒才进门，和第一幕只演 2~3 分钟对不上）。
   节目单（时间、进场点）写在 js/npc-data.js 的 D.cast；这里只有机制与每一段的演法。
   硬规矩：
     · 只在故事模式第一幕、房主端、开场窗口内工作；其余情况把出场权交还给 D.schedule。
     · 同一时刻最多 2 段 NPC 对话；导演自己的台词间隔 ≥ 4.5 秒；语音通道忙就等，不硬插。
     · 每一段都有 deadline：条件迟迟不满足就整段跳过，绝不把一堆人同时塞到玩家脸上。
     · 每一段都是「角色自己走过去做一件事」，不是把角色刷在玩家面前。 */
(function () {
  'use strict';
  var NS = (window.NS = window.NS || {});
  var M = NS.marketData, S = M.spots;
  var host = null, st = null;

  var MIN_VOICE_GAP = 4.5, MAX_CONVS = 2;

  function cast() { return (NS.npcData && NS.npcData.cast) || []; }
  function windowSec() { return (NS.npcData && NS.npcData.directorWindow) || 150; }
  function now() { return NS.time ? NS.time.state.realSec : 0; }
  function elapsed() { return st && st.t0 >= 0 ? now() - st.t0 : 0; }
  function fresh() { return { v: 1, t0: -1, over: false, done: {}, skipped: {}, live: {}, lastVoiceAt: -99, log: [] }; }
  function note(id, ev, why) {
    if (!st) return;
    st.log.push({ t: Math.round(elapsed() * 10) / 10, id: id, ev: ev, why: why || '' });
    if (st.log.length > 80) st.log.shift();
  }

  function storyOpening() {
    var ms = NS.modes && NS.modes.state ? NS.modes.state() : null;
    if (!ms || !ms.active || ms.mode !== 'story' || ms.act !== 1 || ms.boss.on) return false;
    if (NS.net && NS.net.isGuestMatch()) return false;      // 客人只收房主同步过来的 NPC 状态
    return true;
  }
  function active() { return !!host && !!st && !st.over && storyOpening() && elapsed() < windowSec(); }

  /* 进场点：全部来自地图数据，不写死坐标 */
  function entryPoint(name) {
    if (name === 'doorIn') return S.doorIn;
    if (name === 'doorOut') return S.doorOut;
    if (name === 'stock') return S.stock;
    return (M.nodes && M.nodes[name]) || null;
  }
  function spawnEntry(cue) {
    var ids = Object.keys(cue.entry || {});
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i], p = entryPoint(cue.entry[id]);
      if (!p || NS.npc.get(id)) continue;
      var a = NS.npc.spawn(id, { x: p[0], z: p[1], yaw: cue.entry[id].indexOf('door') === 0 ? Math.PI : 0 });
      /* 导演带进场的人：交接给 D.schedule 之后也不许被时间表按「你还没到出场时间」清掉 */
      if (a) a.directorOwned = true;
    }
  }
  /* 按「对话」数而不是按「人」数：一段对话有两个人，按人数算一段就顶满上限，
     任何一段 NPC 闲聊都会把后面的节目单整段饿死。 */
  function activeConvs(w) {
    var seen = {}, n = 0;
    for (var i = 0; i < w.agents.length; i++) {
      var c = w.agents[i].conv;
      if (c && !seen[c]) { seen[c] = 1; n++; }
    }
    return n;
  }
  /* 导演自己的台词走 main 声道，NPC 之间的对白走 conv 声道，两条声道本来就各播各的；
     这里只看 main，否则一段 NPC 闲聊就能让整段节目单超时被跳过。 */
  function voiceBusy() {
    if (!NS.voice) return false;
    return !!(NS.voice.busy('main') || NS.voice.queued('main') > 0);
  }
  function voiceReady() {
    if (now() - st.lastVoiceAt < MIN_VOICE_GAP) return false;
    return !voiceBusy();
  }
  function markVoice() { st.lastVoiceAt = now(); }
  /* 角色可能还没刷出来、也可能已经离场：靠「见过没有」区分「再等等」和「这段演完了」 */
  function actor(w, L, id) { var a = w.byId[id]; if (a) L.seen = true; return a; }
  /* 开场只负责把灭霸气到「记仇」，不让他在玩家还在学走路的时候打响指 */
  function deferSnap(w) {
    var t = w.byId.thanos;
    if (t) t.cd.snap = Math.max(t.cd.snap || 0, w.time + 75);
  }
  /* 两位嘲讽者还没登场之前，灭霸不许结账走人：让他多逛一个货架 */
  function holdThanos(w) {
    var t = w.byId.thanos;
    if (!t || !t.active || t.st.stage !== 'leave') return;
    var list = cast();
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if ((c.id !== 'iron_tease' && c.id !== 'strange_tease') || st.done[c.id] || st.skipped[c.id] || elapsed() > c.deadline) continue;
      t.st.stage = 'shop';
      return;
    }
  }

  /* ================= 每一段怎么演 ================= */
  /* 嘲讽：等人自己走进门、灭霸还在店里，才走过去贴脸开腔；灭霸先走了这一段就作废 */
  function tease(w, L, id) {
    var a = actor(w, L, id), t = w.byId.thanos;
    if (!a) return !!L.seen;
    if (a.st.stage === 'out' || a.st.stage === 'in') return false;          // 还在门外：等他自己走进来
    if (!t || !t.active || t.st.stage === 'out' || t.st.stage === 'leave') return true;
    if (!L.forced) { L.forced = true; NS.npc.force(id, 'tease'); return false; }
    return !a.conv && a.actId !== 'tease';
  }

  var ACT = {
    /* 老板亲自走到卖场里派活：第一份工作的台词因此是当面说的。
       鸭子讨完薪（或这一段被跳过）之前，老板一直站在卖场里不走。 */
    boss_dispatch: {
      start: function (w) { if (w.byId.clown) NS.npc.force('clown', 'dispatch'); },
      tick: function (w) {
        var c = w.byId.clown;
        if (!c) return true;
        if (!st.done.duck_wage && !st.skipped.duck_wage) return false;
        c.d.release = 1;
        return true;
      },
      abort: function (w) { var c = w.byId.clown; if (c) c.d.release = 1; }
    },
    /* 大禹治水鸭追到卖场里，当面向老板要工资条 */
    duck_wage: {
      start: function (w) { if (w.byId.duck) NS.npc.force('duck', 'wageRun'); },
      tick: function (w, L) { var d = actor(w, L, 'duck'); return d ? (d.actId !== 'wageRun' && !d.conv) : !!L.seen; }
    },
    /* 灭霸进门 shopping（他自己的顾客流程会带着他逛货架、排队、结账） */
    thanos_shop: {
      start: function () {},
      tick: function (w, L) { var t = actor(w, L, 'thanos'); return t ? (t.st.stage !== 'out' && t.st.stage !== 'in') : !!L.seen; }
    },
    /* 钢铁侠进门后自己走到灭霸身边开嘲讽 */
    iron_tease: {
      start: function () {},
      tick: function (w, L) { return tease(w, L, 'ironman'); },
      abort: deferSnap
    },
    /* 奇异中专也来当面捉弄灭霸 */
    strange_tease: {
      start: function () {},
      tick: function (w, L) { return tease(w, L, 'strange'); },
      abort: deferSnap
    },
    /* 贾基巴的叛逆：钢铁侠下指令 → 正门自己滑开、灯闪一下 → 钢铁侠转头抱怨 */
    jarvis_rebel: {
      start: function (w, L) {
        if (!w.byId.ironman) return;
        NS.npc.say('ironman', 'iron_jarvis_cmd', { prio: 2, force: true });
        markVoice();
        L.at = now() + 1.4; L.step = 0;
      },
      tick: function (w, L) {
        var a = w.byId.ironman;
        if (!a || L.step === undefined) return true;
        var t = now();
        if (L.step === 0 && t >= L.at) {
          L.step = 1; L.at = t + 2.0;
          host.G.emptyDoorUntil = host.G.t + 3.4;            // 正门自己滑开（沿用店门「没人却开了」的同一套门控）
          if (host.A) { host.A.slide(); host.A.chime(); }
          if (host.flickerLights) host.flickerLights(1.6);
          if (host.toast) host.toast('正门自己滑开了——贾基巴没听指令。');
          if (host.emit) host.emit('jarvis:rebel', { by: 'ironman', x: a.x, z: a.z });
          return false;
        }
        if (L.step === 1 && t >= L.at) {
          L.step = 2;
          NS.npc.say('ironman', 'iron_jarvis_no', { prio: 3, force: true });
          markVoice();
          return true;
        }
        return false;
      }
    },
    /* 贵宾犬：在玩家背后、看不见的拐角哼两声再走开——只制造不安，不扑人 */
    poodle_unease: {
      start: function (w) { if (w.byId.poodle) NS.npc.force('poodle', 'unease'); },
      tick: function (w, L) { var p = actor(w, L, 'poodle'); return p ? (p.actId !== 'unease' && !p.conv) : !!L.seen; }
    }
  };

  function ready(cue) {
    var after = cue.after || [];
    for (var i = 0; i < after.length; i++) {
      if (!st.done[after[i]] && !st.skipped[after[i]]) return false;
    }
    if (cue.voice && !voiceReady()) return false;
    return true;
  }

  function update() {
    if (NS.nightEvents && NS.modes.state().night) { NS.nightEvents.tick(); return; }
    if (!active()) return;
    if (st.t0 < 0) { st.t0 = now(); note('director', 'start'); }
    var w = NS.npc.world(), list = cast(), e = elapsed();
    holdThanos(w);
    for (var i = 0; i < list.length; i++) {
      var cue = list[i], L = st.live[cue.id], fn = ACT[cue.id];
      if (st.done[cue.id] || st.skipped[cue.id] || !fn) continue;
      if (!L) {
        if (e < cue.at) continue;
        if (e > cue.deadline) { st.skipped[cue.id] = 1; note(cue.id, 'skip', 'deadline'); continue; }
        if (!ready(cue)) continue;
        if (cue.voice && activeConvs(w) >= MAX_CONVS) continue;
        L = st.live[cue.id] = {};
        spawnEntry(cue);
        fn.start(w, L);
        note(cue.id, 'start');
        if (cue.voice) markVoice();
        continue;
      }
      /* 已经开演但迟迟收不了尾：硬超时，避免把后面依赖它的段落一起卡死 */
      if (e > cue.deadline + 25) {
        if (fn.abort) fn.abort(w, L);
        st.done[cue.id] = 1; delete st.live[cue.id]; note(cue.id, 'done', 'timeout'); continue;
      }
      if (fn.tick(w, L)) { if (fn.abort) fn.abort(w, L); st.done[cue.id] = 1; delete st.live[cue.id]; note(cue.id, 'done'); continue; }
    }
  }

  NS.director = {
    init: function (h) { host = h; st = fresh(); if (NS.nightEvents) NS.nightEvents.init(h); },
    darkAt:function(x,z){return NS.nightEvents&&NS.nightEvents.darkAt(x,z);},
    situation:function(){return NS.nightEvents.describe();},
    update: update,
    active: active,
    elapsed: elapsed,
    windowSec: windowSec,
    state: function () { return st; },
    log: function () { return st ? st.log.slice() : []; },
    reset: function () { st = fresh(); },
    snapshot: function () {
      return st ? { v: 1, t0: st.t0, over: !!st.over, done: Object.assign({}, st.done), skipped: Object.assign({}, st.skipped),
        lastVoiceAt: st.lastVoiceAt } : null;
    },
    /* 旧存档没有导演数据：直接把开场窗口判为已过，交还给 D.schedule，不重播。 */
    restore: function (data) {
      st = fresh();
      if (!data || data.v !== 1) { st.over = true; return; }
      st.t0 = data.t0 >= 0 ? data.t0 : -1;      // -1 = 还没开演，等第一次 update 时打点
      st.over = !!data.over;
      st.done = Object.assign({}, data.done || {}); st.skipped = Object.assign({}, data.skipped || {});
      st.lastVoiceAt = data.lastVoiceAt || -99;
    }
  };
})();
