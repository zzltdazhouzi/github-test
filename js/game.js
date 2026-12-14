/* 夜班 · 主逻辑 */
window.NS.models.ready.then(function startGame() {
  'use strict';
  var NS = window.NS, THREE = window.THREE, A = NS.audio, S = NS.story;
  // 兼容兜底：确保大改版精简文案后任何旧模块读取 S 字段也不会报空指针
  S.intro = S.intro || ['今夜 67 超市换我当班。', '胖小丑老板脾气暴躁，搞砸了就准备跑路。'];
  S.boss = S.boss || {};
  S.hint = Object.assign({ blocked: '大门暂时锁死了！', noPower: '没电了！', exposed: '被盯上了！', hunt: '小心追兵！' }, S.hint || {});
  S.inventory = S.inventory || { warning: '收银台待命' };
  S.gates = S.gates || ['','',''];
  S.notes = S.notes || ['', '', ''];
  S.slip = S.slip || '';
  S.unknown = S.unknown || { front:[], customer:[], sink:[], rear:[], cctv:[], page:[], door:[], leave:[], count:[], watch:{} };
  S.customer = S.customer || { checkout: '结账！', pay: ['行了'] };
  S.chat = S.chat || [];
  S.needs = S.needs || {};
  S.boxes = S.boxes || ['空纸箱'];
  S.incident = S.incident || {};
  S.receipt = S.receipt || {};
  function makeShadowHuman(height) {
    return NS.makeHuman({ height: height || 2.0, skin: 0xbcbcbc, coat: 0x181b22, pants: 0x101216, apron: 0x1e6fd9 });
  }
  function $(id) { return document.getElementById(id); }
  $('start-intro').textContent = S.start.join(' ');
  S.checklist.forEach(function (text) {
    var li = document.createElement('li'); li.textContent = text; $('rules').querySelector('ol').appendChild(li);
  });
  if (NS.tex) NS.tex.loadImage('paper_old.jpg', function () {
    var bg = 'url("' + NS.tex.resolve('assets/tex/paper_old.jpg') + '") center/cover';
    $('rules').style.background = bg;
    $('note').style.background = bg;
  });
  function pick(a) { return a[(Math.random() * a.length) | 0]; }

  window.addEventListener('error', function (e) { $('err').textContent = 'ERR: ' + e.message; });

  /* ================= 渲染器 / 场景 ================= */
  var canvas = $('c');
  var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 200);
  camera.rotation.order = 'YXZ';
  scene.add(camera);
  function fit() {
    var w = window.innerWidth, h = window.innerHeight;
    var psx = SET.qual === 'psx', scale = psx ? Math.min(1, 480 / h) : 1;
    renderer.setPixelRatio(psx ? 1 : Math.min(window.devicePixelRatio || 1, SET.qual === 'high' ? 2 : 1.25));
    renderer.setSize(Math.round(w * scale), Math.round(h * scale), false);
    cctvRenderedAt = -Infinity;
    canvas.classList.toggle('psx', psx);
    fxT = 0;
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  var W = NS.buildWorld(scene, renderer), L = W.lights;
  /* 超市地图（js/market-data.js）：可行走矩形、区域、路点、门、躲藏点全部出自同一份语义数据。
     门的碰撞体在这里并入 W.colliders（按引用比较，之后绝不能克隆或替换）。 */
  var MKT = NS.marketData;
  var MKT_WALK = MKT.walk || [], MKT_DOORS = W.marketDoors || [], MKT_DOOR_COLS = MKT_DOORS.map(function (d) { return d.col; });
  MKT_DOORS.forEach(function (d) { if (W.colliders.indexOf(d.col) < 0) W.colliders.push(d.col); });
  var nav = NS.nav = NS.createNavigation((MKT.walkBase || []).concat(MKT_WALK), MKT.zones, W.colliders);
  var FOG_BASE = scene.fog ? scene.fog.density : 0.034;      // 雾的基准浓度由世界搭建决定，猎杀 / 压迫只是按比例加浓
  camera.add(L.flash); camera.add(L.flash.target);
  /* 手电阴影预热：第一次按 T 才把 castShadow 从 false 翻到 true，会让所有材质重编一遍带阴影的
     shader、再新建 512² 阴影贴图 —— 表现就是开局第一次开手电卡半秒。
     这里在开场菜单之前就用一次「几乎为 0 亮度 + 强制出一帧阴影」把程序和贴图都备好；
     之后 castShadow 恒定 true，开关手电只改亮度、只停/开阴影重绘（shadow.autoUpdate），
     不再触发任何 shader 重编。 */
  (function warmUpFlashShadow() {
    L.flash.castShadow = true;
    L.flash.shadow.autoUpdate = false;
    L.flash.shadow.needsUpdate = true;
    L.flash.intensity = 0.00001;
    camera.position.set(-6.6, 2.0, 12.9);
    camera.lookAt(-7.0, 2.05, 6);
    camera.updateMatrixWorld();
    try { renderer.compile(scene, camera); } catch (e) { }
    renderer.render(scene, camera);
    L.flash.intensity = 0;
    L.flash.shadow.needsUpdate = false;
  })();
  // 记下每盏灯的原始颜色（恶意度升高时要往上面染红 / 染冷）
  Object.keys(L).forEach(function (k) {
    var v = L[k];
    (Array.isArray(v) ? v : [v]).forEach(function (pl) { if (pl && pl.color && !pl.userData.col) pl.userData.col = pl.color.clone(); });
  });

  /* ================= 状态 ================= */
  var time = NS.time;
  var EYE = 1.66, CROUCH_EYE = 1.02, RAD = 0.32, INV_SECONDS = 9;
  var G = {
    started: false, paused: false, over: false, t: 0, min: 0, si: 0,
    notice: 0, violations: [], routineDone: 0, sales: 0,
    flashOn: false, blackout: false, blackoutPending: false,
    cctvOpen: false, cctvRed: false, cctvChannel: 0, cctvView: 0, cctvShadow: false,
    phoneOpen: false, rulesOpen: false, receiptOpen: false,
    rearState: 'open', invProg: 0, invLocked: 0, invPulse: 0, invHunt: false,
    cust: null, rain: null, it: null, outside: null,
    shake: 0, wander: null, wanderNext: 100, eyesNext: 100, ambT: 12, flickNext: 22,
    notesRead: 0, noteSeen: [false, false, false], noteOpen: false, viaRear: false, keyPlaced: false,
    lightsOff: false, restLight: true, doorOpen: false, waterOn: false, waterT: 0, waterNode: null,
    microState: 0, microT: 0, odenOn: false, canOut: false, rummageT: 0,
    stallLocked: false, stallUnlock: 0, mirrorLook: 0, dripT: 6,
    cctvLate: false, typingUntil: 0,
    /* 恶意度（0~100）：不显示任何数字，只让环境替它说话 */
    dread: 0, dreadStage: 0, dim: null, darkT: 0, omenT: 8, omenCD: {}, compT: 12, compStop: false, whisT: 6, clockGlitchT: 0, clockGlitchS: '', clockT: 8, breathT: 8, audioT: 0,
    cold: false, stuckT: 0, gate: 0, gateNag: false, clockFlick: 0, clockGlitch: false,
    /* 猎杀 / 躲藏 / 体力 */
    hunt: null, hide: null, crouch: false, crouchToggle: false, breath: 1, breathSpent: false,
    stam: 1, exhausted: false, running: false,
    cp: null, cpNext: 60, keysFaded: false,
    /* 第四面墙 */
    fakeT: 45, fakeDone: 0, fifthSeen: false,
    whDead: {}, countStarted: false,
    flags: {}
  };
  Object.defineProperties(G, {
    t: { enumerable: true, get: function () { return time.state.realSec; }, set: function (value) { time.state.realSec = value; } },
    min: { enumerable: true, get: function () { return time.state.shiftMin; }, set: function (value) { time.state.shiftMin = value; } }
  });
  var P = { x: MKT.player.spawn[0], y: EYE, z: MKT.player.spawn[1], yaw: MKT.player.yaw, pitch: 0, step: 0 };
  var initialState = JSON.stringify(G);
  var keys = {}, dragging = false, hadLock = false;
  var INT = [], tasks = [], msgs = [];
  var MANN = [], MANN_COLS = [], counted = 0;   // 假人（MANN_COLS：猎杀实体不受假人阻挡）

  /* ================= 小工具 ================= */
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function angDiff(a, b) { var d = a - b; return Math.atan2(Math.sin(d), Math.cos(d)); }
  /* 游戏内定时：挂在 update(dt) 上，跟着游戏时间走——暂停 / 结局都不会偷跑 */
  function schedule(delay, fn) { return time.scheduleGame(delay, fn); }
  /* 世界事件：语音引擎（台词 / 反应）与 NPC 框架（感知 / 关系）共用一条总线 */
  function emit(ev, data) {
    NS.bus.emit(ev, data || {});
  }

  /* ================= 设置：难度 / 鼠标灵敏度 / Y 轴反转（存在 localStorage） ================= */
  var DIFFS = {
    easy:   { label: '实习夜班 · 偏剧情体验，恶意度慢、屏息更宽容', dread: 0.65, speed: 0.82, huntMin: 18, huntVar: 5, warn: 3.4, flashHear: 12, breathSec: 5.5, sniffGrace: 1.20 },
    normal: { label: '标准夜班 · 完整潜行、屏息与终局盘点博弈',     dread: 1.00, speed: 1.00, huntMin: 26, huntVar: 7, warn: 2.8, flashHear: 16, breathSec: 4.5, sniffGrace: 0.85 },
    hard:   { label: '连轴加班 · 巡查更快、感知更敏锐、屏息更苛刻', dread: 1.35, speed: 1.12, huntMin: 31, huntVar: 6, warn: 2.2, flashHear: 18, breathSec: 3.9, sniffGrace: 0.65 }
  };
  function curDiff() { return DIFFS[SET.diff] || DIFFS.normal; }
  var SET_KEY = 'nightshift.settings.v1';
  var SET = { sens: 1, invertY: false, qual: 'crisp', diff: 'normal' };
  try {
    var _s = JSON.parse(localStorage.getItem(SET_KEY) || '{}');
    if (typeof _s.sens === 'number' && _s.sens >= 0.2 && _s.sens <= 3) SET.sens = _s.sens;
    SET.invertY = !!_s.invertY;
    if (['crisp', 'high', 'psx'].indexOf(_s.qual) >= 0) SET.qual = _s.qual;
    if (DIFFS[_s.diff]) SET.diff = _s.diff;
  } catch (e) { }
  function saveSet() { try { localStorage.setItem(SET_KEY, JSON.stringify(SET)); } catch (e) { } }
  function syncSetUI() {
    var pct = Math.round(SET.sens * 100) + '%';
    Array.prototype.forEach.call(document.querySelectorAll('.set-sens'), function (el) { if (document.activeElement !== el) el.value = SET.sens; });
    Array.prototype.forEach.call(document.querySelectorAll('.set-val'), function (el) { el.textContent = pct; });
    Array.prototype.forEach.call(document.querySelectorAll('.set-inv'), function (el) { el.checked = SET.invertY; });
    Array.prototype.forEach.call(document.querySelectorAll('.set-qual'), function (el) { el.value = SET.qual; });
    Array.prototype.forEach.call(document.querySelectorAll('.set-diff'), function (el) { el.value = SET.diff; });
    Array.prototype.forEach.call(document.querySelectorAll('.diff-btn'), function (el) {
      el.classList.toggle('on', el.getAttribute('data-diff') === SET.diff);
    });
    var dh = $('diff-hint'); if (dh) dh.textContent = curDiff().label;
  }
  function setDiff(d) {
    if (!DIFFS[d]) return;
    SET.diff = d; saveSet(); syncSetUI();
  }
  function setSens(v, quiet) {
    SET.sens = Math.round(Math.max(0.2, Math.min(3, v)) * 100) / 100;
    saveSet(); syncSetUI();
    if (!quiet) sub('鼠标灵敏度 ' + Math.round(SET.sens * 100) + '%', false, 1400);
  }
  function bindSettings() {
    Array.prototype.forEach.call(document.querySelectorAll('.set-sens'), function (el) {
      el.addEventListener('input', function () { setSens(parseFloat(el.value), true); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('.set-inv'), function (el) {
      el.addEventListener('change', function () { SET.invertY = el.checked; saveSet(); syncSetUI(); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('.set-reset'), function (el) {
      el.addEventListener('click', function () { SET.invertY = false; SET.qual = 'crisp'; SET.diff = 'normal'; setSens(1, true); fit(); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('.set-qual'), function (el) {
      el.addEventListener('change', function () { SET.qual = el.value; saveSet(); syncSetUI(); fit(); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('.set-diff'), function (el) {
      el.addEventListener('change', function () { setDiff(el.value); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('.diff-btn'), function (el) {
      el.addEventListener('click', function () { setDiff(el.getAttribute('data-diff')); A.click(); });
    });
    syncSetUI();
  }

  function clockStr() {
    return time.formatClock(G.min);
  }
  function paintClock() {
    var s = clockStr();
    if (G.cctvOpen) $('cctv-time').textContent = s;
    if (G.clockGlitchT > 0) s = G.clockGlitchS;
    else if (G.clockGlitch) s = s.slice(0, 4) + '-';
    $('clock').textContent = s;
    W.drawClock(s);
  }

  function powerOut() { return G.blackout || !!G.hunt; }
  function registerPowered() { return !powerOut() || !!(G.hunt && G.hunt.final); }

  /* ================= 待办 / 手机 / 字幕 ================= */
  function renderTasks() {
    var h = '';
    for (var i = 0; i < tasks.length; i++) {
      if (tasks[i].done) continue;
      h += '<div class="tk' + (tasks[i].warn ? ' warn' : '') + (tasks[i].fake ? ' fake' : '') + (tasks[i].dead ? ' dead' : '') + '">' + tasks[i].text + '</div>';
    }
    $('tasklist').innerHTML = h || '<div class="tk done">暂无</div>';
  }
  function addTask(id, text, warn) {
    for (var i = 0; i < tasks.length; i++) {
      if (tasks[i].id === id) {
        if (!tasks[i].done) return;
        tasks.splice(i, 1); break;          // 同名任务已经做完：重新挂一条
      }
    }
    tasks.push({ id: id, text: text, done: false, warn: !!warn });
    renderTasks();
  }
  function pending(id) { for (var i = 0; i < tasks.length; i++) if (tasks[i].id === id && !tasks[i].done) return true; return false; }
  function doneTask(id) {
    for (var i = 0; i < tasks.length; i++) {
      if (tasks[i].id === id && !tasks[i].done) {
        tasks[i].done = true;
        if (!tasks[i].warn) G.routineDone++;
        if (NS.Rocket && id.indexOf('mkt_') !== 0) NS.Rocket.onTaskDone(id);
        emit('task:done', { id: id });
        renderTasks(); A.beep(); return;
      }
    }
  }
  function removeTask(id) {
    for (var i = tasks.length - 1; i >= 0; i--) if (tasks[i].id === id) tasks.splice(i, 1);
    renderTasks();
  }
  function setTaskText(id, text) {
    for (var i = 0; i < tasks.length; i++) if (tasks[i].id === id && !tasks[i].done) { tasks[i].text = text; renderTasks(); return; }
  }

  function appendMsg(m) {
    var d = document.createElement('div');
    d.className = 'msg' + (m.sys ? ' sys' : '') + (m.unknown ? ' unknown' : '');
    var who = document.createElement('div'); who.className = 'mwho'; who.textContent = m.from + '  ' + m.time;
    var b = document.createElement('div'); b.className = 'mbody'; b.textContent = m.text;
    d.appendChild(who); d.appendChild(b);
    var body = $('ph-body'); body.appendChild(d); body.scrollTop = body.scrollHeight;
  }
  function phone(from, text, o) {
    o = o || {};
    var m = { from: from, text: text, time: clockStr(), sys: !!o.sys, unknown: !!o.unknown };
    msgs.push(m);
    if (G.phoneOpen) appendMsg(m);
    if(o.quiet)return;
    var el = document.createElement('div');
    el.className = 'toast' + (m.unknown ? ' unknown' : '');
    if (from) {
      var w = document.createElement('span'); w.className = 'who'; w.textContent = from; el.appendChild(w);
    }
    el.appendChild(document.createTextNode(text));
    $('toasts').appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 5600);
    A.buzz(m.unknown ? 1 : 2);
  }
  function toast(txt, ms) {
    var box = $('toasts'); if (!box) return;
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = txt;
    box.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, ms || 3600);
  }
  function setTyping(text) {
    $('ph-typing').textContent = text;
  }
  function unknownText(lines) {
    lines.forEach(function (line) {
      var begins = Math.max(G.t, G.typingUntil) - G.t, duration = 2 + Math.random() * 3;
      G.typingUntil = G.t + begins + duration + 0.55;
      if (begins === 0) setTyping('对方正在输入…');
      else schedule(begins, function () { setTyping('对方正在输入…'); });
      schedule(begins + duration, function () {
        setTyping(''); phone('未知号码', line, { unknown: true });
      });
    });
  }
  function phantomTyping() {
    if (G.typingUntil > G.t) return;
    G.typingUntil = G.t + 6;
    setTyping('小丑 正在输入…');
    A.buzz(1);
    schedule(6, function () { setTyping(''); });
  }
  function togglePhone(on) {
    G.phoneOpen = on === undefined ? !G.phoneOpen : on;
    $('phone').className = G.phoneOpen ? 'on' : '';
    refreshKeys();
    if (G.phoneOpen) {
      var b = $('ph-body'); b.innerHTML = '';
      msgs.forEach(appendMsg);
    }
  }
  /* 字幕说话人：角色 id → 名字 + 颜色（每条对白前面挂名牌，一眼分清谁在说）。
     名字取自 voice-data.js 的角色设定，颜色只是辨识用，不参与任何判定。 */
  var SPEAK = {
    rocket:   { name: '火箭浣熊', color: '#ffb347' },
    monster:  { name: '无面的人', color: '#c9b6ff' },
    clown:    { name: '小丑·老板', color: '#ff5f6d' },
    mj:       { name: 'MJ', color: '#6ec4ff' },
    guard:    { name: '王警卫', color: '#9fb0c4' },
    lecturer: { name: '讲解师', color: '#5fe0b8' },
    poodle:   { name: '贵宾犬', color: '#f2c6ff' },
    duck:     { name: '大禹鸭', color: '#ffe066' },
    thanos:   { name: '灭霸', color: '#b07bff' },
    ironman:  { name: '钢铁侠', color: '#ff8a3d' },
    strange:  { name: '奇异博士', color: '#63d2ff' },
    antman:   { name: '蚁人', color: '#9ae04e' },
    dario:    { name: '达里奥', color: '#c9c9c9' }
  };
  var subTimer = null;
  /* text 为空 = 只清屏；char 给了就渲染名牌（系统提示、环境旁白不挂名字） */
  function sub(text, creep, dur, char) {
    var el = $('sub');
    el.innerHTML = '';
    el.className = creep ? 'creep' : '';
    var who = char ? SPEAK[char] : null;
    if (text) {
      if (who) {
        var s = document.createElement('span');
        s.className = 'sp'; s.textContent = who.name; s.style.color = who.color;
        el.appendChild(s);
      }
      var t = document.createElement('span');
      t.className = 'tx'; t.textContent = text;
      el.appendChild(t);
    }
    el.style.opacity = text ? 1 : 0;
    clearTimeout(subTimer);
    if (text) subTimer = setTimeout(function () { el.style.opacity = 0; }, dur || 3200);
  }
  /* 说话的人走远了 / 进门了：字幕立刻收掉，不要留一条听不见的台词挂在屏幕底部 */
  function subClear() {
    var el = $('sub');
    if (!el) return;
    clearTimeout(subTimer);
    el.style.opacity = 0;
  }
  function flash(color, ms) {
    var f = $('flash');
    f.style.transition = 'none'; f.style.background = color; f.style.opacity = 1;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { f.style.transition = 'opacity ' + ms + 'ms'; f.style.opacity = 0; });
    });
  }
  /* 受击反馈：红色边缘压暗 + 受伤方向楔形 + 血条脉冲 + 一记闷响。
     amount 决定红得有多狠（20 点以下也看得见），fromX/fromZ 给了就转出攻击方向。 */
  function hurtFX(amount, fromX, fromZ) {
    var k = Math.max(0.45, Math.min(1, (amount || 20) / 38));
    var el = $('hurt'), dir = $('hurt-dir');
    function pulse(node, peak, ms) {
      if (!node) return;
      node.style.transition = 'none'; node.style.opacity = peak;
      void node.offsetWidth;                                  // 强制回排，让下一次过渡从峰值重新起跑
      node.style.transition = 'opacity ' + ms + 'ms ease-out'; node.style.opacity = 0;
    }
    pulse(el, 0.55 + k * 0.45, 900);
    if (el) {
      var edge = el.querySelector('.edge');
      if (edge) { edge.style.transition = 'opacity 420ms ease-out'; edge.style.opacity = 0; }
    }
    if (dir) {
      if (fromX !== undefined && fromZ !== undefined && fromX !== null) {
        var fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), dx = fromX - P.x, dz = fromZ - P.z;
        var deg = Math.atan2(fx * dz - fz * dx, fx * dx + fz * dz) * 180 / Math.PI;   // 正前方 0°，屏幕顺时针为正
        dir.style.transform = 'rotate(' + deg.toFixed(1) + 'deg)';
        pulse(dir, 0.95, 720);
      } else dir.style.opacity = 0;
    }
    var hph = $('hp-hud');
    if (hph) { hph.classList.remove('hurt'); void hph.offsetWidth; hph.classList.add('hurt'); }
    if (A && A.thud) A.thud();
  }
  /* 暂停、查看清单、手机和躲藏时显示按键提示。 */
  function refreshKeys() {
    var show = !G.keysFaded || G.paused || G.rulesOpen || G.phoneOpen || !!G.hunt || !!G.hide;
    $('keys').style.display = G.cctvOpen ? 'none' : 'block';
    $('keys').style.opacity = show ? 1 : 0.14;
  }
  /* 画面惊吓效果：雪花噪点 + 镜头抖动 */
  function glitch(dur) {
    var s = $('static');
    s.style.transition = 'none'; s.style.opacity = 0.55;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { s.style.transition = 'opacity ' + (dur || 0.5) + 's'; s.style.opacity = 0; });
    });
    A.staticBurst(dur || 0.5);
  }

  /* ================= 过场 ================= */
  var APP = /Electron/.test(navigator.userAgent) || location.hash.indexOf('app') >= 0;
  var INTRO = [
    { dur: 5.5, fade: 'in', cam: { a: [9, 2.2, 17, 0, 1.6, 6], b: [5, 1.9, 12, 0, 1.6, 6] }, text: S.intro[0], sfx: function () { A.creak(); } },
    { dur: 5, cam: { a: [1.6, 1.7, 9.5, 0, 1.5, 6], b: [0.2, 1.7, 7.4, 0, 1.5, 6] }, text: S.intro[1] },
    { dur: 5, cam: { a: [0, 1.7, 4.6, 0, 1.4, -6], b: [0, 1.7, 2.6, 0, 1.4, -6] }, text: S.intro[2] },
    { dur: 4.6, cam: { a: [-6.2, 1.7, 4.7, -7.98, 1.62, 4.7], b: [-7.0, 1.66, 4.7, -7.98, 1.62, 4.7] }, text: S.intro[3] },
    { dur: 4.6, cam: { a: [-7.0, 1.66, 4.7, -7.98, 1.62, 4.7], b: [-7.25, 1.64, 4.7, -7.98, 1.62, 4.7] }, text: S.intro[4] },
    { dur: 3.6, cam: { a: [-4.0, 1.66, 1.9, 0, 1.4, 6], b: [-4.0, 1.66, 1.9, 0, 1.4, 6] }, text: S.intro[5], sfx: function () { A.beep(); } }
  ];
  var CS = { on: false, steps: null, i: 0, t: 0, shown: 0, onDone: null };
  function lerp(a, b, k) { return a + (b - a) * k; }
  function cutscene(steps, onDone) {
    CS.on = true; CS.steps = steps; CS.i = 0; CS.onDone = onDone || null;
    $('hud').style.opacity = 0;
    $('bars').style.display = 'block'; $('cs-skip').style.display = 'block';
    $('cs-sub').style.opacity = 1; $('cs-sub').textContent = '';
    csStep();
  }
  function csStep() {
    var s = CS.steps[CS.i];
    CS.t = 0; CS.shown = 0;
    $('cs-sub').textContent = '';
    if (s.fade === 'in') $('fade').style.opacity = 0;
    if (s.fade === 'out') $('fade').style.opacity = 1;
    if (s.sfx) s.sfx();
    if (s.onStart) s.onStart();
  }
  function updateCutscene(dt) {
    var s = CS.steps[CS.i];
    CS.t += dt;
    var k = Math.min(1, CS.t / s.dur), e = k * k * (3 - 2 * k);
    if (s.cam) {
      var a = s.cam.a, b = s.cam.b || s.cam.a;
      camera.position.set(lerp(a[0], b[0], e), lerp(a[1], b[1], e), lerp(a[2], b[2], e));
      camera.lookAt(lerp(a[3], b[3], e), lerp(a[4], b[4], e), lerp(a[5], b[5], e));
      camera.updateMatrixWorld();
    }
    if (s.text) {
      var n = Math.min(s.text.length, Math.floor(CS.t / 0.05));
      if (n !== CS.shown) { CS.shown = n; $('cs-sub').textContent = s.text.slice(0, n); }
    }
    if (k >= 1) {
      CS.i++;
      if (CS.i >= CS.steps.length) endCutscene();
      else csStep();
    }
  }
  function endCutscene() {
    CS.on = false;
    if (NS.opening) NS.opening.stop();
    $('bars').style.display = 'none'; $('cs-skip').style.display = 'none';
    $('cs-sub').style.opacity = 0;
    // 过场的最后一个镜头朝哪，玩家视角就从哪开始——别硬切回旧朝向
    var e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
    P.pitch = clamp(e.x, -1.35, 1.35); P.yaw = e.y;
    camera.rotation.set(P.pitch, P.yaw, 0);
    var cb = CS.onDone; CS.onDone = null;
    if (cb) cb();
  }

  /* ================= 规则违反（纯奇异搞笑模式已停用老恐怖违规惩罚） ================= */
  function violate(reason) {
    if (NS.modes && NS.modes.isActive && NS.modes.isActive()) return;
    G.notice++;
    G.violations.push(clockStr() + '　' + (reason || '违规'));
  }

  /* ================= 碰撞 ================= */
  /* 可走的区域：卖场 + 收货间 + 卫生间、仓库、以及两者之间的门洞 */
  function inWorld(x, z) {
    return nav.isWalkable(x, z);
  }
  function inWarehouse(x, z) { return nav.isInZone(x, z, 'warehouse'); }
  function overlapsPlayer(c) { return P.x + RAD > c[0] && P.x - RAD < c[2] && P.z + RAD > c[1] && P.z - RAD < c[3]; }
  function collides(x, z) {
    if (!inWorld(x, z)) return true;
    return nav.blocked(x, z, x, z, RAD, skipPlayerObstacle);
  }
  function skipPlayerObstacle(c) {
    if (c === W.rearDoor.col) return G.rearState !== 'locked';          // 后仓铁门：敞开时不挡
    if (c === W.stallDoor.col) return W.stallDoor.open || overlapsPlayer(c);
    if (c === W.frontDoor.col) return W.frontDoor.open || W.frontDoor.a > 0.45 || overlapsPlayer(c);
    if (W.cageDoor && c === W.cageDoor.col) return W.cageDoor.open;
    var i = MKT_DOOR_COLS.indexOf(c);
    return i >= 0 && ((MKT_DOORS[i].open && MKT_DOORS[i].a > 0.45) || overlapsPlayer(c));
  }

  /* ================= 交互点 ================= */
  function addInt(o) {
    if (o.shared) {
      // 只转发明确注册为团队操作的对象。相机、阅读、躲藏和移动仍在本地。
      ['act','done'].forEach(function(method){
        var fn=o[method];if(!fn)return;
        o[method]=function(actor){
          if(NS.net.isGuestMatch())return NS.net.useFixture(o.shared,false);
          return fn(actor);
        };
      });
      if (o.hold) {
        var tick=o.tick;
        o.tick=function(p){
          if (NS.net.isGuestMatch() && keys.KeyE)NS.net.useFixture(o.shared,true);
          if (tick)tick(p);
        };
      }
    }
    INT.push(o); return o;
  }
  function delInt(o) { var i = INT.indexOf(o); if (i >= 0) INT.splice(i, 1); }
  var _v = new THREE.Vector3(), _f = new THREE.Vector3(), _eye = new THREE.Vector3();
  /* 用逻辑视角（而不是上一帧的相机矩阵）算交互目标，按键响应不依赖帧率 */
  function syncView() {
    var cp = Math.cos(P.pitch);
    _f.set(-Math.sin(P.yaw) * cp, Math.sin(P.pitch), -Math.cos(P.yaw) * cp);
    _eye.set(P.x, P.y, P.z);
  }
  /* 交互判定：原来的 2.2~2.6m / 30° 只在「正对着鼻子底下」才认，玩家经常站在货架前点不动东西。
     现在给一个宽容系数：判定半径放大到 1.45 倍、视线张开到 1.9 倍；贴到 1.6m 以内时干脆不看朝向
     （站在交互点跟前按 E 一定有反应），远处仍要求大致看向目标，避免隔着人乱点。 */
  var REACH = 1.45, SPREAD = 1.9, NEAR_FREE = 1.6;
  function findTarget(key) {
    syncView();
    var best = null, nearby = null, bs = 1e9;
    for (var i = 0; i < INT.length; i++) {
      var it = INT[i];
      if ((it.key || 'E') !== key) continue;
      if (!it.enabled()) continue;
      if (it.near && !it.pos) {                                // 纯 near 型：没有任何位置交互时才轮得到
        if (!nearby && it.near()) nearby = it;
        continue;
      }
      if (it.near && !it.near()) continue;                     // 带位置的 near 型（NPC 身上的交互）：还得满足 near() 条件
      _v.subVectors(it.pos, _eye);
      var dist = _v.length();
      if (dist > (it.range || 2.5) * (it.rangeMul || REACH)) continue;
      var ang = Math.acos(Math.max(-1, Math.min(1, _v.normalize().dot(_f))));
      if (dist > NEAR_FREE && ang > (it.angle || 0.55) * (it.angleMul || SPREAD)) continue;
      var sc = ang * 2.2 + dist * 0.26 - (it.prio || 0);
      if (sc < bs) { bs = sc; best = it; }
    }
    return best || nearby;
  }

  /* 交互点浮标：一定范围内把还能用的交互位置点亮，走近了才在屏幕中间出按键提示。
     用 Sprite 挂在场景里，天然被墙挡住（不会隔墙透视），也自带远近缩放。 */
  var MARK_RANGE = 9.5, markerTex = null;
  function markerTexture() {
    if (markerTex) return markerTex;
    var c = document.createElement('canvas'); c.width = c.height = 64;
    var g = c.getContext('2d');
    g.beginPath(); g.arc(32, 32, 22, 0, Math.PI * 2);
    g.strokeStyle = 'rgba(255,209,102,.95)'; g.lineWidth = 4.5; g.stroke();
    g.beginPath(); g.arc(32, 32, 5.5, 0, Math.PI * 2);
    g.fillStyle = 'rgba(255,209,102,.95)'; g.fill();
    markerTex = new THREE.CanvasTexture(c);
    markerTex.minFilter = THREE.LinearFilter;
    return markerTex;
  }
  function markerFor(it) {
    if (it.mk) return it.mk;
    var mat = new THREE.SpriteMaterial({ map: markerTexture(), transparent: true, depthWrite: false, opacity: 0 });
    var sp = new THREE.Sprite(mat);
    sp.scale.set(0.3, 0.3, 1);
    sp.visible = false;
    sp.renderOrder = 4;
    scene.add(sp);
    it.mk = sp;
    return sp;
  }
  function updateMarkers(show) {
    for (var i = 0; i < INT.length; i++) {
      var it = INT[i];
      if (!it.pos) continue;                                   // NPC 身上的 near 型没有固定位置，不挂浮标
      var sp = it.mk, on = false;
      if (show && it.enabled()) {
        var dx = it.pos.x - P.x, dz = it.pos.z - P.z, d = Math.hypot(dx, dz);
        on = d < MARK_RANGE && d > 0.35;
        if (on) {
          sp = sp || markerFor(it);
          sp.position.set(it.pos.x, it.pos.y + 0.24, it.pos.z);
          var k = 1 - Math.min(1, Math.max(0, (d - 1.2) / (MARK_RANGE - 1.2)));
          sp.material.opacity = 0.22 + 0.66 * k;
          var s = 0.28 + Math.min(0.2, d * 0.016);
          sp.scale.set(s, s, 1);
        }
      }
      if (sp) sp.visible = on;
    }
  }
  function isLookingAt(x, y, z, maxAng) {
    syncView();
    _v.set(x, y, z).sub(_eye);
    var d = _v.length(); _v.normalize();
    return d < 24 && Math.acos(Math.max(-1, Math.min(1, _v.dot(_f)))) < maxAng;
  }

  function drawRegIdle() {
    if (!registerPowered()) return;
    if (G.invHunt) { drawInventory(); return; }
    W.drawReg({
      line1: '夜班  ' + clockStr(), line2: '收银员：临时工', line3: '¥ 0.00',
      line4: '等待顾客'
    });
  }
  function drawRegScan() {
    var c = G.cust;
    W.drawReg({ line1: '扫码中  ' + c.scanned + ' / ' + Math.max(1, c.items.length), line2: '商品小计', line3: '¥ ' + c.amount.toFixed(2), line4: '请继续扫码' });
  }
  function drawRegPay() {
    var c = G.cust;
    W.drawReg({ line1: '应收', line2: '顾客已出示付款码', line3: '¥ ' + c.amount.toFixed(2), line4: '扫码枪对准后按 E' });
  }

  function drawInventory() {
    var percent = Math.floor(G.invProg * 100 + 1e-6);
    if (G.invDisplayed === percent) return;
    G.invDisplayed = percent;
    W.drawReg({ line1: S.inventory.warning, line2: '每核对四分之一即自动保存',
      line3: percent + '%', line4: '已保存 ' + Math.round(G.invLocked * 100 / INV_SECONDS) + '%', warn: true });
  }

  var registerInt = addInt({
    /* prio 1：守夜的主要动作是收银，收银台上还挤着监控小屏和收音机，别让它们抢焦点 */
    pos: W.poi.register, range: 2.3, angle: 0.6, prio: 1,
    enabled: function () { return true; },
    label: function () {
      if (!registerPowered()) return '<b>E</b> 收银机（没电）';
      if (G.cust && G.cust.stage === 'pay') return '<b>E</b> 扫码收款';
      if (pending('inv')) return '<b>E</b> 按住 盘点收银机';
      return '<b>E</b> 收银机';
    },
     hold: function () { return (pending('inv') && registerPowered()) ? INV_SECONDS : 0; },
    tick: function (p) {
      G.invProg = p;
      G.invLocked = Math.floor(p * 4 + 1e-8) * INV_SECONDS / 4;
      if (G.t >= G.invPulse && G.hunt && G.hunt.final) {
        G.invPulse = G.t + 0.54;
        G.hunt.heardReg = G.t + 1.1;
        A.inventoryTick();
      }
      drawInventory();
    },
    done: function () { doneTask('inv'); endBlackout(); },
    act: function () {
      if (!registerPowered()) sub(S.hint.noPower);
      else if (G.cust && G.cust.stage === 'pay') payCustomer();
      else A.click();
    }
  });
  addInt({
    /* 收银台上那台小监视器：范围收紧，只在凑到跟前、正对着它时才抢得过收银机 */
    pos: W.poi.cctv, range: 2.3, angle: 0.6, rangeMul: 0.72, angleMul: 0.72,
    enabled: function () { return true; },
    label: function () { return '<b>E</b> 查看收银台监控小屏'; },
    act: function () { openCCTV(); }
  });
  if (MKT.poi && MKT.poi.cctvDesk) {
    addInt({
      pos: new THREE.Vector3(MKT.poi.cctvDesk[0], MKT.poi.cctvDesk[1], MKT.poi.cctvDesk[2]), range: 2.4, angle: 0.6,
      enabled: function () { return true; },
      label: function () { return '<b>E</b> 查看监控（全店 8 路）'; },
      act: function () { G.cctvPage = 1; openCCTV(); }
    });
  }
  addInt({
    shared:'radio', pos: W.poi.radio, range: 2.3, angle: 0.6,
    enabled: function () { return true; },
    label: function () { return A.radioPlaying() ? '<b>E</b> 关掉收音机' : '<b>E</b> 打开收音机'; },
    act: function () {
      if (A.radioPlaying()) {
        A.radioOff(); W.radioDial.color.setHex(0x1a1a1a);
        if (pending('radio')) { doneTask('radio'); calm(6); }
      } else {
        // 两点之前是正常的夜间电台；两点以后信号就变了；猎杀时打开可声东击西
        A.radioOn(G.min < 120 ? 'mellow' : 'eerie'); W.radioDial.color.setHex(0xff5533);
        lureHunter(W.poi.radio.x, W.poi.radio.z, 9);
        fakeHit('radio');
      }
    }
  });
  addInt({
    pos: W.poi.rules, range: 2.6, angle: 0.6,
    enabled: function () { return true; },
    label: function () { return '<b>E</b> 看墙上的工作清单'; },
    act: function () { toggleRules(true); }
  });
  addInt({
    shared:'backdoor', pos: W.poi.backdoor, range: 2.4, angle: 0.7,
    enabled: function () { return true; },
    label: function () { return W.backDoor.open ? '<b>E</b> 关门' : '<b>E</b> 开门'; },
    act: function () {
      W.backDoor.open = !W.backDoor.open;
      W.backDoor.manual = W.backDoor.open;        // 玩家亲手开的门不会自己关上
      A.door();
    }
  });
  W.rearDoor.led.color.setHex(0xff3b30);       // 后门默认敞开
  addInt({
    shared:'reardoor', pos: W.poi.reardoor, range: 2.9, angle: 0.7,
    enabled: function () { return true; },
    label: function () { return G.rearState === 'open' ? '<b>E</b> 关上后门' : '<b>E</b> 推开后门'; },
    act: function () {
      if (fakePending('rear')) { fakeHit('rear'); A.creak(); sub('后门本来就敞着——直走后区通道。', false, 2600); return; }
      if (G.rearState === 'open') { closeRear(); return; }
      if (G.hunt) { A.thump(); sub(S.hint.blocked); return; }
      openRear();
    }
  });
  /* 搬货 / 上货 / 拖地全部由 js/market.js 的任务系统负责：那里按任务表注册交互，
     这里不再重复挂一套，否则后仓货架上会同时冒出「搬一箱泡面」和真正的任务提示。 */
  addInt({
    pos: W.poi.receipt, range: 2.3, angle: 0.6,
    enabled: function () { return W.receipt.visible; },
    label: function () { return '<b>E</b> 撕掉小票'; },
    act: function () {
      W.receipt.visible = false; A.paper();
      if (pending('receipt')) doneTask('receipt');
    }
  });
  addInt({
    pos: W.poi.receipt, key: 'F', range: 2.3, angle: 0.6,
    enabled: function () { return W.receipt.visible; },
    label: function () { return '<b>F</b> 读小票'; },
    act: function () { readReceipt(); }
  });
  addInt({
    shared:'frontdoor',pos: W.poi.frontdoor, range: 2.8, angle: 0.75, prio: 3,
    enabled: function () { return true; },
    label: function () {
      var ms = NS.modes && NS.modes.state ? NS.modes.state() : null;
      if (ms && ms.hasKey && !ms.doorKicked) return '<b>E</b> 一脚踹开正门！（钥匙在手）';
      if (G.hunt) return '<b>E</b> 店门（推不动）';
      return G.doorOpen ? '<b>E</b> 把店门关上' : '<b>E</b> 推开店门';
    },
    act: function () {
      var ms = NS.modes && NS.modes.state ? NS.modes.state() : null;
      if (ms && ms.hasKey && !ms.doorKicked) {
        NS.modes.kickDoor();
        return;
      }
      if (G.hunt) { A.thud(); sub(S.hint.blocked); return; }
      G.doorOpen = !G.doorOpen; A.slide();
      if (G.doorOpen) A.chime();
    }
  });
  // 67超市大改版：后仓围笼撬锁、M870 夺枪、牛奶冷柜补弹、门外小电驴跑路与倒地救援
  if (W.cageDoor) {
    addInt({
      shared:'cage', pos: W.cageDoor.pos, range: 2.6, angle: 0.75, prio: 4,
      enabled: function () { return NS.modes && NS.modes.canOpenCage(); },
      label: function () { return '<b>E</b> 长按撬开后仓围笼铁锁'; },
      hold: function () { return 1.6; },
      done: function () {
        if (NS.modes) NS.modes.tryOpenCage();
      }
    });
  }
  if (W.cageGunPos) {
    addInt({
      shared:'pickup',pos: W.cageGunPos, range: 2.3, angle: 0.8, prio: 5,
      enabled: function () {
        var ms = NS.modes && NS.modes.state ? NS.modes.state() : null;
        return W.cageDoor && W.cageDoor.open && (!ms || !ms.hasGun);
      },
      label: function () { return '<b>E</b> 抄起 M870 过期牛奶霰弹枪！'; },
      act: function () {
        if (NS.modes) NS.modes.pickupGun();
      }
    });
  }
  (W.milkSupplySpots || []).forEach(function (sp, idx) {
    addInt({
      shared:'supply-'+idx, pos: sp, range: 2.6, angle: 0.85, prio: 2,
      remoteEnabled:function(p){return NS.modes.state().hasGun&&p.weapon!=='mop_melee';},
      remote:function(p){NS.net.nightReply(p.id,'牛奶补给已领取','supply');},
      enabled: function () {
        var ws = NS.weapons && NS.weapons.state ? NS.weapons.state() : null;
        return ws && ws.unlocked && ws.cur !== 'mop_melee';
      },
      label: function () { return idx === 0 ? '<b>E</b> 从弹药箱补满奶弹' : '<b>E</b> 从牛奶冷柜摸一箱奶弹'; },
      act: function () {
        if (NS.weapons) NS.weapons.supply(idx === 0 ? '弹药箱' : '牛奶冷柜');
      }
    });
  });
  if (W.scooter) {
    addInt({
      shared:'scooter',pos: new THREE.Vector3(W.scooter.home.x, 0.8, W.scooter.home.z), range: 3.0, angle: 0.85, prio: 5,
      enabled: function () {
        var ms = NS.modes && NS.modes.state ? NS.modes.state() : null;
        return ms && ms.active && !ms.scooterOn;
      },
      label: function () {
        var ms = NS.modes && NS.modes.state ? NS.modes.state() : null;
        return (ms && !ms.hasKey && ms.mode !== 'endless') ? '<b>E</b> 小电驴（先击败胖小丑夺钥匙！）' : '<b>E</b> 跨上小电驴极速跑路！';
      },
      act: function () {
        if (NS.modes) NS.modes.mountScooter();
      }
    });
  }
  addInt({
    key: 'E',
    near: function () { return !!(NS.net && NS.net.nearestDownedPeer && NS.net.nearestDownedPeer()); },
    enabled: function () { return !!(NS.net && NS.net.nearestDownedPeer && NS.net.nearestDownedPeer()); },
    label: function () {
      var p = NS.net.nearestDownedPeer();
      return '<b>E</b> 拉起倒地的 ' + (p ? p.name : '队友') + '！';
    },
    act: function () { if (NS.net) NS.net.rescueNearest(); }
  });

  /* ================= 环境互动 ================= */
  // 店灯开关
  addInt({
    shared:'lightSwitch', pos: W.poi.lightSwitch, range: 2.4, angle: 0.6,
    enabled: function () { return true; },
    label: function () { return G.lightsOff ? '<b>E</b> 打开店灯' : '<b>E</b> 关掉店灯'; },
    act: function () {
      if (powerOut()) { A.click(); return; }
      setLights(!G.lightsOff);
      if (G.lightsOff) fakeHit('lights');
    }
  });
  // 冷柜门
  W.fridgeDoors.forEach(function (d,index) {
    if (!d.active) return;
    addInt({
      shared:'chiller-'+index, pos: new THREE.Vector3(d.x,1.2,d.z), range: 2.5, angle: 0.7,
      enabled: function () { return true; },
      label: function () { return d.open ? '<b>E</b> 关上冷柜门' : '<b>E</b> 拉开冷柜门'; },
      act: function () {
        d.open = !d.open;
        A.thump();
        if (d.open) {
          A.hiss(2.4, 0.1);
          peekMsg('fd');
          if (G.min > 170 && !G.flags.fridge) { G.flags.fridge = 1; schedule(0.9, function () { A.thud(); flicker(0.4); }); }
        }
      }
    });
  });
  // 微波炉（0 关着 → 1 开着 → 2 运转中 → 3 给顾客热好的便当可以取）
  addInt({
    shared:'micro', pos: W.poi.micro, range: 2.4, angle: 0.65,
    enabled: function () { return true; },
    label: function () {
      if (G.microState === 0) return '<b>E</b> 打开微波炉';
      if (G.microState === 1) return '<b>E</b> 关门并启动';
      if (G.microState === 3) return '<b>E</b> 取出热好的便当';
      return '<b>E</b> 微波炉（运转中）';
    },
    act: function () {
      if (G.microState === 0) { G.microState = 1; W.micro.open = true; A.thump(); }
      else if (G.microState === 1) {
        G.microState = 2; W.micro.open = false; G.microT = 4; A.thump(); A.micro(4);
        lureHunter(W.poi.micro.x, W.poi.micro.z, 8);
      }
      else if (G.microState === 3) {
        G.microState = 0; A.click();
        doneTask('micro'); calm(6);
        if (G.cust) G.cust.needDone = true;
      }
      else A.click();
    }
  });
  // 关东煮
  addInt({
    shared:'oden', pos: W.poi.oden, range: 2.4, angle: 0.65,
    enabled: function () { return true; },
    label: function () { return pending('oden') ? '<b>E</b> 装一份关东煮' : (G.odenOn ? '<b>E</b> 盖上锅盖' : '<b>E</b> 掀开锅盖'); },
    act: function () {
      if (pending('oden')) {
        G.odenOn = true; A.thump(); A.bubble(3);
        doneTask('oden'); calm(6);
        if (G.cust) G.cust.needDone = true;
        return;
      }
      G.odenOn = !G.odenOn; A.thump(); if (G.odenOn) A.bubble(3);
    }
  });
  // 售货机
  addInt({
    shared:'vend', pos: W.poi.vend, range: 2.5, angle: 0.7,
    enabled: function () { return true; },
    label: function () { return G.canOut ? '<b>E</b> 拿走饮料' : '<b>E</b> 买一罐饮料'; },
    act: function () {
      if (G.canOut) { G.canOut = false; W.can.visible = false; A.thump(); return; }
      A.vend(); G.canOut = true;
      schedule(0.48, function () { W.can.visible = true; });
      peekMsg('vd');
      fakeHit('vend');
    }
  });
  // 监控探头：能手动转一个角度
  W.camHeads.forEach(function (ch) {
    addInt({
      shared:'camera-'+ch.idx, pos: ch.g.position, range: 3.6, angle: 0.5,
      enabled: function () { return true; },
      label: function () { return '<b>E</b> 转动摄像头'; },
      act: function () { W.setCam(ch.idx, (ch.i + 1) % 2); A.servo(); }
    });
  });
  // 电闸
  addInt({
    shared:'breaker', pos: W.poi.breaker, range: 2.4, angle: 0.65,
    enabled: function () { return true; },
    label: function () { return G.hunt ? '<b>E</b> 试试电闸' : (G.blackout || G.lightsOff) ? '<b>E</b> 合上电闸' : '<b>E</b> 拉下电闸'; },
    act: function () {
      if (G.hunt) { A.click(); sub(S.hint.breaker); return; }
      if (G.blackout) { restorePower(); return; }
      G.lightsOff = !G.lightsOff;
      A.breaker();
      if (G.lightsOff) { A.powerDown(); G.flashOn = true; fakeHit('lights'); } else A.powerUp();
      W.lever.position.y = G.lightsOff ? 1.46 : 1.6;
      W.switchLed.color.setHex(G.lightsOff ? 0xff3b30 : 0x35d07f);
    }
  });
  // 储物柜：E 开关柜门；F 钻进去躲起来（猎杀时的保命手段）
  W.lockers.forEach(function (lk,index) {
    addInt({
      shared:'locker-'+index, pos: lk.pos, range: 2.3, angle: 0.6,
      enabled: function () { return !G.hide; },
      label: function () { return lk.open ? '<b>E</b> 关上柜门' : '<b>E</b> 打开储物柜'; },
      act: function () {
        lk.open = !lk.open; A.thump();
        if (lk.open) peekMsg('lk');
      }
    });
  });
  /* ================= 躲藏位：全部读 market-data.js 的 M.hideSpots（13 处） =================
     x/z = 藏身时镜头位置，fx/fz = 走出来站的位置，y = 镜头高度，yaw = 朝出口方向。 */
  var HIDE_CLS = { locker: 'locker', stall: 'stall', counter: 'counter', freezer: 'fridge' };
  var HIDE_LABEL = {
    counter: '钻进收银台下', gondolaA: '钻进货架夹层', gondolaB: '钻进货架夹层', coolerGap: '躲进冷柜夹缝',
    produceBin: '躲进生鲜货筐', freezer: '躲进冷冻区', promoTower: '躲在促销堆头后面', diningBooth: '钻到餐桌底下',
    serviceDesk: '钻进服务台下', loungeLocker: '躲进储物柜', whRack: '藏进货架底层', dockPallet: '躲在托盘后面',
    wcStall: '躲进卫生间隔间'
  };
  var HIDE_SPOTS = (MKT.hideSpots || []).map(function (sp, i) {
    var h = {
      i: i, id: sp.id, kind: sp.kind, cls: HIDE_CLS[sp.kind] || 'rack', label: HIDE_LABEL[sp.id] || '躲起来', locker: -1,
      spot: { x: sp.x, y: sp.y, z: sp.z, fx: sp.fx, fz: sp.fz, yaw: sp.yaw, node: sp.node }
    };
    if (sp.kind === 'locker') {                      // 躲进去之后要把柜门一起藏起来
      var best = Infinity;
      W.lockers.forEach(function (lk, k) {
        var d = Math.hypot(lk.pos.x - sp.fx, lk.pos.z - sp.fz);
        if (d < best) { best = d; h.locker = k; }
      });
    }
    return h;
  });
  function nearSpot(sp) { return Math.hypot(P.x - sp.fx, P.z - sp.fz) <= 0.9 && clearWalk(P.x, P.z, sp.fx, sp.fz, 0.06); }
  /* 卫生间隔间内部：门扇铰链在侧隔板上，门洞占 stallFront 西侧那一段 */
  var STALL_RECT = (function () {
    var ss = MKT.solid('stallSide').rect, sf = MKT.solid('stallFront').rect;
    return [ss[2], sf[1] - 0.02, sf[0], sf[3] + 0.02];
  })();
  function inStall() { return P.x > STALL_RECT[0] && P.x < STALL_RECT[2] && P.z > STALL_RECT[1] && P.z < STALL_RECT[3]; }
  function hideById(id) { for (var i = 0; i < HIDE_SPOTS.length; i++) if (HIDE_SPOTS[i].id === id) return HIDE_SPOTS[i]; return null; }
  HIDE_SPOTS.forEach(function (h) {
    addInt({ key: 'F', enabled: function () { return !G.hide; }, near: function () { return nearSpot(h.spot); },
      label: function () { return '<b>F</b> ' + h.label; }, act: function () { hideIn(h); } });
  });
  // 翻货堆
  addInt({
    pos: W.poi.boxes, key: 'F', range: 2.5, angle: 0.7,
    enabled: function () { return G.t > G.rummageT; },
    label: function () { return '<b>F</b> 翻一翻货堆'; },
    act: function () { A.rattle(); G.rummageT = G.t + 2.5; sub(pick(S.boxes), false, 3800); }
  });
  // 卫生间
  addInt({
    shared:'wcDoor', pos: W.poi.wcDoor, range: 2.3, angle: 0.7,
    enabled: function () { return true; },
    label: function () { return W.wcDoor.open ? '<b>E</b> 关上卫生间门' : '<b>E</b> 打开卫生间门'; },
    act: function () { W.wcDoor.open = !W.wcDoor.open; W.wcDoor.manual = W.wcDoor.open; A.door(); }
  });
  addInt({
    shared:'wcLight', pos: W.poi.wcLight, range: 2.2, angle: 0.6,
    enabled: function () { return true; },
    label: function () { return G.restLight ? '<b>E</b> 关灯' : '<b>E</b> 开灯'; },
    act: function () { G.restLight = !G.restLight; A.click(); if (!G.restLight) peekMsg('wc'); }
  });
  addInt({
    shared:'faucet', pos: W.poi.faucet, range: 2.2, angle: 0.6,
    enabled: function () { return true; },
    label: function () { return G.waterOn ? '<b>E</b> 关水' : '<b>E</b> 开水'; },
    act: function () {
      G.waterOn = !G.waterOn; A.click();
      W.stream.visible = G.waterOn; W.pool.visible = G.waterOn; G.waterT = 0;
      if (G.waterOn) G.waterNode = A.waterOn();
      else if (G.waterNode) { G.waterNode.stop(); G.waterNode = null; }
    }
  });
  addInt({
    pos: W.poi.mirror, range: 2.3, angle: 0.6,
    enabled: function () { return true; },
    label: function () { return '<b>E</b> 凑近看镜子'; },
    act: function () { A.click(); sub('镜子里是你自己，昨晚没睡好。', false, 2600); }
  });
  addInt({
    shared:'stall', pos: W.poi.stall, range: 2.4, angle: 0.7,
    enabled: function () { return !G.hide; },
    label: function () {
      if (G.stallLocked) return '<b>E</b> 隔间门（从里面锁着）';
      if (inStall()) return '<b>E</b> 从里面把门闩上';
      return W.stallDoor.open ? '<b>E</b> 关上隔间门' : '<b>E</b> 打开隔间门';
    },
    act: function () {
      if (G.stallLocked) { A.thump(); sub(S.hint.stall); return; }
      if (inStall()) { hideIn(hideById('wcStall')); return; }     // 人已经在隔间里：从里面反锁
      W.stallDoor.open = !W.stallDoor.open; A.door();
    }
  });
  addInt({
    pos: W.poi.flush, range: 2.7, angle: 0.7,
    enabled: function () { return W.stallDoor.open; },
    label: function () { return '<b>E</b> 冲水'; },
    act: function () { A.flush(); }
  });
  addInt({
    shared:'dryer', pos: W.poi.dryer, range: 2.2, angle: 0.6,
    enabled: function () { return true; },
    label: function () { return '<b>E</b> 烘手机'; },
    act: function () { A.dryer(3.2); lureHunter(W.poi.dryer.x, W.poi.dryer.z, 8); }
  });

  function setLights(on) {
    G.lightsOff = !on;
    if (on) A.powerUp();
    else { A.powerDown(); G.flashOn = true; }
    W.switchLed.color.setHex(on ? 0x35d07f : 0xff3b30);
    W.lever.position.y = on ? 1.6 : 1.46;
  }

  /* ================= 小周的夜班日记 ================= */
  function readNote(i) {
    var t = S.notes[i], note = W.notes[i];
    if (!note.visible || G.noteSeen[i]) return;
    $('note').innerHTML = '';
    $('note').appendChild(document.createTextNode(t));
    var c = document.createElement('span'); c.className = 'nclose'; c.textContent = '按 E 收起';
    $('note').appendChild(c);
    $('note').style.display = 'block';
    G.noteOpen = true; note.visible = false; G.noteSeen[i] = true; G.notesRead++;
    A.paper(); A.whisper(1.8);
  }
  function closeNote() { $('note').style.display = 'none'; G.noteOpen = false; }

  /* ================= 后仓门上的寄存单 ================= */
  function readSlip() {
    if (G.noteOpen) return;
    $('note').innerHTML = '';
    $('note').appendChild(document.createTextNode(S.slip));
    var c = document.createElement('span'); c.className = 'nclose'; c.textContent = '按 E 收起';
    $('note').appendChild(c);
    $('note').style.display = 'block';
    G.noteOpen = true; G.slipRead = true; A.paper();
  }
  addInt({
    pos: W.poi.slip, range: 2.0, angle: 0.5,
    enabled: function () { return !G.noteOpen; },
    label: function () { return '<b>E</b> 看门上的寄存单'; },
    act: readSlip
  });

  /* ================= 顾客 ================= */
  var LOOKS = [
    { coat: 0x2b3442, pants: 0x1a1c21, hair: 0x15130f, hunch: 0.06, thin: 1.0 },
    { coat: 0x6b2f2f, pants: 0x23262b, hair: 0x241a12, longHair: true, hunch: 0.1, thin: 0.9, bag: 0xd9c9a8 },
    { coat: 0x3d5a45, pants: 0x2a2d33, hair: 0x0f0f10, mask: true, hunch: 0.14, thin: 1.1 },
    { coat: 0x8a8f96, pants: 0x30343a, hair: 0x3a2a1c, mask: true, hunch: 0.04, thin: 0.95, elbow: 0.35 },
    { coat: 0x1f3a5f, pants: 0x15181d, hair: 0x1b1b1b, height: 1.82, hunch: 0.08, thin: 1.05 },
    { coat: 0xb08d57, pants: 0x2b2f38, hair: 0x2a1d12, longHair: true, height: 1.64, hunch: 0.12, thin: 0.88, bag: 0x8a2f2f },
    { coat: 0x4a3b5c, pants: 0x1b1d22, hair: 0x111111, mask: true, height: 1.68, hunch: 0.05, thin: 0.92 }
  ];
  var _hp = new THREE.Vector3();
  // 顾客逛货架的站位：直接取货架表里的 stand / yaw，不写死坐标
  var BROWSE = (MKT.shelves || []).filter(function (s) { return s.zone !== 'dock' && s.zone !== 'warehouse'; })
    .map(function (s) { return [s.stand[0], s.stand[1], s.yaw]; });
  var ITEM_COLS = [0xd9412f, 0xf2b01e, 0x2e8b57, 0x1971c2, 0xf08c00, 0xf1f3f5, 0x6741d9];
  function addBasket(h) {
    var s = h.headY / 1.65;
    var bk = new THREE.Mesh(new THREE.BoxGeometry(0.3 * s, 0.17 * s, 0.2 * s), NS.lam({ color: 0x2f5d8a, flatShading: true }));
    bk.position.set(0, -0.45 * s, 0.03 * s);
    h.armL.userData.fore.add(bk);
    h.carry = true;
    return bk;
  }
  function basketAdd(c) {
    var s = c.h.headY / 1.65, i = c.picked.length;
    var m = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.13, 0.07), NS.lam({ color: pick(ITEM_COLS) }));
    m.position.set(-0.09 * s + i * 0.09 * s, -0.36 * s, 0.03 * s);
    c.h.armL.userData.fore.add(m);
    c.picked.push(m);
  }
  function spawnCustomer(kind, need) {
    if (G.cust) return;
    var faceless = kind === 'faceless' || G.min >= 120;   // 两点以后进店的人都没有脸
    var o;
    if (kind === 'faceless') {
      o = { height: 1.98, skin: 0xcdcdcd, coat: 0x14161a, pants: 0x0d0e10, face: false,
        hunch: 0.2, thin: 0.85, armLen: 0.72, mouth: true, teeth: true };
    } else if (faceless) {
      o = Object.assign({}, LOOKS[(Math.random() * LOOKS.length) | 0]);   // 复制一份，别把共享的外貌表改坏
      o.face = false; o.mouth = true; o.height = 1.78 + Math.random() * 0.16;
      o.hunch = 0.12 + Math.random() * 0.14;
    } else o = Object.assign({}, LOOKS[(Math.random() * LOOKS.length) | 0]);
    var h = NS.makeHuman(o);
    h.group.position.set(MKT.spots.doorIn[0], 0, MKT.spots.doorIn[1]); scene.add(h.group);
    var c = {
      h: h, wk: new NS.Walker(h, faceless ? 0.85 : 1.2), kind: kind, faceless: faceless,
      stage: 'in', stare: 0, scanned: 0, violated: false, items: [], inters: [], picked: [],
      amount: Math.round((6 + Math.random() * 42) * 10) / 10,
      plan: [], bi: 0, bt: 0, grabbed: false, basket: null,
      need: need || null, needDone: false, chat: faceless ? null : S.chat[(G.chatN = (G.chatN || 0) + 1) - 1],
      lean: 0, breathT: 1.5
    };
    G.cust = c;
    A.chime();
    if (!faceless) {
      // 普通顾客：拎着篮子先逛两三个货架，拿完东西才过来结账
      c.basket = addBasket(h);
      var pool = BROWSE.slice(), n = 2 + ((Math.random() * 2) | 0);
      for (var i = 0; i < n; i++) c.plan.push(pool.splice((Math.random() * pool.length) | 0, 1)[0]);
    }
    nextLeg(c);
  }
  function queueCustomer(kind, need) {
    if (!G.cust && !powerOut() && !G.invHunt) { spawnCustomer(kind, need); return; }
    G.arrival = { kind: kind, need: need };
    if (G.cust && G.cust.stage !== 'out') dismissCustomer();
  }
  function arriveCounter(c) {
    c.stage = 'scan'; c.h.group.rotation.y = Math.PI; c.h.reach = false;
    if (c.basket) c.basket.visible = false;
    for (var i = 0; i < c.picked.length; i++) c.picked[i].visible = false;
    addTask('serve', '收银：顾客在等');
    placeItems(c); drawRegScan();
    if (c.need) { addTask(c.need, S.needs[c.need].task); sub('顾客：' + S.needs[c.need].ask, false, 3800); }
    else if (!c.faceless) sub('顾客：' + (c.chat ? c.chat.hi : S.customer.checkout), false, 3200);
  }
  /* 顾客走位：全部沿寻路图取路点，不写死坐标 */
  function walkTo(c, x, z, done) {
    var pos = c.h.group.position, a = nearestNode(pos.x, pos.z, true), b = nearestNode(x, z, true), path = [];
    if (a >= 0 && b >= 0) {
      path.push(WP[WN[a]].slice());
      (findPath(a, b) || []).forEach(function (i) { path.push(WP[WN[i]].slice()); });
    }
    path.push([x, z]);
    c.wk.go(path, done);
  }
  function nextLeg(c) {
    if (c.bi < c.plan.length) {
      var s = c.plan[c.bi];
      c.stage = 'walk';
      walkTo(c, s[0], s[1], function () { c.stage = 'browse'; c.bt = 0; c.grabbed = false; c.h.group.rotation.y = s[2]; });
    } else {
      c.stage = 'toCounter';
      walkTo(c, MKT.spots.queue[0][0], MKT.spots.queue[0][1], function () { arriveCounter(c); });
    }
  }
  function placeItems(c) {
    var n = c.faceless ? 3 : Math.max(2, c.picked.length);
    for (var i = 0; i < n; i++) {
      (function (i) {
        var w = 0.1 + Math.random() * 0.06, hh = 0.12 + Math.random() * 0.1;
        var m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, 0.09), NS.lam({ color: pick(ITEM_COLS) }));
        var p = W.poi.items[i];
        m.position.set(p.x, 1.08 + hh / 2, p.z); m.rotation.y = (Math.random() - 0.5) * 0.8; scene.add(m);
        var it = addInt({
          pos: new THREE.Vector3(p.x, 1.14, p.z), range: 2.4, angle: 0.6,
          enabled: function () { return true; },
          label: function () { return '<b>E</b> 扫码'; },
          act: function () { scanItem(c, m, it); }
        });
        c.items.push(m); c.inters.push(it);
      })(i);
    }
  }
  function scanItem(c, m, it) {
    if (powerOut()) { A.click(); sub(S.hint.noPower); return; }
    if (c.stage !== 'scan') return;
    if (c.need && !c.needDone) { A.click(); sub('顾客：' + S.needs[c.need].wait, false, 2200); return; }
    A.beep(); scene.remove(m); delInt(it); c.scanned++;
    if (c.scanned >= c.items.length) {
      c.stage = 'pay'; c.h.phone.visible = true; c.h.armR.rotation.x = -1.35;
      if (!c.faceless) sub('顾客：' + pick(S.customer.pay), false, 2400);
      drawRegPay();
    } else drawRegScan();
  }
  function payCustomer() {
    var c = G.cust; if (!c || c.stage !== 'pay') return;
    G.sales++; A.pay();
    c.stage = 'out'; c.h.phone.visible = false; c.h.armR.rotation.x = 0;
    doneTask('serve'); calm(6); drawRegIdle();
    if (c.chat) schedule(1.7, function () { if (G.cust === c) sub('顾客：' + c.chat.bye, false, 3200); });
    walkTo(c, MKT.spots.doorOut[0], MKT.spots.doorOut[1], function () { scene.remove(c.h.group); G.cust = null; });
  }
  function dismissCustomer() {
    var c = G.cust; if (!c) return;
    if (c.need) removeTask(c.need);
    if (c.need === 'micro' && G.microState === 3) G.microState = 0;
    for (var i = 0; i < c.inters.length; i++) delInt(c.inters[i]);
    for (var j = 0; j < c.items.length; j++) scene.remove(c.items[j]);
    if (c.stage !== 'out') { c.stage = 'out'; c.h.phone.visible = false; c.h.reach = false; removeTask('serve'); }
    walkTo(c, MKT.spots.doorOut[0], MKT.spots.doorOut[1], function () { scene.remove(c.h.group); G.cust = null; });
  }
  function updateCustomer(dt) {
    var c = G.cust;
    if (!c) {
      if (G.arrival && !powerOut() && !G.invHunt) {
        var next = G.arrival; G.arrival = null; spawnCustomer(next.kind, next.need);
      }
      return;
    }
    if (c.stage === 'browse') {   // 站在货架前伸手拿东西
      c.bt += dt;
      c.h.reach = c.bt > 0.35 && c.bt < 1.5;
      NS.idleHuman(c.h, dt);
      if (c.bt > 1.0 && !c.grabbed) { c.grabbed = true; basketAdd(c); A.click(); }
      if (c.bt > 2.3) { c.h.reach = false; c.bi++; nextLeg(c); }
      return;
    }
    if (!c.wk.update(dt)) return;
    NS.idleHuman(c.h, dt);
    if (c.stage !== 'scan' && c.stage !== 'pay') return;
    var pos = c.h.group.position;
    c.h.head.getWorldPosition(_hp);
    var dx = P.x - pos.x, dz = P.z - pos.z, d = Math.sqrt(dx * dx + dz * dz);
    var rel = Math.atan2(dx, dz) - c.h.group.rotation.y;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    var lim = c.violated ? 1.5 : (c.faceless ? 1.2 : 0.55);
    c.h.head.rotation.y += (Math.max(-lim, Math.min(lim, rel)) - c.h.head.rotation.y) * Math.min(1, dt * 4);
    if (c.violated) c.h.head.rotation.z = 1.45;          // 一旦你抬头：它的头"咔"地歪过来，直直盯着你
    else if (c.faceless) c.h.head.rotation.z = 0.18;
    // 没脸的人：你一看它，嘴就抿成一条线；你一移开视线，那条线就慢慢咧到耳根
    if (c.faceless && c.h.mouth) {
      var looked = isLookingAt(_hp.x, _hp.y, _hp.z, 0.4) && d < 6;
      c.smile = looked ? Math.max(1, (c.smile || 1) - dt * 8) : Math.min(3.4, (c.smile || 1) + dt * 0.45);
      c.h.mouth.scale.x = c.smile;
    }
    if (c.faceless && !c.violated) {
      // 判定"抬头"：俯仰角接近水平 + 确实盯着它的头超过 1.2 秒。低头扫码时余光扫到不算
      if (P.pitch > -0.05 && isLookingAt(_hp.x, _hp.y, _hp.z, 0.3) && d < 5) {
        c.stare += dt;
        if (c.stare > 1.2) { c.violated = true; violate(S.incident.customer); }
      } else c.stare = Math.max(0, c.stare - dt * 0.5);
      // 你低头扫它的货时，它会一点点俯下来、把脸凑到你头顶上方，耳边是越来越近的潮湿呼吸
      if (c.stage === 'scan' || c.stage === 'pay') {
        c.lean = Math.min(1, c.lean + dt * 0.07);
        var want = 0.12 + c.lean * 0.34 + (P.pitch < -0.25 ? 0.12 : 0);
        c.h.torso.rotation.x += (want - c.h.torso.rotation.x) * Math.min(1, dt * 1.2);
        c.breathT -= dt;
        if (c.breathT <= 0) { c.breathT = 2.6 - c.lean * 1.1; A.breath(2.2); }
      }
    }
  }

  /* ================= 异常实体 ================= */
  function spawnIt(x, z, mode) {
    removeIt();
    var h = makeShadowHuman(2.12);
    h.group.position.set(x, 0, z); scene.add(h.group);
    G.it = { h: h, mode: mode, t: 0, look: 0, seen: false };
    return G.it;
  }
  function removeIt() {
    if (!G.it) return;
    scene.remove(G.it.h.group); G.it = null;
  }
  function haunt() {
    if (G.it || G.over || G.hunt) return;
    var spot = watcherSpot();
    if (spot) spawnIt(spot[0], spot[1], 'haunt');
  }
  function updateIt(dt) {
    var it = G.it; if (!it) return;
    if (it.mode === 'haunt') {
      if (updateWatcher(it, dt, 12)) removeIt();
      return;
    }
    var pos = it.h.group.position, h = it.h;
    it.t += dt;
    var dx = P.x - pos.x, dz = P.z - pos.z, d = Math.sqrt(dx * dx + dz * dz);
    h.group.rotation.y = Math.atan2(dx, dz);
    h.head.rotation.z = 0.3;
    if (it.mode === 'rear') {
      NS.idleHuman(h, dt);
      if (d < 3 && !it.seen) { it.seen = true; A.whisper(2.2); }
    }
  }
  function spawnRain() {
    if (G.rain) return;
    var h = NS.makeHuman({ height: 1.86, coat: 0x1c1f24, pants: 0x14161a, hood: true, face: false, skin: 0xbfc3c7, hunch: 0.16, thin: 1.05 });
    var spot = watcherSpot();
    if (!spot) return;
    h.group.position.set(spot[0], 0, spot[1]); scene.add(h.group);
    G.rain = { h: h, t: 0, look: 0 };
  }
  function updateRain(dt) {
    var r = G.rain; if (!r) return;
    if (updateWatcher(r, dt, 40)) {
      scene.remove(r.h.group); G.rain = null;
    }
  }
  var OUT = [[3.4, 14.2], [1.9, 11.8], [0.9, 9.2], [0.1, 6.95]];
  function spawnOutside() {
    if (G.outside) return;
    var h = NS.makeHuman({
      height: 2.02, armLen: 0.95, skin: 0xb9bdc2, coat: 0x0a0b0d, pants: 0x07080a,
      face: false, glow: 0x101216
    });
    h.group.position.set(OUT[0][0], 0, OUT[0][1]); h.group.rotation.y = Math.PI; scene.add(h.group);
    G.outside = { h: h, i: 0, away: 0, knocked: false, t: 0 };
    A.drone(5);
  }
  function updateOutside(dt) {
    var o = G.outside; if (!o) return;
    var pos = o.h.group.position;
    NS.idleHuman(o.h, dt);
    if (o.knocked) {
      o.t += dt;
      if (o.t > 2.6) { scene.remove(o.h.group); G.outside = null; }
      return;
    }
    if (isLookingAt(pos.x, 1.6, pos.z, 0.62)) {
      o.away = 0;
      if (o.i >= OUT.length - 1) {
        o.knocked = true; A.knock(); flash('rgba(255,255,255,0.16)', 400);
      }
    } else {
      o.away += dt;
      if (o.away > 1.7 && o.i < OUT.length - 1) {
        o.i++; o.away = 0; pos.x = OUT[o.i][0]; pos.z = OUT[o.i][1]; A.thud();
      }
    }
  }
  // 只在监控里出现的人
  var replayModels={};
  function replayModel(info) {
    if(!info)return null;
    var a=replayModels[info.id];
    if(!a){ a=replayModels[info.id]=NS.npcModels[info.id]();scene.add(a.group); }
    a.group.visible=true;a.group.position.set(info.p[0],0,info.p[1]);a.group.rotation.y=-1.75;
    a.animate(1/60,{pose:'idle',speed:0,talk:0,hit:0});return a.group;
  }
  var cctvPlayer = NS.makeHuman({ height: 1.72, coat: 0x486675, pants: 0x272d33, apron: 0x236a87 });
  cctvPlayer.group.name = 'cctv-player';
  cctvPlayer.group.visible = false;
  scene.add(cctvPlayer.group);

  /* ---------- 货架和门框边的偷窥者 ---------- */
  var WANDER_SPOTS = [[3, -3.4], [3, 1.0], [0, -3.6], [0, 0.9], [6.2, -3.5], [6.2, 1.5],
    [-6.5, -3.5], [-3.5, -2.5], [1.0, 3.4], [-7.0, 4.6], [5.5, 4.4], [-6.8, -1.0], [-5.5, -4.7]];
  function findRetreat(x, z) {
    var away = Math.atan2(z - P.z, x - P.x);
    var fallback = null;
    for (var i = 0; i < 8; i++) {
      var a = away + (i % 2 ? -1 : 1) * (0.70 + Math.floor(i / 2) * 0.40);
      for (var len = 0.65; len <= 2.1; len += 0.42) {
        var tx = x + Math.cos(a) * len, tz = z + Math.sin(a) * len;
        if (!inWorld(tx, tz) || !clearWalk(x, z, tx, tz, 0.17)) break;
        if (!fallback || len > fallback.len) fallback = { x: tx, z: tz, len: len };
        if (!clearWalk(P.x, P.z, tx, tz, 0.04)) return { x: tx, z: tz, covered: true };
      }
    }
    return fallback;
  }
  function watcherSpot() {
    var spots = inWarehouse(P.x, P.z) ? WN.filter(function (k) { return WP[k][0] < -8.5; }).map(function (k) { return WP[k]; }) : WANDER_SPOTS;
    for (var i = 0; i < spots.length; i++) {
      var s = spots[i], d = Math.hypot(s[0] - P.x, s[1] - P.z);
      if (d < 3 || d > 13 || isLookingAt(s[0], 1.65, s[1], 0.58) ||
        !clearWalk(P.x, P.z, s[0], s[1], 0.04)) continue;
      var retreat = findRetreat(s[0], s[1]);
      if (retreat && retreat.covered) return s;
    }
    return null;
  }
  function updateWatcher(actor, dt, life) {
    var h = actor.h, pos = h.group.position;
    actor.t += dt;
    h.group.rotation.y = Math.atan2(P.x - pos.x, P.z - pos.z);
    var visible = isLookingAt(pos.x, 1.65, pos.z, 0.75) && clearWalk(P.x, P.z, pos.x, pos.z, 0.04);
    if (actor.retreat) {
      var r = actor.retreat, dx = r.x - pos.x, dz = r.z - pos.z, distance = Math.hypot(dx, dz);
      if (distance < 0.025) {
        if (!visible || actor.t > life) return true;
        NS.idleHuman(h, dt);
      } else {
        var step = Math.min(distance, dt * 1.6);
        pos.x += dx / distance * step; pos.z += dz / distance * step;
        NS.walkHuman(h, dt, 1.6);
      }
    } else {
      NS.idleHuman(h, dt);
      actor.look = visible ? actor.look + dt : 0;
      if (actor.look >= 0.4) actor.retreat = findRetreat(pos.x, pos.z);
      if (actor.t > life && !visible) return true;
    }
    return false;
  }
  function spawnWander() {
    if (G.wander || G.it || G.blackout || G.rain || G.over) return;
    if (P.z < -6.2 || P.x < -8.2) return;      // 玩家不在卖场（在后仓或仓库）
    var best = watcherSpot();
    if (!best) return;
    var h = NS.makeHuman({
      height: 1.98, armLen: 0.92, skin: 0xb4b8bc, coat: 0x0a0b0d, pants: 0x07080a,
      face: false, glow: 0x1c1e22, hunch: 0.2, thin: 0.85, fingers: true
    });
    h.group.position.set(best[0], 0, best[1]); scene.add(h.group);
    G.wander = { h: h, t: 0, look: 0 };
  }
  function removeWander() {
    if (!G.wander) return;
    scene.remove(G.wander.h.group); G.wander = null;
  }
  function updateWander(dt) {
    var w = G.wander; if (!w) return;
    if (updateWatcher(w, dt, 30)) removeWander();
  }

  /* ---------- 假人：楼上服装店寄放在仓库里的四具展示模特 ----------
     每具胸口挂着编号吊牌（01~04）。头会跟着你转，可以把它们转过去，过一会儿它们自己会转回来；其中一具会趁你不看换位置。
     多出来的那一具不在寄存单上，吊牌是空白的。 */
  var FIFTH_SPOTS = [[-10.2, -7.6], [-11.6, -11.1], [-11.6, -14.5], [-11.6, -17.9], [-16.2, -11.1], [-16.2, -14.5],
    [-16.2, -17.9], [-16.2, -22.6], [-22.9, -11.1], [-22.9, -14.5], [-22.9, -17.9], [-20.0, -22.2], [-9.6, -14.0]];
  function occupied(x, z, except) {
    for (var i = 0; i < MANN.length; i++) {
      if (MANN[i] === except) continue;
      var p = MANN[i].h.group.position;
      if (Math.abs(p.x - x) < 0.6 && Math.abs(p.z - z) < 0.6) return true;
    }
    return false;
  }
  /* 出生时挑一个离玩家远、又不在视野里的位置。 */
  function pickFifthSpot() {
    var best = null, bd = 5;
    for (var i = 0; i < FIFTH_SPOTS.length; i++) {
      var s = FIFTH_SPOTS[i], d = Math.sqrt(Math.pow(s[0] - P.x, 2) + Math.pow(s[1] - P.z, 2));
      if (d <= bd) continue;
      if (isLookingAt(s[0], 1.5, s[1], 1.15)) continue;     // 不能凭空出现在你眼前
      if (occupied(s[0], s[1])) continue;
      bd = d; best = s;
    }
    return best;
  }
  function addMannequin(spots, moving, fifth, tag) {
    return { spots: spots, moving: !!moving, fifth: !!fifth, tag: tag || '04', i: 0, t: 0, turned: 0, rev: 0, turnTo: 0, counted: false, step: 0, jump: 0,
      h: { group: new THREE.Group(), armL: { rotation: { x: 0 } }, armR: { rotation: { x: 0 } }, torso: { rotation: { x: 0 } }, head: { rotation: { y: 0 } } },
      col: [0,0,0,0], ipos: new THREE.Vector3() };
  }
  // 原版 4 具恐怖假人已按精简方案移除

  function countMannequin(m) {
    if (!m) return;
    A.click();
    if (m.fifth) {
      if (!G.fifthCounted) {
        G.fifthCounted = true;
        sub(S.hint.blankTag);
        A.whisper(2.4); glitch(0.5);
      } else violate(S.incident.count);
      return;
    }
    if (m.counted) return;
    m.counted = true; counted++;
    if (counted < 4) {
      setTaskText('count', '清点仓库的假人（' + counted + ' / 4）');
      if (counted === 2) { G.countStarted = true; spawnFifth(); }
    } else if (G.fifth && !G.fifth.spent) {
      setTaskText('count', '清点仓库的假人（4 / 4） · 从门帘撤回');
    } else {
      doneTask('count'); calm(8);
    }
  }
  /* 第五具：你清点到第二具的时候，仓库最远端一盏灯"啪"地灭了——它已经站在你看不见的地方 */
  function spawnFifth() {
    if (G.fifth || G.over || !inWarehouse(P.x, P.z)) return;
    var s = pickFifthSpot();
    if (!s) return;
    G.fifth = addMannequin([s], false, true);
    G.fifth.born = G.t;
    if (G.countStarted) killWhLight();
    A.joint(0.55, panOf(s[0], s[1]));
  }
  function killWhLight() {
    var bi = -1, bd = 0;
    W.whFix.forEach(function (f, i) {
      if (f[2] > 0 && !G.whDead[i]) {
        var d = Math.sqrt(Math.pow(f[0] - P.x, 2) + Math.pow(f[1] - P.z, 2));
        if (d > bd) { bd = d; bi = i; }
      }
    });
    if (bi < 0) return;
    G.whDead[bi] = true; A.breaker(); flicker(0.35);
  }
  function moveMannequin(m, t) {
    var pos = m.h.group.position;
    pos.x = t[0]; pos.z = t[1];
    m.ipos.x = t[0]; m.ipos.z = t[1];
    m.col[0] = t[0] - 0.22; m.col[1] = t[1] - 0.22; m.col[2] = t[0] + 0.22; m.col[3] = t[1] + 0.22;
    m.h.group.rotation.y = Math.atan2(P.x - pos.x, P.z - pos.z);
  }
  function poseFifth(m) {   // 每挪一格：身子前倾一点，手举得更高一点
    var k = Math.min(6, m.step);
    m.h.armL.rotation.x = m.h.armR.rotation.x = -0.25 - k * 0.2;
    m.h.torso.rotation.x = 0.05 + k * 0.05;
  }
  function updateFifth(dt) {
    if (pending('count') && inWarehouse(P.x, P.z) && !G.flags.countText) {
      G.flags.countText = true; unknownText(S.unknown.count);
    }
    var m = G.fifth;
    if (!m) {   // 没去清点的人：两点半以后只要进过仓库，它照样会出现
      if ((G.min > 150 || G.countStarted) && inWarehouse(P.x, P.z)) spawnFifth();
      return;
    }
    if (P.x > -7.9 && !G.hunt && (counted >= 4 || G.fifthCounted || (G.countStarted && G.fifthSeen))) {
      m.spent = true;
      if (pending('count')) { doneTask('count'); calm(8); sub(S.hint.four); }
    }
    if (m.spent || G.hunt || G.hide) return;
    var pos = m.h.group.position;
    var dx = P.x - pos.x, dz = P.z - pos.z, d = Math.hypot(dx, dz);
    var clear = d < 14 && clearWalk(P.x, P.z, pos.x, pos.z, 0.04);
    var looked = clear && isLookingAt(pos.x, 1.5, pos.z, 0.6);
    if (!G.fifthSeen && looked) {
      G.fifthSeen = true;
      sub(S.hint.four, true);
      A.sting(); A.whisper(2.4); glitch(0.5);
    }
    // 红绿灯：盯着它，它一动不动；一移开视线，它就一格一格往你这边挪，带着塑料关节的咔哒声
    if (looked || !inWarehouse(P.x, P.z) || G.t - m.born < 1.2) { m.jump = m.closeT = 0; return; }
    m.closeT = clear && d < 1.35 ? (m.closeT || 0) + dt : 0;
    if (m.closeT >= 1 && startHunt()) {
      m.spent = true; G.fifthSeen = true;
      A.joint(1.4, panOf(pos.x, pos.z)); A.sting();
      return;
    }
    m.jump += dt;
    if (m.jump < 0.95 || d <= 0.99) return;
    m.jump = 0;
    var step = Math.min(2.65, d - 0.98), x = pos.x + step * dx / d, z = pos.z + step * dz / d;
    if (!clearWalk(pos.x, pos.z, x, z, 0.23)) {
      var from = nearestNode(pos.x, pos.z, true), to = nearestNode(P.x, P.z, true), route = findPath(from, to);
      var wp = WP[WN[from]];
      if (!wp) return;
      if (route.length && Math.hypot(pos.x - wp[0], pos.z - wp[1]) < 0.3) wp = WP[WN[route[0]]];
      dx = wp[0] - pos.x; dz = wp[1] - pos.z; var gap = Math.hypot(dx, dz);
      if (gap < 0.02) return;
      step = Math.min(step, gap); x = pos.x + step * dx / gap; z = pos.z + step * dz / gap;
    }
    if (!inWarehouse(x, z) || occupied(x, z, m) || Math.hypot(x - P.x, z - P.z) < 0.8 ||
      !clearWalk(pos.x, pos.z, x, z, 0.23) ||
      (isLookingAt(x, 1.5, z, 0.65) && clearWalk(P.x, P.z, x, z, 0.04))) return;
    moveMannequin(m, [x, z]); m.step++; poseFifth(m); A.joint(1, panOf(x, z));
  }
  function updateMannequins(dt) {
    for (var i = 0; i < MANN.length; i++) {
      var m = MANN[i], pos = m.h.group.position, rot = m.h.group.rotation;
      var dx = P.x - pos.x, dz = P.z - pos.z, d = Math.sqrt(dx * dx + dz * dz);
      if (m.turned) {
        // 吱呀呀地转过去，背对你；五秒后自己转回来
        var d2 = angDiff(m.turnTo, rot.y);
        rot.y += Math.sign(d2) * Math.min(Math.abs(d2), dt * 3.0);
        if (G.t - m.turned > 5) { m.turned = 0; m.rev = 1; A.creak(); }
      } else if (m.rev) {
        var diff = angDiff(Math.atan2(dx, dz), rot.y);
        if (Math.abs(diff) < 0.04) m.rev = 0;
        else rot.y += Math.sign(diff) * Math.min(Math.abs(diff), dt * 1.6);
      }
      if (d < 10) {   // 你一靠近，它们的头就慢慢转过来；背对你的时候，头不会拧回来
        var tgt = m.turned ? 0 : clamp(angDiff(Math.atan2(dx, dz), rot.y), -1.35, 1.35);
        m.h.head.rotation.y += (tgt - m.h.head.rotation.y) * Math.min(1, dt * 1.4);
      }
      if (m.moving) {
        m.t += dt;
        if (m.t > 12 && inWarehouse(P.x, P.z) && !isLookingAt(pos.x, 1.6, pos.z, 0.8)) {
          var cand = [];
          for (var j = 0; j < m.spots.length; j++) {
            if (j === m.i) continue;
            var s = m.spots[j];
            if (Math.sqrt(Math.pow(s[0] - P.x, 2) + Math.pow(s[1] - P.z, 2)) > 2.6) cand.push(j);
          }
          if (cand.length) {
            m.i = cand[(Math.random() * cand.length) | 0];
            moveMannequin(m, m.spots[m.i]);
            m.t = 0;
          }
        }
      }
    }
  }

  /* ---------- 黑暗里的眼睛 ---------- */
  var eyeObjs = W.eyeSpots.map(function (s) {
    var g = new THREE.Group();
    var m = new THREE.MeshBasicMaterial({ color: 0xe8ecf2, fog: false });
    var e1 = new THREE.Mesh(new THREE.PlaneGeometry(0.04, 0.022), m), e2 = e1.clone();
    e1.position.x = -0.065; e2.position.x = 0.065;
    g.add(e1); g.add(e2); g.position.set(s[0], s[1], s[2]); g.visible = false; scene.add(g);
    return { g: g, pos: s, t: 0, look: 0, wh: s[0] < -8.2 };
  });
  function spawnEyes() {
    var inWh = inWarehouse(P.x, P.z);
    var c = eyeObjs.filter(function (e) {
      return !e.g.visible && e.wh === inWh && Math.sqrt(Math.pow(e.pos[0] - P.x, 2) + Math.pow(e.pos[2] - P.z, 2)) > 5;
    });
    if (!c.length) return;
    var e = c[(Math.random() * c.length) | 0];
    e.g.visible = true; e.t = 0; e.look = 0;
  }
  function updateEyes(dt) {
    eyeObjs.forEach(function (e) {
      if (!e.g.visible) return;
      e.t += dt;
      e.g.lookAt(camera.position.x, e.pos[1], camera.position.z);
      var d = Math.sqrt(Math.pow(e.pos[0] - P.x, 2) + Math.pow(e.pos[2] - P.z, 2));
      if (isLookingAt(e.pos[0], e.pos[1], e.pos[2], 0.3)) e.look += dt;
      if (d < 3.6 || e.look > 1.0 || e.t > 30) {
        e.g.visible = false;
        if (e.look > 1.0) A.click();
      }
    });
  }

  /* ---------- 随机环境声：让安静本身变得可疑 ----------
     一点半之前只有日常的声音：压缩机、远处过车、门铃偶尔的余震 */
  function ambientEvent() {
    if (powerOut() || G.over) return;
    if (G.min >= 150 && (!G.flags.anchor || Math.random() < 0.22)) {
      if (soundAnomaly()) { G.flags.anchor = true; return; }
    }
    if (G.dreadStage >= 3) return;
    var r = Math.random();
    if (G.min < 90) {
      if (r < 0.5) A.farThud(); else if (r < 0.8) A.creak();
      return;
    }
    if (r < 0.2) A.farThud();
    else if (r < 0.4) A.creak();
    else if (r < 0.58) A.farSteps(4 + ((Math.random() * 3) | 0));
    else if (r < 0.72) A.breath(3);
    else if (r < 0.84) A.whisper(1.8);
    else if (r < 0.92) flicker(0.35);
    else { A.farThud(); schedule(0.7, function () { A.creak(); }); }
  }
  function soundAnomaly() {
    if (inWarehouse(P.x, P.z) && !G.cust) {
      var reg = W.poi.register;
      [0, 0.34, 0.66].forEach(function (delay) {
        schedule(delay, function () {
          if (!G.cust && !powerOut()) A.scanAt(panOf(reg.x, reg.z), 0.019);
        });
      });
      return true;
    }
    if (G.cust || G.doorOpen || W.frontDoor.open || G.viaRear || G.min >= 350) return false;
    G.emptyDoorUntil = G.t + 3.2;
    A.slide(); A.chime();
    W.entryPrints.visible = true;
    return true;
  }
  var fallenGeo = new THREE.BoxGeometry(0.14, 0.16, 0.10);
  (function () {
    var r = NS.surf.cellRect(0), uv = fallenGeo.getAttribute('uv');
    for (var ui = 0; ui < uv.count; ui++) {
      uv.setXY(ui, r[0] + uv.getX(ui) * (r[2] - r[0]), r[1] + uv.getY(ui) * (r[3] - r[1]));
    }
  })();
  var fallenBox = new THREE.Mesh(fallenGeo, NS.surf.mat('prod', true));
  fallenBox.name = 'fallen-box'; fallenBox.visible = false;
  fallenBox.castShadow = fallenBox.receiveShadow = true;
  scene.add(fallenBox);
  function disturbShop() {
    if (G.odenOn && !pending('oden')) {
      G.odenOn = false; A.slam(0.22, panOf(W.poi.oden.x, W.poi.oden.z));
    } else if (!fallenBox.visible) {
      G.stockFall = G.t; fallenBox.visible = true; updateDroppedStock();
    }
  }
  function updateDroppedStock() {
    if (G.stockFall === undefined) return;
    var gap = W.restockGap;
    if (!gap) { delete G.stockFall; return; }
    var t = G.t - G.stockFall, slide = Math.min(t, 0.54) * 0.64;
    fallenBox.position.set(gap.x + gap.side * slide, Math.max(0.09, 1.35 - 4.9 * t * t), (gap.z0 + gap.z1) / 2);
    fallenBox.rotation.set(0.1 + Math.min(t, 0.54) * 2.4, -0.25, 0.1);
    if (fallenBox.position.y > 0.09) return;
    A.slam(0.20, panOf(fallenBox.position.x, fallenBox.position.z));
    delete G.stockFall;
  }
  function updateStoreDetails() {
    if (G.dread < 65 || G.flags.posterTime) return;
    G.flags.posterTime = clockStr();
    W.posterTime(G.flags.posterTime);
    W.fridgeLabels.visible = false;
  }

  /* ================= 事件 ================= */
  function radioSelfOn() {
    A.radioOn('eerie'); W.radioDial.color.setHex(0xff5533);
    addTask('radio', '关掉收音机', true);
    unknownText(S.unknown.radio);
  }
  function cctvRedOn() { G.cctvRed = true; A.flicker(); }
  function cctvRedOff() { G.cctvRed = false; }
  function openRear() {
    G.rearState = 'open'; W.rearDoor.led.color.setHex(0xff3b30);
    A.door(); A.creak();
  }
  function closeRear() {
    G.rearState = 'locked'; W.rearDoor.led.color.setHex(0x35d07f);
    if (G.it && G.it.mode === 'rear') removeIt();
    A.door(); A.click();
    if (pending('closeRear')) doneTask('closeRear');
  }
  function receiptPrint() {
    W.receipt.visible = true; A.paper();
    addTask('receipt', '撕掉小票机吐出来的纸', true);
    unknownText(S.unknown.receipt);
  }
  function readReceipt() {
    $('receipt').textContent = S.receipt; $('receipt').style.display = 'block';
    G.receiptOpen = true; A.whisper(2.2);
    if (!G.flags.readReceipt) {
      G.flags.readReceipt = true;
      G.violations.push(clockStr() + '　' + S.incident.receipt);
      addDread(29);
      schedule(1.4, haunt);
    }
  }
  function closeReceipt() { $('receipt').style.display = 'none'; G.receiptOpen = false; }
  function blackout() {
    if (G.blackout || G.invHunt) return;
    if (G.hunt) { G.blackoutPending = true; return; }
    G.blackoutPending = false;
    G.blackout = true; G.invHunt = true; G.invProg = G.invLocked = G.invPulse = 0; G.lightsOff = false;
    syncAmbience(); A.powerDown(); A.breaker(); G.flashOn = true;
    if (G.cust) dismissCustomer();
    removeWander(); removeIt(); closePanels(true);
    W.lever.position.y = 1.46; W.switchLed.color.setHex(0xff3b30);   // 电闸跳了
    addTask('breaker', '去后仓合上电闸', true);
    addTask('inv', '回收银台，按住收银机盘点', true);
  }
  function restorePower() {
    G.blackout = false; G.lightsOff = false;
    A.breaker(); A.powerUp(); flicker(0.5);
    W.lever.position.y = 1.6; W.switchLed.color.setHex(0x35d07f);
    if (pending('breaker')) doneTask('breaker');
    drawInventory();
    sub(S.inventory.recovered, true, 4200);
    startHunt(true);
  }
  function endBlackout() {
    G.flashOn = false; G.invHunt = false; G.invProg = G.invLocked = 0;
    endHunt(); takeCheckpoint();
  }
  function endStoryHunts() {
    G.blackoutPending = false;
    endHunt();
    if (!G.invHunt) return;
    G.invHunt = false; G.flashOn = false;
    G.invProg = G.invLocked = G.invPulse = 0;
    if (G.blackout) {
      G.blackout = false; G.lightsOff = false;
      W.lever.position.y = 1.6; W.switchLed.color.setHex(0x35d07f);
      A.powerUp();
    }
    removeTask('breaker'); removeTask('inv');
    drawRegIdle(); syncAmbience();
  }
  function toggleRules(on) {
    G.rulesOpen = on === undefined ? !G.rulesOpen : on;
    $('rules').style.display = G.rulesOpen ? 'block' : 'none';
    A.paper(); refreshKeys();
  }

  /* ---------- 监控 ---------- */
  var cctvScareCamera = W.cams[0].clone();
  function cctvForbidden() { return G.min >= 212 && G.min < 222; }
  function cctvBait() {
    A.slam(1, panOf(-10.5, -7.5)); A.cctvAlarm(panOf(W.poi.cctv.x, W.poi.cctv.z));
    phone('小丑', S.boss.cctvBait);
  }
  function endCctvBait() {
    if (!G.flags.sawCctv) {
      var bait = msgs.find(function (m) { return m.text === S.boss.cctvBait; });
      if (bait) {
        msgs.splice(msgs.indexOf(bait), 1);
        if (G.phoneOpen) togglePhone(true);
        phone('', S.boss.cctvWithdrawn, { sys: true });
      }
    }
    unknownText(S.unknown.identity);
  }
  function selectCCTV(channel) {
    channel = Math.max(0, Math.min(W.cams.length, channel | 0));
    G.cctvChannel = channel;
    if (NS.modes.state().night) NS.modes.nights.watch(channel);
    if (channel) G.cctvPage = Math.floor((channel - 1) / 4);
    $('cctvlabels').dataset.channel = channel;
    $('cctvlabels').dataset.page = G.cctvPage || 0;
  }
  function openCCTV() {
    if (G.cctvDown) { sub('监控是黑的——得先修好。', false, 2600); A.click(); return; }     // 设施坏了（js/market.js）
    G.cctvOpen = true; G.cctvView = 0; G.cctvShadow = false; G.cctvPage = G.cctvPage || 0;
    G.cctvForbiddenView = false; G.cctvScareAt = 0; G.cctvScareUntil = 0;
    selectCCTV(0); $('cctv-time').textContent = clockStr();
    $('hud').classList.add('monitoring');
    $('cctvlabels').style.display = 'block'; $('scan').style.opacity = 1;
    canvas.style.filter = 'grayscale(1) brightness(1.5) contrast(1.25) sepia(1) hue-rotate(72deg) saturate(2.6)';
    $('cctvred').style.opacity = G.cctvRed ? 1 : 0;
    $('cross').style.display = 'none'; refreshKeys(); A.click();
    $('lines').style.opacity = 0;
    G.cctvSecondary = false;
    cctvPlayer.group.position.set(P.x, 0, P.z);
    cctvPlayer.group.rotation.y = P.yaw + Math.PI;
  }
  function closeCCTV(quiet) {
    if (!G.cctvOpen) return;
    G.cctvOpen = false;
    $('hud').classList.remove('monitoring');
    $('cctvlabels').style.display = 'none'; $('scan').style.opacity = 0; $('cctvred').style.opacity = 0;
    canvas.style.filter = ''; $('cross').style.display = 'block'; refreshKeys(); A.click();
    fxT = 0;
    if (G.cctvShadow && !quiet) A.breath(1.45, 0.1);
    G.cctvShadow = false;
    if (pending('cctv')) {
      if (G.cctvView >= 3) { doneTask('cctv'); calm(6); }
      else sub(S.hint.patrol);
    }
  }
  function updateCCTV(dt) {
    W.cctvAlarm.visible = false;
    if (!G.cctvOpen) return;
    G.cctvView += dt;
    $('cctvred').style.opacity = G.cctvRed ? 1 : 0;
  }

  /* ---------- 时间轴 ---------- */
  function showNote(i) {
    if (!G.noteSeen[i]) W.notes[i].visible = true;
  }
  // 原版恐怖时间轴已清空，主流程由 js/modes.js 驱动五幕与无尽波次
  function checks() {
    if (NS.modes && NS.modes.isActive && NS.modes.isActive()) return;
  }


  /* ================= 每帧更新 ================= */
  function updatePlayer(dt) {
    var ms = NS.modes && NS.modes.state ? NS.modes.state() : null;
    if (ms && ms.scooterOn) {
      camera.position.set(P.x, 1.38, P.z);
      camera.rotation.set(P.pitch, P.yaw, 0);
      camera.updateMatrixWorld();
      return;
    }
    var downed = !!(NS.net && NS.net.isDowned && NS.net.isDowned());
    var modalOpen = NS.modes.nights.choosing() || ($('shop') && $('shop').classList.contains('show')) ||
                    ($('extract') && $('extract').classList.contains('show')) ||
                    ($('awards') && $('awards').classList.contains('show'));
    var f = 0, r = 0;
    G.crouch = downed || G.crouchToggle || !!(keys.ControlLeft || keys.ControlRight);
    var eye = downed ? 0.55 : (G.hide ? G.hide.y : (G.crouch ? CROUCH_EYE : EYE));
    P.y = lerp(P.y, eye, dt ? Math.min(1, dt * 12) : 1);
    var free = !downed && !modalOpen && !G.cctvOpen && !G.phoneOpen && !G.rulesOpen && !G.receiptOpen && !G.noteOpen && !G.hide && !(G.hunt && G.hunt.exec);
    if (free) {
      if (keys.KeyW || keys.ArrowUp) f += 1;
      if (keys.KeyS || keys.ArrowDown) f -= 1;
      if (keys.KeyA) r -= 1;
      if (keys.KeyD) r += 1;
      if (keys.ArrowLeft) P.yaw += dt * 2.1;
      if (keys.ArrowRight) P.yaw -= dt * 2.1;
    }
    // 体力：跑得比它快，但只能跑几秒；跑动的脚步声会把它引过来。体力耗尽时视野跟着喘气一起一伏
    var moving = f || r;
    var wantRun = free && moving && !G.crouch && (keys.ShiftLeft || keys.ShiftRight);
    if (wantRun && !G.exhausted) {
      G.stam -= dt / 5;
      if (G.stam <= 0) { G.stam = 0; G.exhausted = true; }
    } else {
      G.stam = Math.min(1, G.stam + dt / 7);
      if (G.exhausted && G.stam > 0.4) G.exhausted = false;
    }
    G.running = wantRun && !G.exhausted;
    A.setPant(G.hide && keys.Space ? 0 : (G.exhausted ? 1 : (G.stam < 0.35 ? 0.45 : 0)));
    document.body.classList.toggle('tired', G.exhausted);
    var sp = G.crouch ? 1.35 : (G.running ? 4.1 : (G.exhausted ? 2.2 : 2.8)), bob = 0;
    if (NS.modes && NS.modes.speedMul) sp *= NS.modes.speedMul();
    if (NS.npc && NS.npc.slow) sp *= NS.npc.slow();          // 被讲解师纠缠时走不快
    if (f || r) {
      var len = Math.sqrt(f * f + r * r); f /= len; r /= len;
      var sy = Math.sin(P.yaw), cy = Math.cos(P.yaw);
      var dx = (-sy * f + cy * r) * sp * dt, dz = (-cy * f - sy * r) * sp * dt;
      var oldX = P.x, oldZ = P.z;
      if (!collides(P.x + dx, P.z)) P.x += dx;
      if (!collides(P.x, P.z + dz)) P.z += dz;
      var stride = G.crouch ? 1.7 : 1.55;
      P.step += Math.hypot(P.x - oldX, P.z - oldZ);
      if (P.step >= stride) { P.step %= stride; A.step(G.crouch ? 0.5 : 1); }
      bob = Math.sin(P.step / stride * Math.PI * 2) * (G.crouch ? 0.012 : 0.03);
    }
    if (G.knockVx || G.knockVz) {
      var kx = P.x + (G.knockVx || 0) * dt, kz = P.z + (G.knockVz || 0) * dt;
      if (!collides(kx, P.z)) P.x = kx;
      if (!collides(P.x, kz)) P.z = kz;
      var kd = Math.exp(-dt * 7);
      G.knockVx = (G.knockVx || 0) * kd;
      G.knockVz = (G.knockVz || 0) * kd;
    }
    camera.position.set(P.x, P.y + bob, P.z);
    camera.rotation.set(P.pitch, P.yaw, 0);
    if (G.shake > 0) {
      G.shake -= dt;
      var k = Math.min(1, G.shake * 2.5) * 0.035;
      camera.rotation.x += (Math.random() - 0.5) * k;
      camera.rotation.y += (Math.random() - 0.5) * k;
      camera.rotation.z = (Math.random() - 0.5) * k * 0.6;
    }
    camera.updateMatrixWorld();
  }
  var flickT = 0, fxT = 0;
  function flicker(d) { flickT = Math.max(flickT, d); A.flicker(); }
  /* 给灯光染红（Stage 3 的病态暗红）或染冷（两点以后） */
  function tintColor(c, base, red, cold) {    c.copy(base);
    if (cold) { c.r *= 0.9; c.g *= 0.96; }
    if (red > 0) { c.r += (1 - c.r) * red; c.g += (0.2 - c.g) * red; c.b += (0.13 - c.b) * red; }
  }
  function updateLights(dt) {
    var hunt = !!G.hunt, st = G.dreadStage;
    /* 第二幕（没枪、被追）卖场固定坏两盏顶灯，留一片暗区；拿到 M870 的那一刻全店亮回来——
       这是「有枪 / 没枪」最直观的反差，不是忘了开灯。 */
    var hunted = !!(NS.modes && NS.modes.state && (function (ms) {
      return ms.active && ms.mode !== 'endless' && ms.act === 2 && !ms.hasGun && !ms.boss.on;
    })(NS.modes.state()));
    if (!hunted) G.dim = null;
    else if (!G.dim) {
      var idx = L.ceil.map(function (_, i) { return i; }).sort(function () { return Math.random() - 0.5; });
      G.dim = {}; G.dim[idx[0]] = 1; G.dim[idx[1]] = 1;
    }
    var f = 1;
    if (flickT > 0) { flickT -= dt; f = Math.random() < 0.45 ? 0.12 : 0.5 + Math.random() * 0.5; }
    // Stage 1：顶灯偶尔抽一下
    if (st === 1 && Math.sin(G.t * 31) * Math.sin(G.t * 2.7) > 0.93) f = Math.min(f, 0.3 + Math.random() * 0.45);
    var red = 0;
    if (st >= 3 && !hunt) {   // Stage 3：全场抽搐，并慢慢染上病态的暗红
      red = 0.35 + clamp((G.dread - 70) / 30, 0, 1) * 0.6;
      var n = 0.5 + 0.5 * Math.sin(G.t * 17) * Math.sin(G.t * 5.3);
      f = Math.min(f, 0.3 + 0.7 * n * (Math.random() < 0.08 ? 0.15 : 1));
    }
    var cold = G.cold ? 1 : 0;
    var rear = (G.rearState === 'ajar' && !G.blackout) ? (Math.random() < 0.22 ? 0.2 : 1) : 1;
    var off = G.blackout || G.lightsOff || hunt || (NS.modes && NS.modes.isBlackout && NS.modes.isBlackout());
    var ms=NS.modes.state(),nightOut=ms.night && NS.time.state.day===4 && !ms.night.done.restore;
    function dark(pl){return ms.night && NS.director.darkAt(pl.position.x,pl.position.z);}
    NS.surf.setEnvStrength(off ? 0 : nightOut ? 0.14 : f);
    L.ceil.forEach(function (pl, i) {
      var dead = (!!G.dim && G.dim[i]) || dark(pl);               // 第二幕：卖场固定灭掉两盏，留一片暗区
      var mk = pl.userData.mktDim || 1;                                        // 新翼照明故障时整体变暗（js/market.js）
      pl.intensity = (off || dead) ? 0 : pl.userData.base * f * mk;
      var pc = W.panels[i].color; pc.setScalar(off ? 0.03 : dead ? 0.05 : (0.3 + 0.7 * f) * mk);
      if (red > 0) { pc.g *= 1 - red * 0.85; pc.b *= 1 - red * 0.9; }
      tintColor(pl.color, pl.userData.col, red, cold);
    });
    L.fridge.forEach(function (pl) { pl.intensity = (off||dark(pl)) ? 0 : pl.userData.base * f; tintColor(pl.color, pl.userData.col, red * 0.6, cold); });
    W.fridgeGlow.color.setScalar(off ? 0.02 : 0.5 + 0.4 * f);
    L.back.intensity = off||dark(L.back) ? 0 : L.back.userData.base * f * rear; tintColor(L.back.color, L.back.userData.col, red * 0.5, cold);
    L.counter.intensity = off||dark(L.counter) ? 0 : L.counter.userData.base * f; tintColor(L.counter.color, L.counter.userData.col, red, cold);
    W.panelCounter.color.setScalar(off ? 0.03 : 0.3 + 0.7 * f);
    W.backBulb.color.setScalar(off ? 0.03 : 0.4 + 0.6 * f * rear);
    var roff = off || dark(L.rest) || !G.restLight;
    L.rest.intensity = roff ? 0 : L.rest.userData.base * f; tintColor(L.rest.color, L.rest.userData.col, red, cold);
    W.restPanel.color.setScalar(roff ? 0.03 : 0.3 + 0.7 * f);
    // 猎杀时把环境光也染成暗红并跟着脉动：仓库那种没有应急灯直射的角落也能看清轮廓
    L.amb.color.setHex(hunt ? 0x8a2018 : 0x8fa3c4);
    L.amb.intensity = nightOut ? 0.063 : G.blackout ? 0.05 : (hunt ? 0.13 + 0.07 * Math.sin(G.t * 2.1) : 0.1);
    var hunter = hunt && G.hunt.h.group.position;
    var interference = hunter ? clamp(1 - Math.hypot(hunter.x - P.x, hunter.z - P.z) / 7, 0, 1) : 0;
    var flashFlicker = Math.sin(G.t * 52) * Math.sin(G.t * 17) > 0.45 ? 1 - interference * 0.92 : 1;
    L.flash.intensity = G.flashOn ? 2.6 * flashFlicker : 0;
    /* castShadow 在预热时已经固定为 true（见 warmUpFlashShadow）：这里只控制阴影重绘，
       关手电时停掉阴影这一趟，开手电时立刻重绘一次。切换过程不碰任何 shader。 */
    var flashShadow = !!(G.flashOn && !G.cctvOpen);
    L.flash.shadow.autoUpdate = flashShadow;
    if (flashShadow && !G.flashShadowOn) L.flash.shadow.needsUpdate = true;
    G.flashShadowOn = flashShadow;
    W.regScreen.color.setScalar(registerPowered() ? 1 : 0.018);
    if (G.invHunt && registerPowered()) {
      var blink = 0.72 + Math.sin(G.t * 9) * 0.23;
      W.regScreen.color.setRGB(blink, 0.22 * blink, 0.12 * blink);
    }
    // 仓库的灯：坏的两盏不亮，接触不良的那盏自己一明一灭；被第五具"掐掉"的那盏永远黑着
    var wf = (Math.sin(G.t * 13) > 0.2 && Math.sin(G.t * 2.3) > -0.6) ? 1 : 0.12, wi = 0;
    W.whFix.forEach(function (fx, i) {
      var on = !off && !NS.director.darkAt(fx[0],fx[1]) && fx[2] > 0 && !G.whDead[i], k = on ? (fx[2] === 2 ? wf * f : f) : 0;
      W.whPanels[i].color.setScalar(on ? 0.25 + 0.75 * k : 0.03);
      if (fx[2] > 0) { var wl = L.wh[wi]; wl.intensity = wl.userData.base * k; tintColor(wl.color, wl.userData.col, red, cold); wi++; }
    });
    L.whFill.forEach(function (pl) { pl.intensity = off||dark(pl) ? 0 : pl.userData.base * f; tintColor(pl.color, pl.userData.col, red, cold); });
    NS.surf.whMats.forEach(function (m) { m.emissive.setScalar(off ? 0 : 0.09); });   // 仓库材质的补光，停电时全灭
    // 后仓吊灯一直在晃，后门虚开后来风，晃得更凶
    var sw = (G.rearState === 'ajar' ? 0.17 : 0.05) * Math.sin(G.t * 1.4);
    W.lamp.rotation.z = sw; W.lamp.rotation.x = sw * 0.6;
    W.neonMat.opacity = hunt ? 0 : (Math.random() < (st >= 2 ? 0.3 : 0.03) ? 0.25 : 1);
    // 安全出口灯：Stage 3 起变红；猎杀时全店只剩缓慢脉动的应急红灯
    var exitRed = (st >= 3 || hunt);
    W.exitLight.color.setHex(exitRed ? 0xff2a1a : 0x35d07f);
    W.exitLight.intensity = hunt ? 0.45 : 0.2;
    var exitMap = exitRed ? W.exitRed : W.exitGreen;
    if (W.exitSign && W.exitSign.material.map !== exitMap) {
      W.exitSign.material.map = exitMap; W.exitSign.material.needsUpdate = true;
    }
    var emergencyOn = G.blackout || hunt || nightOut || ms.night && ms.run.flags.exitReady;
    L.emg.forEach(function (pl, i) {
      var k = emergencyOn ? (0.62 + 0.3 * Math.sin(G.t * 2.1 + i * 1.7)) : 0;
      pl.intensity = k * pl.userData.base;
      pl.userData.box.material.color.setHex(emergencyOn ? (k > 0.5 ? 0xff3a2a : 0x7a120c) : 0x2a0a08);
    });
    // 雾 / 视野 / 暗角 / 扫描线 / 噪点：环境替恶意度说话，玩家看不到任何数字
    fxT -= dt;
    if (fxT <= 0) {
      fxT = 0.25;
      var k3 = hunt ? 1 : (st >= 3 ? clamp((G.dread - 70) / 30, 0, 1) : 0);
      var fcol = scene.fog.color; fcol.setHex(0x04060a);
      if (k3 > 0) { fcol.r += (0.07 - fcol.r) * k3; fcol.g += (0.012 - fcol.g) * k3; fcol.b += (0.016 - fcol.b) * k3; }
      scene.fog.density = hunt ? FOG_BASE * 1.57 : (st >= 3 ? FOG_BASE * 1.48 : st === 2 ? FOG_BASE * 1.3 : st === 1 ? FOG_BASE * 1.17 : FOG_BASE);
      var fov = 72 - 6 * k3;
      if (Math.abs(camera.fov - fov) > 0.02) { camera.fov = fov; camera.updateProjectionMatrix(); }
      var vg = (st >= 3 || hunt) ? 0.92 : st === 2 ? 0.9 : st === 1 ? 0.84 : 0.8;
      var inner = (st >= 3 || hunt) ? 24 : st === 2 ? 24 : st === 1 ? 28 : 32;
      $('vignette').style.background = 'radial-gradient(ellipse at center,rgba(0,0,0,0) ' + inner + '%,rgba(0,0,0,' + vg + ') 100%)';
      $('lines').style.opacity = G.cctvOpen || SET.qual === 'high' ? 0 : hunt || st >= 3 ? 0.24 : st === 2 ? 0.12 : 0.06;
      $('grain').style.opacity = hunt ? 0.20 : st >= 3 ? 0.16 : st === 2 ? 0.13 : 0.10;
    }
  }
  function updateDoors(dt) {
    // 后仓铁门：只有玩家能推 / 关（E），不参与自动开门
    var rd = W.rearDoor;
    rd.locked = G.rearState === 'locked';
    rd.a += ((G.rearState === 'open' ? 1 : 0) - rd.a) * Math.min(1, dt * 5);
    rd.pivot.rotation.y = rd.openYaw * rd.a;
    // 卫生间隔间门
    var st = W.stallDoor; st.a += ((st.open ? 1.3 : 0) - st.a) * Math.min(1, dt * 6); st.pivot.rotation.y = st.a;
    // 冷柜门
    W.fridgeDoors.forEach(function (d) {
      d.a += ((d.open ? -1.15 : 0) - d.a) * Math.min(1, dt * 7);
      d.pivot.rotation.y = d.a;
      if (d.fog) d.fog.opacity += ((d.open ? 0.32 : 0) - d.fog.opacity) * Math.min(1, dt * 2);
    });
    // 储物柜 / 微波炉 / 锅盖
    W.lockers.forEach(function (lk) {
      lk.a += ((lk.open ? -lk.dir * 1.35 : 0) - lk.a) * Math.min(1, dt * 7);
      lk.pivot.rotation.y = lk.a;
    });
    // 寄存单贴在门上：门怎么转，交互点就跟着走
    if (W.slip) W.slip.getWorldPosition(W.poi.slip);
    var mw = W.micro; mw.a += ((mw.open ? 1.3 : 0) - mw.a) * Math.min(1, dt * 8); mw.pivot.rotation.y = mw.a;
    W.odenLid.rotation.z += ((G.odenOn ? 0.9 : 0) - W.odenLid.rotation.z) * Math.min(1, dt * 6);
    if (W.cageDoor) {
      var cg = W.cageDoor;
      cg.a += ((cg.open ? 1.65 : 0) - cg.a) * Math.min(1, dt * 7);
      cg.pivot.rotation.y = cg.a;
    }
    if (W.gunPickup && W.gunPickup.visible) {
      W.gunPickup.rotation.y += dt * 0.8;
    }
    // 店门：有人经过或被踹开时滑开
    var ms = NS.modes && NS.modes.state ? NS.modes.state() : null;
    var fd = W.frontDoor, auto = false;
    if (G.cust) {
      var cp = G.cust.h.group.position;
      auto = Math.abs(cp.x - MKT.spots.doorIn[0]) < 1.4 && cp.z > MKT.spots.doorIn[1] && cp.z < MKT.spots.doorOut[1];
    }
    if (!auto && NS.npc && NS.npc.atFrontDoor) auto = NS.npc.atFrontDoor();      // 顾客 NPC 进门 / 离场
    fd.open = !!(ms && ms.doorKicked) || G.doorOpen || auto || (!powerOut() && G.t < (G.emptyDoorUntil || 0));
    fd.a += ((fd.open ? 1 : 0) - fd.a) * Math.min(1, dt * (ms && ms.doorKicked ? 14 : 5));
    fd.l.position.x = -fd.base - fd.a * fd.slide; fd.r.position.x = fd.base + fd.a * fd.slide;
    // 员工通道与各房间的门：有人走近就开；人走远、门洞里没人时自己关上（关着才挡视线和声音）
    // 玩家按 E 亲手开的门（manual）保持敞开，不自动关
    openMktDoorsAt(P.x, P.z);
    if (G.hunt) openDoorsNear(G.hunt);
    for (var mi = 0; mi < MKT_DOORS.length; mi++) {
      var md = MKT_DOORS[mi];
      if (md === rd) continue;
      md.a += ((md.open ? 1 : 0) - md.a) * Math.min(1, dt * 6);
      md.pivot.rotation.y = md.openYaw * md.a;
      if (md.open && !md.manual && G.t >= (md.until || 0) && !doorwayBusy(md)) { md.open = false; A.door(); }
    }
  }
  var lastPrompt = '';
  function updateInteract(dt) {
    var free = !(NS.net && NS.net.isDowned()) && !(NS.modes && NS.modes.panelOpen()) && !G.hide && !G.cctvOpen && !G.phoneOpen && !G.rulesOpen && !G.receiptOpen && !G.noteOpen && !(G.hunt && G.hunt.exec);
    var cur = free ? findTarget('E') : null, curF = free ? findTarget('F') : null,
      curG = free ? findTarget('G') : null, curX = free ? findTarget('X') : null;
    updateMarkers(free && G.started && !G.over);
    var txt = '';
    if (G.hide) txt = '<b>F</b> 出来';
    else if (free) {
      if (cur) txt = cur.label();
      if (curF) txt += (txt ? '　' : '') + curF.label();
      if (curG) txt += (txt ? '　' : '') + curG.label();
      if (curX) txt += (txt ? '　' : '') + curX.label();
    }
    if (txt !== lastPrompt) { $('prompt').innerHTML = txt; lastPrompt = txt; }
    $('prompt').style.opacity = txt ? 1 : 0;
    var hb = $('holdbar'), bar = hb.firstChild;
    if (cur && cur.hold && cur.hold() > 0 && keys.KeyE) {
      if (holdTarget !== cur) { holdTarget = cur; holdT = cur === registerInt ? G.invLocked : 0; }
      holdT += dt;
      var p = Math.min(1, holdT / cur.hold());
      if (cur.tick) cur.tick(p);
      hb.style.opacity = 1; bar.style.width = (p * 100) + '%';
      if (p >= 1) { holdT = 0; holdTarget = null; cur.done(); }
    } else if (holdTarget && (holdTarget.shared || holdTarget.nightId)) {
      holdTarget=null;holdT=0;hb.style.opacity=0;
    } else if (holdTarget === registerInt) {
      holdTarget = null; holdT = 0; hb.style.opacity = 0;
      G.invProg = G.invLocked / INV_SECONDS;
      if (registerPowered()) drawInventory();
    } else if (holdTarget) {
      var hd = holdTarget.hold ? holdTarget.hold() : 0;
      if (hd <= 0) { holdT = 0; holdTarget = null; hb.style.opacity = 0; }     // 条件已经不成立（hold 变成 0）：直接归零，别拿 0 当除数
      else {
        holdT = Math.max(0, holdT - dt * 1.5);
        var p2 = Math.min(1, holdT / hd);
        if (holdTarget.tick) holdTarget.tick(p2);
        bar.style.width = (p2 * 100) + '%';
        if (holdT <= 0) { holdTarget = null; hb.style.opacity = 0; }
      }
    } else hb.style.opacity = 0;
  }
  var holdT = 0, holdTarget = null;

  /* ================= 小地图（N 开关，默认开；10Hz） ================= */
  var mm = $('minimap'), mmCtx = mm ? mm.getContext('2d') : null, mmOn = true, mmAt = 0;
  var MM = (function () {            // 只画建筑本体 + 店前人行道；骑车冲出地图时箭头贴边
    var b = MKT.bounds || [-21, -16, 21, 16];
    return { x0: b[0] - 1, z0: b[1] - 1, w: (b[2] - b[0]) + 2, h: (b[3] - b[1]) + 4 };
  })();
  function mmX(x) { return (x - MM.x0) * mm.width / MM.w; }
  function mmZ(z) { return (z - MM.z0) * mm.height / MM.h; }
  function mmDot(x, z, r, col) { mmCtx.fillStyle = col; mmCtx.beginPath(); mmCtx.arc(mmX(x), mmZ(z), r, 0, Math.PI * 2); mmCtx.fill(); }
  function drawMinimap() {
    if (!mmCtx) return;
    var g = mmCtx, sc = mm.width / MM.w, i, c;
    g.fillStyle = '#0b0e12'; g.fillRect(0, 0, mm.width, mm.height);
    for (i = 0; i < MKT.zones.length; i++) {                 // 区域底色：室内卖区亮一点，店外压暗
      var zn = MKT.zones[i];
      g.fillStyle = zn.dept ? '#1c2735' : '#121a22';
      for (var zr = 0; zr < zn.rects.length; zr++) {
        var r = zn.rects[zr];
        g.fillRect(mmX(r[0]), mmZ(r[1]), (r[2] - r[0]) * sc, (r[3] - r[1]) * sc);
      }
    }
    for (i = 0; i < W.colliders.length; i++) {                 // 墙和家具直接用碰撞体：细长的是墙，其余是家具
      c = W.colliders[i];
      var w = c[2] - c[0], h = c[3] - c[1];
      if (w > 20 || h > 20) continue;
      g.fillStyle = Math.min(w, h) <= 0.26 ? '#d6dde5' : '#51627a';
      g.fillRect(mmX(c[0]), mmZ(c[1]), Math.max(1, w * sc), Math.max(1, h * sc));
    }
    g.fillStyle = '#c084fc'; HIDE_SPOTS.forEach(function (hs) { g.fillRect(mmX(hs.spot.fx) - 1.5, mmZ(hs.spot.fz) - 1.5, 3, 3); });
    g.fillStyle = '#4ade80'; (W.milkSupplySpots || []).forEach(function (p) { g.fillRect(mmX(p.x) - 2, mmZ(p.z) - 0.7, 4, 1.4); g.fillRect(mmX(p.x) - 0.7, mmZ(p.z) - 2, 1.4, 4); });
    var ms = NS.modes && NS.modes.state();
    if (ms && ms.active && !ms.finished) {
      if (ms.mode !== 'endless' && (ms.act === 2 || (ms.act === 3 && !ms.hasGun))) mmDot(MKT.cage.gun[0], MKT.cage.gun[2], 3.2, '#ffd166');      // 去围笼拿枪
      else if (ms.mode !== 'endless' && ms.act === 5) {
        var tgt = ms.doorKicked ? MKT.poi.scooter : MKT.poi.frontdoor;      // 先踹门，再上电驴
        mmDot(tgt[0], tgt[2], 3.2, '#2dd4bf');
      }
    }
    if (NS.npc) NS.npc.list().forEach(function (a) {
      if (!a.active || !a.visible) return;
      var st = NS.npc.status ? NS.npc.status(a) : null;
      var hostile = st ? st.attitude === 'hostile' : a.mood === 'angry';
      /* 只有玩家感觉得到的危险才画成红点：看得见 / 听得见范围内才显示，剩下的只画中性蓝 */
      var d = Math.hypot(a.x - P.x, a.z - P.z);
      if (hostile && d > 14) return;
      mmDot(a.x, a.z, hostile ? 2.6 : 2.2, hostile ? '#e5484d' : '#7dd3fc');
    });
    if (NS.net && NS.net.inMatch && NS.net.inMatch()) NS.net.players().forEach(function (p) { if (p.id !== (NS.net.id ? NS.net.id() : null) && p.x !== undefined) mmDot(p.x, p.z, 2.4, '#4ade80'); });
    var ax = Math.max(4, Math.min(mm.width - 4, mmX(P.x))), az = Math.max(4, Math.min(mm.height - 4, mmZ(P.z)));   // 骑车冲出地图时箭头贴边
    g.save(); g.translate(ax, az); g.rotate(-P.yaw);       // 屏幕 y 向下 = z 增大；yaw 逆时针为正
    g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(0, -5.5); g.lineTo(3.6, 4); g.lineTo(0, 2.2); g.lineTo(-3.6, 4); g.closePath(); g.fill(); g.restore();
  }
  function toggleMinimap(on) { mmOn = on === undefined ? !mmOn : on; if (mm) mm.style.display = mmOn ? 'block' : 'none'; if (mmOn) drawMinimap(); }

  /* ================= 环境互动的小更新 ================= */
  var steamTex = (function () {
    var c = document.createElement('canvas'); c.width = c.height = 64;
    var g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();
  var steam = [];
  (function () {
    var p = W.poi.steam;
    for (var i = 0; i < 4; i++) {
      var s = new THREE.Sprite(new THREE.SpriteMaterial({ map: steamTex, transparent: true, opacity: 0, depthWrite: false }));
      s.position.set(p.x, p.y, p.z); scene.add(s);
      steam.push({ s: s, t: i / 4, x: p.x + (Math.random() - 0.5) * 0.2, y: p.y, z: p.z + (Math.random() - 0.5) * 0.3 });
    }
  })();
  function updateProps(dt) {
    // 关东煮的蒸汽
    for (var i = 0; i < steam.length; i++) {
      var p = steam[i];
      p.t += dt * 0.5; if (p.t > 1) p.t -= 1;
      var op = G.odenOn ? Math.sin(p.t * Math.PI) * 0.7 : 0;
      p.s.material.opacity += (op - p.s.material.opacity) * Math.min(1, dt * 4);
      var k = 0.22 + p.t * 0.42;
      p.s.scale.set(k, k, 1);
      p.s.position.set(p.x + Math.sin(p.t * 6 + i) * 0.03, p.y + p.t * 0.45, p.z);
    }
    // 微波炉
    if (G.microState === 2) {
      G.microT -= dt;
      W.microGlow.color.setHex(Math.random() < 0.5 ? 0xffd98a : 0xe8b860);
      if (G.microT <= 0) {
        A.ding(); W.microGlow.color.setHex(0x0a0a0a);
        lureHunter(W.poi.micro.x, W.poi.micro.z, 6);
        G.microState = pending('micro') ? 3 : 0;      // 给顾客热的那份：等玩家来取
      }
    }
    // 水龙头：开久了，水会变色
    if (G.waterOn) {
      G.waterT += dt;
      var k2 = G.min > 200 ? Math.min(1, Math.max(0, (G.waterT - 6) / 4)) : 0;
      W.stream.material.color.setRGB(0.75 - 0.62 * k2, 0.9 - 0.86 * k2, 1 - 0.96 * k2);
      W.pool.material.color.setRGB(0.75 - 0.62 * k2, 0.9 - 0.86 * k2, 1 - 0.96 * k2);
    }
    // 卫生间：保留普通滴水氛围与正常镜面，移除老恐怖鬼敲门与自动反锁
    var inWC = nav.isInZone(P.x, P.z, 'restroom');
    if (inWC && !G.waterOn) { G.dripT -= dt; if (G.dripT <= 0) { G.dripT = 2.5 + Math.random() * 5; A.drip(); } }
    if (G.stallLocked) { G.stallLocked = false; }
    updateMirror(dt);
    // 未踹开正门前不能提前溜出店外：正门本身是实心的，这里只是兜底把人推回门内
    if (NS.modes && NS.modes.state().doorKicked) return;
    if (!G.over && P.z > MKT.poi.frontdoor[2] - 0.1) {
      P.x = MKT.spots.doorIn[0]; P.z = MKT.spots.doorIn[1]; G.doorOpen = false; A.door(); A.thud();
      toast((S.hint && S.hint.needKey) || '先打倒胖小丑拿到钥匙再踹门跑路！');
    }
  }
  /* 镜子：只是一面普通的镜子，画出你自己的倒影 */
  var mirT = 0;
  function figure(g, cx, base, s, yaw) {
    var top = base - 226 * s, ww = (58 + Math.abs(Math.cos(yaw)) * 30) * s;
    var head = cx - Math.sin(yaw) * 11 * s;
    g.fillStyle = '#1c2523';
    g.beginPath(); g.ellipse(head, top + 24 * s, 18 * s, 24 * s, 0, 0, 7); g.fill();
    g.fillStyle = '#2b3733';
    g.fillRect(head - (3 + Math.sin(yaw) * 6) * s, top + 17 * s, 6 * s, 16 * s);
    g.fillStyle = '#1c2523';
    g.fillRect(cx - 6 * s, top + 42 * s, 12 * s, 14 * s);
    g.beginPath();
    g.moveTo(cx - ww / 2, base);
    g.lineTo(cx - ww / 2, top + 70 * s);
    g.quadraticCurveTo(cx - ww / 2, top + 52 * s, cx - 12 * s, top + 52 * s);
    g.lineTo(cx + 12 * s, top + 52 * s);
    g.quadraticCurveTo(cx + ww / 2, top + 52 * s, cx + ww / 2, top + 70 * s);
    g.lineTo(cx + ww / 2, base);
    g.closePath(); g.fill();
  }
  function drawMirror(x, s, yaw) {
    var m = W.mirror, g = m.g, w = 192, h = 256;
    var lit = G.restLight && !powerOut() && !G.lightsOff;
    var gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, lit ? '#70837d' : '#161d1b');
    gr.addColorStop(0.7, lit ? '#46534f' : '#0c1110');
    gr.addColorStop(1, lit ? '#2a3331' : '#060908');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = lit ? 'rgba(0,0,0,0.18)' : 'rgba(0,0,0,0.3)'; g.lineWidth = 1;
    for (var i = 1; i < 6; i++) { g.beginPath(); g.moveTo(0, i * 34); g.lineTo(w, i * 34); g.stroke(); }
    for (var j = 1; j < 5; j++) { g.beginPath(); g.moveTo(j * 40, 0); g.lineTo(j * 40, 190); g.stroke(); }
    g.fillStyle = lit ? '#586964' : '#101615'; g.fillRect(120, 30, 72, 200);   // 隔间板的倒影
    g.fillStyle = lit ? '#2c3634' : '#080b0a'; g.fillRect(120, 30, 3, 200);
    g.fillStyle = lit ? '#eafff5' : '#1c2422'; g.fillRect(58, 9, 66, 7);        // 顶灯的倒影
    figure(g, 96 + x * 86, 256, s, yaw);
    g.fillStyle = 'rgba(0,0,0,0.2)';
    for (var k = 0; k < 6; k++) g.fillRect((k * 53 + 17) % w, (k * 97 + 31) % h, 28, 3);
    m.tex.needsUpdate = true;
  }
  function updateMirror(dt) {
    var inWC = nav.isInZone(P.x, P.z, 'restroom');
    var m = W.mirror, mp = W.poi.mirror;
    if (!inWC) { if (!m.drawn) { m.drawn = true; drawMirror(0, 0.6, 0); } return; }
    m.drawn = false;
    mirT -= dt; if (mirT > 0) return; mirT = 0.06;
    /* 镜子挂在洗手台上方那面西墙上：玩家站在它东侧，镜面横向对应的是 z */
    var tz = Math.max(-1.4, Math.min(1.4, (mp.z - P.z) / 0.36));
    var d = Math.max(0.3, P.x - mp.x);
    m.lz = tz;
    m.ls = Math.max(0.45, Math.min(1.6, 1.0 / d));
    m.yaw = angDiff(P.yaw, Math.PI / 2);
    drawMirror(m.lz, m.ls, m.yaw);
  }

  /* ================= 隐藏的恶意度（0~100）：不显示任何数字，只让环境替它说话 ================= */
  function dreadFloor() {
    if (G.floorHold && G.min < G.floorHold) return 0;        // 刚从猎杀里活下来：给一段真正的喘息时间
    return G.min >= 270 ? 50 : G.min >= 210 ? 35 : G.min >= 120 ? 15 : 0;
  }
  function addDread(v) { G.dread = clamp(G.dread + v, 0, 100); }
  function calm(v) { G.dread = Math.max(dreadFloor(), G.dread - v); }
  function panOf(x, z) {   // 声源相对玩家朝向的左右声像（正前方 0，右手边 +1）
    return Math.sin(P.yaw - Math.atan2(x - P.x, z - P.z) + Math.PI);
  }
  function rearPan() { return panOf(W.rearDoor.x, W.rearDoor.z); }   // 后仓方向
  function updateDread(dt) {
    if (G.over) return;
    var rate = 0;
    if (pending('radio')) rate += 0.55;                                         // 收音机自己响了，一直没关
    if (G.cust && G.cust.faceless && !G.cust.violated && G.cust.stage !== 'out') rate += 0.22;   // 无脸顾客一直站在柜台前
    if (G.fifth && !G.fifth.spent && !G.fifthCounted && inWarehouse(P.x, P.z)) {   // 仓库里多出来的那一具离得很近
      var fp = G.fifth.h.group.position;
      if (Math.sqrt(Math.pow(fp.x - P.x, 2) + Math.pow(fp.z - P.z, 2)) < 5) rate += 0.6;
    }
    if (G.lightsOff && !G.blackout && G.min > 120) { G.darkT += dt; if (G.darkT > 20) rate += 0.25; } else G.darkT = 0;
    G.dread += rate * curDiff().dread * dt;
    var fl = dreadFloor();
    if (G.dread < fl) G.dread = Math.min(fl, G.dread + dt * 0.5);               // 夜越深，底线越高
    G.dread = clamp(G.dread, 0, 100);
    var s = G.dread >= 100 ? 4 : G.dread >= 70 ? 3 : G.dread >= 45 ? 2 : G.dread >= 20 ? 1 : 0;
    if (s !== G.dreadStage) { var prev = G.dreadStage; G.dreadStage = s; onStage(s, prev); }
    if (G.dread >= 100 && !G.hunt && !G.blackout && !G.invHunt && !CS.on) { startHunt(); return; }
    if (!rate && !G.hunt && !G.invHunt) G.dread = Math.max(fl, G.dread - dt * 0.1);
  }
  function syncAmbience() {
    var silent = G.over || G.dreadStage >= 3 || powerOut();
    A.setAmbLevel(silent ? 0.0001 : 1);
    A.setCompressor(!silent && !G.compStop);
  }
  function updateSpatialAudio(dt) {
    G.audioT -= dt;
    if (G.audioT > 0) return;
    G.audioT = 0.1;
    var zone = MKT.zoneAt(P.x, P.z), zid = zone ? zone.id : '';
    var warehouse = zid === 'warehouse' || zid === 'dock', washroom = zid === 'restroom', corridor = zid === 'corridor';
    var outside = zid === 'sidewalk' || zid === 'parking' || zid === 'road';
    var frontRain = clamp(1 - Math.hypot(P.x - MKT.poi.frontdoor[0], P.z - MKT.poi.frontdoor[2]) / 12, 0, 1) * (0.18 + W.frontDoor.a * 0.68);
    var store = outside ? 0.12 + W.frontDoor.a * 0.3 : warehouse ? 0.04 : washroom ? 0.06 : corridor ? (W.backDoor.open ? 0.4 : 0.13) : 1;
    var washroomBuzz = G.restLight ? (washroom ? 1 : corridor && W.wcDoor.open ? 0.18 : 0) : 0;
    A.setRoomAmbience(store, outside ? 1 : Math.max(0.05, frontRain), warehouse ? 1 : corridor ? 0.3 : 0, washroomBuzz);

    if (A.radioPlaying()) {
      var radio = W.poi.radio;
      var dist = Math.hypot(P.x - radio.x, P.y - radio.y, P.z - radio.z);
      var barrier = warehouse ? 0.12 : washroom ? 0.18 : corridor && !W.backDoor.open ? 0.36 : outside ? 0.24 + W.frontDoor.a * 0.45 : 1;
      var danger = G.hunt ? 0.96 : (pending('radio') ? 0.82 : clamp((G.dread - 38) / 48, 0, 1));
      var duck = rocketHost ? 1 - 0.55 * rocketHost.radioDuck : 1;      // 浣熊的舞曲响起时把电台压低，危险声音仍然清楚
      A.updateRadio(panOf(radio.x, radio.z), barrier / (1 + (dist / 3.8) ** 2) * duck, danger);
    }
  }
  function onStage(s, prev) {
    syncAmbience();
    A.setDread(s >= 3 ? 0 : s === 2 ? 0.7 : s === 1 ? 0.3 : 0);   // 次声压迫随阶段抬起；Stage 3 起全部切入死寂
    if (s >= 2 && !G.dim) {            // 卖场里固定灭掉两盏顶灯，留下一片暗区
      var idx = [0, 1, 2, 3].sort(function () { return Math.random() - 0.5; });
      G.dim = {}; G.dim[idx[0]] = 1; G.dim[idx[1]] = 1;
      A.flicker();
    }
    if (s >= 3 && prev < 3) {           // Stage 3：死寂 + 清晰稳定的心跳 + 从后仓方向逼近的重脚步与砸门声
      A.drone(5);
      G.omenT = 2.5;
      A.heavySteps(5, 0.9, rearPan());
      schedule(3.4, function () { if (G.dreadStage === 3 && !G.hunt) A.slam(0.85, rearPan()); });
    }
  }
  /* 前兆：它不会直接杀你，只会先让你看见一些"不对劲"的小事 */
  function omen(k) {
    if (powerOut() || G.over || G.t < (G.omenCD[k] || 0)) return;
    if (k === 0) {
      var closed = W.fridgeDoors.filter(function (d) { return d.active && !d.open; });
      if (!closed.length) return;
      pick(closed).open = true; A.thump(); A.hiss(1.1, 0.07);
    }
    else if (k === 1) {
      if (G.microState !== 0 || pending('micro')) return;
      W.micro.open = false; G.microState = 2; G.microT = 3; A.micro(3);
    }
    else if (k === 2) { W.swayStrips(3.2); A.rattle(); }
    else if (k === 3) { var pw = pick(W.eyeSpots); A.tap(4, panOf(pw[0], pw[2])); G.shake = 0.2; }
    else if (k === 4) { W.receipt.visible = true; A.paper(); A.beep(); }
    else if (k === 5) disturbShop();
    G.omenCD[k] = G.t + 50;
  }
  function updateStageFx(dt) {
    var st = G.dreadStage;
    // Stage 1：压缩机每隔一阵停 2.5 秒——然后你才反应过来，刚才安静得不对劲
    if ((st >= 1 || G.compStop) && st < 3 && !powerOut()) {
      G.compT -= dt;
      if (G.compT <= 0) {
        G.compStop = !G.compStop && st >= 1;
        G.compT = G.compStop ? 2.5 : (st >= 2 ? 9 + Math.random() * 10 : 16 + Math.random() * 18);
        syncAmbience();
        if (!G.compStop) A.thump();
      }
    }
    if (G.clockGlitchT > 0) {
      G.clockGlitchT = Math.max(0, G.clockGlitchT - dt);
      if (G.clockGlitchT === 0) paintClock();
    }
    // Stage 2：耳后的呼吸与拖行声、电子钟错闪
    if (st >= 2 && !powerOut()) {
      G.breathT -= dt;
      if (G.breathT <= 0) {
        G.breathT = 9 + Math.random() * 16;
        if (!G.hunt && !G.over) { A.breath(0.8); schedule(2.6, function () { A.drag(2.4); }); }
      }
      G.clockT -= dt;
      if (G.clockT <= 0) {
        G.clockT = 7 + Math.random() * 13;
        G.clockGlitchT = 1.2;
        G.clockGlitchS = pick(['03:33', '别回头', '快 藏', '快跑', '0-1:0-2']);
        paintClock();
      }
      G.stripT = (G.stripT || 9) - dt;                                   // 仓库 PVC 软门帘无风猛晃
      if (G.stripT <= 0) { G.stripT = 13 + Math.random() * 17; if (!G.hunt && !G.over) { W.swayStrips(1.7); A.rattle(); } }
    }
    // Stage 3：前兆事件越攒越密
    if (st >= 3 && !powerOut()) {
      G.omenT -= dt;
      if (G.omenT <= 0) { G.omenT = 16 + Math.random() * 22 - (G.dread - 70) * 0.3; omen((Math.random() * 6) | 0); }
    }
  }

  /* ---------- 招财猫：正常招手（已移除老恐怖恶意盯人） ---------- */
  var catT = 0;
  function updateCat(dt) {
    var c = W.cat; if (!c) return;
    catT += dt * 3.2;
    c.paw.rotation.x = Math.sin(catT) * 0.55;
  }

  /* ---------- 心跳：只有一个出口，按"此刻最该害怕的东西"统一调度 ---------- */
  function updateHeart() {
    var lv = 0;
    if (G.hunt && !G.hunt.exec) {
      var hp = G.hunt.h.group.position, d = Math.sqrt(Math.pow(hp.x - P.x, 2) + Math.pow(hp.z - P.z, 2));
      lv = clamp(1.1 - d / 13, 0.3, 1);
      if (G.hunt.state === 'sniff' || G.hunt.state === 'drag') lv = 1;
    } else if (G.wander) {
      var wp = G.wander.h.group.position;
      lv = clamp((7 - Math.sqrt(Math.pow(wp.x - P.x, 2) + Math.pow(wp.z - P.z, 2))) / 5, 0.15, 1);
    } else if (G.dreadStage === 3) lv = 0.55 + 0.3 * clamp((G.dread - 70) / 30, 0, 1);
    A.setHeart(lv);
  }

  /* ================= 第四面墙：UI 也会骗人 ================= */
  var FAKES = [
    { key: 'lights', text: '把卖场的灯关掉' },
    { key: 'mirror', text: '去卫生间看看镜子' },
    { key: 'rear', text: '把后门打开透透气' },
    { key: 'radio', text: '把收音机打开' },
    { key: 'vend', text: '去售货机买一罐饮料' }
  ];
  function fakePending(key) { for (var i = 0; i < tasks.length; i++) if (tasks[i].fake && tasks[i].key === key && !tasks[i].dead) return true; return false; }
  function anyFake() { for (var i = 0; i < tasks.length; i++) if (tasks[i].fake) return true; return false; }
  function addFake(key) {
    var f = key ? FAKES.filter(function (x) { return x.key === key; })[0] : pick(FAKES);
    if (!f || fakePending(f.key) || anyFake()) return false;
    tasks.push({ id: 'fake', text: f.text, done: false, warn: false, fake: true, key: f.key, born: G.t, dead: 0 });
    renderTasks(); return true;
  }
  function fakeHit(key) {
    for (var i = 0; i < tasks.length; i++) {
      if (tasks[i].fake && tasks[i].key === key && !tasks[i].dead) {
        tasks.splice(i, 1); renderTasks();
        addDread(25); A.whisper(2); glitch(0.5); G.fakeDone++;
        sub(S.hint.fake);
        return true;
      }
    }
    return false;
  }
  function updateFakes(dt) {
    G.fakeT -= dt;
    if (G.fakeT <= 0) {
      G.fakeT = 40 + Math.random() * 35;
      if ((G.dread >= 50 || G.min >= 180) && !G.hunt && !G.hide && !G.cust) addFake();
    }
    for (var i = tasks.length - 1; i >= 0; i--) {
      var t = tasks[i];
      if (!t.fake) continue;
      if (t.dead) { if (G.t - t.dead > 1.6) { tasks.splice(i, 1); renderTasks(); } }
      else if (G.t - t.born > 25) { t.dead = G.t; renderTasks(); }     // 25 秒没人理：自己变成红字划掉
    }
  }
  function peekMsg(key, text) {
    if (G.min < 150 || G.flags['pk' + key]) return;
    text = text || S.unknown.watch[key];
    if (!text) return;
    G.flags['pk' + key] = 1;
    schedule(2 + Math.random() * 3, function () { if (!G.over) unknownText([text]); });
  }
  function closePanels(quiet) {
    var closed = false;
    var mw = $('memewheel'); if (mw && mw.classList.contains('show')) { mw.classList.remove('show'); closed = true; }
    if (G.receiptOpen) { closeReceipt(); closed = true; }
    if (G.noteOpen) { closeNote(); closed = true; }
    if (G.cctvOpen) { closeCCTV(quiet); closed = true; }
    if (G.phoneOpen) { togglePhone(false); closed = true; }
    if (G.rulesOpen) { toggleRules(false); closed = true; }
    return closed;
  }
  /* ================= 躲藏：储物柜 / 卫生间隔间 / 各种夹缝 ================= */
  function hideIn(h) {
    if (!h || G.hide || (G.hunt && G.hunt.exec)) return;
    var H = G.hunt, saw = false;
    if (H && !H.exec) {
      var hp = H.h.group.position, d = Math.sqrt(Math.pow(hp.x - P.x, 2) + Math.pow(hp.z - P.z, 2));
      saw = (H.state === 'chase' || G.flashOn) && d < (G.flashOn ? 6 : G.crouch ? 2.6 : 5) &&
        clearWalk(hp.x, hp.z, P.x, P.z, 0.04);
    }
    var spot = h.spot;
    if (h.locker >= 0) { W.lockers[h.locker].open = false; W.lockers[h.locker].pivot.visible = false; }   // 从里面看：门是关着的，只留一道缝
    if (h.kind === 'stall') { W.stallDoor.open = false; G.stallLocked = true; G.stallUnlock = 1e9; W.stallDoor.pivot.visible = false; }
    G.hide = Object.assign({ kind: h.kind, id: h.id, cls: h.cls, locker: h.locker }, spot);
    P.x = spot.x; P.y = spot.y; P.z = spot.z; P.yaw = spot.yaw; P.pitch = 0;
    $('slit').className = 'layer ' + G.hide.cls;
    $('slit').style.display = 'block';
    A.thump(); A.click();
    if (H) { H.sawHide = saw; if (saw) sub(S.hint.exposed); }
    emit('player:hidden', { kind: h.kind, id: h.id });
    refreshKeys();
  }
  function leaveHide() {
    var h = G.hide; if (!h) return;
    G.hide = null; $('slit').style.display = 'none';
    P.x = h.fx; P.z = h.fz;
    if (h.locker >= 0) { W.lockers[h.locker].pivot.visible = true; W.lockers[h.locker].open = true; A.thump(); }
    else if (h.kind === 'stall') { G.stallLocked = false; W.stallDoor.pivot.visible = true; W.stallDoor.open = true; A.door(); }
    if (G.hunt) {
      var H = G.hunt;
      H.sawHide = false;
      if (H.state === 'drag' || H.state === 'sniff') { H.state = 'chase'; H.repath = 0; H.lost = 0; }
    }
    showBreath(false);
    emit('player:shown', {});
    refreshKeys();
  }
  function showBreath(sniffing) {
    var strain = G.hide && G.hunt ? Math.pow(1 - G.breath, 1.5) : 0;
    $('breath-vignette').style.opacity = strain;
    $('breath-prompt').classList.toggle('on', sniffing);
    A.breathRing(strain);
  }
  function updateBreath(dt) {
    if (!(G.hide && G.hunt && keys.Space)) {
      G.breath = Math.min(1, G.breath + dt / 3);
      G.breathSpent = false;
      return;
    }
    if (G.breathSpent) return;
    G.breath = Math.max(0, G.breath - dt / curDiff().breathSec);
    if (G.breath === 0) { G.breathSpent = true; A.gasp(); }
  }

  /* ================= 寻路图 =================
     节点与边全部来自 market-data.js（165 个节点 / 215 条边），这里不再自带任何坐标。 */
  var WP = MKT.nodes, WE = MKT.edges;
  var WN = Object.keys(WP), WIDX = {}, WADJ = [];
  WN.forEach(function (k, i) { WIDX[k] = i; WADJ.push([]); });
  WE.forEach(function (e) { var a = WIDX[e[0]], b = WIDX[e[1]]; WADJ[a].push(b); WADJ[b].push(a); });
  function nodeNear(x, z) {                 // 纯几何取最近路点（给语义锚点用，不要求走得通）
    var best = -1, bd = Infinity;
    for (var i = 0; i < WN.length; i++) {
      var p = WP[WN[i]], d = Math.pow(p[0] - x, 2) + Math.pow(p[1] - z, 2);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  var ANCHOR = {
    reg: nodeNear(MKT.spots.cashier[0], MKT.spots.cashier[1]),
    northW: nodeNear(MKT.spots.huntNorthW[0], MKT.spots.huntNorthW[1]),
    northE: nodeNear(MKT.spots.huntNorthE[0], MKT.spots.huntNorthE[1]),
    south: nodeNear(MKT.spots.huntSouth[0], MKT.spots.huntSouth[1])
  };
  /* 它不被假人挡路（假人在它眼里不是障碍），但会自己推开门 */
  function skipDoorObstacle(c, doorsOpen, avoidLocked) {
    if (c === W.rearDoor.col) return doorsOpen || G.rearState !== 'locked';
    if (c === W.stallDoor.col) return W.stallDoor.open && W.stallDoor.a >= 0.85;
    if (c === W.frontDoor.col) return (doorsOpen && !(avoidLocked && W.frontDoor.locked)) || W.frontDoor.open || W.frontDoor.a > 0.45;
    if (W.cageDoor && c === W.cageDoor.col) return W.cageDoor.open || (doorsOpen && !avoidLocked);
    var d = MKT_DOORS[MKT_DOOR_COLS.indexOf(c)];
    return !!d && ((doorsOpen && !(avoidLocked && d.locked)) || (d.open && d.a >= 0.85));
  }
  function clearWalk(x0, z0, x1, z1, r, doorsOpen, trim, avoidLocked) {
    var dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
    var end = len ? Math.max(0, 1 - (trim || 0) / len) : 0;
    return !nav.blocked(x0, z0, x0 + dx * end, z0 + dz * end, r, function (c) {
      return MANN_COLS.includes(c) || skipDoorObstacle(c, doorsOpen, avoidLocked);
    });
  }
  nav.setGraph(WN.map(function (id) { return WP[id]; }), WADJ, function (a, b, opts) {
    return clearWalk(a[0], a[1], b[0], b[1], opts.radius === undefined ? 0.3 : opts.radius, true, 0, opts.avoidLockedDoors);
  });
  var GRAPH_BAD = [];
  WE.forEach(function (e) { var a = WP[e[0]], b = WP[e[1]]; if (!clearWalk(a[0], a[1], b[0], b[1], 0.3, true)) GRAPH_BAD.push(e.join('-')); });
  function nearestNode(x, z, reachable) {
    var best = -1, bd = Infinity;
    for (var i = 0; i < WN.length; i++) {
      var p = WP[WN[i]], d = Math.pow(p[0] - x, 2) + Math.pow(p[1] - z, 2);
      if (d < bd && clearWalk(x, z, p[0], p[1], 0.29, true)) { bd = d; best = i; }
    }
    if (best >= 0 || reachable) return best;
    for (i = 0; i < WN.length; i++) { p = WP[WN[i]]; d = Math.pow(p[0] - x, 2) + Math.pow(p[1] - z, 2); if (d < bd) { bd = d; best = i; } }
    return best;
  }
  var findPath = nav.findPath;
  /* 声东击西：猎杀期间主动打开收音机 / 烘手机 / 微波炉，把不在直视内的巡查者引过去 */
  function lureHunter(x, z, dur) {
    var H = G.hunt;
    if (!H || H.exec || H.state === 'chase' || H.state === 'drag' || H.state === 'sniff') return;
    H.lure = { x: x, z: z, until: G.t + (dur || 8) };
    H.retreat = false; H.wait = 0; H.state = 'search';
    planTo(H, x, z);
  }
  /* 猎杀实体的身体：平时是王警卫（js/npc-models.js），最终盘点仍是「无面的人」。
     模型的关节每帧由动画覆盖，所以转头 / 抬手都走动画参数，不直接拧关节。 */
  function makeHuntBody(who) {
    if (who === 'guard' && NS.npcModels && NS.npcModels.guard) {
      var m = NS.npcModels.guard();
      return { group: m.group, head: m.parts.head, torso: m.parts.torso, armL: m.parts.armL, armR: m.parts.armR, legL: m.parts.legL, legR: m.parts.legR, model: m };
    }
    return makeShadowHuman(2.2);
  }
  function hIdle(H, dt) {
    if (H.h.model) { H.h.model.animate(dt, { pose: 'idle', speed: 0, alert: true, look: H.look || 0 }); return; }
    NS.idleHuman(H.h, dt);
  }
  function hWalk(H, dt, speed) {
    if (H.h.model) { H.h.model.animate(dt, { pose: speed > 2.7 ? 'chase' : 'walk', speed: speed, alert: true }); return; }
    NS.walkHuman(H.h, dt, speed);
  }
  function hLook(H, yaw) { if (H.h.model) H.look = yaw; else H.h.head.rotation.y = yaw; }
  /* 猎杀实体的台词：平时是王警卫（voice-data.js），最终盘点仍走火箭模块里「无面的人」的台词 */
  function huntLine(id, o) {
    var H = G.hunt;
    if (!H || !id) return;
    o = o || {};
    var p = H.h.group.position;
    if (H.who === 'guard') {
      /* 常规调查句 prio 2；发现玩家（force）与告老师回话 prio 3 —— 告老师那段排在浣熊喊名（prio 4）之后 */
      var urgent = !!o.force || /^guard_tattle_/.test(id);
      if (NS.voice) NS.voice.say(id, { x: p.x, z: p.z, maxD: 18, gain: 1.1, prio: urgent ? 3 : 2, queue: o.queue, force: o.force, creep: true });
    } else if (NS.Rocket) NS.Rocket.monsterLine(id, o);
  }
  function startHunt(final) {
    if (G.hunt || G.over || CS.on || G.blackout || (G.invHunt && !final) || G.noHunt) return false;      // G.noHunt：自动化验证时关掉猎杀实体
    var df = curDiff();
    var who = final ? 'monster' : 'guard', h = makeHuntBody(who);
    var WH = (MKT.zone('warehouse') || {}).nodes || [], far = -1, sx = -16.9, sz = -14;   // 默认从后仓深处进来
    if (final) { var fp = MKT.spots.doorIn; sx = fp[0]; sz = fp[1]; }
    else if (inWarehouse(P.x, P.z)) {                                               // 玩家在仓库：从离他最远的路点出发
      WH.forEach(function (n) {
        var p = WP[n], d = Math.pow(p[0] - P.x, 2) + Math.pow(p[1] - P.z, 2);
        if (d > far) { far = d; sx = p[0]; sz = p[1]; }
      });
    }
    h.group.position.set(sx, 0, sz); scene.add(h.group);
    G.hunt = {
      h: h, state: 'patrol', path: [], cur: nearestNode(sx, sz), wait: 0, repath: 0, lost: 0,
      sawHide: false, exec: null, dur: final ? Infinity : df.huntMin + Math.random() * df.huntVar, t: 0, step: 0,
      final: !!final, warning: final ? 3 : df.warn, heardReg: 0, sniffT: 0, breathGap: 0, checkedHide: null,
      lure: null, blinkT: 0.45, blinkOff: 0, sees: false, tattle: null, tattleUsed: false, who: who, look: 0
    };
    removeWander(); G.wanderNext = 1e9;
    closePanels(true);
    G.doorOpen = false;
    G.hunt.radio = A.radioPlaying();
    syncAmbience(); A.radioOff(); W.radioDial.color.setHex(0x1a1a1a); A.drone(9); A.setDread(0); A.breath(1.2); A.staticBurst(0.5);
    if (final) { planNode(G.hunt, ANCHOR.reg); refreshKeys(); return true; }
    flicker(0.75); G.shake = 0.3;
    sub((S.hint && S.hint.hunt) || '王警卫来巡场护驾了！拿白奶轰退他！');
    emit('hunt:start', { who: who, final: !!final });
    schedule(2.2, function () { if (G.hunt) A.slam(1, rearPan()); });
    refreshKeys();
    return true;
  }
  function endHunt() {
    var H = G.hunt; if (!H || H.exec) return;
    if (H.tattle) H.tattle = null;                        // 剧情终止本轮猎杀：取消返回事件，清理暂退状态
    scene.remove(H.h.group); G.hunt = null;
    emit('hunt:end', { who: H.who });
    showBreath(false);
    G.dread = 0; G.dreadStage = 0;
    G.floorHold = G.min + 45; G.compStop = false; G.compT = 12;
    G.wanderNext = G.min + 20;
    if (G.blackoutPending) blackout();
    else { flicker(0.8); drawRegIdle(); }
    if (H.radio && !A.radioPlaying()) { A.radioOn(G.cold ? 'eerie' : 'mellow'); W.radioDial.color.setHex(0xff5533); }
    syncAmbience(); A.setDread(0);
    refreshKeys();
  }
  function planNode(H, to) {
    var p = H.h.group.position, from = nearestNode(p.x, p.z, true);
    H.cur = to;
    H.path = from >= 0 ? [from].concat(findPath(from, to)) : [];
  }
  function planTo(H, tx, tz) { planNode(H, nearestNode(tx, tz)); }
  function pickPatrol(H, away) {
    // 开着灯 / 在跑：它会被光和脚步声引过去；就算你什么都不做，它也会慢慢朝你这边摸
    if (!away && !G.hide && Math.random() < ((G.flashOn || G.running) ? 0.6 : 0.22)) { planTo(H, P.x, P.z); return; }
    for (var tries = 0; tries < 8; tries++) {
      var n = (Math.random() * WN.length) | 0, p = WP[WN[n]];
      if (away && Math.sqrt(Math.pow(p[0] - P.x, 2) + Math.pow(p[1] - P.z, 2)) < 6) continue;
      planNode(H, n); return;
    }
    planNode(H, 0);
  }
  function openMktDoorsAt(x, z) {
    for (var i = 0; i < MKT_DOORS.length; i++) {
      var d = MKT_DOORS[i];
      if (d.manual || d.locked) continue;
      if (!d.open && Math.hypot(x - d.x, z - d.z) < 1.5) { d.open = true; d.until = G.t + 3.5; A.door(); }
    }
  }
  function openDoorsAt(x, z) { openMktDoorsAt(x, z); }
  /* 门洞里有没有人：有人时门不关，免得把人夹住 */
  function doorwayBusy(d) {
    if (Math.abs(P.x - d.x) < 1.25 && Math.abs(P.z - d.z) < 1.25) return true;
    if (G.hunt) { var hp = G.hunt.h.group.position; if (Math.abs(hp.x - d.x) < 1.25 && Math.abs(hp.z - d.z) < 1.25) return true; }
    return !!(NS.npc && NS.npc.anyNear && NS.npc.anyNear(d.x, d.z, 1.3));
  }
  function openDoorsNear(H) { var p = H.h.group.position; openDoorsAt(p.x, p.z); }
  function moveAlong(H, speed, dt) {
    while (H.path.length) {
      var t = WP[WN[H.path[0]]];
      if (!huntStep(H, t[0], t[1], speed, dt)) return false;
      H.path.shift();
    }
    hIdle(H, dt);
    return true;
  }
  function huntStep(H, x, z, speed, dt) {
    var g = H.h.group, pos = g.position, dx = x - pos.x, dz = z - pos.z, d = Math.hypot(dx, dz);
    if (d < 0.02) return true;
    var st = Math.min(d, speed * dt), nx = pos.x + dx / d * st, nz = pos.z + dz / d * st;
    if (!clearWalk(pos.x, pos.z, nx, nz, 0.28)) { hIdle(H, dt); return false; }
    pos.x = nx; pos.z = nz;
    g.rotation.y += angDiff(Math.atan2(dx, dz), g.rotation.y) * Math.min(1, dt * 8);
    hWalk(H, dt, speed);
    H.step += st;
    if (H.step >= 1.1) {
      H.step -= 1.1;
      var near = Math.hypot(pos.x - P.x, pos.z - P.z);
      A.hunterStep(clamp(1.1 - near / 15, 0.12, 0.9), panOf(pos.x, pos.z));
      if (near < 7) G.shake = Math.max(G.shake, 0.14);
    }
    return false;
  }
  var HIDE_NODES = HIDE_SPOTS.map(function (h) { return h.spot.node; });     // 猎杀搜查时优先去的路点
  function inspectCover(H) {
    var h = G.hide, p = H.h.group.position;
    if (!h || H.checkedHide === h || h.node !== WN[H.cur] || Math.hypot(p.x - h.fx, p.z - h.fz) > 2.8) return false;
    H.state = 'sniff'; H.sniffT = 0; H.breathGap = 0; H.checkedHide = h;
    H.h.group.rotation.y = Math.atan2(h.fx - p.x, h.fz - p.z);
    A.sniff(panOf(p.x, p.z));
    G.shake = Math.max(G.shake, 0.15);
    showBreath(true);
    return true;
  }
  function dragFromCover(H) {
    H.state = 'drag'; H.dragWait = 0; H.h.head.rotation.y = 0;
    planNode(H, WIDX[G.hide.node]);
    sub(S.hint.exposed);
    var p = H.h.group.position;
    A.slam(0.9, panOf(p.x, p.z)); G.shake = 0.5;
    showBreath(false);
  }
  function retreatFromCover(H, inspected) {
    H.state = 'patrol'; hLook(H, 0); H.wait = 0;
    if (H.final) { H.retreat = true; planNode(H, inspected ? ANCHOR.northE : ANCHOR.northW); }
    else pickPatrol(H, true);
  }
  function chooseSearch(H) {
    var p = H.lastSeen || H.h.group.position;
    var options = HIDE_NODES.slice().sort(function (a, b) {
      return Math.hypot(WP[a][0] - p.x, WP[a][1] - p.z) - Math.hypot(WP[b][0] - p.x, WP[b][1] - p.z);
    });
    if (H.checkedHide) options = options.filter(function (n) { return n !== H.checkedHide.node; });
    planNode(H, WIDX[Math.random() < 0.72 ? options[0] : pick(options.slice(0, 3))]);
  }
  /* ================= 告老师：火箭叫出浮木名字 → 怪物破防 → 跑出去告老师 → 沿路回来 =================
     专用暂退状态（不是 lureHunter，也不调用 endHunt）：
     - 统一仲裁：暂退期间在 updateHunt 最前面处理，视线检测不会把怪物切回追击；
     - 本轮剩余猎杀时长暂停保存（H.t 不走），返回后续算；世界与任务时间照常推进；
     - 保留猎杀身份、最终盘点标记与任务进度；剧情终止本轮猎杀时随 endHunt / 检查点一起清掉。 */
  function rocketMap() { return (NS.Rocket && NS.Rocket.map()) || NS.rocketData.MAP; }
  function pathLen(H, toNode) {
    var p = H.h.group.position, from = nearestNode(p.x, p.z, true);
    if (from < 0 || toNode === undefined || toNode < 0) return Infinity;
    var idx = findPath(from, toNode), len = 0, cx = p.x, cz = p.z;
    for (var i = 0; i < idx.length; i++) { var w = WP[WN[idx[i]]]; len += Math.hypot(w[0] - cx, w[1] - cz); cx = w[0]; cz = w[1]; }
    return len;
  }
  /* 发动前检查：怪物能不能被打断、听不听得见、至少一个可达且离玩家够远的出口 */
  function tattleGate(o) {
    var H = G.hunt;
    if (!H || H.exec || H.tattle || H.state === 'drag') return { ok: false, reason: 'busy' };
    var p = H.h.group.position, d = Math.hypot(p.x - o.x, p.z - o.z);
    var range = o.range * (clearWalk(o.x, o.z, p.x, p.z, 0.04, true) ? 1 : o.wall);
    if (d > range) return { ok: false, reason: 'far', dist: d };
    var best = null, bl = Infinity;
    rocketMap().spots.exits.forEach(function (e) {
      var idx = WIDX[e.node], w = WP[e.node];
      if (idx === undefined || !w) return;
      if (Math.hypot(w[0] - P.x, w[1] - P.z) < o.minExitDist) return;
      var len = pathLen(H, idx);
      if (len < bl) { bl = len; best = { node: e.node, idx: idx, name: e.name, len: len }; }
    });
    if (!best) return { ok: false, reason: 'noexit' };
    return { ok: true, exit: best, dist: d };
  }
  function tattleStart(exit, by) {
    var H = G.hunt;
    if (!H || H.exec || H.tattle || H.state === 'drag' || !exit) return false;      // 一次性动作锁：同一帧只成功一次
    var hp = H.h.group.position;
    var here = nearestNode(hp.x, hp.z, true);            // 返回点：它被打断时所在的位置，而不是过期的 H.cur
    H.tattle = {
      by: by || 'player', phase: 'react', t: 0, said: 0, fails: 0, stuckT: 0,
      exit: exit, resume: here >= 0 ? here : H.cur, resumeState: H.state === 'chase' ? 'search' : (H.state === 'sniff' ? 'patrol' : (H.state || 'patrol')),
      awayFor: 0, travelBack: 0, startedAt: G.t
    };
    H.lure = null; H.wait = 0; H.path = []; H.h.head.rotation.set(0, 0, 0);
    showBreath(false);
    return true;
  }
  function tattleEnd(H) {
    var T = H.tattle; if (!T) return;
    H.tattle = null; H.tattleUsed = true;                 // 怪物返回后本轮抗重复
    H.state = T.resumeState === 'chase' ? 'search' : (T.resumeState || 'patrol');
    H.wait = 0.6; H.lost = 0; H.path = []; H.h.head.rotation.set(0, 0, 0);
    huntLine(H.who === 'guard' ? 'guard_tattle_return' : 'm_return', { queue: true });
    if (H.state === 'search') chooseSearch(H); else pickPatrol(H, false);
  }
  /* 统一失败规则：路线彻底失效时结束本次尝试，怪物恢复合理行为（代价已在介入成功时结算，不重复扣） */
  function tattleFail(H) {
    if (!H.tattle) return;
    H.tattle = null; H.tattleUsed = true;
    H.state = 'patrol'; H.wait = 0.5; H.path = []; H.h.head.rotation.set(0, 0, 0);
    pickPatrol(H, false);
  }
  function updateTattle(H, dt) {
    var T = H.tattle, R = NS.rocketData.CFG.rescue, p = H.h.group.position, df = curDiff(), speed = R.leaveSpeed * df.speed;
    T.t += dt;
    H.h.group.visible = true;
    openDoorsNear(H);                                       // 暂退期间照样自己推门，否则会卡在门口
    if (T.phase === 'react') {                             // 破防：立刻僵住、头一抽一抽；等名字喊完再回话，回完话再动身
      hIdle(H, dt);
      if (!H.h.model) H.h.head.rotation.z = Math.sin(G.t * 22) * 0.12;
      var au = NS.Rocket ? NS.Rocket.audio() : null, curLine = au ? au.busy() : null;
      if (T.said === 0) { T.said = 1; huntLine(H.who === 'guard' ? 'guard_tattle_react' : 'm_react', { queue: true }); }
      if (T.said === 1 && (!curLine || curLine.id !== 'call_name' || T.t > R.reactSec + 6)) { T.said = 2; T.reactAt = T.t; }   // 喊名最多拖 reactSec+6 秒：语音时钟停摆也不会卡死
      if (T.said === 2 && (T.t - T.reactAt >= R.reactSec || T.t > R.reactSec + 6)) {
        T.phase = 'leave'; T.t = 0;
        huntLine(H.who === 'guard' ? 'guard_tattle_go' : 'm_tattle', { queue: true });
        var to = T.resume >= 0 ? T.resume : nearestNode(p.x, p.z, true);
        T.travelBack = pathLen(H, to) / speed;
        /* 可用窗口 = 离开路程 + 停留 + 返回路程；总长被夹在 windowMin~windowMax 之间，扩图后不会意外变成一分钟 */
        var wait = R.window - T.exit.len / speed - T.travelBack;
        T.awayFor = clamp(wait, 0.6, R.windowMax);
        planNode(H, T.exit.idx);
      }
      return;
    }
    if (T.phase === 'leave') {
      var bx = p.x, bz = p.z;
      if (moveAlong(H, speed, dt)) { T.phase = 'away'; T.t = 0; if (NS.Rocket) NS.Rocket.afterRescue(); return; }
      if (Math.hypot(p.x - bx, p.z - bz) < 0.005) T.stuckT += dt; else T.stuckT = 0;
      if (T.stuckT > 1.2 || (!H.path.length && Math.hypot(p.x - WP[T.exit.node][0], p.z - WP[T.exit.node][1]) > 1.6)) {
        T.stuckT = 0;
        if (++T.fails > 2) return tattleFail(H);          // 途中路线失效：重规划；仍不行就结束本次尝试
        planNode(H, T.exit.idx);
      }
      return;
    }
    if (T.phase === 'away') {                              // 在出口磨蹭：这就是玩家的行动窗口
      hIdle(H, dt);
      hLook(H, Math.sin(G.t * 2) * 0.5);
      if (T.t >= T.awayFor) {
        T.phase = 'return'; T.t = 0;
        var back = T.resume >= 0 ? T.resume : nearestNode(p.x, p.z, true);
        if (back < 0) { var rf = rocketMap().spots.returns[0]; back = WIDX[rf.node]; }
        planNode(H, back);
      }
      return;
    }
    if (T.phase === 'return') {
      var rx = p.x, rz = p.z;
      if (moveAlong(H, speed, dt)) return tattleEnd(H);
      if (Math.hypot(p.x - rx, p.z - rz) < 0.005) T.stuckT += dt; else T.stuckT = 0;
      if (T.stuckT > 1.2 || !H.path.length) {
        T.stuckT = 0;
        if (++T.fails > 3) return tattleFail(H);
        planNode(H, T.resume >= 0 ? T.resume : nearestNode(p.x, p.z, true));
      }
    }
  }
  /* 声音事件（捣乱 / 它的脚步）：真实位置的一次声响，接入怪物已有的听觉与调查逻辑。
     怪物已经直接看见玩家时，普通掉罐子不改变它的追击优先级。 */
  function noiseEvent(x, z, radius, dur, kind) {
    var H = G.hunt;
    if (!H || H.exec || H.tattle || H.state === 'drag' || H.state === 'sniff') return false;
    var p = H.h.group.position, d = Math.hypot(p.x - x, p.z - z);
    var r = radius * (clearWalk(p.x, p.z, x, z, 0.04, true) ? 1 : NS.rocketData.CFG.mischief.noiseDecay);
    if (d > r) return false;
    if (H.state === 'chase' && H.sees) return false;      // 已经直接看见玩家：保留追击优先级
    H.lure = { x: x, z: z, until: G.t + (dur || 8), noise: kind || 'noise' };
    H.retreat = false; H.wait = 0; H.state = 'search';
    planTo(H, x, z);
    emit('noise', { x: x, z: z, by: kind || 'noise', radius: radius });
    if (H.who === 'guard') huntLine('guard_investigate');
    return true;
  }
  function updateHunt(dt) {
    var H = G.hunt; if (!H) return;
    if (H.exec) { updateExec(H, dt); return; }
    if (H.tattle) { updateTattle(H, dt); return; }        // 告老师暂退：统一仲裁，不走下面的视线检测
    if (G.t < (H.stunUntil || 0)) { hIdle(H, dt); return; }
    H.t += dt;
    var pos = H.h.group.position, d = Math.hypot(pos.x - P.x, pos.z - P.z);
    var h = G.hide;
    if (h) showBreath(H.state === 'sniff');
    if (H.checkedHide && Math.hypot(pos.x - H.checkedHide.fx, pos.z - H.checkedHide.fz) > 4.8) H.checkedHide = null;
    var df = curDiff(), spMul = df.speed;
    if (H.t < H.warning) { H.h.group.visible = false; return; }
    /* 恐鬼症式接触不良频闪 + 压迫歪头微抽搐 */
    H.blinkT -= dt;
    if (H.blinkOff > 0) {
      H.blinkOff -= dt;
      H.h.group.visible = H.blinkOff <= 0;
    } else if (H.blinkT <= 0) {
      H.blinkOff = 0.06 + Math.random() * 0.06;
      H.blinkT = (H.state === 'chase' ? 0.35 : 0.65) + Math.random() * 0.45;
      H.h.group.visible = false;
    } else H.h.group.visible = true;
    if (!H.h.model) H.h.head.rotation.z = 0.34 + Math.sin(G.t * 17) * (H.state === 'chase' ? 0.09 : 0.03);
    openDoorsNear(H);
    var hear = G.flashOn ? df.flashHear : (G.running ? 9 : (G.crouch ? 2.6 : 5));
    var visible = !h && d < hear && clearWalk(pos.x, pos.z, P.x, P.z, 0.04);
    if (visible && d < (H.final ? 1.1 : 1.05)) { execute(); return; }
    var sees = visible && (!H.retreat || G.flashOn || G.running);
    H.sees = sees;
    if (sees) {
      H.lastSeen = { x: P.x, z: P.z }; H.lost = 0; H.retreat = false; H.lure = null;
      if (H.state !== 'chase') {
        H.state = 'chase'; H.repath = 0; H.path = []; H.wait = 0; hLook(H, 0); A.slam(0.8, panOf(pos.x, pos.z));
        emit('hunt:chase', { who: H.who, x: pos.x, z: pos.z });
        if (H.who === 'guard') huntLine('guard_spot', { force: true });
      }
    } else H.lost += dt;
    if (h) {
      var nearCover = Math.hypot(pos.x - h.fx, pos.z - h.fz);
      if (H.state !== 'drag' && (H.sawHide || (G.flashOn && nearCover < 2.8 && clearWalk(pos.x, pos.z, h.fx, h.fz, 0.04)))) dragFromCover(H);
      if (H.state === 'sniff') {
        hIdle(H, dt);
        H.sniffT += dt;
        hLook(H, Math.sin(G.t * 2) * 0.27);
        if (H.sniffT > df.sniffGrace) H.breathGap = keys.Space ? 0 : H.breathGap + dt;
        if (G.breathSpent || H.breathGap >= 0.18) dragFromCover(H);
        else if (H.sniffT >= 3.5) { retreatFromCover(H, true); showBreath(false); }
        return;
      }
      if (H.state === 'drag') {
        var door = WP[h.node];
        if (moveAlong(H, 3.35 * spMul, dt) && (h.kind !== 'locker' || huntStep(H, door[0], h.fz, 2.2 * spMul, dt))) {
          if (!H.dragWait) A.slam(0.8, panOf(pos.x, pos.z));
          H.dragWait += dt;
          if (H.dragWait > 0.95) { execute(); return; }
        }
        if (H.t > H.dur + 12 && !H.dragWait) endHunt();
        return;
      }
    }
    if (H.state === 'chase') {
      if (!sees && H.final && G.t < H.heardReg) {
        H.state = 'patrol'; H.wait = 0; planNode(H, ANCHOR.reg);
      } else if (!sees && H.lost > (H.final ? 1.1 : 3)) {
        H.state = 'search'; H.wait = 0; chooseSearch(H);
      } else {
        var tx = H.lastSeen ? H.lastSeen.x : P.x, tz = H.lastSeen ? H.lastSeen.z : P.z;
        H.repath -= dt;
        if (H.repath <= 0) {
          H.repath = 0.35;
          if (clearWalk(pos.x, pos.z, tx, tz, 0.29)) H.path = [];
          else {
            var to = nearestNode(tx, tz);
            if (!H.path.length || to !== H.cur) planNode(H, to);
          }
        }
        if (H.path.length) moveAlong(H, 3.35 * spMul, dt);
        else huntStep(H, tx, tz, 3.35 * spMul, dt);
      }
    } else if (H.wait > 0) {
      hIdle(H, dt); H.wait = Math.max(0, H.wait - dt);
      hLook(H, Math.sin(G.t * 1.7) * 0.7);
    } else {
      H.h.head.rotation.y = 0;
      if (H.lure && G.t >= H.lure.until) H.lure = null;
      if (!H.lure && H.final && !H.retreat && G.t < H.heardReg && H.cur !== ANCHOR.reg) { H.state = 'patrol'; planNode(H, ANCHOR.reg); }
      if (moveAlong(H, (H.final ? 2.75 : H.state === 'search' ? 2.5 : 2.1) * spMul, dt)) {
        if (inspectCover(H)) return;
        if (H.lure) { H.lure = null; H.wait = 2.4; if (H.who === 'guard') huntLine('guard_found_nothing'); return; }
        if (H.final) {
          if (H.cur === ANCHOR.reg) retreatFromCover(H);
          else {
            H.retreat = false;
            var acrossStore = H.cur === ANCHOR.northW || H.cur === ANCHOR.northE;
            planNode(H, acrossStore && G.t >= H.heardReg ? ANCHOR.south : ANCHOR.reg);
            H.wait = 0.8;
          }
        } else if (H.state === 'search') {
          H.state = 'patrol'; pickPatrol(H, false); H.wait = 1.5;
        } else if (Math.random() < 0.45) {
          H.state = 'search'; chooseSearch(H);
        } else {
          pickPatrol(H, false); H.wait = 0.8;
        }
      }
    }
    if (H.t > H.dur && !sees) endHunt();
  }
  function execute() {
    var H = G.hunt; if (!H || H.exec || H.tattle || G.noCatch) return;      // 暂退期间或验证期不会被抓
    var pos = H.h.group.position;
    if (NS.modes && NS.modes.isActive && NS.modes.isActive()) {
      if (G.hide) leaveHide();
      var dxm = P.x - pos.x, dzm = P.z - pos.z;
      var dm = Math.max(0.3, Math.hypot(dxm, dzm));
      rocketHost.damageTarget('mj', H.who || 'guard', 25, (dxm / dm) * 5.2, (dzm / dm) * 5.2, false);
      H.stunUntil = G.t + 2.0;
      H.state = 'patrol';
      H.dragWait = 0;
      return;
    }
    if (G.hide) {
      var kind = G.hide.kind;
      leaveHide();
      if (kind === 'locker') P.x += 0.22;
      else if (kind === 'stall') P.z -= 0.28;
      H.state = 'drag';
    }
    var dx = pos.x - P.x, dz = pos.z - P.z;
    var dir = Math.hypot(dx, dz) > 0.01 ? Math.atan2(-dx, -dz) : P.yaw;
    H.h.group.visible = true;
    H.exec = { t: 0, punched: false, yaw: dir };
    G.caughtBy = { id: H.who || 'monster' };
    closePanels(true);
    G.flashOn = false;
    A.thump(); A.breath(1.05, panOf(pos.x, pos.z)); A.staticBurst(0.65);
    $('prompt').style.opacity = 0;
    $('static').style.opacity = 0.42;
    $('grab-hands').classList.add('on');
    $('fade').style.opacity = 1;
  }
  function updateExec(H, dt) {
    var e = H.exec;
    e.t += dt;
    hIdle(H, dt);
    H.h.group.rotation.y = e.yaw;
    if (H.h.model) H.h.model.animate(dt, { pose: 'chase', speed: 0, alert: true });
    else H.h.armR.rotation.x = -Math.min(1.5, e.t * 4);
    P.pitch += (-0.7 - P.pitch) * Math.min(1, dt * 5);
    if (e.t >= 1.25 && !e.punched) { e.punched = true; A.punchCard(); }
    if (e.t >= 1.85) die();
  }
  function cpClock(min) { var h = Math.floor(min / 60), m = Math.floor(min % 60); return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m; }
  /* ================= 失败演出「你已被配」（js/failshow.js） ================= */
  var CULPRIT = {
    guard:    { name: '王警卫', line: 'guard_catch' },
    monster:  { name: '无面的人', line: '' },
    lecturer: { name: '讲解师', line: 'lecturer_catch' },
    poodle:   { name: '贵宾犬', line: 'poodle_caught' },
    duck:     { name: '大禹治水鸭', line: 'duck_caught' },
    thanos:   { name: '灭霸', line: 'thanos_caught' },
    clown:    { name: '小丑', line: 'clown_domain_fail' }
  };
  function failStats() {
    var m = NS.market, done = 0, total = 0;
    tasks.forEach(function (t) {
      if (t.warn || t.fake || t.id === 'act_work' || t.id.indexOf('mkt_') === 0) return;
      total++;
      if (t.done) done++;
    });
    return {
      surviveSec: G.t,
      workDone: done + (m ? m.workDone() : 0),
      workTotal: total + (m ? m.workTotal() : 0),
      goodsLoss: m ? m.loss() : 0,
      wage: m ? m.wallet() : (NS.Rocket ? NS.Rocket.state().snacks : 0)
    };
  }
  function startFailShow(cb) {
    var c = CULPRIT[cb.id] || { name: '不明', line: '' };
    var text = c.line && NS.voice ? NS.voice.text(c.line) : '';
    emit('player:caught', { who: cb.id });
    if (c.line && NS.voice) NS.voice.say(c.line, { subtitle: false, prio: 9, force: true, noCooldown: true });
    if (NS.voice && Math.random() < 0.6) NS.voice.say(Math.random() < 0.5 ? 'antman_hell' : 'antman_run', { subtitle: false, prio: 7, queue: true, noCooldown: true });   // 隧道彩蛋里的蚁人
    NS.failShow.start({ retry: retryFromCheckpoint, stats: failStats },
      { culprit: c.name, byName: c.name, line: text, stats: failStats(), cameo: true });
  }
  /* NPC 框架抓住玩家：多人联机进入 20s 倒地救援，单人直接触发失败演出 */
  function caughtByNPC(id) {
    if (G.over || (NS.modes && NS.modes.panelOpen()) || (G.hunt && G.hunt.exec) || G.caughtBy || G.noCatch) return false;                      // G.noCatch：自动化验证时关掉「被抓」
    if (NS.net && NS.net.inMatch() && NS.net.peerCount() > 0) {
      return NS.net.isHost() && NS.net.triggerLocalDowned(id);
    }
    G.caughtBy = { id: id };
    closePanels(true);
    G.flashOn = false;
    A.thump(); A.staticBurst(0.65);
    $('prompt').style.opacity = 0;
    $('static').style.opacity = 0.42;
    $('fade').style.opacity = 1;
    schedule(0.9, die);
    return true;
  }
  function die() {
    G.over = true;
    if (NS.Rocket) NS.Rocket.onOver();
    A.setHeart(0); A.setPant(0); A.radioOff(); W.radioDial.color.setHex(0x1a1a1a); A.setAmbLevel(0.0001); showBreath(false);
    if (G.waterNode) { G.waterNode.stop(); G.waterNode = null; }
    document.body.classList.remove('tired');
    $('grab-hands').classList.remove('on'); $('static').style.opacity = 0;
    if (document.exitPointerLock) document.exitPointerLock();
    $('hud').style.opacity = 0;
    if (NS.failShow && G.caughtBy && !/[?&]nofail=1/.test(location.search)) { startFailShow(G.caughtBy); return; }
    $('dead-time').textContent = clockStr() + '　·　' + (G.cp ? '从 ' + cpClock(G.cp.min) + ' 的存档点重新开始' : '重新开始这一段夜班');
    $('dead').style.display = 'flex';
  }

  /* ================= 检查点：每个整点存一次，被抓后从最近一次重来 ================= */
  function snapshot() {
    return {
      v: 4, modeName: selectedMode, timeline: 2, t: G.t, min: G.min, time: time.save(), si: G.si, notice: G.notice, violations: G.violations.slice(),
      routineDone: G.routineDone, sales: G.sales, notesRead: G.notesRead, noteSeen: G.noteSeen.slice(), flags: JSON.parse(JSON.stringify(G.flags)),
      rearState: G.rearState, lightsOff: G.lightsOff,
      restLight: G.restLight, doorOpen: G.doorOpen, flashOn: G.flashOn,
      cctvRed: G.cctvRed, cctvLate: G.cctvLate, cams: W.camHeads.map(function (ch) { return ch.i; }),
      crouch: G.crouchToggle, fifthCounted: !!G.fifthCounted,
      countStarted: G.countStarted, counted: counted, cold: G.cold, gate: G.gate, fifthSeen: G.fifthSeen,
      viaRear: G.viaRear,
      whDead: JSON.parse(JSON.stringify(G.whDead)), slipRead: !!G.slipRead, chatN: G.chatN || 0, fakeDone: G.fakeDone,
      tasks: tasks.filter(function (t) { return !t.fake; }).map(function (t) { return { id: t.id, text: t.text, done: t.done, warn: t.warn }; }),
      msgs: msgs.map(function (m) { return { from: m.from, text: m.text, time: m.time, sys: m.sys, unknown: m.unknown }; }),
      P: { x: P.x, z: P.z, yaw: P.yaw, pitch: P.pitch },
      W: { backDoor: W.backDoor.open, wcDoor: W.wcDoor.open, stallDoor: W.stallDoor.open,
        receipt: W.receipt.visible, notes: W.notes.map(function (m) { return m.visible; }), foot: W.footprints.visible, hand: W.handprints.visible,
        radio: A.radioPlaying(),
        lockers: W.lockers.map(function (d) { return d.open; }), fridges: W.fridgeDoors.map(function (d) { return d.open; }),
        water: G.waterOn, oden: G.odenOn, can: W.can.visible, stallLocked: G.stallLocked, stallUnlock: G.stallUnlock,
        entryPrints: W.entryPrints.visible, stock: fallenBox.visible },
      mann: MANN.filter(function (m) { return !m.fifth; }).map(function (m) {
        return { x: m.h.group.position.x, z: m.h.group.position.z, counted: m.counted, i: m.i };
      }),
      fifth: G.fifth ? { x: G.fifth.ipos.x, z: G.fifth.ipos.z, step: G.fifth.step, spent: !!G.fifth.spent } : null,
      rocket: NS.Rocket ? NS.Rocket.snapshot() : null,      // 辣条库存 / 关系 / 首遇 / 已领取 / 已损坏 / 冷却与关键状态
      mktDoors: MKT_DOORS.map(function (d) { return { open: d.open, locked: !!d.locked, manual: !!d.manual }; }),
      npc: NS.npc ? NS.npc.snapshot() : null,
      market: NS.market ? NS.market.snapshot() : null,
      director: NS.director ? NS.director.snapshot() : null,
      mode: NS.modes ? NS.modes.save() : null,
      weapons: NS.weapons ? NS.weapons.save() : null
    };
  }
  function takeCheckpoint() {
    if ((NS.net && NS.net.inMatch()) || (NS.modes && (NS.modes.state().scooterOn || NS.modes.state().finished)) ||
      G.over || G.hunt || G.hide || G.cust || G.it || G.rain || G.outside || G.wander || G.blackout || G.invHunt ||
      G.arrival || G.cctvOpen || G.typingUntil > G.t || G.stockFall !== undefined ||
      G.t < (G.emptyDoorUntil || 0) || G.microState === 2 || CS.on) return false;
    G.cp = snapshot();
    G.cpNext = (Math.floor(G.min / 60) + 1) * 60;
    return true;
  }
  function applyCheckpoint(c) {
    if (!c || !Number.isFinite(c.t) || !Number.isFinite(c.min) || !c.P || !c.W || !Array.isArray(c.tasks) ||
      !Array.isArray(c.msgs) || !Array.isArray(c.mann) || !Array.isArray(c.violations)) throw new Error('检查点数据不完整');
    c = JSON.parse(JSON.stringify(c));
    closePanels(true);
    if (NS.modes) NS.modes.reset();
    pauseGame(false);
    if (NS.failShow) NS.failShow.stop();
    if (NS.voice) NS.voice.stopAll();
    if (G.hide) leaveHide();
    if (G.cust) { G.cust.inters.forEach(delInt); G.cust.items.forEach(function (m) { scene.remove(m); }); }
    [G.cust, G.hunt, G.it, G.rain, G.outside, G.wander, G.fifth].forEach(function (actor) {
      if (actor) scene.remove(actor.h.group);
    });
    if (G.fifth) {
      delInt(G.fifth.interaction);
      nav.removeCollider(G.fifth.col);
      var mci = MANN_COLS.indexOf(G.fifth.col); if (mci >= 0) MANN_COLS.splice(mci, 1);
      var mi = MANN.indexOf(G.fifth); if (mi >= 0) MANN.splice(mi, 1);
    }
    Object.keys(replayModels).forEach(function(k){replayModels[k].group.visible=false;});
    if (G.waterNode) G.waterNode.stop();
    eyeObjs.forEach(function (e) { e.g.visible = false; });
    Object.keys(G).forEach(function (key) {
      if (key !== 't' && key !== 'min') delete G[key]; // 保留对统一时钟的兼容访问器
    });
    Object.assign(G, JSON.parse(initialState), { started: true });
    CS.on = false; CS.onDone = null; keys = {}; holdTarget = null; holdT = 0;
    ['bars', 'cs-skip', 'start', 'pause', 'dead', 'ending', 'slit'].forEach(function (id) { $(id).style.display = 'none'; });
    ['static', 'flash', 'prompt', 'sub', 'fade', 'cs-sub', 'hurt', 'hurt-dir'].forEach(function (id) { $(id).style.opacity = 0; });
    updateMarkers(false);
    $('grab-hands').classList.remove('on');
    $('hud').style.opacity = 1; $('toasts').replaceChildren();
    flickT = fxT = 0;
    A.radioOff(); A.setHeart(0); A.setPant(0); A.setDread(0);
    time.restore(c.time || { realSec: c.t, shiftMin: c.min });
    G.notice = c.notice; G.violations = c.violations.slice();
    G.routineDone = c.routineDone; G.sales = c.sales || 0;
    G.noteSeen = c.noteSeen ? c.noteSeen.slice() : W.notes.map(function (_, i) { return i < c.notesRead; });
    G.notesRead = G.noteSeen.filter(Boolean).length; G.flags = JSON.parse(JSON.stringify(c.flags || {}));
    W.posterTime(G.flags.posterTime); W.fridgeLabels.visible = !G.flags.posterTime; setTyping('');
    G.rearState = c.rearState; G.lightsOff = c.lightsOff;
    G.restLight = c.restLight; G.doorOpen = c.doorOpen; G.flashOn = c.flashOn;
    G.cctvRed = c.cctvRed; G.cctvLate = c.cctvLate; G.fifthCounted = c.fifthCounted;
    W.cctvAlarm.visible = false;
    W.camHeads.forEach(function (ch, i) { W.setCam(i, c.cams && c.cams[i] === 1 ? 1 : 0); });
    G.crouchToggle = !!c.crouch; showBreath(false);
    G.countStarted = c.countStarted; counted = c.counted; G.cold = c.cold; G.gate = c.gate; G.fifthSeen = c.fifthSeen; G.viaRear = c.viaRear;
    G.whDead = Object.assign({}, c.whDead); G.slipRead = c.slipRead; G.chatN = c.chatN; G.fakeDone = c.fakeDone;
    tasks.length = 0; c.tasks.forEach(function (t) { tasks.push(Object.assign({}, t)); });
    msgs.length = 0; c.msgs.forEach(function (m) { msgs.push(Object.assign({}, m)); });
    P.x = c.P.x; P.z = c.P.z; P.yaw = c.P.yaw; P.pitch = c.P.pitch;
    P.y = EYE; P.step = 0;
    camera.fov = 72; camera.updateProjectionMatrix();
    W.backDoor.open = c.W.backDoor; W.wcDoor.open = c.W.wcDoor; W.stallDoor.open = c.W.stallDoor;
    W.backDoor.manual = W.wcDoor.manual = !!c.W.backDoor;      // 玩家亲手开的门保持敞开
    W.wcDoor.pivot.visible = W.stallDoor.pivot.visible = true;
    W.lockers.forEach(function (d, i) { d.open = !!(c.W.lockers && c.W.lockers[i]); d.pivot.visible = true; });
    W.fridgeDoors.forEach(function (d, i) { d.open = !!(c.W.fridges && c.W.fridges[i]); });
    W.receipt.visible = c.W.receipt;
    W.notes.forEach(function (m, i) {
      m.visible = !G.noteSeen[i] && (c.W.notes ? !!c.W.notes[i] : c.min >= [30, 130, 225][i]);
    });
    W.footprints.visible = c.W.foot; W.handprints.visible = c.W.hand;
    W.entryPrints.visible = !!c.W.entryPrints;
    fallenBox.visible = !!c.W.stock;
    if (fallenBox.visible && W.restockGap) {
      var fgap = W.restockGap;
      fallenBox.position.set(fgap.x + fgap.side * 0.3456, 0.09, (fgap.z0 + fgap.z1) / 2); fallenBox.rotation.set(1.396, -0.25, 0.1);
    }
    G.waterOn = W.pool.visible = W.stream.visible = !!c.W.water;
    if (G.waterOn) G.waterNode = A.waterOn();
    G.odenOn = !!c.W.oden; G.canOut = W.can.visible = !!c.W.can;
    G.stallLocked = !!c.W.stallLocked; G.stallUnlock = c.W.stallUnlock || 0;
    W.micro.open = false; W.microGlow.color.setHex(0x0a0a0a);
    G.rearState = c.rearState === 'locked' ? 'locked' : 'open';      // 老存档里的 'ajar' / 'unlocked' 一律当成敞开
    W.rearDoor.led.color.setHex(G.rearState === 'locked' ? 0x35d07f : 0xff3b30);
    W.rearDoor.a = G.rearState === 'open' ? 1 : 0;
    W.rearDoor.pivot.rotation.y = W.rearDoor.openYaw * W.rearDoor.a;
    W.lever.position.y = c.lightsOff ? 1.46 : 1.6; W.switchLed.color.setHex(c.lightsOff ? 0xff3b30 : 0x35d07f);
    c.mann.forEach(function (s, i) {
      var m = MANN[i]; if (!m) return;
      moveMannequin(m, [s.x, s.z]); m.counted = s.counted; m.i = s.i || 0; m.turned = m.rev = m.t = 0;
    });
    if (c.fifth) {
      G.fifth = addMannequin([[c.fifth.x, c.fifth.z]], false, true);
      G.fifth.born = G.t; G.fifth.step = c.fifth.step; G.fifth.spent = !!c.fifth.spent; poseFifth(G.fifth);
    }
    W.radioDial.color.setHex(0x1a1a1a);
    if (c.W.radio) { A.radioOn(c.cold ? 'eerie' : 'mellow'); W.radioDial.color.setHex(0xff5533); }
    G.dread = 0; G.dreadStage = 0;
    if (NS.Rocket) NS.Rocket.restore(c.rocket);           // 旧存档没有 rocket 字段时用默认值；库存、拾取、破坏与冷却一起回到快照
    if (NS.npc) NS.npc.restore(c.npc && JSON.parse(JSON.stringify(c.npc)));
    if (NS.market) NS.market.restore(c.market);
    if (NS.director) NS.director.restore(c.director);   // 旧存档没有导演数据：开场窗口直接判为已过，交还给 D.schedule
    if (NS.onboarding && NS.onboarding.reset) NS.onboarding.reset();
    if (NS.tension && NS.tension.reset) NS.tension.reset();
    MKT_DOORS.forEach(function (d, i) {
      if (d === W.rearDoor) return;                       // 后仓铁门只跟 G.rearState 走，上面已经摆好
      var s = c.mktDoors && c.mktDoors[i];
      d.open = !!(s && s.open); d.locked = !!(s && s.locked); d.manual = !!(s && s.manual); d.a = d.open ? 1 : 0; d.until = 0;
      d.pivot.rotation.y = d.openYaw * d.a;
    });
    if (c.mode && c.mode.active && NS.modes) {
      selectedMode = c.mode.mode;
      NS.modes.restore(JSON.parse(JSON.stringify(c.mode)));
      if (NS.weapons) NS.weapons.restore(c.weapons);
    }
    G.cp = c; G.cpNext = (Math.floor(G.min / 60) + 1) * 60;
    updateDoors(1); updateLights(0); updatePlayer(0); paintClock();
    syncAmbience(); refreshKeys();
    renderTasks(); drawRegIdle();
  }

  /* ================= 火箭浣熊（中立 NPC）：只在这里开必要接点，行为在 js/rocket.js ================= */
  var rocketHost = {
    scene: scene, W: W, A: A, G: G, P: P, camera: camera, THREE: THREE,
    now: function () { return G.t; },
    after: function (sec, fn) { schedule(sec, fn); },           // 模拟时间定时：暂停 / 菜单不偷跑，检查点恢复时一起清
    sub: sub, phone: phone, subClear: subClear,
    /* 受伤反馈的唯一入口：attacker 可以给 [x, z]，用来转出受击方向楔形 */
    hurt: function (amount, fromX, fromZ) { hurtFX(amount, fromX, fromZ); },
    addTask: addTask, doneTask: doneTask, removeTask: removeTask, setTaskText: setTaskText, pending: pending,   // 经营系统派活用
    addInt: addInt, delInt: delInt,
    holdingE: function(){return !!keys.KeyE;},
    sharedInteraction:function(id){return INT.find(function(o){return o.shared===id;});},
    collides: collides, inWorld: inWorld, inWarehouse: inWarehouse,
    projectileCollider: function (x, z) { return nav.colliderAt(x, z, skipDoorObstacle); },
    clearWalk: clearWalk, nearestNode: nearestNode, findPath: findPath, WP: WP, WN: WN, WIDX: WIDX,
    panOf: panOf,
    hunt: function () { return G.hunt; },
    playerHidden: function () { return !!G.hide; },
    breathHeld: function () { return !!(G.hide && keys.Space); },
    noise: noiseEvent, tattleGate: tattleGate, tattleStart: tattleStart, openDoors: openDoorsAt,
    setRadioDuck: function (v) { rocketHost.radioDuck = v; },
    radioDuck: 0,
    hud: function (html) { var el = $('snack'); if (el && el.innerHTML !== html) el.innerHTML = html; },
    err: function (msg) { $('err').textContent = '火箭浣熊：' + msg; },
    emit: function (ev, d) {
      emit(ev, d);
      if (ev === 'npc:drop_snack' && NS.Rocket && NS.Rocket.giveSnacks) NS.Rocket.giveSnacks(1, '轰飞鸭鸭');
    },
    caught: caughtByNPC,
    getKeys: function () { return keys; },
    checkpoint: takeCheckpoint, saveNight: saveNight, openCCTV:openCCTV, closeCCTV:closeCCTV, closePanels:closePanels,
    difficulty: function () { return SET.diff; },
    lock: lock,
    toast: function (txt) { toast(txt); },
    playersList: function () { return NS.net && NS.net.playersListForAI ? NS.net.playersListForAI() : null; },
    damageTarget: function (targetId, by, amount, kx, kz, splash) {
      if (NS.modes && NS.modes.panelOpen()) return false;
      if (targetId !== 'mj') return NS.net && NS.net.damagePeer(targetId, amount, kx, kz, splash, by);
      if (amount && NS.modes && NS.modes.isActive()) {
        var applied = NS.modes.damagePlayer(amount, by, splash);
        if (applied && (kx || kz)) rocketHost.applyKnockback(kx, kz);
        return applied;
      }
      return caughtByNPC(by);
    },
    applyKnockback: function (kx, kz) { G.knockVx = (G.knockVx || 0) + kx; G.knockVz = (G.knockVz || 0) + kz; },
    flickerLights: function (sec) { flicker(sec || 4); },
    startGuardAssist: function () { if (!G.hunt) startHunt(false); },
    endHunt: endHunt,
    endStoryHunts: endStoryHunts,
    setSpeed: function (s) { time.state.timeScale = s; },
    healSelf: function () {
      G.stam = 1; G.exhausted = false;
      if (NS.modes && NS.modes.healPlayer) NS.modes.healPlayer(50);
    },
    failNow: function (by) {
      G.caughtBy = { id: by || 'clown' };
      die();
    },
    applyNetClock: function (minute, clock) {
      var previous = clockStr();
      if (clock) { if (!time.applyNetSnapshot(clock)) return false; }
      else if (Number.isFinite(minute)) G.min = clamp(minute, 0, 360);
      if (clockStr() !== previous) paintClock();
      return true;
    },
    startFromNet: function (modeName, guest) {
      startFreshRun(modeName, guest);
      A.init(); A.resume();
      lock();
    },
    returnToLobby: function (message) {
      applyCheckpoint(freshRun);
      G.started = false; G.cp = null;
      $('hud').style.opacity = 0;
      $('start').style.display = '';
      if ($('lan-status')) $('lan-status').textContent = message;
      updateModeMenu();
      if (document.pointerLockElement) document.exitPointerLock();
    },
    onWeaponHit: function (hit) {
      if (NS.net && NS.net.isGuestMatch()) return null;
      function reachable(x, z) {
        return hit.fromX === undefined || clearWalk(hit.fromX, hit.fromZ, x, z, 0.01, false, 0.1);
      }
      if (NS.market && NS.market.domainOn && NS.market.domainOn() && NS.market.foodPos) {
        var fp = NS.market.foodPos();
        if (Math.hypot(hit.x - fp[0], hit.z - fp[1]) < 0.9 && reachable(fp[0], fp[1])) {
          if(!NS.market.damageBowl(hit.damage || 20)) return {type:'duplicate'};
          return { type: 'bowl', label: '轰拌面!' };
        }
      }
      if (NS.net && NS.net.checkMilkHit && hit.slime > 0 && !hit.melee) {
        var ff = NS.net.checkMilkHit(hit.x, hit.z, hit.remotePlayer);
        if (ff) return ff;
      }
      if (NS.npc && NS.npc.list) {
        var list = NS.npc.list();
        for (var i = 0; i < list.length; i++) {
          var a = list[i];
          if (!a.active || !a.visible) continue;
          if (Math.hypot(a.x - hit.x, a.z - hit.z) <= (hit.radius || 0.72) && reachable(a.x, a.z)) {
            if (NS.modes && NS.modes.onWeaponHitEnemy) return NS.modes.onWeaponHitEnemy(a.id, hit);
            NS.npc.hitAgent(a, hit);
            return { type: 'enemy', id: a.id };
          }
        }
      }
      if (G.hunt && G.hunt.h && G.hunt.h.group) {
        var hp = G.hunt.h.group.position;
        if (Math.hypot(hp.x - hit.x, hp.z - hit.z) <= (hit.radius || 0.75) && reachable(hp.x, hp.z)) {
          G.hunt.stunUntil = G.t + 3.5;
          toast('王警卫被白奶轰退！');
          return { type: 'guard' };
        }
      }
      return null;
    }
  };
  var selectedMode = 'nights';
  NS.bus.observe(function (ev, data) {
    if (NS.npc && NS.npc.onEvent) NS.npc.onEvent(ev, data);
    if (NS.voice && NS.voice.emit) NS.voice.emit(ev, data);
  });
  if (NS.Rocket) NS.Rocket.init(rocketHost);
  if (NS.voice) NS.voice.init({ now: function () { return time.state.uiSec; }, P: P, sub: sub, clearWalk: clearWalk, panOf: panOf });
  if (NS.npc && NS.npc.init) NS.npc.init(rocketHost);
  if (NS.market && NS.market.init) NS.market.init(rocketHost);
  if (NS.opening && NS.opening.init) NS.opening.init({ scene: scene, camera: camera, emit: emit });
  if (NS.weapons && NS.weapons.init) NS.weapons.init(rocketHost);
  if (NS.modes && NS.modes.init) NS.modes.init(rocketHost);
  if (NS.net && NS.net.init) NS.net.init(rocketHost);
  if (NS.director && NS.director.init) NS.director.init(rocketHost);
  if (NS.onboarding && NS.onboarding.init) NS.onboarding.init(rocketHost);
  if (NS.tension && NS.tension.init) NS.tension.init(rocketHost);

  /* ================= 原版卡点软节点已由 js/modes.js 接管 ================= */

  function update(rawDt) {
    var previousClock = Math.floor(G.min + 1e-9);
    var frame = time.tick(rawDt, { difficulty: SET.diff, follower: NS.net && NS.net.isGuestMatch(),
      taskFreeze: NS.modes && NS.modes.state().boss.on });
    var dt = frame.realDt;
    time.runTimers(frame);
    if (G.over) return;
    if (Math.floor(G.min + 1e-9) !== previousClock) {
      paintClock();
      var hrNow = Math.floor((G.min + 1e-9) / 60);
      if (hrNow !== G.lastHour) { G.lastHour = hrNow; emit('shift:hour', { hour: hrNow }); }
      if (!G.cust && !powerOut() && !holdTarget) drawRegIdle();
    }
    if (NS.onboarding && !G.keysFaded && NS.onboarding.state().all) { G.keysFaded = true; refreshKeys(); }
    if (!NS.net || !NS.net.isGuestMatch()) checks();
    if (G.min >= G.cpNext && !NS.modes.state().night) takeCheckpoint();
    updateStoreDetails();
    updatePlayer(dt);
    updateCustomer(dt);
    updateDoors(dt);
    updateLights(dt);
    updateProps(dt);
    if (NS.Rocket) NS.Rocket.update(frame.npcDt);
    if (NS.director) NS.director.update();
    if (NS.npc) NS.npc.update(frame.npcDt);
    if (NS.market) NS.market.update(frame.taskDt, dt);
    if (NS.weapons) NS.weapons.update(frame.combatDt);
    if (NS.modes) NS.modes.update(dt, frame.storyDt);
    if (NS.net) NS.net.update(dt);
    if (NS.voice) NS.voice.update(dt);
    if (NS.onboarding) NS.onboarding.update(dt);
    if (NS.tension) NS.tension.update(dt);
    updateDroppedStock();
    updateInteract(dt);
    updateCCTV(dt);
    updateCat(dt);
    updateBreath(dt);
    updateHunt(dt);
    updateHeart();
    updateSpatialAudio(dt);
  }

  function render() {
    var overview = G.cctvOpen && !G.cctvChannel;
    var now = performance.now();
    // 四路总览沿用上次提交的画面，选中单路即时重绘。
    if (overview && now - cctvRenderedAt < 100) return;
    cctvRenderedAt = overview ? now : -Infinity;
    renderer.getSize(renderSize);
    var w = renderSize.x, h = renderSize.y;
    if (G.cctvOpen) {
      var hw = Math.floor(w / 2), hh = Math.floor(h / 2), channel = G.cctvChannel;
      renderer.setScissorTest(true);
      renderer.autoClear = false;
      renderer.setViewport(0, 0, w, h); renderer.setScissor(0, 0, w, h); renderer.clear();
      var heads = W.camHeads || [];                 // 探头自己的模型不能挡在镜头前
      for (var j = 0; j < heads.length; j++) heads[j].g.visible = false;
      var page = G.cctvPage || 0, first = channel ? channel - 1 : page * 4, last = channel ? channel : Math.min(page * 4 + 4, W.cams.length);
      for (var i = first; i < last; i++) {
        var li = channel ? 0 : i - page * 4;              // 当前页里的位置 0..3
        var x = channel ? 0 : (li % 2) * hw, y = channel || li >= 2 ? 0 : hh;
        var vw = channel ? w : (x ? w - hw : hw), vh = channel ? h : (y ? h - hh : hh);
        var c = W.cams[i];
        if (c.aspect !== vw / vh) { c.aspect = vw / vh; c.updateProjectionMatrix(); }
        renderer.setViewport(x, y, vw, vh); renderer.setScissor(x, y, vw, vh);
        cctvPlayer.group.visible = i === 0;
        var replay=NS.modes.state().night && replayModel(NS.modes.nights.replayFigure(i+1));
        W.lighting.prepare(c, now);
        renderer.render(scene, c);
        if(replay)replay.visible=false;
      }
      cctvPlayer.group.visible = false;
      for (j = 0; j < heads.length; j++) heads[j].g.visible = true;
      renderer.autoClear = true;
    } else {
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, w, h);
      W.lighting.prepare(camera, now);
      renderer.render(scene, camera);
    }
  }

  var renderSize = new THREE.Vector2(), cctvRenderedAt = -Infinity;
  var last = performance.now(), menuT = 0;
  var steadyMenu = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function updateMenu(dt) {
    if (!steadyMenu) menuT += dt;
    camera.position.set(-6.6 + Math.sin(menuT * 0.24) * 0.18, 2.0, 12.9);
    camera.lookAt(-7.0 + Math.sin(menuT * 0.19) * 0.12, 2.05, 6);
    camera.updateMatrixWorld();
  }
  function loop(now) {
    requestAnimationFrame(loop);
    var raw = Math.max(0, Math.min(0.25, (now - last) / 1000)); last = now;
    var intermission = NS.modes && NS.modes.state().night && NS.modes.state().night.closed;
    var running = !CS.on && G.started && !G.paused && !G.over && !intermission && !(NS.modes && NS.modes.state().finished);
    if (!running) time.tick(raw, { paused: true });
    if (CS.on) { updateCutscene(raw); if (NS.voice) NS.voice.update(raw); }
    else if (!G.started) updateMenu(raw);
    else if (G.over || (NS.modes && NS.modes.state().finished)) {
      if (NS.net) NS.net.update(raw);
    } else if (running) {
      // 卡帧时用多个小步补齐，避免时间变慢或跨过薄碰撞体。
      var steps = Math.max(1, Math.ceil(raw / 0.05));
      for (var i = 0; i < steps && !G.over && !G.paused && !NS.modes.state().night?.closed; i++) update(raw / steps);
    }
    else if (NS.net && NS.net.inMatch()) NS.net.update(raw);
    W.updateWeather(steadyMenu && !G.started ? 0 : raw, !powerOut() && !G.lightsOff);
    if (NS.opening && NS.opening.active()) NS.opening.update(raw);
    if (NS.failShow && NS.failShow.active()) { NS.failShow.update(raw); if (G.over && NS.voice) NS.voice.update(raw); }
    render();
    if (mmOn && now - mmAt >= 100) { mmAt = now; drawMinimap(); }
  }

  /* ================= 输入 ================= */
  var lockT = 0, lastMX = 0, lastMY = 0, dragMoved = 0;
  function lock() {
    try { var p = canvas.requestPointerLock && canvas.requestPointerLock(); if (p && p.catch) p.catch(function () { }); } catch (e) { }
  }
  function pauseGame(on) {
    G.paused = on; $('pause').style.display = on ? 'flex' : 'none';
    if (NS.Rocket) NS.Rocket.onPause(on);
    if (NS.voice) NS.voice.pause(on);
    if (on) { A.breathRing(0); $('resumebtn').focus({ preventScroll: true }); }
    keys = {}; dragging = false; refreshKeys();
  }
  function onKey(code) {
    if (CS.on) {
      if (code === 'KeyE' || code === 'Space' || code === 'Enter' || code === 'Escape') endCutscene();
      return;
    }
    if (!G.started || G.over) return;
    if (NS.modes && NS.modes.panelOpen() && code === 'Escape') return;
    if (code === 'F11') {
      if (window.NS_DESKTOP && window.NS_DESKTOP.toggleFullscreen) {
        window.NS_DESKTOP.toggleFullscreen();
      } else if (document.fullscreenElement) {
        document.exitFullscreen();
      } else {
        try { document.documentElement.requestFullscreen(); } catch (e) { }
      }
      return;
    }
    if (NS.modes.state().night && !G.paused && !G.cctvOpen && !G.phoneOpen && !G.rulesOpen &&
        !G.hide && !NS.net.isDowned() && NS.modes.nights.input(code)) return;
    if (code === 'KeyM') { A.toggleMute(); return; }
    if (code === 'BracketLeft') { setSens(SET.sens - 0.1); return; }
    if (code === 'BracketRight') { setSens(SET.sens + 0.1); return; }
    if (code === 'Escape') {
      if (document.pointerLockElement !== canvas && performance.now() - unlockT > 120 && !closePanels(false)) pauseGame(!G.paused);
      return;
    }
    if (G.paused || (NS.modes && NS.modes.panelOpen()) || (G.hunt && G.hunt.exec)) return;
    if (NS.net && NS.net.isDowned()) return;
    if (code === 'KeyT') {
      G.flashOn = !G.flashOn; A.click(); emit('coach:key', { code: code, hit: false });
      if (!G.flashOn) peekMsg('fl');
      return;
    }
    if (code === 'KeyP') { emit('coach:key', { code: code, hit: false }); return; }   // 老手：随时跳过带班
    if (G.hide) { if (code === 'KeyF') leaveHide(); return; }
    if (G.receiptOpen) { if (code === 'KeyE' || code === 'KeyF' || code === 'Space') closeReceipt(); return; }
    if (G.noteOpen) { if (code === 'KeyE' || code === 'KeyF' || code === 'Space') { closeNote(); A.paper(); } return; }
    if (G.cctvOpen) {
      if (code === 'KeyE') closeCCTV();
      else if(code==='Space'&&NS.modes.state().night) NS.modes.nights.capture();
      else if (/^(Digit|Numpad)[0-9]$/.test(code)) {
        var ck = Number(code.slice(-1));
        if (ck === 0) selectCCTV(0);                         // 0：四分屏
        else if(ck<=W.cams.length) selectCCTV(ck);
      }
      else if (code === 'KeyR' && !G.cctvChannel) {          // 四分屏下按 R 翻页
        G.cctvPage = ((G.cctvPage || 0) + 1) % Math.ceil(W.cams.length / 4); selectCCTV(0); A.click();
      }
      else if (G.cctvChannel && (code === 'KeyA' || code === 'KeyD' || code === 'KeyR')) {
        var ch = W.camHeads[G.cctvChannel - 1];
        G.cctvScareUntil = 0;
        W.setCam(ch.idx, (ch.i + 1) % 2); A.servo();
      }
      return;
    }
    if (code === 'KeyN') { toggleMinimap(); return; }
    if (code === 'KeyH') { toggleRules(); return; }
    if (code === 'KeyQ') { togglePhone(); return; }
    if (code === 'KeyB') {
      var mw = $('memewheel');
      if (mw) mw.classList.toggle('show');
      return;
    }
    if (/^(Digit|Numpad)[1-4]$/.test(code)) {
      var mwEl = $('memewheel');
      if (mwEl && mwEl.classList.contains('show')) {
        triggerMeme(Number(code.slice(-1)) - 1);
        mwEl.classList.remove('show');
        return;
      }
    }
    if (G.phoneOpen || G.rulesOpen) return;
    if (code === 'Space') {
      var msSp = NS.modes && NS.modes.state ? NS.modes.state() : null;
      if (msSp && msSp.scooterOn && A.scooterHorn) { A.scooterHorn(); return; }
    }
    if (code === 'KeyR') {
      if (NS.weapons && NS.weapons.state && NS.weapons.state().unlocked) { emit('coach:key', { code: code, hit: true }); NS.weapons.reload(); return; }
    }
    if (code === 'KeyV') {
      var msV = NS.modes && NS.modes.state ? NS.modes.state() : null;
      if (msV && msV.scooterOn && NS.modes.toggleScooterCam) { NS.modes.toggleScooterCam(); return; }
      if (NS.weapons && NS.weapons.switchWeapon) { NS.weapons.switchWeapon(); return; }
    }
    if (code === 'KeyU') {
      if (NS.weapons && NS.weapons.placeTrap) { NS.weapons.placeTrap(); return; }
    }
    if (code === 'KeyC') { G.crouchToggle = !G.crouchToggle; return; }
    if (code === 'KeyE') {
      var t = findTarget('E');
      emit('coach:key', { code: code, hit: !!t });
      if (t && !(t.hold && t.hold() > 0)) t.act();
    } else if (code === 'KeyF') {
      var t2 = findTarget('F');
      emit('coach:key', { code: code, hit: !!t2 });
      if (t2) t2.act();
    } else if (code === 'KeyG') {          // 请浣熊喊名字（救场）
      var t3 = findTarget('G');
      emit('coach:key', { code: code, hit: !!t3 });
      if (t3) t3.act();
    } else if (code === 'KeyX') {          // 劝它安静点
      var t4 = findTarget('X');
      emit('coach:key', { code: code, hit: !!t4 });
      if (t4) t4.act();
    }
  }
  function triggerMeme(idx) {
    var memes = S.memes || [];
    var m = memes[idx];
    if (!m) return;
    toast((NS.net ? NS.net.localName() : 'MJ') + ': ' + m.text);
    if (NS.voice && m.id) NS.voice.say(m.id, { prio: 2, force: true });
    if (NS.net && NS.net.sendMeme) NS.net.sendMeme(m.id, m.text);
  }
  Array.prototype.forEach.call(document.querySelectorAll('.mw-item'), function (el) {
    el.addEventListener('click', function () {
      triggerMeme(Number(el.getAttribute('data-idx')) || 0);
      var mw = $('memewheel'); if (mw) mw.classList.remove('show');
    });
  });
  window.addEventListener('keydown', function (e) {
    var playing = G.started && !G.paused && !G.over;
    if (CS.on && /^(KeyE|Space|Enter|Escape)$/.test(e.code)) e.preventDefault();
    if (!playing && !CS.on && e.code !== 'Escape') return;
    if (playing && (e.code === 'Tab' || e.code === 'Space' || e.code.indexOf('Arrow') === 0 ||
      (e.ctrlKey && /^(Key[WASD]|Control)/.test(e.code)))) e.preventDefault();
    var first = !keys[e.code];
    keys[e.code] = true;
    if (first) onKey(e.code);
  });
  window.addEventListener('keyup', function (e) { keys[e.code] = false; });
  window.addEventListener('blur', function () { keys = {}; dragging = false; });
  canvas.addEventListener('contextmenu', function (e) { if (G.started) e.preventDefault(); });
  document.addEventListener('mousemove', function (e) {
    if (!G.started || G.paused || G.over || CS.on) return;
    var locked = document.pointerLockElement === canvas;
    if (!locked && !dragging) return;
    if (G.cctvOpen || G.phoneOpen || G.rulesOpen || G.receiptOpen || G.noteOpen || (G.hunt && G.hunt.exec)) return;
    var mx = e.movementX || 0, my = e.movementY || 0;
    if (locked) {
      // 刚锁定指针的头几十毫秒、或者浏览器吐出的离谱位移：一律丢掉，不让视角瞬移
      if (performance.now() - lockT < 80) { lastMX = mx; lastMY = my; return; }
      if (Math.abs(mx) > 180 || Math.abs(my) > 180) return;
      if (Math.abs(mx - lastMX) > 160 || Math.abs(my - lastMY) > 160) { lastMX = mx; lastMY = my; return; }
    } else {
      // 没锁定时（指针被系统拦掉 / 浏览器不支持）：退化成按住拖拽，用 clientX 差值
      if (!(e.buttons & 1)) { dragging = false; return; }
      mx = lastMX === null ? 0 : e.clientX - lastMX; my = lastMY === null ? 0 : e.clientY - lastMY;
      dragMoved += Math.abs(mx) + Math.abs(my);
      if (Math.abs(mx) > 120 || Math.abs(my) > 120) { lastMX = e.clientX; lastMY = e.clientY; return; }
    }
    lastMX = locked ? mx : e.clientX; lastMY = locked ? my : e.clientY;
    var k = 0.0023 * SET.sens, maxStep = 0.35;
    var dyaw = Math.max(-maxStep, Math.min(maxStep, mx * k)), dpitch = Math.max(-maxStep, Math.min(maxStep, my * k));
    P.yaw -= dyaw;
    P.pitch = Math.max(-1.35, Math.min(1.35, P.pitch - dpitch * (SET.invertY ? -1 : 1)));
    if (G.hide) {
      P.yaw = G.hide.yaw + clamp(angDiff(P.yaw, G.hide.yaw), -0.28, 0.28);
      P.pitch = clamp(P.pitch, -0.28, 0.28);
    }
  });
  canvas.addEventListener('mousedown', function (e) {
    if (G.started && !G.paused && !G.over && !CS.on) {
      if (e.button === 0 && NS.weapons && NS.weapons.state && NS.weapons.state().unlocked) {
        NS.weapons.fire();
      } else if (e.button === 2 && NS.weapons && NS.weapons.setADS) {
        NS.weapons.setADS(true);
      }
    }
    if (e.button !== 0 || document.pointerLockElement === canvas) return;
    lastMX = e.clientX; lastMY = e.clientY; dragMoved = 0;
    dragging = true;      // 先当拖拽：只有"按下没怎么动"（单击）才去请求锁定指针，不会一按就瞬移
  });
  window.addEventListener('mouseup', function (e) {
    if (e.button === 2 && NS.weapons && NS.weapons.setADS) NS.weapons.setADS(false);
    if (e.button !== 0) return;
    if (dragging && dragMoved < 6 && G.started && !G.paused && !G.over && !CS.on && document.pointerLockElement !== canvas) lock();
    dragging = false;
  });
  var unlockT = -Infinity;
  document.addEventListener('pointerlockchange', function () {
    var locked = document.pointerLockElement === canvas;
    if (locked) { hadLock = true; lockT = performance.now(); lastMX = lastMY = 0; pauseGame(false); return; }
    unlockT = performance.now();
    dragging = false; keys = {}; lastMX = null; lastMY = null;
    if (NS.modes && NS.modes.panelOpen()) return;
    if (NS.modes.nights.choosing()) NS.modes.nights.cancel();
    if (closePanels(false)) return;
    if (hadLock && G.started && !G.over && !CS.on) pauseGame(true);
  });
  $('resumebtn').addEventListener('click', function () { pauseGame(false); lock(); });
  if (window.NS_DESKTOP && window.NS_DESKTOP.isExe) {
    document.body.classList.add('desktop-app');
    Array.prototype.forEach.call(document.querySelectorAll('.desktop-fs-btn'), function (btn) {
      btn.addEventListener('click', function () { window.NS_DESKTOP.toggleFullscreen(); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('.desktop-exit-btn'), function (btn) {
      btn.addEventListener('click', function () { window.NS_DESKTOP.exit(); });
    });
  }
  bindSettings();
  fit();
  window.addEventListener('resize', fit);
  var cpParam = new URLSearchParams(location.search).get('cp'), CP_KEY = 'nightshift.cp';
  function restoreSavedRun() {
    if (!cpParam) return false;
    try {
      var raw = cpParam === '1' ? sessionStorage.getItem(CP_KEY) : cpParam;
      if (!raw) throw new Error('这个标签页没有可恢复的检查点');
      var saved = JSON.parse(raw);
      if (saved && saved.mode && saved.mode.active) applyCheckpoint(saved);
      else startFreshRun(saved && saved.modeName || selectedMode, false);
      sub(cpClock(G.min) + '，从这里继续。', false, 3000);
      return true;
    } catch (e) {
      $('err').textContent = '检查点：' + e.message;
      return false;
    }
  }
  Array.prototype.forEach.call(document.querySelectorAll('.mode-btn'), function (btn) {
    btn.addEventListener('click', function () {
      selectedMode = btn.getAttribute('data-mode') || 'story';
      updateModeMenu();
      Array.prototype.forEach.call(document.querySelectorAll('.mode-btn'), function (b) {
        b.classList.toggle('on', b === btn);
      });
    });
  });
  var skinSel = $('lan-skin');
  if (skinSel && NS.playerSkins) {
    skinSel.value = NS.playerSkins.currentId();
    skinSel.addEventListener('change', function () { NS.playerSkins.set(skinSel.value); });
  }
  $('gobtn').addEventListener('click', function () {
    if (NS.net && NS.net.waitingForHost()) return;
    if (selectedMode === 'nights' && !cpParam && !confirmFresh && NS.modes.nights.readSave()) {
      confirmFresh = true;
      $('gobtn').textContent = '再次点击，覆盖旧进度';
      return;
    }
    A.init(); A.resume(); A.setDread(0);
    if (NS.voice) NS.voice.preload();
    $('start').style.display = 'none';
    G.started = true;
    renderTasks(); drawRegIdle();
    window.focus(); lock();
    if (APP) { try { document.documentElement.requestFullscreen(); } catch (e) { } }
    if (selectedMode === 'nights' && !cpParam) {
      startFreshRun('nights',false);
      NS.net.startMatch('nights');
      saveNight();
      return;
    }
    if (!restoreSavedRun()) {
      cutscene(NS.opening && NS.opening.steps ? NS.opening.steps(INTRO) : INTRO, function () {
        emit('shift:start', {});
        P.yaw = Math.atan2(-4, -4.1); P.pitch = -0.045;
        $('hud').style.opacity = 1;
        if (NS.modes) NS.modes.start(selectedMode);
        if (NS.net) NS.net.startMatch(selectedMode);
        G.cp = snapshot();
      });
    }
  });
  var freshRun = snapshot();
  var saveWarning = false;
  function saveNight() {
    var s = NS.modes.state();
    if (!s.night || s.finished || s.scooterOn || s.boss.on || s.hp <= 0 || G.over || NS.net.isGuestMatch()) return false;
    var data = snapshot();
    if (G.hide) { data.P.x=G.hide.fx; data.P.z=G.hide.fz; }
    G.cp = JSON.parse(JSON.stringify(data));
    var ok = NS.modes.nights.save(data);
    $('shift-save').textContent = ok ? '已保存 · 可从大厅继续' : '本次存储不可用，请直接继续下一夜。';
    if (!ok && !saveWarning) { saveWarning = true; toast('存档写入失败，本局仍可继续。'); }
    return ok;
  }
  var confirmFresh = false;
  function updateModeMenu() {
    confirmFresh = false;
    var nightly = selectedMode === 'nights', c = NS.modes.nights.readSave();
    $('continue-night').hidden = !nightly || !c;
    var album=NS.modes.nights.completed();
    if (c) $('continue-night').textContent = (c.mode.run.seed===album.seed && c.time.day===7?'重温':'继续')+'　·　第 ' + c.time.day + ' 夜　' + NS.nightBook.titles[c.time.day] + (c.mode.night.closed ? ' / 已交班' : '');
    $('gobtn').textContent = nightly ? (c ? '重新开始七夜' : '开始第一夜') : selectedMode === 'story' ? '打卡 · 五幕快速班' : '开始无尽班次';
    $('start-intro').textContent = nightly ? (album.found.length ? '上次结局「'+album.last+'」　已收集 '+album.found.length+' / 5' : '领工牌，给顾客找零。　留好每一张小票。') :
      selectedMode === 'story' ? '一晚五幕。做完两单，去办公室汇报。' : '抵住每一波混乱，趁休息时补给。';
  }
  function resumeNight(c) {
    if (!c || NS.net.waitingForHost()) return;
    A.init(); A.resume();
    try {
      applyCheckpoint(c);
      NS.net.startMatch('nights');
      if (!c.mode.night.closed) lock();
      else A.bgm('off');
    } catch (e) {
      console.warn('读取夜班存档失败',e);
      rocketHost.returnToLobby('存档不完整，已返回大厅。');
    }
  }
  $('continue-night').onclick = function () { resumeNight(NS.modes.nights.readSave()); };
  $('shift-lobby').onclick = restartShift;
  $('shift-next').onclick = function () {
    var s = NS.modes.state(), d = time.state.day;
    if (!s.night || !s.night.closed || d >= 7 || NS.net.isGuestMatch()) return;
    var run = s.run, wallet = NS.market.wallet(), r = NS.Rocket.state();
    applyCheckpoint(freshRun);
    time.state.day = d+1;
    P.yaw = -0.58; P.pitch = -0.045;
    NS.Rocket.state().rel = r.rel; NS.Rocket.state().met = r.met;
    NS.Rocket.state().intro = r.intro;
    NS.market.earn(wallet,'上班结余','balance:' + (d+1));
    NS.modes.start('nights',run);
    NS.net.startMatch('nights');
    saveNight(); lock();
  };
  updateModeMenu();
  function startFreshRun(modeName, guest) {
    selectedMode = modeName === 'nights' ? 'nights' : (modeName === 'endless' ? 'endless' : 'story');
    applyCheckpoint(freshRun);
    P.yaw = selectedMode === 'nights' ? -0.58 : Math.atan2(-4, -4.1); P.pitch = -0.045;
    if (!guest && NS.modes) NS.modes.start(selectedMode);
    G.cp = snapshot();
  }
  function restartShift() {
    if (NS.net && NS.net.inMatch()) {
      NS.net.leaveRoom();
      rocketHost.returnToLobby('单人模式（未开启联机）');
      return;
    }
    location.assign(location.href.split(/[?#]/)[0] + location.hash);
  }
  $('againbtn').addEventListener('click', restartShift);
  var awReplay = $('awards-replay'), awMenu = $('awards-menu');
  if (awReplay) awReplay.addEventListener('click', function () {
    replayShift();
  });
  if (awMenu) awMenu.addEventListener('click', restartShift);
  function replayShift() {
    if (NS.net && NS.net.isGuestMatch()) {
      var waiting = '等待房主开始新一局。';
      $('awards-sub').textContent = waiting;
      $('dead-time').textContent = waiting;
      sub(waiting, false, 3000);
      return;
    }
    startFreshRun(selectedMode, false);
    if (selectedMode === 'nights') saveNight();
    if (NS.net) NS.net.startMatch(selectedMode);
    lock();
  }
  function retryFromCheckpoint() {
    if (NS.modes.state().night && !NS.net.isGuestMatch() && G.cp && G.cp.mode.night) { resumeNight(G.cp); return; }
    if (NS.net && NS.net.inMatch()) { replayShift(); return; }
    if (!G.cp) { restartShift(); return; }
    try {
      sessionStorage.setItem(CP_KEY, JSON.stringify(G.cp));
      var url = new URL(location.href), cur = new URLSearchParams(location.search);
      url.search = '?cp=1';
      ['devvoice', 'diff', 'seed', 'nofail'].forEach(function (k) { if (cur.get(k) !== null) url.searchParams.set(k, cur.get(k)); });
      if (url.href === location.href) location.reload();
      else location.assign(url.href);
    } catch (e) {
      applyCheckpoint(G.cp);
      lock();
    }
  }
  $('retrybtn').addEventListener('click', retryFromCheckpoint);

  /* 胶片噪点：一张 128px 的随机噪点图，每 90ms 挪一次位置 */
  (function () {
    var c = document.createElement('canvas'); c.width = c.height = 128;
    var g = c.getContext('2d'), id = g.createImageData(128, 128);
    for (var i = 0; i < id.data.length; i += 4) {
      var v = (Math.random() * 255) | 0;
      id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255;
    }
    g.putImageData(id, 0, 0);
    var url = 'url(' + c.toDataURL() + ')';
    $('grain').style.backgroundImage = url;
    $('static').style.backgroundImage = url;
    setInterval(function () {
      var p = ((Math.random() * 128) | 0) + 'px ' + ((Math.random() * 128) | 0) + 'px';
      $('grain').style.backgroundPosition = p;
      $('static').style.backgroundPosition = p;
    }, 90);
  })();

  renderTasks();
  $('fade').style.opacity = 0;
  if (cpParam === '1' && restoreSavedRun()) {
    function resumeSavedAudio() {
      window.removeEventListener('keydown', resumeSavedAudio, true);
      window.removeEventListener('pointerdown', resumeSavedAudio, true);
      A.init(); A.resume(); syncAmbience();
      if (NS.voice) NS.voice.preload();
      if (G.cp && G.cp.W && G.cp.W.radio) { A.radioOn(G.cold ? 'eerie' : 'mellow'); W.radioDial.color.setHex(0xff5533); }
      if (G.waterOn && !G.waterNode) G.waterNode = A.waterOn();
    }
    window.addEventListener('keydown', resumeSavedAudio, true);
    window.addEventListener('pointerdown', resumeSavedAudio, true);
  } else if (cpParam && cpParam !== '1') $('gobtn').textContent = '继续这一段夜班';
  /* 调试用：?shot=x,z,yaw,pitch 跳过开场直接站到指定位置（截图 / 检查画面用）
     可选：&t=分钟 跳到指定时间，&dread=0~100 设定恶意度，&hunt=1 直接触发猎杀，
     &fake=1 插一条伪造待办，&hide=躲藏位 id（见 market-data.js 的 hideSpots），&need=oden|micro 放一位有需求的顾客，
     &cp=JSON 从存档点恢复，&gate=n 卡在第 n 道软节点，&fifth=1 / &fifthat=x,z / &count=1 / &noenv=1 / &tex=名称 / &pause=1 */
  (function () {
    var m = /[?&]shot=([-\d.,]+)/.exec(location.search);
    if (!m) return;
    var v = m[1].split(',').map(Number);
    P.x = v[0]; P.z = v[1]; P.yaw = v[2] || 0; P.pitch = v[3] || 0;
    $('start').style.display = 'none'; $('fade').style.opacity = 0;
    G.started = true; $('hud').style.opacity = 1;
    var t = /[?&]t=([\d.]+)/.exec(location.search);
    if (t) {
      G.min = clamp(+t[1], 0, 360); G.t = G.min * time.secPerGameMin(SET.diff); paintClock();
      G.cold = G.min >= 120;
    }
    if (cpParam && cpParam !== '1') restoreSavedRun();
    var dr = /[?&]dread=([\d.]+)/.exec(location.search);
    if (dr) G.dread = +dr[1];
    if (/[?&]fake=1/.test(location.search)) addFake();
    var nd = /[?&]need=(\w+)/.exec(location.search);
    if (nd) { G.min = 60; G.t = 60 * time.secPerGameMin(SET.diff); spawnCustomer('normal', nd[1]); }
    if (/[?&]fifth=1/.test(location.search)) spawnFifth();
    var fa = /[?&]fifthat=([-\d.,]+)/.exec(location.search);   // 调试：把第五具直接钉在某个位置
    if (fa) { var fv = fa[1].split(',').map(Number); G.fifth = addMannequin([fv], false, true); G.fifth.born = G.t; }
    if (MANN.length && /[?&]count=1/.test(location.search)) { addTask('count', '清点仓库的假人（0 / 4）'); schedule(0.8, function () { countMannequin(MANN[0]); }); }
    var dfp = /[?&]diff=(easy|normal|hard)/.exec(location.search);
    if (dfp) setDiff(dfp[1]);
    if (/[?&]hunt=1/.test(location.search)) startHunt();
    var hd = /[?&]hide=([\w-]+)/.exec(location.search);   // 调试：直接钻进某个躲藏位（用 market-data 的 id）
    if (hd) hideIn(hideById(hd[1]) || HIDE_SPOTS[0]);
    if (/[?&]noenv=1/.test(location.search)) {   // 调试：关掉地砖的环境反射
      var fm = scene.getObjectByName('batch:floor');
      if (fm && fm.material) { fm.material.envMap = null; fm.material.needsUpdate = true; }
    }
    var tx = /[?&]tex=(\w+)/.exec(location.search);   // 调试：把某张程序化贴图直接铺在屏幕上检查
    if (tx && NS.surf.tex[tx[1]]) {
      var tc = NS.surf.tex[tx[1]]().image;
      tc.style.cssText = 'position:fixed;left:0;top:0;width:1280px;height:auto;z-index:9999';
      document.body.appendChild(tc);
    }
    renderTasks(); drawRegIdle();
    if (/[?&]pause=1/.test(location.search)) { G.paused = true; $('pause').style.display = 'flex'; }
  })();
  // 一键直达模式与各阶段 URL 调试参数（?mode=story&stage=chase|gun|boss|escape 或 ?mode=endless）
  (function () {
    var qs = new URLSearchParams(location.search);
    var md = qs.get('mode');
    if (!md) return;
    $('start').style.display = 'none'; $('fade').style.opacity = 0;
    G.started = true; $('hud').style.opacity = 1;
    if (NS.modes) NS.modes.start(md === 'endless' ? 'endless' : 'story');
    var stg = qs.get('stage');
    if (md === 'story' && stg && NS.modes) {
      if (stg === 'chase') { NS.modes.setAct(2); }
      else if (stg === 'gun') { NS.modes.setAct(3); P.x = -10.6; P.z = -20.8; P.yaw = 0; }
      else if (stg === 'boss') { NS.modes.openCage(); NS.modes.pickupGun(); P.x = -2.0; P.z = 2.5; P.yaw = 0; NS.modes.setAct(4); }
      else if (stg === 'escape') { NS.modes.openCage(); NS.modes.pickupGun(); NS.modes.state().hasKey = true; NS.modes.setAct(5); P.x = -0.5; P.z = 4.6; P.yaw = Math.PI; }
    }
  })();
  NS.debug = {
    G: G, P: P, W: W, camera: camera, scene: scene, renderer: renderer, tasks: tasks, INT: INT, SET: SET,
    find: function (k) { var t = findTarget(k || 'E'); return t ? t.label() : null; },
    setSpeed: function (s) { time.state.timeScale = s; },
    giveShotgun: function () { if (NS.modes) { NS.modes.openCage(); NS.modes.pickupGun(); } },
    refillAmmo: function () { if (NS.weapons) NS.weapons.supply('调试补弹'); },
    startChase: function () { if (NS.modes) { if (!NS.modes.isActive()) NS.modes.start('story'); NS.modes.setAct(2); } },
    startBoss: function () { if (NS.modes) { if (!NS.modes.isActive()) NS.modes.start('story'); NS.modes.openCage(); NS.modes.pickupGun(); NS.modes.setAct(4); } },
    damageBoss: function (n) { return NS.modes && NS.modes.damageBoss ? NS.modes.damageBoss(n) : null; },
    unlockEscape: function () { if (NS.modes) { NS.modes.state().hasKey = true; NS.modes.setAct(5); } },
    startEndless: function () { if (NS.modes) NS.modes.start('endless'); },
    nextWave: function () { if (NS.modes) NS.modes.nextEndlessWave(); },
    setSkin: function (id) { return NS.playerSkins ? NS.playerSkins.set(id) : null; },
    splashScreen: function (i, d) { if (NS.slimeFX) NS.slimeFX.splashScreen(i || 0.85, d || 2.5); },
    damagePlayer: function (n) { if (NS.modes) NS.modes.damagePlayer(n || 20, 'clown', true); },
    healPlayer: function (n) { if (NS.modes) NS.modes.healPlayer(n || 50); },
    spawnWander: spawnWander, spawnEyes: spawnEyes, glitch: glitch, violate: violate,
    CS: function () { return CS; }, cutscene: cutscene, MANN: MANN,
    collides: collides, inWorld: inWorld, inWarehouse: inWarehouse,
    setDread: function (v) { G.dread = v; }, addDread: addDread, setDiff: setDiff, lureHunter: lureHunter,
    startHunt: startHunt, endHunt: endHunt, execute: function () { if (G.hunt) execute(); },
    hideIn: hideIn, leaveHide: leaveHide, snapshot: snapshot, applyCheckpoint: applyCheckpoint,
    schedule: schedule, WP: WP, WE: WE, WN: WN, WIDX: WIDX, rocketHost: rocketHost, graphBad: function () { return GRAPH_BAD.slice(); }, clearWalk: clearWalk,
    fakeHit: fakeHit, addFake: addFake, peek: peekMsg, omen: omen,
    update: update, render: render, press: function (c) { onKey(c); }, keys: function () { return keys; }, updateCutscene: function (dt) { time.tick(dt, { paused: true }); updateCutscene(dt); },
    target: function (k) { return findTarget(k || 'E'); },
    countMannequin: countMannequin, spawnFifth: spawnFifth, findPath: findPath, nearestNode: nearestNode,
    HIDE_SPOTS: HIDE_SPOTS, drawMinimap: drawMinimap, toggleMinimap: toggleMinimap, selectCCTV: selectCCTV, openCCTV: openCCTV,
    addTask: addTask, doneTask: doneTask, pending: pending, removeTask: removeTask, failStats: failStats,
    rocket: NS.Rocket, tattleGate: tattleGate, tattleStart: tattleStart, noise: noiseEvent,
    blackout: blackout, restorePower: restorePower, endBlackout: endBlackout,
    voice: NS.voice, npc: NS.npc, market: NS.market, marketData: MKT, failShow: NS.failShow, opening: NS.opening,
    weapons: NS.weapons, modes: NS.modes, net: NS.net, audio: A, story: S,
    emit: emit, caught: caughtByNPC, toast: toast,
    /* 自动化验证用：关掉猎杀 / 被抓；快进（直接跑 update，不渲染） */
    noHunt: function (v) { G.noHunt = v !== false; }, noCatch: function (v) { G.noCatch = v !== false; },
    advance: function (sec, dt) { var d = dt || 0.05, n = Math.round(sec / d); for (var i = 0; i < n && !G.over; i++) update(d); return G.t; }
  };
  $('stock-load').remove();
  requestAnimationFrame(loop);
}).catch(function(e){
  document.getElementById('art-label').textContent='启动失败 · '+e.message;
  document.getElementById('err').textContent=String(e.stack||e);
  console.error(e);
});
