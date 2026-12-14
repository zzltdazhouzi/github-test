/* NS.modes 的七夜规则。run 是跨夜档案，night 是当班物件。日期只读 NS.time。 */
(function () {
  'use strict';
  var NS = window.NS, book = NS.nightBook, M = NS.marketData;
  var key = 'nightshift.v6', $ = function (id) { return document.getElementById(id); };
  // 同一个档案写入两个世代。校验码检查意外损坏，旧测试档无校验码时仍按字段和工单校验。
  function checksum(data){
    var raw=JSON.stringify(data),hash=2166136261;
    for(var i=0;i<raw.length;i++)hash=Math.imul(hash^raw.charCodeAt(i),16777619);
    return (hash>>>0).toString(16).padStart(8,'0');
  }
  function object(value){return !!value&&typeof value==='object'&&!Array.isArray(value);}
  function count(value){return Number.isSafeInteger(value)&&value>=0;}
  function checkpoint(c){
    if(!object(c)||!object(c.mode)||!object(c.time)||!object(c.W)||!object(c.P))return false;
    var s=c.mode,n=s.night,r=s.run,d=c.time.day,x=n&&n.director;
    if(s.mode!=='nights'||!s.active||s.finished||s.scooterOn||!s.boss||s.boss.on||!object(s.buffs)||
       !object(s.stats)||!object(n)||!object(r)||!count(d)||d<1||d>7||!count(s.act)||s.act<1||s.act>(d===7?3:1)||
       !Number.isFinite(s.hp)||s.hp<=0||s.hp>100||s.maxHp!==100||!Number.isSafeInteger(r.seed)||
       !object(r.flags)||!object(r.links)||!object(r.unlock)||!Array.isArray(r.proof)||!Array.isArray(r.history)||
       r.history.length!==d-1+Number(n.closed)||r.history.some(function(h){return !h||!count(h.seconds);})||
       !r.proof.every(function(v){return typeof v==='string';})||!object(n.done)||!count(n.page)||!count(n.seq)||
       !count(n.circuit)||n.circuit>3||typeof n.closed!=='boolean'||(n.closed&&d===7)||!Array.isArray(n.cargo)||
       !Array.isArray(n.actionLog)||!Array.isArray(n.notes)||n.notes.some(function(note){return !note||typeof note.text!=='string';}))return false;
    if(![c.P.x,c.P.z,c.P.yaw,c.P.pitch,c.t,c.min,n.changed,n.started].every(Number.isFinite)||
       c.t<0||c.t!==c.time.realSec||c.min!==c.time.shiftMin||c.min<0||c.min>360||
       !M.walk.some(function(v){return c.P.x>=v[0]&&c.P.z>=v[1]&&c.P.x<=v[2]&&c.P.z<=v[3];}))return false;
    if(![c.violations,c.tasks,c.msgs,c.mann,c.W.lockers,c.W.fridges,c.W.notes,c.mktDoors,c.npc.agents,
         c.market.paid,c.weapons.traps,c.weapons.state.owned].every(Array.isArray)||
       !object(c.market.items)||!object(c.market.jobs)||!object(c.market.fac)||!object(c.flags)||
       !c.rocket||c.rocket.v!==1||!count(c.rocket.snacks)||c.rocket.snacks>NS.rocketData.CFG.snack.maxCarry||
       c.npc.agents.some(function(a){return !a||typeof a.id!=='string'||!Number.isFinite(a.x)||!Number.isFinite(a.z);})||
       c.tasks.some(function(t){return !t||typeof t.id!=='string'||typeof t.text!=='string';})||
       c.msgs.some(function(m){return !m||typeof m.text!=='string';}))return false;
    if(!x||!object(x.counts)||!object(x.cd)||!object(x.signals)||!object(x.entered)||!object(x.groups)||
       !Array.isArray(x.history)||!Number.isFinite(x.at))return false;
    var jobs=book.schedule(d,r,n),rows=jobs.flat();
    // 工单有稳定的 id。重排时保留已完成项，不能要求重新领取已交付的箱子。
    var cargo=rows.filter(function(t){return t.cargo&&n.done[t.id]&&!rows.some(function(other){
      return other.drop===t.cargo&&n.done[other.id];
    });}).map(function(t){return t.cargo;});
    if(cargo.length!==n.cargo.length||cargo.some(function(label){return !n.cargo.includes(label);}))return false;
    if(n.closed)return !!n.done.clockOut;
    if(s.act>1)return !!n.done.break;
    var page=jobs.findIndex(function(batch){return batch.some(function(t){return !n.done[t.id];});});
    if(page<0)return false;
    n.page=page;
    return true;
  }
  function readSave(previous) {
    try{
      var record=JSON.parse(localStorage.getItem(key+(previous?'.prev':'')));
      if(!record||record.format!==6||!record.data)return null;
      if(record.check!==undefined&&record.check!==checksum(record.data))return null;
      return checkpoint(record.data)?record.data:null;
    }catch(e){return null;}
  }
  function save(c) {
    try{
      if(!checkpoint(c))return false;
      var next=JSON.stringify({format:6,check:checksum(c),data:c});
      var current=localStorage.getItem(key);
      if(current&&readSave())localStorage.setItem(key+'.prev',current);
      localStorage.setItem(key,next);
      return true;
    }catch(e){return false;}
  }
  function blankRun() {
    return { seed: NS.npc.seed || Math.floor(NS.npcApi.rnd() * 2147483647), flags: {}, links: {}, proof: [], unlock: {}, history: [] };
  }
  function freshNight() {
    return { page: 0, seq: 0, done: {}, cargo: [], carriers:{}, transfer:0, notes: [], circuit: 0, closed: false, mistakes: 0, earnings: 0,
      started: NS.time.state.realSec, changed: NS.time.state.realSec, flags: {}, actionLog: [] };
  }
  NS.attachNightMode = function (st, host, hooks) {
    var delivery=NS.attachDelivery(st,host);
    var seenNotes=new Set(),tape=null, terminal=NS.terminals.create($,host.A);
    var prompt = null, interactions = [], steps = [], lastKey = '', lastText = '', selected = 0, selectedId = null, side = -1, sideId=null;
    var now = function () { return NS.time.state.realSec; };
    var day = function () { return NS.time.state.day; };
    var guest = function () { return NS.net && NS.net.isGuestMatch(); };
    function active() { return st.active && st.mode === 'nights' && !!st.night; }
    function live() { return active() && !st.finished && !st.night.closed && !host.G.over; }
    function group() { return steps[st.night.page] || []; }
    function left() { return group().filter(function (e) { return !st.night.done[e.id]; }); }
    function worker(actor){return actor&&actor.id||NS.net.localId();}
    function choices(actor) {
      if (!live() || st.act !== 1) return [];
      var n=st.night, pending=book.offers(day(),steps,n.done,n.page);
      // 最后营业的取货与卸货可交错，不要求一个人抱着三箱走。
      if (pending.some(function (t) { return t.id.indexOf('supply') === 0; })) {
        pending=delivery.available(pending,steps[n.page+1],worker(actor));
      }
      var mine=delivery.carried(worker(actor));
      if(mine.length&&pending.length>1)pending=pending.filter(function(t){return !t.cargo||!delivery.check(t,worker(actor));});
      if(mine.length&&pending.length>1)pending.sort(function(a,b){return Number(mine.includes(b.drop))-Number(mine.includes(a.drop));});
      return pending.map(function(t){
        if(st.run.unlock.grip&&(t.cargo||t.drop)&&t.hold)return Object.assign({},t,{hold:Math.round(t.hold*7.5)/10});
        return t.pick&&NS.market.itemState(t.pick)!=='ok'
          ?Object.assign({},t,{hold:2.45,label:'拆备用箱 · '+M.stations[t.pick].name})
          :t;
      });
    }
    function extras(actor) {
      if(!live()||st.act!==1)return [];
      var n=st.night,x=n.director,out=[];
      if(x&&x.offer&&now()<x.offer.expires)out.push(Object.assign({optional:true,pay:x.offer.kind==='relief'?0:2},x.offer));
      if(NS.market.broken('light'))out.push({optional:true,id:'relay_'+(x&&x.counts.fault||0),kind:'relay',label:'提前恢复西排照明',at:'breaker2',hold:2.4});
      if(day()>=3&&now()>=(n.cartReady||0)&&!n.cartOwner)out.push({optional:true,id:'rattle',kind:'cart',label:'推空车制造动静',at:'cart',hold:0});
      if(day()>=4&&now()>=(n.extReady||0))out.push({optional:true,id:'shelter',kind:'shelter',label:'拉下防火帘 · 甩开追兵',at:'fire',hold:0.65});
      var health=actor&&Number.isFinite(actor.hp)?actor.hp:st.hp;
      if(day()>=4&&!n.done.sip&&health<100)out.push({optional:true,id:'sip',kind:'sip',label:'洗脸提神 · 恢复 18 心态',at:'wcSink',hold:1.5});
      return out.concat(book.sideWork(day(),st.run,n));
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
          if((!a.st.pursuing&&!a.st.warning)||Math.abs(a.z-M.smokePartition.z)>3.2||Math.abs(a.x-M.smokePartition.x)>6)return;
          a.st.pursuing=false;a.st.warning=0;a.alert=false;a.mem.seen={};a.st.intent='被帘子挡住';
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
      if(sideId){
        var extra=extras().find(function(t){return t.id===sideId;});
        if(extra)return extra;
        side=-1;sideId=null;
      }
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
        nightId:t.id, nightHold:t.hold, pos:new host.THREE.Vector3().fromArray(s.point), key:'E', prio:t.optional?4:10, range:3.45, rangeMul:1, angle:1.1,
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
      NS.market.showCargo(delivery.carried().length>0&&!delivery.trolley());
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
      var id = active() ? [day(),n.seq,n.page,n.closed,st.act,n.transfer,extraKey(n),NS.market.loss()].join('.') : '';
      if (!force && id === lastKey) return;
      var continuing=active()&&lastKey.split('.')[0]===String(day())&&live()&&st.act===1;
      var old=continuing?interactions.slice():[];
      var tracked=continuing&&side<0&&selected>0&&selectedId;
      lastKey=id;
      if(!continuing){side=-1;selected=0;selectedId=null;clearInts();}
      document.body.classList.toggle('night-mode',active());
      $('shift-close').hidden = !active() || !n.closed;
      if (!active()) return;
      loadSteps(); objectFX();
      var list=choices(), available=list.concat(extras());
      function wanted(id){return available.some(function(t){return id===t.id;});}
      // Preserve the interaction object while others sign off independent jobs. The
      // input loop uses object identity to measure an uninterrupted hold.
      if(prompt&&!wanted(prompt.id))clearDialog();
      if(tape&&!wanted(tape.job.id))tape=null;
      old.forEach(function(it){
        if(available.some(function(t){return t.id===it.nightId&&t.hold===it.nightHold;}))return;
        host.delInt(it);interactions.splice(interactions.indexOf(it),1);
      });
      available.forEach(function(t){
        if(!interactions.some(function(it){return it.nightId===t.id;}))bind(t);
      });
      selected=tracked?Math.max(0,list.findIndex(function(t){return t.id===tracked;})):0;
      if(!selected)selectedId=null;
      side=continuing&&sideId?extras().findIndex(function(t){return t.id===sideId;}):-1;
      if(side<0)sideId=null;
      if (list.length) {
        lastText = taskLabel(list[selected]);
        host.removeTask('shift_job');
        host.addTask('shift_job',lastText);
      } else host.removeTask('shift_job');
      $('clocksub').textContent = '第 ' + day() + ' 夜　' + book.titles[day()];
      if (n.closed) {
        var report = st.run.history[day()-1];
        $('shift-stamp').textContent = '67 超市　/　交班 0' + day() + '　06:00';
        $('shift-title').textContent = book.titles[day()];
        $('shift-balance').textContent = '工单 ' + steps.flat().length + ' 项　　入账 ' + n.earnings + ' 包　　结余 ' + NS.market.wallet() + ' 包';
        var dealt=n.seq-steps.flat().length;
        $('shift-total').textContent='用时 '+Math.floor(report.seconds/60)+' 分 '+(report.seconds%60)+' 秒　　差错 '+report.mistakes+' 次'+(dealt>0?'　　额外 '+dealt+' 次':'');
        $('shift-kept').textContent = '留存凭据　' + (st.run.proof.join('、') || '无');
        var kept=[];
        if(st.run.unlock.softSoles)kept.push('软底鞋');
        if(st.run.unlock.grip)kept.push('防滑手套');
        if(st.run.unlock.icePack)kept.push('冰袋');
        if(st.run.unlock.backupCard)kept.push('备用卡');
        else if(book.pieces(st.run))kept.push('打卡纸 '+book.pieces(st.run)+'/3');
        $('shift-equipment').textContent=kept.length?'下班带走　'+kept.join('、'):'';
        $('shift-lore').textContent = book.endings[day()];
        $('shift-next').textContent = guest() ? '等待房主交班' : '第 ' + (day()+1) + ' 夜　' + book.titles[day()+1] + '　→';
        $('shift-next').disabled = !!guest();
        $('shift-result').textContent = report && report.choice || '';
        if (document.pointerLockElement) document.exitPointerLock();
      }
    }
    function music(){
      if(!active()||st.night.closed)return 'off';
      if(st.act===5)return 'escape';
      if(st.boss.on)return 'boss';
      if(st.act>1)return st.hasGun?'armed':'chase';
      if(day()===4&&!st.night.done.restore)return 'outage';
      return day()>=3?'closing':'shift';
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
      NS.audio.bgm(music());
      refresh(true);
      note(book.briefs[day()]);
      if(day()===7&&st.run.unlock.icePack)note('冰袋已放进急救箱。本班首位心态不超过 60 的同事自动恢复 20 点。','冷链组');
      host.emit('night:start',{day:day()});
    }
    function completedRows(){
      return steps.reduce(function(total,batch){
        return total+Number(batch.every(function(t){return st.night.done[t.id];}));
      },0);
    }
    function progress(){
      if(!active())return null;
      var ratio=completedRows()/Math.max(1,steps.length);
      if(day()!==7)return ratio;
      if(st.act===1)return ratio*.46;
      if(st.act===2)return .48;
      if(st.act===3)return st.hasGun ? .60 : .54;
      if(st.act===4)return .66+.26*(1-st.boss.hp/Math.max(1,st.boss.maxHp));
      return st.doorKicked ? .992 : .96;
    }
    function seal() {
      var n = st.night;
      n.closed = true;NS.time.endShift();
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
      NS.time.endShift();r.ending=book.ending(r);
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
      delivery.apply(t,worker(actor));
      if (t.restock) NS.market.restock(t.restock);
      if (t.pick && !NS.market.take(t.pick)){
        // A customer may have emptied the facing while we were on our way.
        // Opening reserve stock costs time and makes noise, but never locks a sale.
        NS.market.setItem(t.pick,'taken');
        NS.market.noise(actor.x,actor.z,9,4,'carton');
        note('货架空了，从底柜拆出一份'+M.stations[t.pick].name+'。','理货记录');
      }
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
      var scrap=book.scraps[day()];
      if(scrap&&t.id===scrap.after)note(scrap.where+'有张打卡纸。开手电对光看，两片就能拼工号。J 切换支线。','失物招领');
      if(t.id==='meet'||t.id==='claim'||t.id==='rotation')note('休息室沙发旁可以用班费领劳保用品，按 J 选工位。','夜班群');
      if(/^stub[234]$/.test(t.id))note('收好第 '+book.pieces(r)+' 片，等能调取员工通道录像时再对照。','旧工号');
      if(t.id==='dario'){
        if(r.proof.length>1||book.pieces(r)>=2)r.unlock.dario=true;
        if(book.pieces(r)>=2){
          r.unlock.backupCard=true;
          note('工号 067a，旧系统的备用卡。老板点名时刷这张卡，可以拦下一轮广播。','档案室');
        }
      }
      if(!t.optional && t.options && !t.options.some(function (o) { return o.wrong; })) n.decision = t.label + '　' + t.text;
      if(t.id==='lastLocker'&&r.unlock.backupCard)note('备用卡已插进播控机，能替全班挡住第一次点名。','档案室');
      if (t.close) seal();
      if (t.finale) hooks.setAct(2);
      host.emit('night:work',{id:t.id,at:t.at,by:actor.id || 'mj',x:actor.x,z:actor.z});
    }
    function perform(actor, id, seq, answer, channel) {
      if (guest() || !live() || st.act !== 1 || seq !== st.night.seq || host.G.paused || host.G.caughtBy) return false;
      var n = st.night, t = choices(actor).concat(extras(actor)).find(function (v) { return v.id === id; });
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
    // The intercom uses the camera's service area. The host chooses the emitting
    // speaker, and the usual NPC hearing / occlusion rules apply.
    var speakers=['','cart','register','gr_rice','freezerA','sn_chips','fr_apple','bossRoster','van'];
    function broadcast(actor,channel) {
      var n=st.night;
      if(!live()||st.act!==1||day()<2||!Number.isInteger(channel)||!speakers[channel]||
         !reachable(actor,'cctvDesk')||host.G.cctvDown||now()<(n.paReady||0))return false;
      if(guest()){NS.net.requestNight('@pa',n.seq,null,channel);return true;}
      var station=M.stations[speakers[channel]],p=station.stand;
      n.paReady=now()+24;
      n.pa={channel:channel,x:p[0],z:p[1],until:now()+7,by:worker(actor)};
      NS.market.noise(p[0],p[1],19,6,'speaker');
      host.emit('night:pa',n.pa);
      NS.net.publishState();return true;
    }
    function talk(){
      var c=host.G.cctvChannel;
      if(!host.G.cctvOpen||!broadcast(host.P,c))host.A.click();
    }
    function tapeUI() {
      var el=$('shift-tape'),g=host.G;
      el.hidden=!g.cctvOpen;
      if(!g.cctvOpen){tape=null;return;}
      var t=recording(),c=g.cctvChannel,n=st.night,wait=Math.ceil((n.paReady||0)-now());
      var pa=c&&day()>=2&&st.act===1?'　｜　'+(wait>0?'广播冷却 '+wait+' 秒':'F 分区广播引开附近的人'):'';
      function show(text){if(el.textContent!==text+pa)el.textContent=text+pa;}
      if(!t){
        var note=st.night.notes.slice().reverse().find(function(v){return v.from==='监控回放';});
        show(note?'已留证　'+note.text+'\nE 离开监控':'实时监控　选择 1–8 查看单路');return;
      }
      var first='工单 '+t.label+'　　'+(c?'CAM 0'+c:'按 1–8 放大对应画面');
      if(!tape||tape.job.id!==t.id){
        show(first+(c?'\n没有匹配记录。留意左上角的机位名称。':''));return;
      }
      var elapsed=now()-tape.start;
      var text=elapsed>=1.4?t.clue+'　　空格 留证':'回放同步　'+Math.floor(100*elapsed/1.4)+' %';
      show(first+'\n'+text);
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
      var carry=delivery.check(t,worker(actor));if(carry)return carry;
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
      if(code==='KeyY'&&NS.net.inMatch()&&delivery.carried().length){delivery.handle();return true;}
      if(code==='KeyJ'&&extras().length){
        var extra=extras();side++;if(side>=extra.length)side=-1;
        sideId=side>=0?extra[side].id:null;host.A.click();return true;
      }
      if (code==='KeyZ'&&side>=0){side=-1;sideId=null;host.A.click();return true;}
      if (code === 'KeyZ' && choices().length > 1) {
        selected = (selected+1)%choices().length;selectedId=choices()[selected].id;host.A.click();
        host.setTaskText('shift_job',taskLabel(focus())); return true;
      }
      return false;
    }
    var heardPA=0;
    function tick() {
      if (!active()) return;
      NS.audio.bgm(music());
      if(st.boss.on)NS.audio.bossTempo(st.boss.phase);
      delivery.tick();tapeUI();
      var pa=st.night.pa;
      if(pa&&pa.until>now()&&pa.until!==heardPA){
        heardPA=pa.until;
        NS.voice.doorChime(pa.x,pa.z);
        if(host.G.cctvOpen)host.A.beep();
        if(!host.G.cctvOpen)host.toast('分区广播 · '+M.stations[speakers[pa.channel]].name);
      }
      if (prompt && !reachable(host.P,prompt.at)) clearDialog();
      refresh(false);
    }
    function reset() {
      heardPA=0;seenNotes.clear(); tape=null; $('shift-tape').hidden=true;
      clearInts(); steps=[]; lastKey=''; selected=0;side=-1;sideId=null;
      $('shift-close').hidden = true;
      document.body.classList.remove('night-mode');
      $('clocksub').textContent = '67超市 · 夜班暴走';
    }
    return { music:music,delivery:delivery, active:active, progress:progress, begin:begin, complete:complete, completed:completed, tick:tick, reset:reset, focus:focus, choices:choices, extras:extras, perform:perform, near:reachable,
      input:input, watch:watch, talk:talk, broadcast:broadcast, capture:capture, replayFigure:replayFigure, conditions:conditions, link:link, note:note, refresh:refresh, cancel:clearDialog, choosing:function () { return !!prompt; },
      title:function () { return book.titles[day()]; }, completedRows:completedRows, stepCount:function () { return steps.length; },
      save:save, readPrevious:function(){return readSave(true);}, readSave:function () { return readSave() || readSave(true); } };
  };
})();
