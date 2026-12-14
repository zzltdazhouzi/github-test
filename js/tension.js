/* 夜班 · 67超市：环境压迫层（「听得到，但看不到」）
   作用：用远处的轮椅、脚步、门轴、闷响和走调的广播，把「店里还有别的东西」这件事压进玩家心里。
   硬规矩：
     · 不造第二套时钟：只累计传进来的 dt（暂停 / 菜单时它本来就是 0）。
     · 不造第二套剧情状态：只读 NS.modes.state()、host.G.hunt、NS.director.active()。
     · 不做无预警跳脸：所有声音都发生在玩家看不见的地方，且只出声、不出人；没有全屏闪烁、没有秒杀。
     · 拿到 M870 之后这一层熄火——「有枪」和「没枪」的情绪反差是设计出来的。
     · 开场两分钟是小丑、鸭子、灭霸的喜剧时间，这一层不抢戏。 */
(function () {
  'use strict';
  var NS = (window.NS = window.NS || {});
  var host = null, A = null;
  var acc = 0, nextAt = 0, last = null, log = [];
  var footsteps={},stepAt=0,lastCall=null,heardAt=-1,duckUntil=0;
  function nearbyPatrol(ms){
    if(!ms.night||ms.night.closed||ms.act!==1||!NS.npc||acc<stepAt)return;
    stepAt=acc+.15;
    var best=null;
    NS.npc.list().forEach(function(a){
      var id=a.id;
      if(!a.active||!a.visible||!['poodle','guard','lecturer','duck'].includes(id))return;
      var loc=footsteps[id]||(footsteps[id]={x:a.x,z:a.z,cd:0}),r=NS.npc.status(a);
      var alarm=r.attitude==='hostile'||r.attitude==='alert';
      var moved=Math.hypot(loc.x-a.x,loc.z-a.z);
      var start=alarm&&!loc.alert;
      loc.x=a.x;loc.z=a.z;loc.alert=alarm;
      if(!start&&(loc.cd>acc||moved<.12)||!alarm&&id==='duck')return;
      var sp=NS.voice.spatial(a.x,a.z,alarm?15:10,.43);
      if(sp.gain<.054)return;
      var weight=sp.gain+(alarm ? .6:0)+(start?1:0);
      if(best&&best.weight>=weight)return;
      best={id:id,loc:loc,weight:weight,alarm:alarm,start:start,sp:sp};
    });
    if(!best||!best.start&&acc<duckUntil)return;
    var sp=best.sp;
    best.loc.cd=acc+(best.alarm?1.65:5.8);
    duckUntil=acc+1.28;
    nextAt=Math.max(nextAt,acc+4);
    lastCall={id:best.id,at:acc,pan:sp.pan,occ:sp.occ,alarm:best.alarm};
    A.patrolCue(best.id,{pan:sp.pan,muffle:sp.occ,vol:sp.gain*(best.alarm?1:.57)});
  }

  /* min：这一档压迫强度下才允许出现；w：相对权重 */
  var KINDS = [
    { id: 'wheel', min: 0.3, w: 3 },     // 讲解师坐轮椅：听见轮子就知道他在附近
    { id: 'steps', min: 0.25, w: 3 },
    { id: 'creak', min: 0.25, w: 2 },
    { id: 'thud', min: 0.3, w: 2 },
    { id: 'pa', min: 0.6, w: 1 }         // 异常广播：只在压迫感已经起来之后才用，用多了就廉价
  ];
  var PA = ['clown_pa_glitch_1', 'clown_pa_glitch_2', 'clown_pa_glitch_3'];

  function level() {
    var ms = NS.modes && NS.modes.state ? NS.modes.state() : null;
    if (!ms || !ms.active || ms.mode === 'endless') return 0;
    if (host.G.hunt || host.G.invHunt || ms.boss.on) return 0;      // 猎杀 / Boss 自己就有脚步和音乐，不叠
    if (ms.hasGun || ms.act >= 3) return 0;
    if (ms.night) {
      var d=NS.time.state.day,x=ms.night.director;
      if (ms.night.closed || d<2) return 0;
      return Math.min(0.96, [0,0,0.26,0.33,0.57,0.59,0.63,0.72][d]+(x?x.heat*0.032:0)+
        (NS.director.darkAt(host.P.x,host.P.z)?0.13:0)+(ms.hp<40?0.22:0));
    }
    if (NS.director && NS.director.active && NS.director.active()) return 0;
    return ms.act === 1 ? 0.3 : 0.85;
  }

  function pickKind(lv) {
    var pool = [], total = 0, i;
    for (i = 0; i < KINDS.length; i++) {
      if (KINDS[i].min > lv || (last && KINDS[i].id === last.kind)) continue;
      pool.push(KINDS[i]); total += KINDS[i].w;
    }
    if (!pool.length) return null;
    var r = Math.random() * total;
    for (i = 0; i < pool.length; i++) { r -= pool[i].w; if (r <= 0) return pool[i].id; }
    return pool[pool.length - 1].id;
  }

  /* 找一个「玩家看不见、但听得见」的位置：优先背后，其次够远。 */
  function pickSpot() {
    var M = NS.marketData, P = host.P, names = Object.keys((M && M.nodes) || {});
    var bx = Math.sin(P.yaw), bz = Math.cos(P.yaw);
    for (var pass = 0; pass < 2; pass++) {
      var best = null, bs = -1e9;
      for (var i = 0; i < names.length; i++) {
        var n = M.nodes[names[i]], dx = n[0] - P.x, dz = n[1] - P.z, d = Math.hypot(dx, dz);
        if (d < 6 || d > (pass === 0 ? 19 : 15)) continue;
        if (pass === 0 && host.clearWalk(n[0], n[1], P.x, P.z, 0.04, false)) continue;   // 第一轮：必须在视线之外
        if (pass && (dx*bx+dz*bz)/d < 0.15) continue;
        var sp = NS.voice.spatial(n[0], n[1], 22, 0.4);
        if (sp.gain < 0.14) continue;                                                    // 听不见就白演了
        var s = (dx * bx + dz * bz) / d + Math.random() * 0.8;                            // 越在背后分越高
        if (s > bs) { bs = s; best = { x: n[0], z: n[1], sp: sp }; }
      }
      if (best) return best;
    }
    return null;
  }

  function pa(lv) {
    if (NS.voice.busy('ambient')) return 0;
    A.paChime({ vol: 0.35 + 0.3 * lv, pan: 0, muffle: 0, broken: true });
    var r = NS.voice.say(PA[(Math.random() * PA.length) | 0],
      { filter: 'speaker', prio: 1, channel: 'ambient', noCooldown: true, creep: true });
    return r ? r.dur : 2;
  }

  function fire(kind, lv) {
    var spot = kind === 'pa' ? { x: host.P.x, z: host.P.z, sp: { gain: 1, pan: 0, occ: 0 } } : pickSpot();
    if (!spot) return false;
    var sp = spot.sp, o = { vol: sp.gain * (0.55 + 0.45 * lv), pan: sp.pan, muffle: sp.occ }, dur = 1;
    if (kind === 'wheel') { dur = 2.8 + Math.random() * 1.6; A.wheelRoll(dur, o); }
    else if (kind === 'steps') { dur = 3; A.farSteps(4 + ((Math.random() * 4) | 0), o); }
    else if (kind === 'creak') { dur = 1.2; A.creak(o); }
    else if (kind === 'thud') { dur = 0.6; A.farThud(o); }
    else if (kind === 'pa') { dur = pa(lv) || 2; }
    last = { kind: kind, at: +acc.toFixed(1), x: spot.x, z: spot.z, gain: +sp.gain.toFixed(3), occ: +sp.occ.toFixed(2), dur: +dur.toFixed(1) };
    log.push(last);
    var ms=NS.modes.state();
    if(ms.night)ms.night.distant={kind:kind,at:NS.time.state.realSec,x:spot.x,z:spot.z,dur:dur};
    if (log.length > 24) log.shift();
    if (NS.bus && NS.bus.emit) NS.bus.emit('tension:event', last);
    return true;
  }

  function update(dt) {
    if (!host || !A || !(dt > 0)) return;
    acc+=dt;
    var ms=NS.modes.state();
    if(ms&&ms.night)nearbyPatrol(ms);
    if(NS.net&&NS.net.isGuestMatch&&NS.net.isGuestMatch()){
      var sig=ms&&ms.night&&ms.night.distant;
      if(!sig||sig.at===heardAt||Math.abs(NS.time.state.realSec-sig.at)>1.35)return;
      heardAt=sig.at;
      if(sig.kind==='pa'){A.paChime({vol:.58,broken:true});return;}
      var sp=NS.voice.spatial(sig.x,sig.z,16,.45);
      if(sp.gain<.04)return;
      var o={pan:sp.pan,vol:sp.gain*.76,muffle:sp.occ};
      if(sig.kind==='steps')A.farSteps(5,o);
      if(sig.kind==='wheel')A.wheelRoll(sig.dur,o);
      if(sig.kind==='creak')A.creak(o);
      if(sig.kind==='thud')A.farThud(o);
      return;
    }
    var lv = level();
    if(ms.night&&(host.G.cctvOpen||NS.modes.nights.choosing()||ms.night.pa&&ms.night.pa.until>NS.time.state.realSec||lastCall&&lastCall.alarm&&acc-lastCall.at<4)){
      nextAt=Math.max(nextAt,acc+4);return;
    }
    if (lv <= 0) { nextAt = 0; return; }
    if (!nextAt) nextAt = acc + 6 + Math.random() * 6;                         // 刚进入压迫期：先给几秒安静
    if (acc < nextAt) return;
    var kind = pickKind(lv);
    nextAt = acc + (kind && fire(kind, lv) ? (9 + Math.random() * 9) / (0.4 + lv) : 5);
  }

  function reset() {footsteps={};stepAt=0;lastCall=null;heardAt=-1;duckUntil=0;acc = 0; nextAt = 0; last = null; log = []; }

  NS.tension = {
    init: function (h) { host = h; A = h && h.A; reset(); },
    update: update,
    reset: reset,
    level: level,
    state: function () { return { level: level(), patrol:lastCall, nextIn: nextAt ? +(nextAt - acc).toFixed(1) : -1, last: last, count: log.length, log: log.slice() }; }
  };
})();
