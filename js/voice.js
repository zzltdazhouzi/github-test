/* 夜班 · 通用空间语音引擎
   —— 3D 定位与距离衰减、墙壁 / 门 / 货架遮挡、广播喇叭 / 电话 / 对讲机滤镜、分区混响、
      同一台词多变体随机、对白冷却、与实际配音时长同步的字幕、事件总线、NPC 自主对话脚本。
   素材缺失时静音运行：字幕照常、控制台如实报告一次，不用静音片段 / 蜂鸣 / 占位音冒充。
   台词与角色定义在 js/voice-data.js；火箭浣熊的音频（舞曲、捣乱音效）在 js/rocket-audio.js。 */
(function () {
  'use strict';
  var NS = (window.NS = window.NS || {});
  var A = NS.audio, V = NS.voiceData;
  if (!A || !V) return;

  var host = null;
  var bufs = {}, state = {}, waiters = {};
  var manifest = null, manifestTried = false, manifestDone = false, manifestCbs = [];
  var missing = {}, warned = false, preloaded = false;
  var channels = {};            // 频道：main（主线）/ conv（自主对话）/ react（事件反应）/ ambient（闲聊）
  var lastSaid = {}, lastVar = {}, deadVar = {}, reactT = {};
  var listeners = {}, convs = {}, convSeq = 0;
  var zoneRevs = {}, noiseBuf = null, shaperCache = {};
  var sub = { owner: null, queue: [] };
  var stats = { played: 0, silent: 0, skipped: 0, cooled: 0, preempted: 0 };
  var zones = null;
  // Only transmit decisions about *which* line is spoken. Each listener mixes
  // distance, direction, occlusion and subtitle range from their own position.
  var utterances=[],spoken=0,received=0,day=0,prevTime=0,quietUntil=0;
  function checkTime(){
    var d=NS.time&&NS.time.state.day,t=now();
    if(d!==day||prevTime>t+1){
      day=d;lastSaid={};reactT={};quietUntil=0;utterances=[];
    }
    prevTime=t;
  }
  function inShift(){return !!(NS.modes&&NS.modes.state().night);}
  function announce(req,ch,t){
    var o=req.o;
    if(!inShift()||!NS.net||!NS.net.inMatch()||NS.net.isGuestMatch()||req.char==='mj'||o.silent)return;
    utterances.push({seq:++spoken,at:t,id:req.id,variant:req.variant,priority:req.prio,channel:ch.name,
      x:o.x,z:o.z,filter:o.filter,gain:o.gain,range:o.maxD,zone:o.zone,area:o.zoneName,
      subtitle:o.subtitle,creep:o.creep});
    if(utterances.length>4)utterances.shift();
  }
  function speaking(){
    return utterances.filter(function(line){return now()-line.at<.85&&line.at<=now();});
  }
  function listen(lines){
    if(!Array.isArray(lines)||!NS.net.isGuestMatch())return;
    lines.forEach(function(line){
      if(!line||!Number.isSafeInteger(line.seq)||line.seq<=received||!V.lines[line.id])return;
      received=line.seq;
      var channel=['main','conv','react','ambient'].includes(line.channel)?line.channel:'main';
      say(line.id,{variant:line.variant,prio:line.priority,channel:channel,force:true,noCooldown:true,
        x:line.x,z:line.z,filter:line.filter,gain:line.gain,maxD:line.range,zone:line.zone,zoneName:line.area,
        subtitle:line.subtitle,creep:line.creep});
    });
  }
  function doorChime(x,z){
    if(!host||!host.P)return;
    var p=spatial(x,z,19,.42);
    if(p.gain>.015)A.paChime({vol:p.gain,pan:p.pan,muffle:p.occ});
  }

  function ctx() { return A.ctx(); }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function now() { return host ? host.now() : 0; }
  function src(path) { var inline = window.NS_INLINE_ASSETS || {}; return inline[path] || path; }
  function chan(name) { name = name || 'main'; return channels[name] || (channels[name] = { cur: null, queue: [], name: name }); }
  function clear(x0, z0, x1, z1, r, doors) { return host && host.clearWalk ? host.clearWalk(x0, z0, x1, z1, r, doors) : true; }
  function panOf(x, z) { return host && host.panOf ? host.panOf(x, z) : 0; }

  /* ---------- 素材加载 ---------- */
  function loadClip(path, cb) {
    var st = state[path];
    if (st === 2) { if (cb) cb(bufs[path]); return; }
    if (st === -1) { if (cb) cb(null); return; }
    if (cb) (waiters[path] = waiters[path] || []).push(cb);
    if (st === 1) return;
    var c = ctx();
    if (!c || !window.fetch) return;                    // 音频还没初始化（玩家还没点"开始"）：先挂起，等 preload() 再试；不能当成"素材缺失"
    state[path] = 1;
    fetch(src(path)).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.arrayBuffer();
    }).then(function (ab) {
      return new Promise(function (resolve, reject) {
        var p = c.decodeAudioData(ab, resolve, reject);
        if (p && p.then) p.then(resolve, reject);
      });
    }).then(function (buf) {
      bufs[path] = buf; state[path] = 2; flush(path, buf);
    }).catch(function () {
      state[path] = -1; noteMissing(path); flush(path, null);
    });
  }
  function flush(path, buf) {
    var q = waiters[path] || [];
    waiters[path] = [];
    q.forEach(function (fn) { fn(buf); });
  }
  /* 缺失的素材如实记下来并在控制台说明一次 */
  function noteMissing(path) {
    missing[path] = true;
    if (warned) return;
    warned = true;
    setTimeout(function () {
      var list = Object.keys(missing);
      if (window.console && console.warn) console.warn('[语音] ' + (V.dev ? '开发期临时素材' : '正式配音素材') + '缺失 ' + list.length + ' 个：' + list.slice(0, 12).join(', ') + (list.length > 12 ? ' …' : '') + '（静音运行，字幕照常；不会用静音 / 蜂鸣 / 占位冒充）');
    }, 0);
  }
  function loadManifest(cb) {
    if (cb) manifestCbs.push(cb);
    /* 清单早就取回来了（音频还没初始化时就会先取一次）：直接回调，别让后来的回调永远挂着 ——
       否则玩家点「开始」后的整批预加载不会发生，每句台词都要等第一次用到才现去加载，控制台也不报就绪数量 */
    if (manifestTried) { if (manifestDone) flushManifest(); return; }
    manifestTried = true;
    if (!window.fetch) { manifestDone = true; flushManifest(); return; }
    fetch(src(V.manifest)).then(function (res) {
      if (!res.ok) throw new Error('no manifest');
      return res.json();
    }).then(function (j) { manifest = j && j.items ? j : null; }).catch(function () { manifest = null; }).then(function () { manifestDone = true; flushManifest(); });
  }
  function flushManifest() { var q = manifestCbs; manifestCbs = []; q.forEach(function (fn) { fn(manifest); }); }

  /* ---------- 台词 / 变体 ---------- */
  function keyOf(id) { var L = V.lines[id]; return L ? L.char + '/' + id : id; }
  /* 这条台词有哪些变体文件：清单里有就以清单为准（不会去请求不存在的文件），没有清单就按声明的变体数猜 */
  function filesOf(id) {
    var L = V.lines[id];
    if (!L) return [];
    var key = keyOf(id), out = [];
    if(manifestTried&&!manifestDone)return [];
    if (manifest) {
      var it = manifest.items[key];
      if (!it || !it.files) return [];
      it.files.forEach(function (f, i) { out.push({ n: f.n || i + 1, path: V.dir + L.char + '/' + f.file, dur: f.dur || 0 }); });
      return out;
    }
    for (var n = 1; n <= (L.variants || 1); n++) {
      if (deadVar[id] && deadVar[id][n]) continue;
      out.push({ n: n, path: V.file(L.char, id, n), dur: 0 });
    }
    return out;
  }
  function hasAudio(id) {
    var L = V.lines[id];
    if (!L) return false;
    if (manifest) return !!manifest.items[keyOf(id)];
    for (var n = 1; n <= (L.variants || 1); n++) if (state[V.file(L.char, id, n)] === 2) return true;
    return false;
  }
  function durOfFile(f, id) {
    var b = bufs[f.path];
    if (b) return b.duration;
    if (f.dur) return f.dur;
    var L = V.lines[id];
    return L ? L.dur : 2.5;
  }
  /* 变体随机：不会连着重复同一个；只有一个可用时就是它 */
  function pickVariant(id, want) {
    var fs = filesOf(id);
    if (!fs.length) return null;
    if (want) { for (var i = 0; i < fs.length; i++) if (fs[i].n === want) { lastVar[id] = want; return fs[i]; } }
    if (fs.length === 1) return fs[0];
    var last = lastVar[id], pool = fs.filter(function (f) { return f.n !== last; });
    if (!pool.length) pool = fs;
    var f = pool[(Math.random() * pool.length) | 0];
    lastVar[id] = f.n;
    return f;
  }
  /* 字幕 / 朗读文本：变体可以有自己的文字（奇异博士的学历变体） */
  function textOf(id, n) { var L = V.lines[id]; if (!L) return ''; return (L.vtext && L.vtext[n - 1]) || L.text; }
  function sayOf(id, n) { var L = V.lines[id]; if (!L) return ''; return (L.vsay && L.vsay[n - 1]) || L.say || L.text; }
  /* 供外部取时长（排队、演出编排）：取第一个可用变体的时长 */
  function dur(id) {
    var fs = filesOf(id);
    if (!fs.length) { var L0 = V.lines[id]; return L0 ? L0.dur : 0; }
    return durOfFile(fs[0], id);
  }

  /* ---------- 空间：距离衰减 + 遮挡 + 声像 + 身后高频 ---------- */
  function zoneList() {
    if (zones) return zones;
    var out = [], seen = {};
    function add(list) { (list || []).forEach(function (z) { if (!seen[z.id]) { seen[z.id] = 1; out.push(z); } }); }
    add(NS.rocketData && NS.rocketData.MAP ? NS.rocketData.MAP.zones : null);
    add(NS.marketData ? NS.marketData.zones : null);
    zones = out;
    return out;
  }
  function zoneAt(x, z) {
    var zs = zoneList();
    for (var i = 0; i < zs.length; i++) {
      var rs = zs[i].rects;
      for (var k = 0; k < rs.length; k++) if (x >= rs[k][0] && x <= rs[k][2] && z >= rs[k][1] && z <= rs[k][3]) return zs[i].id;
    }
    return 'default';
  }
  /* 遮挡：三条射线（中心 + 两侧各 0.3m）里被墙 / 门 / 货架挡住的比例。门关着算挡。 */
  function occlusion(x, z) {
    if (!host || !host.P) return 0;
    var P = host.P, dx = x - P.x, dz = z - P.z, d = Math.hypot(dx, dz);
    if (d < 0.35) return 0;
    var nx = -dz / d * 0.3, nz = dx / d * 0.3, blocked = 0;
    if (!clear(P.x, P.z, x, z, 0.04, false)) blocked++;
    if (!clear(P.x, P.z, x + nx, z + nz, 0.04, false)) blocked++;
    if (!clear(P.x, P.z, x - nx, z - nz, 0.04, false)) blocked++;
    return blocked / 3;
  }
  function spatial(x, z, maxD, wall) {
    var P = host.P, dx = x - P.x, dz = z - P.z, d = Math.hypot(dx, dz);
    var k = clamp(1 - d / maxD, 0, 1);
    var g = k * k * (3 - 2 * k);                                   // 平滑衰减
    var occ = occlusion(x, z);
    var front = d > 0.01 ? (dx * -Math.sin(P.yaw) + dz * -Math.cos(P.yaw)) / d : 1;   // 1 正前，-1 正后
    var rear = clamp(-front, 0, 1);
    return { gain: g * (1 - (1 - wall) * occ) * (1 - 0.1 * rear), pan: panOf(x, z), occ: occ, rear: rear, d: d,
      zone: zoneAt(x, z), sameZone: zoneAt(P.x, P.z) === zoneAt(x, z) };
  }

  /* ---------- 滤镜：广播喇叭 / 电话 / 对讲机 ---------- */
  function shaper(drive) {
    var key = String(drive);
    if (shaperCache[key]) return shaperCache[key];
    var n = 1024, c = new Float32Array(n), norm = Math.tanh(drive);
    for (var i = 0; i < n; i++) { var x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(drive * x) / norm; }
    shaperCache[key] = c;
    return c;
  }
  function buildFilter(c, name) {
    var f = V.filters[name];
    if (!f || !f.hp) return null;
    var hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = f.hp; hp.Q.value = 0.7;
    var pk = c.createBiquadFilter(); pk.type = 'peaking';
    pk.frequency.value = name === 'speaker' ? 1900 : 1300; pk.Q.value = 1.1; pk.gain.value = name === 'speaker' ? 7 : 4;
    var ws = c.createWaveShaper(); ws.curve = shaper(f.drive); ws.oversample = '2x';
    var lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = f.lp; lp.Q.value = 0.8;
    hp.connect(pk); pk.connect(ws); ws.connect(lp);
    var tail = lp;
    if (name === 'speaker') {                                       // 喇叭装在空旷的店里：一声短回声
      var dl = c.createDelay(0.5); dl.delayTime.value = 0.12;
      var fb = c.createGain(); fb.gain.value = 0.22;
      var wet = c.createGain(); wet.gain.value = 0.32;
      lp.connect(dl); dl.connect(fb); fb.connect(dl); dl.connect(wet); wet.connect(lp);
    }
    return { in: hp, out: tail, noise: f.noise, noiseFreq: name === 'speaker' ? 1800 : (name === 'phone' ? 2400 : 3000) };
  }
  function noise() {
    var c = ctx();
    if (!noiseBuf) {
      noiseBuf = c.createBuffer(1, Math.floor(c.sampleRate * 1.5), c.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    return noiseBuf;
  }

  /* ---------- 分区混响：按声源所在区域生成脉冲响应 ---------- */
  function makeIR(c, decay, damp) {
    var len = Math.max(1, Math.floor(c.sampleRate * decay * 1.15));
    var buf = c.createBuffer(2, len, c.sampleRate);
    for (var ch = 0; ch < 2; ch++) {
      var d = buf.getChannelData(ch), lp = 0, pre = Math.floor(c.sampleRate * 0.012);
      for (var i = pre; i < len; i++) {
        var t = i / c.sampleRate;
        var cutoff = damp * (0.35 + 0.65 * Math.exp(-3 * t / decay));      // 越往后高频越少
        var a = 1 - Math.exp(-2 * Math.PI * cutoff / c.sampleRate);
        lp += a * ((Math.random() * 2 - 1) * Math.exp(-6.91 * t / decay) - lp);
        d[i] = lp;
      }
    }
    return buf;
  }
  function zoneRev(zoneId) {
    var id = V.reverb[zoneId] ? zoneId : 'default';
    var z = zoneRevs[id];
    if (z) return z;
    var c = ctx();
    if (!c) return null;
    var p = V.reverb[id];
    var conv = c.createConvolver(); conv.buffer = makeIR(c, p.decay, p.damp);
    var inp = c.createGain(), wet = c.createGain();
    wet.gain.value = p.wet;
    inp.connect(conv); conv.connect(wet);
    z = zoneRevs[id] = { id: id, in: inp, wet: wet, preset: p, users: 0, lastUse: -1e9, on: false };
    return z;
  }
  function revUse(z, on) {
    if (!z) return;
    z.users = Math.max(0, z.users + (on ? 1 : -1));
    if (on) { z.lastUse = now(); if (!z.on) { z.wet.connect(A.bus()); z.on = true; } }
  }
  function revSweep() {
    var t = now();
    Object.keys(zoneRevs).forEach(function (k) {
      var z = zoneRevs[k];
      if (z.on && z.users === 0 && t - z.lastUse > z.preset.decay + 1.2) { try { z.wet.disconnect(); } catch (e) { } z.on = false; }
    });
  }

  /* ---------- 节点 ---------- */
  function makeNode(c, cur, sp, part, positional) {
    var f = buildFilter(c, part.filter);
    var lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 9000; lp.Q.value = 0.5;
    var g = c.createGain();
    var first = f ? f.in : lp;
    if (f) f.out.connect(lp);
    lp.connect(g);
    var p = null;
    if (positional && c.createStereoPanner) { p = c.createStereoPanner(); g.connect(p); p.connect(A.bus()); } else g.connect(A.bus());
    var node = { src: null, chain: { in: first, gain: g, pan: p, filter: lp }, send: null, rev: null, part: part, hiss: null };
    if (positional && part.filter !== 'speaker') {                     // 广播喇叭的混响由回声 + 房间一起给
      var rv = zoneRev(sp.zone);
      if (rv) { var send = c.createGain(); send.gain.value = 0; lp.connect(send); send.connect(rv.in); node.send = send; node.rev = rv; revUse(rv, true); }
    }
    if (f && f.noise) {                                                // 底噪：喇叭 / 电话 / 对讲机
      var s = c.createBufferSource(); s.buffer = noise(); s.loop = true;
      var bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f.noiseFreq; bp.Q.value = 0.8;
      var ng = c.createGain(); ng.gain.value = f.noise;
      s.connect(bp); bp.connect(ng); ng.connect(lp);
      s.start(c.currentTime, Math.random());
      node.hiss = s;
    }
    applySpatial(node, cur, sp, true);
    return node;
  }
  function applySpatial(node, cur, sp, first) {
    var c = ctx();
    if (!c) return;
    var t = c.currentTime, part = node.part;
    var g = sp.gain * cur.gain * (part.gain || 1);
    var lpFreq = Math.min(9000 - 6400 * sp.occ, 9000 - 3500 * sp.rear);       // 挡住：高频先没；人在身后：再暗一点
    var wet = 0;
    if (node.rev) wet = sp.gain * (1 - 0.45 * sp.occ) * node.rev.preset.wet * (sp.sameZone ? 1 : 0.55);
    if (first) {
      node.chain.gain.gain.value = g;
      if (node.chain.pan) node.chain.pan.pan.value = clamp(sp.pan, -1, 1);
      node.chain.filter.frequency.value = lpFreq;
      if (node.send) node.send.gain.value = wet;
    } else {
      node.chain.gain.gain.setTargetAtTime(g, t, 0.1);
      if (node.chain.pan) node.chain.pan.pan.setTargetAtTime(clamp(sp.pan, -1, 1), t, 0.08);
      node.chain.filter.frequency.setTargetAtTime(lpFreq, t, 0.12);
      if (node.send) node.send.gain.setTargetAtTime(wet, t, 0.15);
    }
  }
  function dropNode(node) {
    if (node.src) { try { node.src.stop(); } catch (e) { } }
    if (node.hiss) { try { node.hiss.stop(); } catch (e) { } }
    if (node.rev) revUse(node.rev, false);
    try { node.chain.gain.disconnect(); } catch (e) { }
    if (node.chain.pan) { try { node.chain.pan.disconnect(); } catch (e) { } }
  }

  /* ---------- 字幕：按实际配音时长显示；高优先级可以顶掉低优先级 ----------
     char 决定字幕前面挂哪个角色的名牌；pos 用来在说话人走远后把这条字幕收掉。 */
  function showSub(text, dur, prio, creep, char, pos) {
    if (!host || !host.sub || !text) return;
    var t = now(), o = sub.owner;
    if (o && t < o.until && prio < o.prio) { if (sub.queue.length < 2) sub.queue.push({ text: text, dur: dur, prio: prio, creep: creep, char: char, pos: pos }); return; }
    sub.owner = { text: text, prio: prio, until: t + dur + 0.7, pos: pos || null };
    host.sub(text, !!creep, Math.round((dur + 0.7) * 1000), char);
  }

  /* ---------- 播放 ---------- */
  function stopCur(ch) {
    var cur = ch.cur;
    if (!cur) return;
    cur.nodes.forEach(dropNode);
    cur.nodes = [];
    ch.cur = null;
  }
  function start(ch, req) {
    var o = req.o, t = now();
    announce(req,ch,t);
    var cur = {
      id: req.id, char: req.char, prio: req.prio, t0: t, dur: req.dur, parts: req.parts, o: o,
      x: o.x, z: o.z, maxD: o.maxD || V.defaults.maxD, wall: o.wall === undefined ? V.defaults.wall : o.wall,
      gain: o.gain === undefined ? V.defaults.gain : o.gain, nodes: [], silent: !!o.silent, occT: -9, sp: null, onDone: o.onDone
    };
    ch.cur = cur;
    lastSaid[req.id] = t;
    stats.played++;
    if(inShift())quietUntil=Math.max(quietUntil,t+req.dur+(req.prio>=2?1.2:2.1));
    if (o.onStart) o.onStart(req.dur);                    // 字幕与口型从真正开口那一刻算起（排队中的台词不会提前出字幕）
    /* 只在能听见的范围内出字幕：站远了就别把别人的对话糊到屏幕底部。
       电话 / 对讲机 / 广播喇叭本来就是全店都能听到的，不按距离裁。 */
    var broadcast = o.filter === 'phone' || o.filter === 'intercom' || o.filter === 'speaker';
    var positioned = o.x !== undefined && o.z !== undefined;
    /* 12m 以内才出字幕：再远就是「听得见听不清」的距离，别把半层楼的闲聊糊到屏幕底部 */
    var subRange = o.subRange || Math.min(req.prio>=2?13:9.5, cur.maxD);
    if(positioned&&!broadcast&&host&&host.P&&req.prio<2)subRange*=1-.38*occlusion(o.x,o.z);
    var away = positioned && !broadcast && host && host.P && Math.hypot(o.x - host.P.x, o.z - host.P.z) > subRange;
    if (o.subtitle !== false && req.subText && !away) {
      showSub(req.subText, req.dur, req.prio, o.creep, req.char, positioned && !broadcast ? { x: o.x, z: o.z, range: subRange * 1.25 } : null);
    }
    if (cur.silent) { stats.silent++; return cur; }
    var c = ctx();
    if (!c) return cur;
    var positional=positioned&&!broadcast;
    cur.placed=positional;
    var sp = positional ? spatial(o.x, o.z, cur.maxD, cur.wall) : { gain: 1, pan: 0, occ: 0, rear: 0, d: 0, zone: 'default', sameZone: true };
    cur.sp = sp; cur.occT = t;
    if (positional && sp.gain <= 0.01) return cur;        // 太远：听不见，只有字幕 / 短信
    var at = c.currentTime + 0.02;
    req.parts.forEach(function (p) {
      var startAt = at;
      loadClip(p.path, function (buf) {
        if (ch.cur !== cur) return;                        // 期间被更高优先级顶掉
        if (!buf) { markDead(req.id, p.n); return; }
        var node = makeNode(c, cur, sp, p, positional);
        var s = c.createBufferSource(); s.buffer = buf;
        s.connect(node.chain.in);
        s.start(Math.max(startAt, c.currentTime + 0.01));
        node.src = s;
        cur.nodes.push(node);
      });
      at += p.dur + 0.06;
    });
    return cur;
  }
  function markDead(id, n) {
    if (!deadVar[id]) deadVar[id] = {};
    deadVar[id][n] = true;
    var L = V.lines[id];
    if (L && !manifest) for (var k = 1; k <= (L.variants || 1); k++) if (!deadVar[id][k]) return;
    stats.silent++;
  }

  /* 优先级阶梯：0 闲聊 / 1 常规（NPC 事件台词、小丑例行电话）/ 2 重要（浣熊情报与回话、NPC 自主对话、王警卫调查、小丑广播）/
     3 紧急（浣熊预警与逃跑、怪物回话、王警卫发现与告老师、67餐厅强制事件）/ 4 救场喊名。
     通道被占用时：prio 更高（或 force）才顶掉当前台词；否则 queue 为真就排队，为假就丢弃。 */
  /* 播一条台词。返回 { id, dur, endAt, queued, silent, variant }；被占用 / 冷却 / 无此台词时返回 null。
     o: { x, z, zone, zoneName, silent, prio, queue, force, gain, maxD, wall, filter, subtitle, creep, channel,
          ambient, noCooldown, onStart, onDone } */
  function say(id, o) {
    o = o || {};
    var L = V.lines[id];
    if (!L) return null;
    checkTime();
    var t = now();
    if(!o.filter&&L.filter)o=Object.assign({filter:L.filter},o);
    if (!o.noCooldown && L.cooldown > 0 && lastSaid[id] !== undefined && t - lastSaid[id] < L.cooldown) { stats.cooled++; return null; }
    if (L.ambient && !o.force && !hasAudio(id)) { stats.skipped++; return null; }   // 闲聊没素材就不出声也不出字幕
    var ch = chan(o.channel), f = pickVariant(id, o.variant);
    var parts = [];
    if (L.pre === 'zone' && o.zone) {
      var zid = 'zone_' + o.zone, zf = V.lines[zid] ? pickVariant(zid) : null;
      if (zf) parts.push({ id: zid, n: zf.n, path: zf.path, dur: durOfFile(zf, zid), filter: o.filter || L.filter, gain: 0.95 });
    }
    if (f) parts.push({ id: id, n: f.n, path: f.path, dur: durOfFile(f, id), filter: o.filter || L.filter, gain: 1 });
    var d = 0;
    parts.forEach(function (p, i) { d += p.dur + (i ? 0.06 : 0); });
    if (!parts.length) d = L.dur || 2.5;                   // 没有素材：字幕按估算时长走
    var n = f ? f.n : (o.variant || 1);
    var subText = textOf(id, n);
    if (subText.indexOf('{zone}') >= 0) subText = subText.replace('{zone}', o.zoneName || '');
    var prio = o.prio === undefined ? (L.prio || 0) : o.prio;
    if(inShift()&&prio<2&&!o.force&&t<quietUntil&&!o.onDone){
      stats.cooled++;return null;
    }
    var req = { id: id, char: L.char, prio: prio, parts: parts, dur: d, o: o, subText: subText, variant: n };
    var cur = ch.cur;
    if (cur && t < cur.t0 + cur.dur) {
      if (prio > cur.prio || (o.force && cur.id !== id)) { stopCur(ch); stats.preempted++; }
      else if (o.queue && ch.queue.length < V.defaults.queueMax) {
        ch.queue.push(req);
        return { id: id, dur: d, endAt: Math.max(t, cur.t0 + cur.dur) + d, queued: true, silent: !parts.length, variant: n };
      } else return null;
    }
    stopCur(ch);
    start(ch, req);
    return { id: id, dur: d, endAt: t + d, silent: !parts.length, variant: n };
  }

  /* ---------- 每帧 ---------- */
  function update(dt) {
    if (!host) return;
    checkTime();
    var t = now(),mix=0;
    Object.keys(channels).forEach(function (name) {
      var ch = channels[name], cur = ch.cur;
      if (cur && t >= cur.t0 + cur.dur) {
        stopCur(ch);
        if (cur.onDone) cur.onDone();
        if (!ch.cur && ch.queue.length) start(ch, ch.queue.shift());
      }
      cur = ch.cur;
      if (cur && cur.nodes.length && cur.placed) {
        if (t - cur.occT > 0.15) { cur.sp = spatial(cur.x, cur.z, cur.maxD, cur.wall); cur.occT = t; }   // 遮挡每 0.15s 重算一次
        else { var k = clamp(1 - Math.hypot(cur.x - host.P.x, cur.z - host.P.z) / cur.maxD, 0, 1), sp = cur.sp; sp.gain = k * k * (3 - 2 * k) * (1 - (1 - cur.wall) * sp.occ) * (1 - 0.1 * sp.rear); sp.pan = panOf(cur.x, cur.z); }
        cur.nodes.forEach(function (n) { applySpatial(n, cur, cur.sp, false); });
      }
      if(cur&&cur.nodes.length&&cur.sp&&cur.sp.gain>.07){
        mix=Math.max(mix,cur.prio>=2?2:1);
      }
    });
    A.setSpeechMix(mix);
    if (sub.owner && t >= sub.owner.until) {
      sub.owner = null;
      if (sub.queue.length) { var q = sub.queue.shift(); showSub(q.text, q.dur, q.prio, q.creep, q.char, q.pos); }
    }
    /* 玩家走开了：说话人已经在字幕范围外，挂着的这句直接收掉 */
    if (sub.owner && sub.owner.pos && host.P) {
      var so = sub.owner.pos;
      if (Math.hypot(so.x - host.P.x, so.z - host.P.z) > (so.range || 18)) {
        sub.owner = null;
        if (host.subClear) host.subClear();
      }
    }
    Object.keys(convs).forEach(function (k) {
      var h = convs[k];
      if (h.wait > 0) { h.wait -= dt; if (h.wait <= 0) { h.wait = 0; nextStep(h); } return; }
      if (h.deadline && t >= h.deadline) {                       // 看门狗：这一句没按时结束（被顶掉 / 没轮到 / 音频没加载），照样往下走
        if (h.i === h.dlStep) { h.i++; h.wait = 0.05; }
        h.deadline = 0;
      }
    });
    revSweep();
  }

  /* ---------- NPC 自主对话：按脚本依次播放，位置由调用方给出 ---------- */
  function converse(script, o) {
    o = o || {};
    var steps = script.steps || script;
    var h = { id: o.id || ('conv' + (++convSeq)), steps: steps, i: 0, o: o, wait: 0, cancelled: false, deadline: 0, dlStep: -1 };
    convs[h.id] = h;
    nextStep(h);
    return { id: h.id, cancel: function () { h.cancelled = true; delete convs[h.id]; } };
  }
  function nextStep(h) {
    if (h.cancelled) return;
    var s = h.steps[h.i];
    if (!s) { delete convs[h.id]; if (h.o.onDone) h.o.onDone(); return; }
    var pos = h.o.pos ? h.o.pos[s.char] : (s.x !== undefined ? s : null), step = h.i;
    var r = say(s.id, {
      channel: h.o.channel || 'conv', x: pos ? pos.x : s.x, z: pos ? pos.z : s.z, zone: s.zone, gain: s.gain, maxD: s.maxD,
      prio: s.prio === undefined ? 2 : s.prio, queue: true, filter: s.filter, subtitle: s.subtitle, creep: s.creep,
      noCooldown: true, onStart: s.onStart,
      onDone: function () { if (h.cancelled || h.i !== step) return; h.i++; h.wait = s.gap === undefined ? V.defaults.gap : s.gap; h.deadline = 0; }
    });
    if (!r) { h.i++; h.wait = 0.2; h.deadline = 0; return; }
    /* 看门狗：这一句被更高优先级的台词顶掉、排在队列里没轮到、音频没加载出来时，按预计结束时间兜底推进 —— 一段对话绝不能卡死 */
    h.dlStep = step; h.deadline = now() + Math.max(0.5, r.endAt - now()) + 1.5;
  }

  /* ---------- 事件总线 ---------- */
  function on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); }
  function emit(ev, data) {
    data = data || {};
    var t = now();
    (listeners[ev] || []).forEach(function (fn) { try { fn(data); } catch (e) { if (window.console) console.error('[语音] 事件处理出错 ' + ev, e); } });
    (V.reactions[ev] || []).forEach(function (r) {
      var key = ev + ':' + r.char;
      if (t - (reactT[key] === undefined ? -1e9 : reactT[key]) < (r.cooldown || 30)) return;
      if (r.chance !== undefined && Math.random() > r.chance) return;
      if (typeof r.when === 'string' && data.by !== r.when) return;
      if (typeof r.when === 'function' && !r.when(data)) return;
      var pos = (data.pos && data.pos[r.char]) || (NS.npc && NS.npc.posOf ? NS.npc.posOf(r.char) : null);
      if (!pos && data.x === undefined && !r.filter) return;          // 没有位置信息就不出声（只留事件）；电话 / 广播不需要位置
      reactT[key] = t;
      say(r.ids[(Math.random() * r.ids.length) | 0], { channel: 'react', x: pos ? pos.x : data.x, z: pos ? pos.z : data.z, filter: r.filter, prio: r.prio, gain: r.gain, queue: true, noCooldown: true });
    });
  }

  /* ---------- 对外 ---------- */
  function preload() {
    loadManifest();
    if (preloaded || !ctx()) return;
    preloaded = true;
    loadManifest(function () {
      Object.keys(V.lines).forEach(function (id) {
        if (V.lines[id].lazy) return;
        filesOf(id).forEach(function (f) { loadClip(f.path); });
      });
      report();
    });
  }
  function report() {
    if (!window.console || !console.info) return;
    var by = {}, total = 0, ready = 0;
    Object.keys(V.lines).forEach(function (id) {
      var c = V.lines[id].char;
      by[c] = by[c] || { n: 0, ok: 0 };
      by[c].n++; total++;
      if (hasAudio(id)) { by[c].ok++; ready++; }
    });
    var wait = Object.keys(by).filter(function (c) { return by[c].ok < by[c].n; }).map(function (c) { return (V.chars[c] ? V.chars[c].name : c) + ' ' + (by[c].n - by[c].ok) + ' 条'; });
    console.info('[语音] ' + (V.dev ? '开发期临时素材（?devvoice=1）' : '正式配音素材') + '：已就绪 ' + ready + ' / ' + total + ' 条' + (wait.length ? '；待补：' + wait.join('、') + '（静音运行，字幕照常）' : ''));
  }
  function pause(on) { if (on) stopAll(); }
  function resume() { /* 被打断的台词不重播 */ }
  function stopAll() {
    Object.keys(channels).forEach(function (k) { stopCur(channels[k]); channels[k].queue.length = 0; });
    Object.keys(convs).forEach(function (k) { convs[k].cancelled = true; delete convs[k]; });
    sub.owner = null; sub.queue.length = 0;
    utterances=[];quietUntil=0;A.setSpeechMix(0);
  }
  function stop(char) {
    Object.keys(channels).forEach(function (k) {
      var ch = channels[k];
      if (ch.cur && (!char || ch.cur.char === char)) stopCur(ch);
      ch.queue = ch.queue.filter(function (q) { return char && q.char !== char; });
    });
  }
  function busy(channel) { var c = chan(channel).cur; return c && now() < c.t0 + c.dur ? c : null; }
  function queued(channel) { return chan(channel).queue.length; }
  /* 说话时的张嘴程度 0..1：按台词进度做几个音节起伏，结尾收住 */
  function mouth(char) {
    var ks = Object.keys(channels);
    for (var i = 0; i < ks.length; i++) {
      var cur = channels[ks[i]].cur;
      if (!cur || (char && cur.char !== char)) continue;
      var t = now() - cur.t0;
      if (t < 0 || t > cur.dur) continue;
      var k = t / cur.dur, env = Math.min(1, k * 12) * Math.min(1, (1 - k) * 8);
      return env * (0.35 + 0.65 * Math.abs(Math.sin(t * 11.5)));
    }
    return 0;
  }
  function loadedList() { return Object.keys(state).filter(function (p) { return state[p] === 2; }); }
  function missingList() { return Object.keys(missing); }
  function textOfLine(id, n) { return textOf(id, n || 1); }

  NS.voice = {
    init: function (h) { host = h; loadManifest(); },
    speaking:speaking,listen:listen,doorChime:doorChime,
    resetLink:function(){utterances=[];received=0;},
    preload: preload, update: update, say: say, busy: busy, queued: queued, mouth: mouth,
    stopAll: stopAll, stop: stop, pause: pause, resume: resume,
    dur: dur, has: hasAudio, text: textOfLine, sayText: function (id, n) { return sayOf(id, n || 1); },
    on: on, emit: emit, converse: converse,
    loaded: loadedList, missing: missingList, stats: function () { return JSON.parse(JSON.stringify(stats)); },
    variants: function (id) { return filesOf(id).map(function (f) { return f.n; }); },
    /* 给其它模块（火箭浣熊的舞曲与音效）复用 */
    loadClip: loadClip, spatial: spatial, zoneAt: zoneAt,
    chars: function () { return Object.keys(V.chars); }
  };
})();
