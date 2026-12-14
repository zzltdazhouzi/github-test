/* 班次、对局、界面、工作、NPC、剧情和战斗各自从同一帧获取增量。 */
(function () {
  'use strict';
  var NS = window.NS = window.NS || {};
  var config = Object.freeze({
    easy: Object.freeze({ secPerGameMin: 10 / 3 }),
    normal: Object.freeze({ secPerGameMin: 3 }),
    hard: Object.freeze({ secPerGameMin: 2.5 })
  });
  var state = {
    day: 1, shiftMin: 0, shiftPaused: false, realSec: 0, uiSec: 0,
    timeScale: 1, taskFreeze: false, serverSeq: 0
  };
  var timers = new Set();
  var sendSeq = 0, recvSeq = 0;

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
  }

  function secPerGameMin(difficulty) {
    return (Object.prototype.hasOwnProperty.call(config, difficulty) ? config[difficulty] : config.normal).secPerGameMin;
  }

  function tick(rawDt, flags) {
    flags = flags || {};
    var uiDt = Number.isFinite(rawDt) && rawDt > 0 ? rawDt : 0;
    var realDt = flags.paused ? 0 : uiDt * clamp(state.timeScale, 0, 8);
    var shiftDt = !state.shiftPaused && !flags.follower ? realDt / secPerGameMin(flags.difficulty) : 0;
    var prev = state.shiftMin;
    // 七夜压缩交接之间的空档。工作量只影响班表的读数，移动、受击、导演冷却仍用原来的秒数。
    if(shiftDt>0&&Number.isFinite(flags.progress)){
      var pace=clamp(flags.progress,0,1),lead=355*pace-prev;
      var rate=0.84+clamp(lead*.16,0,4.1);
      if(lead<-20)rate=Math.max(0.12,rate*0.42);
      shiftDt=Math.max(0,Math.min(359-prev,realDt*rate));
    }
    state.uiSec += uiDt;
    state.realSec += realDt;
    state.shiftMin = clamp(prev + shiftDt, 0, 360);
    return {
      realDt: realDt, shiftDeltaMin: state.shiftMin - prev,
      taskDt: state.taskFreeze || flags.taskFreeze ? 0 : realDt,
      npcDt: realDt, storyDt: flags.follower ? 0 : realDt, combatDt: realDt
    };
  }

  function schedule(clock, at, fn, tag) {
    var timer = { clock: clock, at: at, fn: fn, tag: tag };
    timers.add(timer);
    return function () { timers.delete(timer); };
  }

  function runTimers(frame) {
    if (!frame.realDt) return;
    // 新增的定时器下帧执行。回调可以取消同批的其它定时器。
    Array.from(timers).forEach(function (timer) {
      if (timer.clock === 'shiftMin' && !frame.shiftDeltaMin) return;
      if (timer.at <= state[timer.clock] && timers.delete(timer)) timer.fn();
    });
  }

  function save() {
    return { day: state.day, shiftMin: state.shiftMin, realSec: state.realSec,
      shiftPaused: state.shiftPaused, taskFreeze: state.taskFreeze };
  }

  function restore(data) {
    data = data || {};
    state.day = Math.floor(clamp(data.day, 1, 7));
    state.shiftMin = clamp(data.shiftMin, 0, 360);
    state.realSec = Math.max(0, Number.isFinite(data.realSec) ? data.realSec : 0);
    state.shiftPaused = !!data.shiftPaused;
    state.taskFreeze = !!data.taskFreeze;
    state.timeScale = 1;
    sendSeq = recvSeq = state.serverSeq = 0;
    timers.clear();
  }

  function formatClock(minute) {
    var m = Math.floor(clamp(minute, 0, 360) + 1e-9);
    return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  }

  NS.time = {
    endShift:function(){state.shiftMin=360;},
    config: config, state: state, tick: tick, secPerGameMin: secPerGameMin,
    scheduleGame: function (delay, fn, tag) { return schedule('realSec', state.realSec + delay, fn, tag); },
    scheduleShift: function (targetMin, fn, tag) { return schedule('shiftMin', targetMin, fn, tag); },
    cancelByTag: function (tag) { timers.forEach(function (t) { if (t.tag === tag) timers.delete(t); }); },
    clearTimers: function () { timers.clear(); },
    runTimers: runTimers, formatClock: formatClock, save: save, restore: restore,
    netSnapshot: function () {
      state.serverSeq = ++sendSeq;
      return { day: state.day, shiftMin: state.shiftMin, realSec: state.realSec, shiftPaused: state.shiftPaused,
        taskFreeze: state.taskFreeze, serverSeq: sendSeq };
    },
    applyNetSnapshot: function (snap) {
      if (!snap || !Number.isSafeInteger(snap.serverSeq) || snap.serverSeq <= recvSeq ||
          !Number.isInteger(snap.day) || snap.day < 1 || snap.day > 7 ||
          !Number.isFinite(snap.shiftMin) || snap.shiftMin < 0 || snap.shiftMin > 360) return false;
      recvSeq = state.serverSeq = snap.serverSeq;
      if (Number.isFinite(snap.realSec) && snap.realSec>=0 && (snap.day!==state.day || Math.abs(state.realSec-snap.realSec)>0.12)) state.realSec=snap.realSec;
      state.day = snap.day;
      state.shiftMin = snap.shiftMin;
      state.shiftPaused = !!snap.shiftPaused;
      state.taskFreeze = !!snap.taskFreeze;
      return true;
    }
  };
})();
