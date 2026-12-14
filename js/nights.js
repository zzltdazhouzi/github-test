/* NS.modes 的七夜规则。run 是跨夜档案，night 是当班物件。日期只读 NS.time。 */
(function () {
  'use strict';
  var NS = window.NS, book = NS.nightBook, M = NS.marketData;
  var key = 'nightshift.v6', $ = function (id) { return document.getElementById(id); };
  function readSave(previous) {
    try {
      var record = JSON.parse(localStorage.getItem(key + (previous ? '.prev' : '')));
      if (!record || record.format !== 6 || !record.data) return null;
      var c = record.data, s = c.mode, n = s && s.night, d = c.time && c.time.day;
      if (!s || s.mode !== 'nights' || !s.active || s.finished || !n || !s.run || !Number.isInteger(d) || d < 1 || d > 7 ||
          !Number.isInteger(s.run.seed) || !Array.isArray(s.run.history) || !Array.isArray(s.run.proof) ||
          !s.run.flags || !s.run.links || !s.run.unlock || !n.done || !Array.isArray(n.cargo) || !Array.isArray(n.notes) ||
          !Number.isFinite(c.P.x) || !Number.isFinite(c.P.z) || !Number.isFinite(c.t) || !Number.isFinite(c.min) ||
          !c.market || !c.W || !c.rocket || !Number.isFinite(c.rocket.snacks) || !c.time || !Array.isArray(c.tasks) ||
          !Array.isArray(c.msgs) || !Array.isArray(c.violations) || !Array.isArray(c.mann) || !Array.isArray(c.W.lockers) ||
          !s.boss || !s.buffs || !s.stats || s.hp <= 0 || s.hp > 100 || (d < 7 && s.act !== 1)) return null;
      var jobs = book.schedule(d, s.run, n);
      if (!Number.isInteger(n.page) || n.page < 0 || n.page > jobs.length ||
          (n.page === jobs.length && !n.closed && s.act === 1)) return null;
      // 班表补了新工单或调整了先后时，用稳定的工单 id 重建操作页。
      if(!n.closed&&s.act===1){
        var page=jobs.findIndex(function(batch){return batch.some(function(t){return !n.done[t.id];});});
        if(page<0)return null;
        n.page=page;
      }
      return c;
    } catch (e) { return null; }
  }
  function save(c) {
    try {
      var current = localStorage.getItem(key);
      if (current && readSave()) localStorage.setItem(key + '.prev', current);
      localStorage.setItem(key, JSON.stringify({ format: 6, data: c }));
      return true;
    } catch (e) { return false; }
  }
  function blankRun() {
    return { seed: NS.npc.seed || Math.floor(NS.npcApi.rnd() * 2147483647), flags: {}, links: {}, proof: [], unlock: {}, history: [] };
  }
  function freshNight() {
    return { page: 0, seq: 0, done: {}, cargo: [], notes: [], circuit: 0, closed: false, mistakes: 0, earnings: 0,
      started: NS.time.state.realSec, changed: NS.time.state.realSec, flags: {}, actionLog: [] };
  }
  NS.attachNightMode = function (st, host, hooks) {
    var seenNotes=new Set(),tape=null, terminal=NS.terminals.create($,host.A);
    var prompt = null, interactions = [], steps = [], lastKey = '', lastText = '', selected = 0, side = -1;
    var now = function () { return NS.time.state.realSec; };
    var day = function () { return NS.time.state.day; };
    var guest = function () { return NS.net && NS.net.isGuestMatch(); };
    function active() { return st.active && st.mode === 'nights' && !!st.night; }
    function live() { return active() && !st.finished && !st.night.closed && !host.G.over; }
    function group() { return steps[st.night.page] || []; }
    function left() { return group().filter(function (e) { return !st.night.done[e.id]; }); }
    function choices() {
      if (!live() || st.act !== 1) return [];
      var pending = left(), n = st.night;
      // 最后营业的取货与卸货可交错，不要求一个人抱着三箱走。
      if (pending.some(function (t) { return t.id.indexOf('supply') === 0; })) {
        var drop = steps[n.page + 1].filter(function (t) { return n.cargo.includes(t.drop); });
        if (n.cargo.length >= (st.run.flags.trolley ? 2 : 1)) return drop;
        pending = pending.concat(drop);
      }
      return pending;
    }
    function extras() {
      if(!live()||st.act!==1)return [];
      var n=st.night,x=n.director,out=[];
      if(x&&x.offer&&now()<x.offer.expires)out.push(Object.assign({optional:true,pay:x.offer.kind==='relief'?0:2},x.offer));
      if(NS.market.broken('light'))out.push({optional:true,id:'relay_'+(x&&x.counts.fault||0),kind:'relay',label:'提前恢复西排照明',at:'breaker2',hold:2.4});
      if(day()>=3&&now()>=(n.cartReady||0))out.push({optional:true,id:'rattle',kind:'cart',label:'推空车制造动静',at:'cart',hold:0});
      if(day()>=4&&now()>=(n.extReady||0))out.push({optional:true,id:'shelter',kind:'shelter',label:'拉下防火帘 · 甩开追兵',at:'fire',hold:0.65});
      if(day()>=4&&!n.done.sip&&st.hp<100)out.push({optional:true,id:'sip',kind:'sip',label:'洗脸提神 · 恢复 18 心态',at:'wcSink',hold:1.5});
      return out;
    }
    function extraKey(n){
      return n&&n.director?[n.director.revision,!!n.director.offer,NS.market.broken('light'),n.cartReady>now(),n.extReady>now(),st.hp<100].join('/'):'';
    }
    function auxiliary(t,actor) {
      var n=st.night,x=n.director;
      if(t.kind==='relay') {NS.market.repair('light','mj');host.A.powerUp();}
      if(t.kind==='cart'){
        n.cartReady=now()+18;host.A.thud();NS.market.noise(actor.x,actor.z,18,6,'cart');
        host.toast('车轮响了，附近的人会来检查。');
      }
      if(t.kind==='shelter'){
        n.extReady=now()+55;
        n.curtainUntil=now()+9;
        NS.npc.list().forEach(function(a){
          if(!a.st.pursuing&&!a.st.warning)return;
          a.st.pursuing=false;a.st.warning=0;a.alert=false;a.mem.seen={};
          NS.npcApi.cd(a,'reset',9);
        });
        host.A.slide();host.toast('防火帘挡住了视线 · 9 秒');
      }
      if(t.kind==='sip'||t.kind==='relief') {
        if(actor.id&&actor.id!=='mj')NS.net.healPeer(actor.id,t.kind==='sip'?18:25);
        else NS.modes.healPlayer(t.kind==='sip'?18:25);
        host.toast('稍微缓过来了。');
      }
      if(t.kind==='lost'){link('neighbor',2);note('袋子拿到了！下次有事我叫你。','林姐');}
      if(x&&x.offer&&x.offer.id===t.id)NS.nightEvents.clearOffer(x);
    }

    function focus() {
      if(side>=0){var extra=extras();if(extra[side])return extra[side];side=-1;}
      var items = choices();
      if (items.length) return items[selected % items.length];
      if (!live()) return null;
      if (st.act === 2 || st.act === 3) return st.hasGun ? {at:'register',label:'回二号收银机对质'} :
        st.cageOpen ? {at:'cageGun',label:'进入围笼取装备'} : {at:'cageLock',label:'到后仓撬开围笼'};
      if (st.act === 4) return hooks.bossGoal ? hooks.bossGoal() : { at:st.boss.shield ? 'bowl' : 'register', label:'击退老板' };
      if (st.act === 5 && !st.scooterOn) return { at:st.doorKicked ? 'scooter' : 'frontdoor', label:st.doorKicked ? '骑上小电驴' : '打开正门' };
      return null;
    }
    function note(text, from) {
      var n = st.night;
      n.notes.push({ text: text, from: from || '交班簿', seq: n.seq });
      if (n.notes.length > 24) n.notes.shift();
      host.phone(from || '交班簿', text);
    }
    function link(id, delta) {
      var links = st.run.links;
      links[id] = Math.max(-6, Math.min(6, (links[id] || 0) + delta));
      if (id === 'rocket') NS.Rocket.state().rel = Math.max(0, Math.min(100, NS.Rocket.state().rel + delta * 12));
      var a = NS.npc.get(id);
      if (a) a.rel.mj = links[id] * 14;
      host.emit('night:relation', { id: id, delta: delta, value: links[id] });
    }
    function reachable(actor, at) {
      var s = M.stations[at];
      if (!s || !actor || actor.hidden || actor.downed || !Number.isFinite(actor.x) || !Number.isFinite(actor.z)) return false;
      var x = actor.x, z = actor.z;
      return Math.hypot(x-s.point[0], z-s.point[2]) <= 2.65 && Math.hypot(x-s.stand[0],z-s.stand[1]) <= 2.45 &&
        host.clearWalk(x,z,s.stand[0],s.stand[1],0.035,false,0.02);
    }
    function loadSteps() {
      steps = book.schedule(day(),st.run,st.night);
    }
    function taskLabel(t) {
      var s = M.stations[t.at];
      return M.zoneNameAt(s.stand[0],s.stand[1]) + ' · ' + t.label;
    }
    function clearDialog() {
      prompt = null;
      $('shift-terminal').hidden = true;
    }
    function clearInts() {
      interactions.forEach(host.delInt); interactions.length = 0;
      clearDialog();
    }
    function open(t) {
      if (!reachable(host.P,t.at)) return;
      if (t.camera) { host.openCCTV(); return; }
      var why=conditions(t,host.P);
      if(why){host.toast(why);return;}
      if(t.panel){prompt=t;terminal.open(t);$('shift-terminal').hidden=false;return;}
      if (!t.options) { submit(t); return; }
      $('shift-keys').textContent='数字键选择　·　E 取消';
      prompt = t;
      $('shift-question').textContent = t.question;
      $('shift-options').replaceChildren();
      t.options.forEach(function (o,i) {
        var row = document.createElement('div');
        row.textContent = (i+1) + '   ' + o.text;
        if (o.cost && o.cost > NS.market.wallet()) row.className = 'short';
        $('shift-options').appendChild(row);
      });
      $('shift-terminal').hidden = false;
    }
    function bind(t) {
      var s = M.stations[t.at];
      var obj = {
        nightId:t.id, pos:new host.THREE.Vector3().fromArray(s.point), key:'E', prio:t.optional?4:10, range:3.45, rangeMul:1, angle:1.1,
        enabled:function () { return live() && !prompt && (!t.expires||t.expires>now()); },
        near:function () { return reachable(host.P,t.at); },
        label:function () { return conditions(t,host.P) || '<b>E</b> ' + (t.hold ? '按住 · ' : '') + t.label; },
        act:function () { open(t); },
        hold:function () { return conditions(t,host.P)?0:t.hold; },
        tick:function () { if (guest() && NS.net.beginNightHold) NS.net.beginNightHold(t.id,st.night.seq); },
        done:function () { submit(t); }
      };
      interactions.push(host.addInt(obj));
    }
    function objectFX() {
      var n = st.night;
      NS.market.showCargo(n.cargo.length > 0 && !st.run.flags.trolley);
      NS.market.showSpill('aisleSpill',!!(n.director&&n.director.offer&&n.director.offer.kind==='leak'));
      NS.market.showSpill('freshSpill',day() === 1 && !!n.done.fill && !n.done.mop);
    }
    function refresh(force) {
      var n = st.night;
      if(guest() && active())n.notes.forEach(function(m,i){
        var key=[day(),m.seq,m.from,m.text].join('/');
        if(seenNotes.has(key))return;
        seenNotes.add(key);
        host.phone(m.from,m.text,{quiet:i!==n.notes.length-1});
      });
      var id = active() ? [day(),n.seq,n.page,n.closed,st.act,extraKey(n)].join('.') : '';
      if (!force && id === lastKey) return;
      var same=!force&&lastKey.split('.').slice(0,5).join('.')===id.split('.').slice(0,5).join('.');
      lastKey = id;
      if(same){ interactions.forEach(host.delInt);interactions.length=0; }
      else { side=-1;selected = 0; clearInts(); }
      document.body.classList.toggle('night-mode',active());
      $('shift-close').hidden = !active() || !n.closed;
      if (!active()) return;
      loadSteps(); objectFX();
      var list = choices();
      list.concat(extras()).forEach(bind);
      if(same)return;
      if (list.length) {
        lastText = taskLabel(list[0]);
        host.removeTask('shift_job');
        host.addTask('shift_job',lastText);
      } else host.removeTask('shift_job');
      $('clocksub').textContent = '第 ' + day() + ' 夜　' + book.titles[day()];
      if (n.closed) {
        var report = st.run.history[day()-1];
        $('shift-stamp').textContent = '67 超市　/　夜班交接单　0' + day();
        $('shift-title').textContent = book.titles[day()];
        $('shift-balance').textContent = '完成 ' + Object.keys(n.done).length + ' 项　　入账 ' + n.earnings + ' 包　　结余 ' + NS.market.wallet() + ' 包';
        $('shift-kept').textContent = '留存凭据　' + (st.run.proof.join('、') || '无');
        $('shift-lore').textContent = book.endings[day()];
        $('shift-next').textContent = guest() ? '等待房主交班' : '第 ' + (day()+1) + ' 夜　' + book.titles[day()+1] + '　→';
        $('shift-next').disabled = !!guest();
        $('shift-result').textContent = report && report.choice || '';
        if (document.pointerLockElement) document.exitPointerLock();
      }
    }
    function begin(run) {
      st.run = run || blankRun();
      st.night = freshNight();
      st.act = 1; st.actT = 0;
      loadSteps();
      if (day() === 3) {
        var audit = steps.flat().find(function (j) { return j.audit; });
        NS.market.vanish(audit.missing,'manifest');
      }
      if (day() === 7 && st.run.unlock.apron) st.buffs.armor = 2;
      NS.audio.bgm('shift');
      refresh(true);
      note(book.briefs[day()]);
      host.emit('night:start',{day:day()});
    }
    function seal() {
      var n = st.night;
      n.closed = true;
      st.run.history.push({ seconds:Math.round(now()-n.started), choice:n.decision || '', earned:n.earnings, mistakes:n.mistakes });
      host.endStoryHunts(); host.closePanels(); NS.voice.stopAll();
      NS.audio.bgm('off');
      host.emit('night:closed',{day:day()});
    }
    function completed() {
      try {
        var v=JSON.parse(localStorage.getItem(key+'.album'));
        if(v&&Array.isArray(v.found)&&Number.isFinite(v.seconds))return v;
      }catch(e){}
      return {found:[],seconds:0};
    }
    function complete() {
      if(!active()||day()!==7||guest()||!st.hasKey||st.act!==5||st.run.ending)return;
      var r=st.run,n=st.night;
      r.ending=book.ending(r);
      r.history.push({seconds:Math.round(now()-n.started),choice:n.decision||'',earned:n.earnings,mistakes:n.mistakes});
      var album=completed();
      if(!album.found.includes(r.ending.id))album.found.push(r.ending.id);
      album.seconds=r.history.reduce(function(s,h){return s+h.seconds;},0);
      album.last=r.ending.title;
      album.seed=r.seed;
      try {localStorage.setItem(key+'.album',JSON.stringify(album));}catch(e){host.toast('结局收集未能写入本机');}
      host.emit('night:finish',{ending:r.ending.id,seconds:album.seconds});
    }
    function reject(actor, text) {
      if (actor.id && actor.id !== 'mj' && NS.net.nightReply) NS.net.nightReply(actor.id,text);
      else host.toast(text);
      return false;
    }
    function apply(t, actor) {
      var n = st.night, r = st.run;
      if(t.optional)auxiliary(t,actor);
      if (t.flag) r.flags[t.flag] = true;
      if (t.unlock) r.unlock[t.unlock] = true;
      if (t.cargo) n.cargo.push(t.cargo);
      if (t.drop) n.cargo.splice(n.cargo.indexOf(t.drop),1);
      if (t.restock) NS.market.restock(t.restock);
      if (t.pick) NS.market.take(t.pick);
      if (t.restoreItem) NS.market.setItem(t.restoreItem,'ok');
      if (t.proof && !r.proof.includes(t.proof)) r.proof.push(t.proof);
      if (t.link) link(t.link[0],t.link[1]);
      if (t.link2) link(t.link2[0],t.link2[1]);
      if (t.circuit) { n.circuit++; host.A.breaker(); }
      if (t.sale) { host.G.sales++; host.A.beep(); }
      if (t.pay) {
        var reward = NS.market.payNight(t.id,t.pay);
        n.earnings += reward;
        host.toast('本单到账 +' + reward + ' 包棍母辣条');
      }
      if (t.note) note(t.note);
      if (t.audit) note(M.stations[t.audit].name + (t.audit === t.missing ? ' · 0 箱，价签还在。' : ' · 1 箱，封签完好。'),'盘点');
      if (t.clue) note(t.clue,'监控回放');
      if (t.options && !t.options.some(function (o) { return o.wrong; })) n.decision = t.label + '　' + t.text;
      if (t.close) seal();
      if (t.finale) hooks.setAct(2);
      host.emit('night:work',{id:t.id,at:t.at,by:actor.id || 'mj',x:actor.x,z:actor.z});
    }
    function perform(actor, id, seq, answer, channel) {
      if (guest() || !live() || st.act !== 1 || seq !== st.night.seq || host.G.paused || host.G.caughtBy) return false;
      var n = st.night, t = choices().concat(extras()).find(function (v) { return v.id === id; });
      if (!t || !reachable(actor,t.at) || (t.camera && channel !== t.camera)) return false;
      if (t.drop && !n.cargo.includes(t.drop)) return false;
      var reason=conditions(t,actor);if(reason)return reject(actor,reason);
      if(t.panel&&!NS.terminals.check(t,answer))t=Object.assign({},t,{wrong:t.retry||'读数不对，请再核一次。'});
      if (t.options) {
        if (!Number.isInteger(answer) || !t.options[answer]) return false;
        t = Object.assign({},t,t.options[answer]);
      }
      if (t.wrong || (t.circuit && n.circuit + 1 !== t.circuit)) {
        n.mistakes++; NS.market.noise(actor.x,actor.z,11,6,'error'); host.A.thud();
        return reject(actor,t.wrong || ('保护器跳开，已通电的分路保留。顺序是 ' + t.sequence));
      }
      if (t.cost && !NS.market.spend(t.cost,t.label)) return reject(actor,'辣条不够，换一种办法。');
      n.done[t.id] = true; n.seq++; if(!t.optional)n.changed = now();
      n.actionLog.push({ id:t.id, by:actor.id || 'mj', sec:Math.round(now()-n.started) });
      if(n.actionLog.length>64)n.actionLog.shift();
      while (n.page < steps.length && !left().length) n.page++;
      apply(t,actor); host.A.click();
      refresh(true);
      host.saveNight();
      if (NS.net) NS.net.publishState();
      return true;
    }
    function submit(t,answer,channel) {
      clearDialog();
      if (!live()) return false;
      if (guest()) { NS.net.requestNight(t.id,st.night.seq,answer,channel);return true; }
      return perform(host.P,t.id,st.night.seq,answer,channel);
    }
    function recording() {
      return choices().find(function(x){return !!x.camera;});
    }
    function watch(channel) {
      tape=null;
      if(!live())return;
      var t=recording();
      if(!t||!channel||channel!==t.camera||!reachable(host.P,t.at))return;
      tape={job:t,start:now(),channel:channel};
      if(guest())NS.net.beginNightHold(t.id,st.night.seq,channel);
    }
    function capture() {
      if(!tape||host.G.cctvChannel!==tape.channel||now()-tape.start<1.4) {host.A.click();return false;}
      var rec=tape;tape=null;
      return submit(rec.job,undefined,rec.channel);
    }
    function tapeUI() {
      var el=$('shift-tape'),g=host.G;
      el.hidden=!g.cctvOpen;
      if(!g.cctvOpen){tape=null;return;}
      var t=recording(),c=g.cctvChannel;
      if(!t){
        var note=st.night.notes.slice().reverse().find(function(v){return v.from==='监控回放';});
        el.textContent=note?'已留证　'+note.text+'\nE 离开监控':'实时监控　选择 1–8 查看单路';return;
      }
      var first='工单 '+t.label+'　　'+(c?'CAM 0'+c:'按 1–8 放大对应画面');
      if(!tape||tape.job.id!==t.id){
        el.textContent=first+(c?'\n没有匹配记录。留意左上角的机位名称。':'');return;
      }
      var elapsed=now()-tape.start;
      var text=elapsed>=1.4?t.clue+'　　空格 留证':'回放同步　'+Math.floor(100*elapsed/1.4)+' %';
      if(el.textContent!==first+'\n'+text)el.textContent=first+'\n'+text;
    }
    function replayFigure(channel) {
      if(!live()||!host.G.cctvOpen)return null;
      var t=recording();
      if(!t||channel!==t.camera)return null;
      if(t.id==='archive'||t.id==='dario')return {id:'dario',p:t.id==='archive'?M.spots.doorIn:M.stations.breaker2.stand};
      if(t.id==='tape'||t.id==='doorTape')return {id:'neighbor',p:t.id==='doorTape'?M.spots.doorIn:M.spots.queue[2]};
      return null;
    }
    function conditions(t,actor) {
      var crouch=actor===host.P?host.G.crouch:actor.crouch;
      var lamp=actor===host.P?host.G.flashOn:actor.flashOn;
      if(t.stealth&&(!crouch||lamp))return '关掉手电，蹲下才能避开值班窗。';
      if(t.torch&&!lamp)return '按 T 打开手电，照亮标签。';
      return '';
    }

    function input(code) {
      if (!live()) return false;
      if (prompt) {
        if(prompt.panel){
          if(code==='KeyE'||code==='Escape')clearDialog();
          else terminal.input(code,function(value){submit(prompt,value);});
          return true;
        }
        if (/^(Digit|Numpad)[1-4]$/.test(code)) {
          var index = +code.slice(-1)-1;
          if (prompt.options[index]) submit(prompt,index);
        } else if (code === 'KeyE' || code === 'Escape') clearDialog();
        return true;
      }
      if(code==='KeyJ'&&extras().length){side++;if(side>=extras().length)side=-1;host.A.click();return true;}
      if (code==='KeyZ'&&side>=0){side=-1;host.A.click();return true;}
      if (code === 'KeyZ' && choices().length > 1) {
        selected = (selected+1)%choices().length; host.A.click();
        host.setTaskText('shift_job',taskLabel(focus())); return true;
      }
      return false;
    }
    function tick() {
      if (!active()) return;
      tapeUI();
      if (prompt && !reachable(host.P,prompt.at)) clearDialog();
      refresh(false);
    }
    function reset() {
      seenNotes.clear(); tape=null; $('shift-tape').hidden=true;
      clearInts(); steps=[]; lastKey=''; selected=0;side=-1;
      $('shift-close').hidden = true;
      document.body.classList.remove('night-mode');
      $('clocksub').textContent = '67超市 · 夜班暴走';
    }
    return { active:active, begin:begin, complete:complete, completed:completed, tick:tick, reset:reset, focus:focus, choices:choices, extras:extras, perform:perform, near:reachable,
      input:input, watch:watch, capture:capture, replayFigure:replayFigure, conditions:conditions, link:link, note:note, refresh:refresh, cancel:clearDialog, choosing:function () { return !!prompt; },
      title:function () { return book.titles[day()]; }, stepCount:function () { return steps.length; },
      save:save, readSave:function () { return readSave() || readSave(true); } };
  };
})();
