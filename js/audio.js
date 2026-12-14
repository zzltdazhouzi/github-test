/* 夜班 · 音频（全部用 WebAudio 现场合成，不依赖任何素材文件） */
(function () {
  'use strict';
  var NS = (window.NS = window.NS || {});
  var A = (NS.audio = {});
  var ctx = null, master = null, amb = null, noiseBuf = null;
  var muted = false, ambientLevel=1, speech=0;
  var radioTimer = null, radioNodes = null;
  var heartTimer = null, heartLevel = 0;
  var rooms = null, roomLevels = [1, 0, 0, 0];

  function now() { return ctx.currentTime; }

  function makeNoise(sec) {
    var b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * sec), ctx.sampleRate);
    var d = b.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  A.init = function () {
    if (ctx) { A.resume(); return; }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.85;
    // Leave room for a loud impact coinciding with speech and an alarm.
    var limiter=ctx.createDynamicsCompressor();
    limiter.threshold.value=-6;limiter.knee.value=5;limiter.ratio.value=8;
    limiter.attack.value=.004;limiter.release.value=.18;
    master.connect(limiter);limiter.connect(ctx.destination);
    noiseBuf = makeNoise(2);
    amb = ctx.createGain();
    amb.gain.value = 0.0001;
    amb.connect(master);
    amb.gain.setTargetAtTime(1, now(), 0.7);
    startAmbience();
    loadRadioClip();
  };
  A.resume = function () { if (ctx && ctx.state === 'suspended') ctx.resume(); };
  A.toggleMute = function () {
    muted = !muted;
    if (master) master.gain.setTargetAtTime(muted ? 0 : 0.85, now(), 0.05);
    return muted;
  };

  /* ---------- 环境底噪 ---------- */
  function roomGain(level) {
    var gain = ctx.createGain();
    gain.gain.value = level;
    gain.connect(amb);
    return gain;
  }

  function roomNoise(type, freq, q, volume, dest) {
    var source = ctx.createBufferSource(); source.buffer = noiseBuf; source.loop = true;
    var filter = ctx.createBiquadFilter(); filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
    var gain = ctx.createGain(); gain.gain.value = volume;
    source.connect(filter); filter.connect(gain); gain.connect(dest);
    source.start(now(), Math.random() * 1.5);
  }

  function startAmbience() {
    rooms = roomLevels.map(roomGain);
    var store = rooms[0], rain = rooms[1], warehouse = rooms[2], washroom = rooms[3];

    // 低频嗡鸣
    var o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 47;
    var f1 = ctx.createBiquadFilter(); f1.type = 'lowpass'; f1.frequency.value = 150;
    var g1 = ctx.createGain(); g1.gain.value = 0.09;
    o1.connect(f1); f1.connect(g1); g1.connect(store); o1.start();

    var o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = 55.5;
    var g2 = ctx.createGain(); g2.gain.value = 0.07;
    o2.connect(g2); g2.connect(store); o2.start();

    // 冰柜压缩机
    var o3 = ctx.createOscillator(); o3.type = 'triangle'; o3.frequency.value = 100;
    var g3 = ctx.createGain(); g3.gain.value = 0.022;
    var compressor = ctx.createGain();
    o3.connect(g3); g3.connect(compressor); compressor.connect(store); o3.start();
    var lfo = ctx.createOscillator(); lfo.frequency.value = 0.13;
    var lg = ctx.createGain(); lg.gain.value = 0.012;
    lfo.connect(lg); lg.connect(g3.gain); lfo.start();

    // 日光灯电流声
    var o4 = ctx.createOscillator(); o4.type = 'square'; o4.frequency.value = 120;
    var f4 = ctx.createBiquadFilter(); f4.type = 'highpass'; f4.frequency.value = 2600;
    var g4 = ctx.createGain(); g4.gain.value = 0.0035;
    o4.connect(f4); f4.connect(g4); g4.connect(store); o4.start();

    // 空气流动
    roomNoise('lowpass', 420, 0.7, 0.05, store);

    // 门外雨幕、铁皮屋的低频穿堂风、狭窄隔间里的灯管嗡声。
    roomNoise('lowpass', 980, 0.7, 0.18, rain);
    roomNoise('bandpass', 3400, 0.65, 0.085, rain);
    roomNoise('lowpass', 190, 1.25, 0.34, warehouse);
    roomNoise('bandpass', 420, 3.6, 0.083, warehouse);
    roomNoise('bandpass', 870, 1.1, 0.065, washroom);
    var buzz = ctx.createOscillator(); buzz.type = 'triangle'; buzz.frequency.value = 100;
    var buzzGain = ctx.createGain(); buzzGain.gain.value = 0.04;
    buzz.connect(buzzGain); buzzGain.connect(washroom); buzz.start();
    A._ambNodes = { compressor: compressor };
  }

  A.setRoomAmbience = function (store, rain, warehouse, washroom) {
    if (!rooms) return;
    var t = now(), levels = [store, rain, warehouse, washroom];
    for (var i = 0; i < rooms.length; i++) {
      var level = Math.max(0, Math.min(1, levels[i]));
      if (level === roomLevels[i]) continue;
      if (Math.abs(level - roomLevels[i]) < 0.015 && level !== 0 && level !== 1) continue;
      roomLevels[i] = level;
      rooms[i].gain.setTargetAtTime(level, t, 0.28);
    }
  };

  A.setCompressor = function (on) {
    if (!ctx) return;
    A._ambNodes.compressor.gain.setTargetAtTime(on ? 1 : 0, now(), 0.08);
  };

  /* ---------- 基础发声器 ---------- */
  function tone(freq, t0, dur, type, vol, dest) {
    var o = ctx.createOscillator(); o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(dest || master);
    o.start(t0); o.stop(t0 + dur + 0.05);
    return o;
  }
  function noiseHit(t0, dur, type, freq, q, vol, dest) {
    var s = ctx.createBufferSource(); s.buffer = noiseBuf;
    s.loopStart = 0; s.loop = true;
    var f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q || 1;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f); f.connect(g); g.connect(dest || master);
    s.start(t0, Math.random() * 1.5); s.stop(t0 + dur + 0.05);
  }

  /* ---------- 具体音效 ---------- */
  A.step = function (volume) {
    var v = volume === undefined ? 1 : volume;
    if (!ctx || v <= 0) return;
    noiseHit(now(), 0.07, 'bandpass', 320 + Math.random() * 120, 1.4, 0.16 * v);
    noiseHit(now() + 0.02, 0.05, 'lowpass', 140, 0.7, 0.2 * v);
  };
  A.beep = function () { if (!ctx) return; tone(1480, now(), 0.07, 'square', 0.07); };
  A.punchCard = function () {
    if (!ctx) return;
    var t = now();
    noiseHit(t, 0.03, 'bandpass', 1300, 0.9, 0.072);
    tone(1175, t + 0.045, 0.085, 'sine', 0.085);
    tone(1568, t + 0.15, 0.15, 'sine', 0.11);
  };
  A.inventoryTick = function () {
    if (!ctx) return;
    var t = now();
    tone(1840, t, 0.075, 'square', 0.043);
    tone(2210, t + 0.095, 0.08, 'sine', 0.052);
  };
  A.cctvAlarm = function (pan) {
    if (!ctx) return;
    var t = now(), out = panTo(pan);
    for (var i = 0; i < 3; i++) {
      var t0 = t + i * 0.31;
      tone(1030, t0, 0.15, 'square', 0.065, out);
      tone(1450, t0 + 0.04, 0.11, 'sine', 0.085, out);
    }
  };
  A.pay = function () {
    if (!ctx) return;
    var t = now();
    tone(880, t, 0.12, 'sine', 0.14);
    tone(1175, t + 0.1, 0.12, 'sine', 0.14);
    tone(1568, t + 0.2, 0.3, 'sine', 0.16);
  };
  A.chime = function () {
    if (!ctx) return;
    var t = now();
    tone(659, t, 0.45, 'sine', 0.13);
    tone(523, t + 0.32, 0.7, 'sine', 0.13);
  };
  A.buzz = function (n) {
    if (!ctx) return;
    var t = now();
    for (var i = 0; i < (n || 2); i++) {
      var o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 155;
      var g = ctx.createGain(); g.gain.value = 0;
      var am = ctx.createOscillator(); am.frequency.value = 27;
      var ag = ctx.createGain(); ag.gain.value = 0.06;
      am.connect(ag); ag.connect(g.gain);
      var t0 = t + i * 0.42;
      g.gain.setValueAtTime(0.06, t0);
      g.gain.setValueAtTime(0, t0 + 0.3);
      o.connect(g); g.connect(master);
      o.start(t0); am.start(t0); o.stop(t0 + 0.32); am.stop(t0 + 0.32);
    }
  };
  A.knock = function () {
    if (!ctx) return;
    var t = now();
    for (var i = 0; i < 3; i++) {
      var t0 = t + i * 0.34;
      tone(92, t0, 0.16, 'sine', 0.7);
      noiseHit(t0, 0.05, 'lowpass', 500, 0.7, 0.35);
    }
  };
  A.thud = function () {
    if (!ctx) return;
    tone(70, now(), 0.25, 'sine', 0.5);
    noiseHit(now(), 0.08, 'lowpass', 300, 0.7, 0.25);
  };
  A.click = function () {
    if (!ctx) return;
    noiseHit(now(), 0.03, 'highpass', 1800, 0.7, 0.25);
    tone(1900, now() + 0.01, 0.03, 'square', 0.03);
  };
  A.flicker = function () {
    if (!ctx) return;
    var t = now();
    for (var i = 0; i < 5; i++) noiseHit(t + i * 0.07 + Math.random() * 0.03, 0.03, 'highpass', 3000, 0.7, 0.08);
    tone(120, t, 0.5, 'sawtooth', 0.03);
  };
  A.paper = function () {
    if (!ctx) return;
    var t = now();
    for (var i = 0; i < 6; i++) noiseHit(t + i * 0.05, 0.06, 'highpass', 2400 + Math.random() * 1500, 0.7, 0.12);
  };
  A.door = function () {
    if (!ctx) return;
    noiseHit(now(), 0.25, 'bandpass', 240, 2, 0.12);
    tone(140, now(), 0.3, 'sine', 0.08);
  };
  A.sting = function () {
    if (!ctx) return;
    var t = now(), fs = [220, 233.1, 311.1, 466.2, 622.3];
    var f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(200, t);
    f.frequency.exponentialRampToValueAtTime(3200, t + 1.4);
    f.connect(master);
    fs.forEach(function (fr) {
      var o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr;
      o.detune.value = (Math.random() - 0.5) * 30;
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.075, t + 0.9);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.8);
      o.connect(g); g.connect(f); o.start(t); o.stop(t + 3);
    });
    noiseHit(t, 1.2, 'highpass', 5000, 0.7, 0.05);
  };
  A.whisper = function (dur) {
    if (!ctx) return;
    var t = now(); dur = dur || 2.2;
    var s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    var f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 5;
    f.frequency.setValueAtTime(900, t);
    var g = ctx.createGain();
    var lfo = ctx.createOscillator(); lfo.frequency.value = 5.5;
    var lg = ctx.createGain(); lg.gain.value = 700;
    lfo.connect(lg); lg.connect(f.frequency);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.3);
    g.gain.setValueAtTime(0.22, t + dur - 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t); lfo.start(t); s.stop(t + dur + 0.1); lfo.stop(t + dur + 0.1);
  };
  A.powerDown = function () {
    if (!ctx) return;
    var t = now();
    var o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(190, t);
    o.frequency.exponentialRampToValueAtTime(28, t + 1.6);
    var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.2, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
    o.connect(f); f.connect(g); g.connect(master); o.start(t); o.stop(t + 1.9);
  };
  // 整个环境声床的音量由游戏按"停电 / 猎杀 / 死寂"统一调度
  A.setAmbLevel = function (v) {
    if (!ctx) return;
    ambientLevel=Math.max(.0001,v);
    amb.gain.setTargetAtTime(ambientLevel*(speech===2 ? .46:speech===1 ? .74:1),now(),.5);
  };
  A.setSpeechMix=function(level){
    if(!ctx||level===speech)return;
    var ramp=level>speech ? .06:.36;
    speech=level;
    amb.gain.setTargetAtTime(ambientLevel*(level===2 ? .46:level===1 ? .74:1),now(),ramp);
    if(bgmState.bus)bgmState.bus.gain.setTargetAtTime(musicGain(),now(),ramp);
  };
  function musicGain(){return speech===2 ? .28:speech===1 ? .48:.72;}
  A.mixState=function(){
    return {muted:muted,speech:speech,musicTarget:musicGain(),ambientLevel:ambientLevel,heart:heartLevel};
  };
  A.powerUp = function () {
    if (!ctx) return;
    var t = now();
    A.flicker();
    tone(100, t, 0.6, 'sawtooth', 0.06);
  };
  A.drone = function (dur) {
    if (!ctx) return;
    var t = now(); dur = dur || 4;
    [41, 61.7].forEach(function (fr) {
      var o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr;
      var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260;
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.22, t + dur * 0.6);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(f); f.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.1);
    });
  };

  /* ---------- 心跳 ----------
     单链式调度：每跳完一次，再按当时最新的危险度决定下一跳的间隔。
     （原来每 500ms 重置一次定时器，间隔一旦大于 500ms 就永远等不到第二跳） */
  A._beats = 0;
  A.setHeart = function (level) { // 0..1
    heartLevel = level;
    if (!ctx) return;
    if (level <= 0) { if (heartTimer) { clearTimeout(heartTimer); heartTimer = null; } return; }
    if (heartTimer) return;
    var beat = function () {
      if (!ctx || heartLevel <= 0) { heartTimer = null; return; }
      var t = now(), v = 0.25 + heartLevel * 0.55;
      tone(58, t, 0.13, 'sine', v);
      tone(52, t + 0.17, 0.16, 'sine', v * 0.7);
      A._beats++;
      heartTimer = setTimeout(beat, Math.max(260, Math.round(1050 - heartLevel * 620)));
    };
    beat();
  };

  /* ---------- 收音机 ----------
     mellow：两点之前，略带怀旧感的夜间电台和弦（柔和、有人味）
     eerie ：两点之后，信号走音的诡异旋律 */
  var MELLOW = [[261.63, 329.63, 392.0, 493.88], [220.0, 261.63, 329.63, 392.0], [174.61, 220.0, 261.63, 349.23], [196.0, 246.94, 293.66, 392.0]];
  function radioTick() {
    if (!radioNodes) return;
    var tt = now(), n = radioNodes, out = n.out;
    n.i++;
    if (n.mode === 'mellow') {
      if (n.i % 3) return;
      var ch = MELLOW[((n.i / 3) | 0) % MELLOW.length];
      ch.forEach(function (fr, k) {
        var o = ctx.createOscillator(); o.type = k % 2 ? 'sine' : 'triangle'; o.frequency.value = fr;
        var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1300;
        var og = ctx.createGain();
        og.gain.setValueAtTime(0.0001, tt);
        og.gain.exponentialRampToValueAtTime(0.085, tt + 0.6);
        og.gain.setValueAtTime(0.085, tt + 1.4);
        og.gain.exponentialRampToValueAtTime(0.0001, tt + 2.6);
        o.connect(lp); lp.connect(og); og.connect(out);
        o.start(tt); o.stop(tt + 2.7);
      });
      return;
    }
    var scale = [392, 466.2, 523.3, 587.3, 698.5, 622.3, 523.3, 466.2];
    var fr = scale[n.i % scale.length] * (n.i % 5 === 4 ? 0.5 : 1) * (1 + (Math.random() - 0.5) * 0.07);
    var o1 = ctx.createOscillator(); o1.type = 'triangle';
    o1.frequency.setValueAtTime(fr, tt);
    o1.frequency.linearRampToValueAtTime(fr * 0.97, tt + 0.7);
    var g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, tt);
    g1.gain.exponentialRampToValueAtTime(0.09, tt + 0.03);
    g1.gain.exponentialRampToValueAtTime(0.0001, tt + 0.85);
    var bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1300; bp.Q.value = 1.2;
    o1.connect(bp); bp.connect(g1); g1.connect(out);
    o1.start(tt); o1.stop(tt + 0.9);
  }
  var radioClipBuf = null, radioClipState = 0, radioClipWaiters = [], radioPlayedOnce = false;
  function loadRadioClip(cb) {
    if (!ctx) return;
    if (radioClipState === 2) { if (cb) cb(radioClipBuf); return; }
    if (radioClipState === -1) { if (cb) cb(null); return; }
    if (cb) radioClipWaiters.push(cb);
    if (radioClipState === 1) return;
    radioClipState = 1;
    var inline = window.NS_INLINE_ASSETS || {};
    var src = inline['assets/audio/radio.mp3'] || inline['assets/audio/radio.ogg'] || inline['assets/audio/radio.wav'] || 'assets/audio/radio.mp3';
    if (!window.fetch) {
      radioClipState = -1;
      var q0 = radioClipWaiters.slice(); radioClipWaiters.length = 0;
      q0.forEach(function (fn) { fn(null); });
      return;
    }
    fetch(src).then(function (res) {
      if (!res.ok) throw new Error('no radio clip');
      return res.arrayBuffer();
    }).then(function (ab) {
      return new Promise(function (resolve, reject) {
        var p = ctx.decodeAudioData(ab, resolve, reject);
        if (p && p.then) p.then(resolve, reject);
      });
    }).then(function (decoded) {
      radioClipBuf = decoded; radioClipState = 2;
      var q = radioClipWaiters.slice(); radioClipWaiters.length = 0;
      q.forEach(function (fn) { fn(decoded); });
    }).catch(function () {
      radioClipState = -1;
      var q = radioClipWaiters.slice(); radioClipWaiters.length = 0;
      q.forEach(function (fn) { fn(null); });
    });
  }
  function attachRadioClip(n, buf) {
    if (!ctx || radioNodes !== n || !buf || n.clipSrc) return;
    if (radioTimer) { clearInterval(radioTimer); radioTimer = null; }
    var clip = ctx.createBufferSource();
    clip.buffer = buf; clip.loop = true;
    var initRate = n.distortion > 0.25 ? Math.max(0.75, 1 - n.distortion * 0.09) : 1;
    clip.playbackRate.value = initRate;
    var hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 260;
    var bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1350; bp.Q.value = 0.78;
    var boost = ctx.createGain(); boost.gain.value = 1.6;
    clip.connect(hp); hp.connect(bp); bp.connect(boost); boost.connect(n.out);
    var offset = radioPlayedOnce ? Math.random() * Math.max(0.1, buf.duration - 1) : 0;
    radioPlayedOnce = true;
    clip.start(now(), offset);
    n.clipSrc = clip;
  }
  A._radioState = function () { return radioClipState; };

  A.radioOn = function (mode) {
    if (!ctx) return;
    mode = mode === 'mellow' ? 'mellow' : 'eerie';
    if (radioNodes) { A.radioMode(mode); return; }
    var speaker = ctx.createGain(); speaker.gain.value = 0;
    var pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    speaker.connect(pan || master);
    if (pan) pan.connect(master);
    var signal = ctx.createGain(); signal.gain.value = 0;
    signal.connect(speaker);
    var s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    var f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1500; f.Q.value = 0.8;
    var staticGain = ctx.createGain(); staticGain.gain.value = 0;
    s.connect(f); f.connect(staticGain); staticGain.connect(speaker);
    s.start(now(), Math.random() * 1.5);
    var n = radioNodes = {
      out: signal, speaker: speaker, src: s, clipSrc: null, staticGain: staticGain, staticFilter: f, pan: pan,
      mode: mode, i: -1, bearing: 0, audibility: -1, interference: 0, distortion: -1
    };
    A.updateRadio(0, 1, 0);
    if (radioClipState === 2) {
      attachRadioClip(n, radioClipBuf);
    } else if (radioClipState === -1) {
      radioTick();
      radioTimer = setInterval(radioTick, 720);
    } else {
      loadRadioClip(function (buf) {
        if (radioNodes !== n) return;
        if (buf) attachRadioClip(n, buf);
        else { radioTick(); radioTimer = setInterval(radioTick, 720); }
      });
    }
  };
  A.updateRadio = function (pan, audibility, interference) {
    var n = radioNodes;
    if (!n) return;
    var t = now();
    if (Math.abs(audibility - n.audibility) > 0.012 || (audibility === 0 && n.audibility !== 0)) {
      n.audibility = audibility;
      n.speaker.gain.setTargetAtTime(audibility * 0.55, t, 0.15);
    }
    if (n.pan && Math.abs(pan - n.bearing) > 0.018) {
      n.bearing = pan;
      n.pan.pan.setTargetAtTime(pan, t, 0.08);
    }
    n.interference = interference;
    var distortion = Math.max(n.mode === 'eerie' ? 0.38 : 0, interference);
    if (Math.abs(distortion - n.distortion) > 0.012) {
      n.distortion = distortion;
      n.out.gain.setTargetAtTime(0.68 * (1 - distortion * 0.97), t, 0.14);
      n.staticGain.gain.setTargetAtTime(0.016 + 0.72 * distortion * distortion, t, 0.14);
      n.staticFilter.frequency.setTargetAtTime(1250 + 1050 * distortion, t, 0.19);
    }
    if (n.clipSrc) {
      var rate = distortion > 0.25 ? Math.max(0.75, 1 - distortion * 0.09 + (Math.random() - 0.5) * 0.04 * distortion) : 1;
      n.clipSrc.playbackRate.setTargetAtTime(rate, t, 0.16);
    }
  };
  A.radioMode = function (mode) {   // 同一个电台，信号突然变了
    if (!radioNodes || radioNodes.mode === mode) return;
    radioNodes.mode = mode; radioNodes.i = -1;
    A.updateRadio(radioNodes.bearing, radioNodes.audibility, radioNodes.interference);
  };
  A.radioOff = function () {
    if (!radioNodes) return;
    var n = radioNodes, t = now();
    n.speaker.gain.setTargetAtTime(0, t, 0.05);
    n.src.stop(t + 0.3);
    if (n.clipSrc) { try { n.clipSrc.stop(t + 0.3); } catch (e) {} }
    clearInterval(radioTimer);
    radioTimer = null;
    radioNodes = null;
    A.click();
  };
  A.radioPlaying = function () { return !!radioNodes; };

  /* ---------- 恐怖向补充音效 ---------- */
  function panned(dest) {
    if (!ctx.createStereoPanner) return dest || master;
    var p = ctx.createStereoPanner();
    p.pan.value = (Math.random() * 2 - 1) * 0.8;
    p.connect(dest || master);
    return p;
  }
  /* 带空间的输出链：音量 → 遮挡低通 → 声像 → 总线。
     o = { vol, pan, muffle }；muffle 0..1 是「隔着几堵墙」，越大越闷。 */
  function placed(o) {
    o = o || {};
    var g = ctx.createGain();
    g.gain.value = o.vol === undefined ? 1 : Math.max(0, Math.min(1.5, o.vol));
    var tail = g;
    if (o.muffle > 0.02) {
      var lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
      lp.frequency.value = 3200 - 2500 * Math.min(1, o.muffle);
      lp.Q.value = 0.5;
      tail.connect(lp); tail = lp;
    }
    if (ctx.createStereoPanner) {
      var sp = ctx.createStereoPanner();
      sp.pan.value = Math.max(-1, Math.min(1, o.pan || 0));
      tail.connect(sp); tail = sp;
    }
    tail.connect(master);
    return g;
  }
  // Physical tells, separate from the dialogue track. A paw, a key ring and
  // a rigid wheel have distinct attacks even when the player cannot see them.
  A.patrolCue=function(id,o){
    if(!ctx)return;
    if(id==='lecturer'){A.wheelRoll(.92,o);return;}
    var bus=placed(o),at=now();
    if(id==='guard'){
      [1460,2120,2580].forEach(function(f,i){
        tone(f,at+i*.049,.093,'sine',.027,bus);
      });
      noiseHit(at+.05,.12,'highpass',2300,.64,.047,bus);
      A.farSteps(2,o);
    }else if(id==='poodle'){
      for(var i=0;i<4;i++){
        var t=at+i*.128+(i>1 ? .12:0);
        noiseHit(t,.042,'bandpass',1660,2,.13,bus);
        tone(218,t,.038,'sine',.056,bus);
      }
    }else{
      noiseHit(at,.16,'bandpass',540,.6,.14,bus);
      tone(440,at+.08,.085,'triangle',.046,bus);
    }
  };
  // 贴在后颈的呼吸声
  A.breath = function (dur, pan) {
    if (!ctx) return;
    var t = now(); dur = dur || 3.2;
    var s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    var f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 1.4;
    var g = ctx.createGain(); g.gain.value = 0;
    var out = pan === undefined ? panned() : panTo(pan);
    // 吸——呼
    var half = dur / 2;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + half * 0.45);
    g.gain.linearRampToValueAtTime(0.02, t + half);
    g.gain.linearRampToValueAtTime(0.12, t + half * 1.45);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    f.frequency.setValueAtTime(900, t);
    f.frequency.linearRampToValueAtTime(1500, t + half * 0.45);
    f.frequency.linearRampToValueAtTime(700, t + dur);
    s.connect(f); f.connect(g); g.connect(out);
    s.start(t); s.stop(t + dur + 0.1);
  };
  // 木门 / 地板的吱呀声
  A.creak = function (o) {
    if (!ctx) return;
    var t = now(), out = o ? placed(o) : panned();
    var o2 = ctx.createOscillator(); o2.type = 'sawtooth';
    o2.frequency.setValueAtTime(190 + Math.random() * 80, t);
    o2.frequency.linearRampToValueAtTime(120 + Math.random() * 60, t + 0.5);
    o2.frequency.linearRampToValueAtTime(240, t + 0.9);
    var f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 6;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.09, t + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.0);
    o2.connect(f); f.connect(g); g.connect(out);
    o2.start(t); o2.stop(t + 1.1);
  };
  // 远处走远的脚步
  A.farSteps = function (n, o) {
    if (!ctx) return;
    n = n || 5;
    var t = now(), out = o ? placed(o) : panned();
    for (var i = 0; i < n; i++) {
      var t0 = t + i * (0.52 + Math.random() * 0.08), v = 0.22 * (1 - i / (n + 2));
      tone(64, t0, 0.12, 'sine', v, out);
      noiseHit(t0, 0.05, 'lowpass', 260, 0.7, v * 0.6, out);
    }
  };
  // 极轻的一声闷响（方向不定）
  A.farThud = function (o) {
    if (!ctx) return;
    var out = o ? placed(o) : panned();
    tone(48, now(), 0.35, 'sine', 0.3, out);
    noiseHit(now(), 0.1, 'lowpass', 180, 0.7, 0.12, out);
  };
  // 轮椅滚过地板：低频滚动 + 轴承的周期性咔哒 + 偶尔一声尖响。
  // 讲解师坐轮椅，所以这声音一出现，玩家就知道「他在附近」，但不知道在哪。
  A.wheelRoll = function (dur, o) {
    if (!ctx) return;
    var t = now(); dur = dur || 3.2;
    var out = o ? placed(o) : panned();
    var s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    var f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 150; f.Q.value = 0.9;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.3, t + dur * 0.35);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(out);
    s.start(t); s.stop(t + dur + 0.1);
    var gap = 0.17 + Math.random() * 0.05;
    for (var i = 0, at = t + 0.08; at < t + dur - 0.1; i++, at += gap) {
      noiseHit(at, 0.02, 'bandpass', 2100, 4, 0.05, out);
      if (i % 7 === 3) tone(1450 + Math.random() * 320, at, 0.09, 'sine', 0.03, out);
    }
  };
  // 卖场广播的「叮—咚」提示音。broken=true 时第二声走调、拖长并带电流——广播在出毛病。
  A.paChime = function (o) {
    if (!ctx) return;
    o = o || {};
    var t = now(), out = placed(o);
    var hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 320; hp.Q.value = 0.7;
    var pk = ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 1900; pk.Q.value = 1.1; pk.gain.value = 7;
    var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3800; lp.Q.value = 0.8;
    hp.connect(pk); pk.connect(lp); lp.connect(out);
    var dl = ctx.createDelay(0.5); dl.delayTime.value = 0.12;      // 喇叭装在空旷的店里：一声短回声
    var fb = ctx.createGain(); fb.gain.value = 0.22;
    var wet = ctx.createGain(); wet.gain.value = 0.32;
    lp.connect(dl); dl.connect(fb); fb.connect(dl); dl.connect(wet); wet.connect(out);
    tone(659.3, t, 0.5, 'sine', 0.16, hp);
    if (o.broken) {
      tone(523.3 * 0.94, t + 0.62, 1.5, 'sawtooth', 0.1, hp);
      tone(523.3 * 0.47, t + 0.62, 1.5, 'sine', 0.09, hp);
      noiseHit(t + 0.62, 1.2, 'bandpass', 1800, 1.2, 0.035, hp);
    } else tone(523.3, t + 0.62, 0.7, 'sine', 0.16, hp);
  };
  // 压迫感低频：随"被注意到"次数升高
  var dread = null;
  A.setDread = function (level) {
    if (!ctx) return;
    if (!dread) {
      var out = ctx.createGain(); out.gain.value = 0.0001; out.connect(master);
      var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 120; f.connect(out);
      [36.7, 38.9, 55.2].forEach(function (fr) {
        var o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr;
        o.connect(f); o.start();
      });
      var lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
      var lg = ctx.createGain(); lg.gain.value = 25; lfo.connect(lg); lg.connect(f.frequency); lfo.start();
      dread = out;
    }
    dread.gain.setTargetAtTime(Math.max(0.0001, level * 0.2), now(), 1.5);
  };
  // 屏幕雪花噪点声
  A.staticBurst = function (dur) {
    if (!ctx) return;
    var t = now(); dur = dur || 0.5;
    var s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    var f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 2500;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t); s.stop(t + dur + 0.05);
  };

  /* ---------- 环境互动音效 ---------- */
  // 冷气 / 蒸汽的"嘶——"
  A.hiss = function (dur, vol) {
    if (!ctx) return;
    var t = now(); dur = dur || 1.2;
    var s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    var f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 3800;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.09, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t); s.stop(t + dur + 0.05);
  };
  // 水龙头：返回句柄，可以随时关掉
  A.waterOn = function () {
    if (!ctx) return { stop: function () { } };
    var t = now();
    var s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    var f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2300; f.Q.value = 0.6;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.1, t + 0.08);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t);
    return {
      stop: function () {
        try { g.gain.setTargetAtTime(0.0001, now(), 0.05); s.stop(now() + 0.3); } catch (e) { }
      }
    };
  };
  A.flush = function () {
    if (!ctx) return;
    var t = now();
    var s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    var f = ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(2600, t);
    f.frequency.exponentialRampToValueAtTime(240, t + 2.6);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.2, t + 0.12);
    g.gain.setValueAtTime(0.2, t + 1.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t); s.stop(t + 3.3);
    tone(88, t + 2.6, 0.5, 'sine', 0.2);
  };
  A.dryer = function (dur) {
    if (!ctx) return;
    var t = now(); dur = dur || 3;
    var s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    var f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 950; f.Q.value = 0.5;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.2, t + 0.25);
    g.gain.setValueAtTime(0.2, t + dur - 0.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t); s.stop(t + dur + 0.05);
    tone(118, t, dur, 'sawtooth', 0.05);
  };
  A.breaker = function () {
    if (!ctx) return;
    var t = now();
    noiseHit(t, 0.06, 'lowpass', 900, 0.7, 0.5);
    tone(140, t, 0.09, 'square', 0.12);
    tone(46, t + 0.02, 0.5, 'sine', 0.4);
  };
  A.vend = function () {
    if (!ctx) return;
    var t = now();
    tone(180, t, 0.08, 'square', 0.08);
    noiseHit(t + 0.25, 0.1, 'bandpass', 600, 1.2, 0.3);
    tone(96, t + 0.45, 0.18, 'sine', 0.45);
    noiseHit(t + 0.45, 0.07, 'lowpass', 400, 0.7, 0.25);
  };
  A.micro = function (dur) {
    if (!ctx) return;
    var t = now(); dur = dur || 4;
    tone(100, t, dur, 'sawtooth', 0.035);
    tone(200, t, dur, 'sine', 0.03);
    noiseHit(t, dur, 'bandpass', 320, 0.8, 0.04);
  };
  A.ding = function () {
    if (!ctx) return;
    tone(1975, now(), 0.9, 'sine', 0.16);
    tone(2637, now(), 0.6, 'sine', 0.06);
  };
  A.servo = function () {
    if (!ctx) return;
    var t = now();
    var o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(210, t); o.frequency.linearRampToValueAtTime(270, t + 0.5);
    var f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 3;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    o.connect(f); f.connect(g); g.connect(master);
    o.start(t); o.stop(t + 0.65);
  };
  A.slide = function () {
    if (!ctx) return;
    var t = now();
    noiseHit(t, 0.5, 'bandpass', 420, 1.6, 0.14);
    tone(70, t, 0.5, 'sine', 0.12);
  };
  A.rattle = function () {
    if (!ctx) return;
    var t = now();
    for (var i = 0; i < 5; i++) noiseHit(t + i * 0.07 + Math.random() * 0.03, 0.06, 'bandpass', 500 + Math.random() * 500, 1.4, 0.2);
    tone(120, t, 0.2, 'sine', 0.18);
  };
  A.thump = function () {
    if (!ctx) return;
    tone(110, now(), 0.14, 'sine', 0.35);
    noiseHit(now(), 0.06, 'lowpass', 700, 0.7, 0.25);
  };
  A.drip = function () {
    if (!ctx) return;
    var t = now(), out = panned();
    tone(1500, t, 0.05, 'sine', 0.09, out);
    tone(900, t + 0.03, 0.06, 'sine', 0.07, out);
  };
  A.bubble = function (dur) {
    if (!ctx) return;
    var t = now(); dur = dur || 2.5;
    for (var i = 0; i < dur * 9; i++) tone(180 + Math.random() * 260, t + Math.random() * dur, 0.07, 'sine', 0.05);
    noiseHit(t, dur, 'bandpass', 700, 0.8, 0.03);
  };
  // 隔间里传出的敲击
  A.tap = function (n, pan) {
    if (!ctx) return;
    var t = now(), out = pan === undefined ? master : panTo(pan);
    for (var i = 0; i < (n || 3); i++) {
      var t0 = t + i * 0.3;
      tone(150, t0, 0.07, 'sine', 0.4, out);
      noiseHit(t0, 0.04, 'bandpass', 800, 2, 0.3, out);
    }
  };
  // 跳脸杀的尖叫：音量拉满，撕裂感，失真也无所谓
  A.scream = function () {
    if (!ctx) return;
    var t = now();
    var out = ctx.createGain(); out.gain.value = 1.5; out.connect(master);
    var f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.7;
    f.frequency.setValueAtTime(700, t);
    f.frequency.exponentialRampToValueAtTime(2800, t + 0.22);
    f.frequency.exponentialRampToValueAtTime(900, t + 1.0);
    f.connect(out);
    [311, 466, 622, 880, 1245, 1661, 2217].forEach(function (fr, i) {
      var o = ctx.createOscillator(); o.type = i % 2 ? 'sawtooth' : 'square';
      o.frequency.setValueAtTime(fr * 1.7, t);
      o.frequency.exponentialRampToValueAtTime(fr * 0.62, t + 0.95);
      o.detune.value = (Math.random() - 0.5) * 90;
      var g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.3, t + 0.012);
      g.gain.setValueAtTime(0.3, t + 0.5);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
      o.connect(g); g.connect(f); o.start(t); o.stop(t + 1.2);
    });
    var s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    var ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.9, t + 0.008);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
    s.connect(ng); ng.connect(out); s.start(t); s.stop(t + 0.8);
    tone(52, t, 0.7, 'sine', 1.0, out);
    tone(38, t + 0.02, 0.9, 'sine', 0.8, out);
  };

  /* ---------- 恶意度 / 猎杀 用的补充音效 ---------- */
  function panTo(v, dest) {   // v: -1 左 ~ 1 右
    if (!ctx.createStereoPanner) return dest || master;
    var p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, v || 0));
    p.connect(dest || master);
    return p;
  }
  A.sniff = function (pan) {
    if (!ctx) return;
    var t = now(), out = panTo(pan);
    noiseHit(t, 0.17, 'bandpass', 775, 1.7, 0.18, out);
    noiseHit(t + 0.21, 0.27, 'bandpass', 940, 1.4, 0.19, out);
    noiseHit(t + 0.27, 0.58, 'lowpass', 430, 0.8, 0.085, out);
  };
  A.gasp = function () {
    if (!ctx) return;
    var t = now();
    noiseHit(t, 0.34, 'bandpass', 1390, 1.1, 0.32);
    noiseHit(t + 0.08, 0.48, 'bandpass', 530, 1.1, 0.19);
    noiseHit(t + 0.35, 0.38, 'bandpass', 810, 0.9, 0.11);
  };
  // 憋气接近极限时才出现的微弱耳鸣。
  var breathRingGain = null;
  A.breathRing = function (level) {
    if (!ctx) return;
    level = level || 0;
    if (!breathRingGain) {
      if (level <= 0) return;
      var o = ctx.createOscillator(); o.frequency.value = 2030;
      breathRingGain = ctx.createGain(); breathRingGain.gain.value = 0;
      o.connect(breathRingGain); breathRingGain.connect(master); o.start();
    }
    breathRingGain.gain.setTargetAtTime(Math.min(1, Math.max(0, level)) * 0.013, now(), 0.15);
  };
  // 塑料关节的"咔哒"
  A.joint = function (vol, pan) {
    if (!ctx) return;
    var t = now(), out = pan === undefined ? panned() : panTo(pan);
    noiseHit(t, 0.02, 'bandpass', 2400, 3, 0.3 * (vol || 1), out);
    tone(880, t, 0.03, 'square', 0.05 * (vol || 1), out);
    noiseHit(t + 0.07, 0.03, 'bandpass', 1500, 3, 0.2 * (vol || 1), out);
  };
  // 拖行声
  A.drag = function (dur, o) {
    if (!ctx) return;
    var t = now(); dur = dur || 2.4;
    var s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    var f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 380; f.Q.value = 1.2;
    var g = ctx.createGain(), out = o ? placed(o) : panned();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + dur * 0.4);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    var lfo = ctx.createOscillator(); lfo.frequency.value = 9;
    var lg = ctx.createGain(); lg.gain.value = 0.06; lfo.connect(lg); lg.connect(g.gain);
    s.connect(f); f.connect(g); g.connect(out);
    s.start(t); lfo.start(t); s.stop(t + dur + 0.1); lfo.stop(t + dur + 0.1);
  };
  // 由远及近的重脚步
  A.heavySteps = function (n, near, pan) {
    if (!ctx) return;
    var t = now(), out = panTo(pan || 0);
    n = n || 5;
    for (var i = 0; i < n; i++) {
      var t0 = t + i * 0.62, v = (0.12 + 0.5 * (i + 1) / n) * (near || 1);
      tone(52, t0, 0.2, 'sine', v, out);
      noiseHit(t0, 0.07, 'lowpass', 300, 0.7, v * 0.5, out);
    }
  };
  // 砸门
  A.slam = function (vol, pan) {
    if (!ctx) return;
    var t = now(), v = vol || 0.7, out = panTo(pan || 0);
    tone(58, t, 0.4, 'sine', v, out);
    noiseHit(t, 0.14, 'lowpass', 420, 0.7, v * 0.6, out);
    noiseHit(t + 0.03, 0.3, 'bandpass', 180, 2, v * 0.3, out);
  };
  // 猎杀实体的脚步（音量 / 声像随距离与方位变化）
  A.hunterStep = function (vol, pan) {
    if (!ctx) return;
    var t = now(), out = panTo(pan || 0);
    tone(60, t, 0.16, 'sine', vol, out);
    noiseHit(t, 0.06, 'lowpass', 350, 0.7, vol * 0.5, out);
  };
  A.scanAt = function (pan, volume) {
    if (!ctx) return;
    tone(1480, now(), 0.075, 'square', volume, panTo(pan));
  };
  // 持续的大口喘气（体力耗尽 / 被追）：level 0..1
  var pant = null;
  A.setPant = function (level) {
    if (!ctx) return;
    if (!pant) {
      if (level <= 0) return;
      var s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
      var f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1300; f.Q.value = 1.1;
      var g = ctx.createGain(); g.gain.value = 0;
      var lfo = ctx.createOscillator(); lfo.frequency.value = 1.9;
      var lg = ctx.createGain(); lg.gain.value = 0;
      lfo.connect(lg); lg.connect(g.gain);
      s.connect(f); f.connect(g); g.connect(master);
      s.start(); lfo.start();
      pant = { g: g, lg: lg };
    }
    pant.g.gain.setTargetAtTime(level * 0.055, now(), 0.25);
    pant.lg.gain.setTargetAtTime(level * 0.045, now(), 0.25);
  };

  /* ---------- 战斗、武器、Boss 与电驴逃跑音效 ---------- */
  A.shotgunFire = function () {
    if (!ctx || muted) return;
    var t = now();
    noiseHit(t, 0.24, 'lowpass', 1400, 0.8, 0.42, master);
    noiseHit(t + 0.01, 0.14, 'bandpass', 620, 1.4, 0.34, master);
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(195, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.16);
    g.gain.setValueAtTime(0.38, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.2);
  };
  A.shotgunPump = function () {
    if (!ctx || muted) return;
    var t = now();
    noiseHit(t, 0.055, 'bandpass', 2100, 2.2, 0.16, master);
    noiseHit(t + 0.11, 0.06, 'bandpass', 1550, 2.0, 0.18, master);
  };
  A.shotgunLoad = function () {
    if (!ctx || muted) return;
    var t = now();
    tone(520, t, 0.045, 'triangle', 0.13, master);
    tone(760, t + 0.05, 0.05, 'triangle', 0.12, master);
    noiseHit(t + 0.02, 0.04, 'highpass', 1800, 1.0, 0.09, master);
  };
  A.sausageLaunch = function () {
    if (!ctx || muted) return;
    var t = now();
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(420, t + 0.09);
    o.frequency.exponentialRampToValueAtTime(90, t + 0.22);
    g.gain.setValueAtTime(0.24, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.26);
    noiseHit(t, 0.18, 'lowpass', 900, 1.2, 0.22, master);
  };
  // 空仓扣扳机：一声干巴巴的「咔」，让玩家知道是弹仓空了而不是按键没反应
  A.dryFire = function () {
    if (!ctx || muted) return;
    var t = now();
    noiseHit(t, 0.025, 'bandpass', 2600, 5, 0.3, master);
    tone(180, t, 0.03, 'square', 0.07, master);
    noiseHit(t + 0.05, 0.02, 'bandpass', 1500, 4, 0.14, master);
  };
  // 开始装弹：枪身一歪、弹仓盖「咔」的一声
  A.reloadStart = function () {
    if (!ctx || muted) return;
    var t = now();
    noiseHit(t, 0.04, 'bandpass', 1300, 3, 0.2, master);
    tone(240, t, 0.05, 'triangle', 0.09, master);
    noiseHit(t + 0.09, 0.03, 'bandpass', 2100, 4, 0.12, master);
  };
  A.milkSplat = function (pan, volume) {
    if (!ctx || muted) return;
    var t = now();
    var dest = panTo(pan || 0);
    var v = volume == null ? 0.22 : volume;
    noiseHit(t, 0.09, 'bandpass', 950, 1.8, v, dest);
    tone(290, t, 0.06, 'sine', v * 0.45, dest);
  };
  A.tireScreech = function (pan) {
    if (!ctx || muted) return;
    var t = now();
    var dest = panTo(pan || 0);
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(880, t);
    o.frequency.linearRampToValueAtTime(1240, t + 0.14);
    o.frequency.linearRampToValueAtTime(640, t + 0.36);
    g.gain.setValueAtTime(0.09, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.4);
    noiseHit(t, 0.28, 'highpass', 2400, 1.5, 0.08, dest);
  };
  A.lecturerBite = function () {
    if (!ctx || muted) return;
    var t = now();
    noiseHit(t, 0.09, 'bandpass', 1600, 2.2, 0.28, master);
    tone(240, t, 0.06, 'square', 0.2, master);
    tone(140, t + 0.05, 0.09, 'sawtooth', 0.22, master);
  };
  A.bossShockwave = function () {
    if (!ctx || muted) return;
    var t = now();
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(160, t);
    o.frequency.exponentialRampToValueAtTime(34, t + 0.65);
    g.gain.setValueAtTime(0.42, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.72);
    noiseHit(t + 0.02, 0.45, 'lowpass', 720, 0.9, 0.32, master);
  };
  A.doorKick = function () {
    if (!ctx || muted) return;
    var t = now();
    noiseHit(t, 0.22, 'lowpass', 920, 0.8, 0.4, master);
    tone(110, t, 0.16, 'triangle', 0.35, master);
    noiseHit(t + 0.08, 0.18, 'bandpass', 1900, 1.4, 0.18, master);
  };
  A.scooterHorn = function () {
    if (!ctx || muted) return;
    var t = now();
    tone(587, t, 0.11, 'square', 0.14, master);
    tone(740, t, 0.11, 'sawtooth', 0.1, master);
    tone(587, t + 0.15, 0.18, 'square', 0.16, master);
    tone(740, t + 0.15, 0.18, 'sawtooth', 0.11, master);
  };
  A.scooterEngine = function (speedRatio) {
    if (!ctx || muted) return;
    var t = now();
    var freq = 82 + Math.max(0, Math.min(1, speedRatio || 0)) * 95;
    tone(freq, t, 0.12, 'sawtooth', 0.055, master);
  };
  A.slipFall = function (pan) {
    if (!ctx || muted) return;
    var t = now();
    var dest = panTo(pan || 0);
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(720, t);
    o.frequency.exponentialRampToValueAtTime(160, t + 0.26);
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.3);
    noiseHit(t + 0.22, 0.12, 'lowpass', 650, 1.0, 0.22, dest);
  };

  /* ---------- 7 轨动态 BGM 切换器（支持 assets/audio/bgm_<track>.mp3 热替换 + WebAudio 兜底） ---------- */
  var bgmState = {
    track: 'off',
    bus: null,
    srcNode: null,
    srcGain: null,
    buffers: {}, recent:[], waiting:0,
    loading: {},
    step: 0,
    timer: 0,
    reqId: 0
  };
  var BGM_PATTERNS = {
    closing: {tempoMs:810,bass:[73,0,0,98,0,0,87,0],lead:[0,0,294,0,0,0,277,0],vol:.033,type:'sine'},
    outage: {tempoMs:1000,bass:[55,0,0,0,58,0,0,0],lead:[0,0,0,0,0,349,0,0],vol:.019,type:'sine'},
    shift: {
      tempoMs: 420,
      bass: [130.8, 0, 164.8, 196.0, 146.8, 0, 174.6, 196.0],
      lead: [523.3, 659.3, 587.3, 523.3, 440.0, 523.3, 587.3, 659.3],
      vol: 0.045, type: 'triangle', kick: false
    },
    chase: {
      tempoMs: 175,
      bass: [98.0, 98.0, 116.5, 130.8, 98.0, 146.8, 130.8, 116.5],
      lead: [392.0, 466.2, 523.3, 587.3, 622.3, 587.3, 523.3, 466.2],
      vol: 0.068, type: 'sawtooth', kick: true
    },
    /* 拿到 M870 之后：同一段「被追」的旋律换成四拍踩满的推进感——玩家从猎物变成猎手 */
    armed: {
      tempoMs: 200,
      bass: [110.0, 110.0, 146.8, 110.0, 164.8, 146.8, 110.0, 98.0],
      lead: [440.0, 0, 554.4, 659.3, 0, 587.3, 554.4, 440.0],
      vol: 0.085, type: 'square', kick: true, drive: true
    },
    boss: {
      tempoMs: 150,
      bass: [73.4, 73.4, 87.3, 110.0, 73.4, 82.4, 98.0, 116.5],
      lead: [293.7, 349.2, 440.0, 415.3, 392.0, 349.2, 329.6, 440.0],
      vol: 0.078, type: 'square', kick: true
    },
    escape: {
      tempoMs: 165,
      bass: [130.8, 130.8, 164.8, 196.0, 220.0, 196.0, 164.8, 196.0],
      lead: [523.3, 659.3, 784.0, 880.0, 784.0, 659.3, 587.3, 784.0],
      vol: 0.072, type: 'triangle', kick: true
    }
  };
  function ensureBgmBus() {
    if (!ctx || !master) return null;
    if (!bgmState.bus) {
      bgmState.bus = ctx.createGain();
      bgmState.bus.gain.value = musicGain();
      bgmState.bus.connect(master);
    }
    return bgmState.bus;
  }
  function stopBgmFileSource() {
    if (bgmState.srcGain && ctx) {
      try {
        bgmState.srcGain.gain.cancelScheduledValues(now());
        bgmState.srcGain.gain.linearRampToValueAtTime(0.0001, now() + 0.35);
      } catch (e) {}
    }
    if (bgmState.srcNode) {
      var old = bgmState.srcNode;
      setTimeout(function () { try { old.stop(); old.disconnect(); } catch (e) {} }, 400);
      bgmState.srcNode = null;
    }
  }
  function startBgmBuffer(buf) {
    if (!ctx || !buf) return;
    if (bgmState.timer){clearInterval(bgmState.timer);bgmState.timer=0;}
    var bus = ensureBgmBus();
    if (!bus) return;
    stopBgmFileSource();
    var s = ctx.createBufferSource();
    var g = ctx.createGain();
    s.buffer = buf;
    s.loop = true;
    g.gain.setValueAtTime(0.0001, now());
    g.gain.linearRampToValueAtTime(0.45, now() + 0.45);
    s.connect(g); g.connect(bus);
    s.start(0);
    bgmState.srcNode = s;
    bgmState.srcGain = g;
  }
  function loadBgmFile(name, reqId) {
    var order=bgmState.recent;
    var hit=order.indexOf(name);
    if(hit>=0)order.splice(hit,1);
    order.push(name);
    while(order.length>2)delete bgmState.buffers[order.shift()];
    if (bgmState.buffers[name]) {
      if (bgmState.track === name && bgmState.reqId === reqId) startBgmBuffer(bgmState.buffers[name]);
      return;
    }
    if (bgmState.loading[name] || typeof fetch !== 'function' || !ctx) return;
    bgmState.loading[name] = true;
    fetch('assets/audio/bgm_' + name + '.mp3')
      .then(function (r) { if (!r.ok) throw new Error('404'); return r.arrayBuffer(); })
      .then(function (ab) { return ctx.decodeAudioData(ab); })
      .then(function (buf) {
        if(bgmState.recent.includes(name))bgmState.buffers[name]=buf;
        bgmState.loading[name]=false;
        if(bgmState.track===name&&!bgmState.srcNode)startBgmBuffer(buf);
      })
      .catch(function () {
        bgmState.loading[name] = false;
      });
  }
  function tickBgmSynth() {
    var pat = BGM_PATTERNS[bgmState.track];
    if (!pat || !ctx || muted || bgmState.srcNode || bgmState.loading[bgmState.track]&&now()<bgmState.waiting) return;
    var bus = ensureBgmBus();
    if (!bus) return;
    var t = now();
    var idx = bgmState.step % pat.bass.length;
    var bFreq = pat.bass[idx];
    var lFreq = pat.lead[idx];
    if (bFreq > 0) tone(bFreq, t, pat.tempoMs / 1000 * 0.85, 'triangle', pat.vol * 1.15, bus);
    if (lFreq > 0 && (bgmState.step % 2 === 0 || bgmState.track !== 'shift')) {
      tone(lFreq, t, pat.tempoMs / 1000 * 0.55, pat.type, pat.vol * 0.65, bus);
    }
    if (pat.kick && (bgmState.step % 2 === 0 || pat.drive)) {
      noiseHit(t, 0.055, 'lowpass', 320, 0.8, pat.vol * 1.25, bus);
    }
    bgmState.step++;
  }
  A.bgm = function (track) {
    var next = track || 'off';
    if (bgmState.track === next) return;
    bgmState.track = next;
    bgmState.reqId++;
    if (bgmState.timer) { clearInterval(bgmState.timer); bgmState.timer = 0; }
    stopBgmFileSource();
    if (next === 'off' || !BGM_PATTERNS[next]) return;
    bgmState.step = 0;
    bgmState.waiting=ctx?now()+.75:0;
    bgmState.timer = setInterval(tickBgmSynth, BGM_PATTERNS[next].tempoMs);
    loadBgmFile(next, bgmState.reqId);
    if (ctx && !muted) tickBgmSynth();
  };
  A.getBgm = function () { return bgmState.track; };
  A.musicInfo=function(){
    var src=bgmState.srcNode;
    return {name:bgmState.track,cached:Object.keys(bgmState.buffers),file:!!src,
      seconds:src?src.buffer.duration:0,rate:src?src.playbackRate.value:1};
  };
  A.bossTempo=function(phase){
    if(!ctx||bgmState.track!=='boss'||!bgmState.srcNode)return;
    var target=[1,1,1.035,1.09][phase]||1;
    var node=bgmState.srcNode;
    if(node.targetTempo===target)return;
    node.targetTempo=target;
    node.playbackRate.setTargetAtTime(target,now(),1.15);
  };

  /* ---------- 给外部模块（火箭浣熊）的最小接口：共用同一条总线与全局静音 ---------- */
  A.ctx = function () { return ctx; };
  A.bus = function () { return master; };
  A.isMuted = function () { return muted; };
})();
