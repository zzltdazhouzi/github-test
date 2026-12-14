/* 夜班 · 67超市：带班教练（新手引导）
   设计原则：
     · 只教「现在就用得上」的东西：一次一条，每条不超过一行，键帽 + 一句话。
     · 全程不锁操作、不暂停、不挡路——玩家任何时候都能直接去做正事。
     · 唯一硬效果：第一份工作在做带班期间不计时、不催、不扣钱（读地图、学按键不该被罚）。
     · 老手可跳过：开始菜单勾选 / ?skipTutorial=1 / 局内按 P。
     · 联机客人只跑本地提示，绝不写房主的剧情状态（G.flags）。
   引导进度放在 G.flags.coach 里，随检查点一起存取；不新建任何剧情状态机。 */
(function () {
  'use strict';
  var NS = (window.NS = window.NS || {});
  var M = NS.marketData || { jobs: [] };
  var host = null, el = null, elKeys = null, elText = null, elDots = null, elSkip = null;
  var local = null;                 // 客人端用的本地状态（不写 G.flags）
  var ORDER = [], STEP = {};

  /* ---------- 小工具 ---------- */
  function guest() { return !!(NS.net && NS.net.isGuestMatch()); }
  function G() { return host.G; }
  function P() { return host.P; }
  function state() {
    if (guest()) { if (!local) local = blank(); return local; }
    var f = G().flags;
    if (!f.coach) f.coach = blank();
    return f.coach;
  }
  function blank() {
    return { started: false, all: false, on: null, done: {}, wait: {}, t: {}, x0: null, z0: null, sprint: 0, shots: 0, reloaded: false, hunted: false };
  }
  function activeJob() {
    var js = NS.market && NS.market.jobs ? NS.market.jobs() : null;
    if (!js) return null;
    for (var i = 0; i < M.jobs.length; i++) { var j = M.jobs[i]; if (js[j.id] && js[j.id].state === 'active') return j; }
    return null;
  }
  function rocketNear(r) {
    var S = NS.Rocket && NS.Rocket.state ? NS.Rocket.state() : null;
    return !!(S && Math.hypot(S.x - P().x, S.z - P().z) < r);
  }
  function moved(s) { return s.x0 === null ? 0 : Math.hypot(P().x - s.x0, P().z - s.z0); }

  /* ---------- 步骤表 ---------- */
  function build() {
    var mk = function (id, o) { STEP[id] = o; ORDER.push(id); };
    mk('move', {
      keys: ['W', 'A', 'S', 'D'], text: '走动，鼠标转视角', max: 45,
      done: function (s) { return moved(s) >= 3; }
    });
    mk('sprint', {
      keys: ['Shift'], text: '按住跑起来（跑会耗体力，脚步声也更响）', after: ['move'], max: 45,
      tick: function (s, dt) { if (G().running) s.sprint = (s.sprint || 0) + dt; return s.sprint >= 0.9; }
    });
    mk('job', {
      keys: ['E'], after: ['move'], max: 900,
      gate: function () { return !!activeJob(); },
      text: function () {
        var j = activeJob();
        if (!j) return '等老板派活';
        if (j.kind === 'carry') return j.name + '：到后仓按 E 搬起货箱，送到货架按 E 放下';
        if (j.kind === 'clean') return j.name + '：走到污渍旁，按住 E 擦干净';
        if (j.kind === 'fix') return j.name + '：找到坏掉的设施，按住 E 修好';
        if (j.kind === 'serve') return j.name + '：站到收银台后，按 E 开工';
        return j.name;
      },
      done: function () { return !!NS.market && NS.market.workDone() >= 1; }
    });
    mk('wage', {
      keys: [], after: ['job'], max: 9,
      text: function () { return '工资用「棍母辣条」结算——唯一的货币，黑市和情报都靠它'; },
      done: function () { return false; }             // 纯讲解：到点自动过
    });
    mk('rocket', {
      keys: [], after: ['wage'], max: 45,
      text: function () { return '货架中间有只浣熊在跳舞放音乐——过去找它（不想找就跳过）'; },
      done: function () { return rocketNear(5.5); }
    });
    mk('feed', {
      keys: ['F', 'G'], after: ['rocket'], max: 45,
      gate: function () { return rocketNear(3.4); },
      text: function () { return '按 F 喂它辣条换情报；被追时按 G 请它救场'; },
      key: function (code, hit) { return hit && (code === 'KeyF' || code === 'KeyG'); }
    });
    mk('chase', {
      keys: ['T', 'F', 'C'], max: 40, maxWait: 1e9,
      gate: function (s) { return s.hunted; },
      text: function () { return '有人追来了：T 手电 · F 躲进货架 · C 蹲下'; },
      key: function (code, hit) { return code === 'KeyT' || (hit && code === 'KeyF'); },
      done: function (s) { return !!G().hide; }
    });
    mk('cctv', {
      keys: ['E'], after: ['chase'], max: 16, maxWait: 240,
      gate: function (s) { return s.hunted; },
      text: function () { return '监控室在后区通道南侧：看监控找盲区'; },
      done: function () { return !!G().cctvOpen; }
    });
    mk('gun', {
      keys: ['左键', 'R', 'V'], max: 45, maxWait: 1e9,
      gate: function () { var w = NS.weapons && NS.weapons.state ? NS.weapons.state() : null; return !!(w && w.unlocked); },
      text: function () { return '左键开火 · R 换弹 · V 切换 · U 放牛奶陷阱'; },
      done: function (s) { return s.shots >= 1 && s.reloaded; }
    });
  }

  /* ---------- 显示 ---------- */
  function show(step, s) {
    if (!el) return;
    if (!step) { el.classList.remove('on'); return; }
    var keys = step.keys || [];
    elKeys.innerHTML = '';
    keys.forEach(function (k) { var b = document.createElement('kbd'); b.textContent = k; elKeys.appendChild(b); });
    elText.textContent = typeof step.text === 'function' ? step.text() : step.text;
    elDots.innerHTML = '';
    ORDER.forEach(function (id) { var d = document.createElement('i'); if (s.done[id]) d.className = 'on'; elDots.appendChild(d); });
    el.classList.add('on');
  }

  /* 带班提示只在第一次用到对应操作时出现。七夜与快速班共享跳过、按键和存档。 */
  var nightHints={
    card:[['WASD','E'],'沿黄线到服务台，对准工牌再按 E。'],
    box:[['Tab','Shift'],'楼层图上方是后仓。空手时可以按住 Shift 跑。'],
    fill:[['E'],'抱箱子走得慢。对准苹果货架按住 E，等进度条走满。'],
    basketA:[['Z'],'按 Z 换目标，也可以和同事分头去拿。'],
    receipt:[['Q'],'接下来要选小票的去向。手机能翻到当班记录。'],
    tape:[['1–8','空格'],'进监控后切到对应画面，等时间码稳定再按空格。'],
    shelfA:[['T'],'手电打开后才能看清批号。记下斜线后面的数。'],
    claim:[['J'],'按 J 查看临时委托，Z 回到主工单。'],
    trip:[['T','F'],'听脚步辨方向。先绕过高货架，再到紫色躲藏点按 F。'],
    quiet:[['Ctrl','T'],'按住 Ctrl 蹲下，关掉手电。别在门口跑。'],
    supplyCold:[['Z'],'推车可带两箱。收货点和卸货点之间用 Z 切换。'],
    break:[['Tab'],'看好后仓和餐厅的位置，等会儿可能没空翻地图。']
  };
  function guideNight(s,dt){
    var m=NS.modes.state(),job=NS.modes.nights.focus(),id=job&&job.id,tip=id&&nightHints[id];
    if(m.act===2){id='rush';tip=[['Shift','E'],'去后仓围笼，等追兵绕远再按住 E。'];}
    if(m.act===3&&m.hasGun){id='counterplay';tip=[['左键','R'],'等老板露出破绽再反击。没奶弹时按 R。'];}
    if(!tip||s.done[id]||m.night.closed||m.boss.on||G().cctvOpen||G().phoneOpen||G().rulesOpen||G().hide||NS.modes.nights.choosing()){
      show(null);s.on=null;return;
    }
    s.t[id]=(s.t[id]||0)+dt;
    if(s.t[id]>7.6){s.done[id]=1;s.on=null;show(null);return;}
    if(s.on!==id||!el.classList.contains('on')){
      s.on=id;show({keys:tip[0],text:tip[1]},s);
    }
  }

  /* ---------- 主循环 ---------- */
  function update(dt) {
    if (!host || !host.G.started || host.G.over) { show(null); return; }
    var s = state();
    if (!s.started) {
      if (skipRequested()) { finish(true); return; }
      s.started = true; s.x0 = P().x; s.z0 = P().z;
    }
    if(NS.modes.state().night){if(s.all){show(null);return;}return guideNight(s,dt);}
    if (G().hunt) s.hunted = true;
    if (s.all) { show(null); return; }
    var changed = false;
    for (var i = 0; i < ORDER.length; i++) {
      var id = ORDER[i], st = STEP[id];
      if (s.done[id]) continue;
      var after = st.after || [], ready = true;
      for (var k = 0; k < after.length; k++) if (!s.done[after[k]]) ready = false;
      if (!ready) continue;
      if (st.gate && !st.gate(s)) {
        if (s.on === id) { s.on = null; changed = true; }
        s.wait[id] = (s.wait[id] || 0) + dt;
        if (s.wait[id] > (st.maxWait || 1e9)) { s.done[id] = 1; changed = true; }
        continue;
      }
      if (s.on !== id) { s.on = id; s.t[id] = 0; changed = true; }
      s.t[id] = (s.t[id] || 0) + dt;
      var fin = st.tick ? st.tick(s, dt) : (st.done ? st.done(s) : false);
      if (fin || s.t[id] > (st.max || 60)) { s.done[id] = 1; s.on = null; changed = true; }
      break;                                     // 一次只推进一条
    }
    if (ORDER.every(function (id) { return s.done[id]; })) { finish(false); return; }
    if (changed || s.on) show(STEP[s.on] || null, s);
  }

  function finish(skipped) {
    var s = state();
    s.all = true; s.on = null;
    if (!guest()) G().flags.tutorialDone = true;
    show(null);
    if (!skipped && host.toast) host.toast('带班结束。按 H 翻规则，按 N 开小地图。', 4200);
  }

  function skipRequested() {
    try {
      if (new URLSearchParams(location.search).get('skipTutorial') === '1') return true;
      var box = document.getElementById('opt-skip-coach');
      return !!(box && box.checked);
    } catch (e) { return false; }
  }

  /* 按 P / 点提示条上的「跳过」：先跳掉当前这一条，没有当前条就整条带班收掉。
     单条跳过只写 done，不写 all —— 后面的步骤（比如被追时的躲藏、拿枪）照旧会来。 */
  function skipOne() {
    if (!host || !host.G.started || host.G.over) return;
    var s = state();
    if (!s.started || s.all) { finish(true); return; }
    if (s.on) {
      var id = s.on;
      s.done[id] = 1; s.on = null;
      if (s.wait) s.wait[id] = 0;
      show(null);
      if (host.toast) host.toast('已跳过这一条指引（再按 P 收掉整条带班）', 2600);
      return;
    }
    finish(true);
  }

  /* 玩家按下的教学相关按键（game.js 的 onKey 转发：hit 表示真的打到了交互目标） */
  function onKey(code, hit) {
    if (!host || !host.G.started || host.G.over) return;
    if (code === 'KeyP') { if(NS.modes.state().night)finish(true);else skipOne();return; }
    var s = state();
    if (s.all) return;
    if (code === 'KeyR' && hit) s.reloaded = true;
    var st = STEP[s.on];
    if (st && st.key && st.key(code, hit)) { s.done[s.on] = 1; s.on = null; }
  }

  NS.onboarding = {
    init: function (h) {
      host = h;
      if (!ORDER.length) build();
      el = document.getElementById('coach');
      if (el) {
        elKeys = el.querySelector('.ck'); elText = el.querySelector('.ct'); elDots = el.querySelector('.cd');
        /* 提示条自带两个出口：按 P（或点左边那块）只跳当前这条；点 ✕ 全部一次收掉整条带班。
           老手不用回开始菜单翻勾选项。 */
        if (!elSkip) {
          elSkip = document.createElement('span');
          elSkip.className = 'cp';
          elSkip.innerHTML = '<b>P</b> 跳过';
          elSkip.title = '跳掉当前这条指引（后面的躲藏 / 拿枪提示还会照常出现）';
          elSkip.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); skipOne(); });
          el.appendChild(elSkip);
          var all = document.createElement('span');
          all.className = 'cp cc';
          all.textContent = '✕ 全部';
          all.title = '一次关掉整条带班提示';
          all.addEventListener('click', function (e) {
            e.preventDefault(); e.stopPropagation();
            if (host && host.G.started && !state().all) finish(true);
          });
          el.appendChild(all);
        }
      }
      NS.bus.on('weapon:fire', function () { if (host && host.G.started) state().shots = (state().shots || 0) + 1; });
      NS.bus.on('coach:key', function (d) { if (host && host.G.started) onKey(d.code, d.hit); });
    },
    update: update,
    onKey: onKey,
    skip: function () { if (host && host.G.started && !state().all) finish(true); },
    skipStep: skipOne,
    active: function () { var s = state(); return !!(host && host.G.started && !host.G.over && s.started && !s.all); },
    /* 第一份工作在做带班期间不计时 */
    jobProtected: function () { return this.active() && !!NS.market && NS.market.workDone() === 0; },
    state: state,
    stepId: function () { return state().on; },
    steps: function () { return ORDER.slice(); },
    /* 进度本身存在 G.flags.coach 里，检查点已经整体存取 flags；这里只在客人端需要时清掉本地副本 */
    reset: function () { local = null; }
  };
})();
