/* 新班次角色沿用 npc-core 的感知、效用动作、记忆、寻路、状态保存和动画。 */
(function () {
  'use strict';
  var NS=window.NS, N=NS.npcApi, D=NS.npcData, M=NS.marketData;
  function go(a,p,speed,dt) {
    if (!a.goal || !a.path || Math.hypot(p[0]-a.goal.x,p[1]-a.goal.z) > 0.5) N.go(a,p[0],p[1]);
    return N.step(a,speed,dt);
  }
  function stand(key) { return M.stations[key].stand; }
  function turn(a,p,dt) { N.face(a,p[0],p[1],dt*4); }
  function night() { return NS.modes.state().night; }
  function day() { return NS.time.state.day; }
  function lane(a,places,dt,pace) {
    var i=(a.st.route||0)%places.length;
    if (N.onCd(a,'browse')) { a.yaw+=dt*0.55;return; }
    if(go(a,stand(places[i]),pace||1.35,dt)!=='moving') {
      a.st.route=(i+1)%places.length;
      N.cd(a,'browse',1.25);
    }
  }
  var shop={
    id:'errands',score:function(){return 1;},
    tick:function(a,w,dt){
      var n=night();if(!n)return true;
      var first=a.id==='neighbor',paid=first?'change':'delivery';
      var queue=first ? M.spots.queue[0] : stand('handTruck');
      if(day()===2) { queue=first?M.spots.queue[0]:M.spots.queue[2];paid='refund'; }
      a.pose='idle';
      if(n.done[paid]){
        a.st.intent='离店';
        if(!a.st.atDoor&&go(a,first?M.spots.doorIn:stand('rollup'),1.45,dt)!=='moving') {
          if(first&&!a.st.atDoor){a.st.atDoor=true;}
          if(!first){a.visible=a.active=false;return true;}
        }
        if(first&&a.st.atDoor && go(a,M.spots.doorOut,1.4,dt)!=='moving'){a.visible=a.active=false;return true;}
        return;
      }
      var wait=day()===2 || (first ? n.done.box : n.done.ticket);
      if(!wait) {
        a.st.intent=first?'挑选商品':'收货核对';
        lane(a,first?['fr_apple','dr_milk','sn_spicy']:['van','rollup','handTruck'],dt);
        return;
      }
      a.st.intent=first?'去收银台':'等待签收';
      if(go(a,queue,1.52,dt)==='arrived'){
        turn(a,stand(first||day()===2?'register':'palletA'),dt);
        a.st.intent=first||day()===2?'排队等候':'等待签收';
        if(N.seesPlayer(a,w)&&N.dist(a,a.targetPos.x,a.targetPos.z)<3.8) {
          turn(a,[a.targetPos.x,a.targetPos.z],dt);a.pose='talk';
          if(!N.onCd(a,'nod')){
            N.cd(a,'nod',18);N.relAdd(a,a.targetId,2);
            w.emit('shopper:waiting',{id:a.id,at:first?'register':'palletA'});
          }
        }
      }
    }
  };
  ['neighbor','courier'].forEach(function(id,i){
    D.chars[id]={name:i?'送货员陈师傅':'顾客林姐',model:id,voice:false,think:0.5,loco:'walk',sense:{sight:5,fov:3},actions:[shop]};
  });
  function role(a,attitude,action) {
    return {id:a.id,name:a.name,attitude:attitude,action:action,label:({friendly:'友善',neutral:'中立',alert:'警戒',hostile:'敌对'})[attitude]};
  }
  var verbs={shop:'选购',queue:'排队',pay:'结账',tease:'挑衅',leave:'离店',hide:'尾随',entangle:'拦路讲解',lecture:'讲解商品',
    seekBoss:'追讨工钱',wageRun:'追讨工钱',askMj:'要求垫付',repair:'修理中',snap:'准备打响指',ambush:'埋伏',lunge:'扑击',
    round:'巡店',desk:'查账',dispatch:'派工',stalk:'蹲守',turboDrift:'漂移追踪',boss:'对峙',duckChase:'追讨',portal:'开门'};
  function status(a) {
    var ms=NS.modes.state(),now=NS.time.state.realSec;
    if(a.netStatus && NS.net.isGuestMatch())return a.netStatus;
    var action=a.st.intent || verbs[a.actId] || '走动',rel=a.rel.mj||0;
    var hostile=a.st.pursuing||a.actId==='lunge'||(a.id==='duck'&&a.actId==='chase'&&a.actT>1.5)||a.actId==='snap'||
      (a.id==='clown'&&NS.modes.clownControlled()&&ms.act!==5)||
      (a.id==='lecturer'&&a.actId==='turboDrift'&&a.alert);
    var side=hostile?'hostile':a.alert||a.anger>=35||rel<0||a.st.warning?'alert':rel>=20?'friendly':'neutral';
    if(a.id==='clown'&&ms.boss.on)action=ms.boss.shield?'守碗':ms.boss.cue||'追债';
    if(a.stunUntil>now||a.slipUntil>now) action='失去平衡';
    return role(a,side,action);
  }
  NS.npc.status=status;

  // 相同追踪规则可追逐不同玩家，但同一目标只有一个持续追兵。视野外只追最后目击点。
  function freeSlot(w,a,id) {
    var chasing=w.agents.filter(function(b){return b!==a&&b.active&&b.st.pursuing;});
    return chasing.length<(N.targets().length>=3?2:1)&&!chasing.some(function(b){return b.targetId===id;});
  }
  function release(a,w,cooldown) {
    a.st.pursuing=false; a.st.warning=0;a.st.suspect=null;a.st.intent='折返';
    a.alert=false;a.driftTilt=0;a.pose='idle';a.path=null;a.mem.seen={};
    N.cd(a,'reset',cooldown);
    w.emit('pursuit:end',{id:a.id});
  }
  function hear(a,w,dt) {
    var h=a.mem.heard[a.mem.heard.length-1];
    if(!h||w.time-h.t>6||h.t<=(a.st.checked||-1))return false;
    a.st.intent='查看动静';a.alert=true;
    if(go(a,[h.x,h.z],1.97,dt)!=='moving'){
      a.st.checked=h.t;N.cd(a,'browse',1.1);
      if(a.id==='poodle'&&!N.onCd(a,'lurk')){
        // Wait by a recent sound instead of homing in on the player's hidden position.
        a.st.lurk=w.time+5.6;a.st.lastWhisper=w.time+2.8;N.cd(a,'lurk',16);
      }
    }
    return true;
  }
  var loops={
    guard:['bossRoster','paMic','stock','breaker2','freezerA','dining','frontdoor','cart','register','wcSink'],
    lecturer:['sn_chips','dr_milk','fr_apple','freezerA','van','stock','cart','dining'],
    poodle:['freezerA','wcSink','cctvDesk','dr_milk','register','dining','fr_apple']
  };
  var duty={
    id:'duty',stick:0,
    score:function(){return night()&&NS.modes.state().act===1?2:0;},
    stop:function(a){a.st.pursuing=false;a.st.warning=0;a.st.intent='';a.driftTilt=0;},
    tick:function(a,w,dt){
      var n=night(),m=NS.modes.state();
      if(!n||m.act!==1||n.closed)return true;
      if(a.conv)return;
      var guard=a.id==='guard',dog=a.id==='poodle',rel=(m.run.links[a.id]||0);
      var alarm=!!(n.director && n.director.alarm>w.time);
      var friendly=guard&&(m.run.flags.cleared||rel>=3)&&!alarm;
      var h=a.mem.heard[a.mem.heard.length-1],loud=h&&w.time-h.t<4;
      var onDuty=!N.onCd(a,'reset')&&(!friendly||loud);
      var sees=onDuty&&N.seesPlayer(a,w);
      var target=sees?a.targetPos:null, d=target?N.dist(a,target.x,target.z):Infinity;
      var restricted=target&&M.zoneAt(target.x,target.z);
      var suspicion=guard ? !friendly&&(alarm||loud||m.run.flags.borrowed||d<3.4||
        restricted&&['office','warehouse','cctv'].includes(restricted.id)) :
        dog ? d<3.8&&day()>=4 : d<6.9;
      if(sees&&suspicion&&!a.st.pursuing&&freeSlot(w,a,a.targetId)){
        if(!a.st.warning||a.st.suspect!==a.targetId){
          a.st.suspect=a.targetId;
          a.st.warning=w.time+(guard?2.1:dog?1.45:1.75)/NS.modes.pace();
          w.emit('pursuit:warn',{id:a.id,target:a.targetId,x:a.x,z:a.z});
          N.say(a,guard?'guard_warn_1':dog?'poodle_wait':'lecturer_drift',{prio:2});
        }
        turn(a,[target.x,target.z],dt);a.alert=true;a.st.intent=guard?'查验工牌':dog?'模仿点名':'轮椅蓄速';
        if(w.time<a.st.warning)return;
        a.st.warning=0;a.st.pursuing=true;a.st.deadline=w.time+(dog?3.2:guard?8:5.4);
        w.emit('pursuit:start',{id:a.id,target:a.targetId,x:a.x,z:a.z});
      } else if(!a.st.pursuing){a.st.warning=0;a.alert=false;}
      if(a.st.pursuing) {
        // 有其他人进入视野时不瞬间换人。须重新发出预警才能换目标。
        if(a.targetId!==a.st.suspect){release(a,w,1.4);return;}
        if(sees)N.remember(a,a.targetId,target.x,target.z);
        var last=N.lastSeen(a,a.st.suspect,guard?3.6:2.3);
        if(!last||w.time>=a.st.deadline){release(a,w,6);return;}
        a.st.intent=sees?'追赶':'寻找踪迹';a.pose=guard||dog?'chase':'drift';
        var step=go(a,[last.x,last.z],NS.modes.pace()*(guard?2.88:dog?3.76:4.15),dt);
        if(!guard&&!dog)a.driftTilt=0.17*Math.sin(w.time*7);
        if(sees&&d<1.16&&N.los(a.x,a.z,target.x,target.z)){
          var k=2.7/Math.max(d,0.4);
          N.hurt(a.targetId,a.id,guard?14:dog?11:16,(target.x-a.x)*k,(target.z-a.z)*k);
          release(a,w,10);
        } else if(step!=='moving'&&!sees)release(a,w,4);
        return;
      }
      a.pose='idle';
      if(onDuty&&hear(a,w,dt))return;
      if(dog&&!sees&&w.time<a.st.lurk){
        a.st.intent='守在拐角';a.pose='ambush';a.alert=false;
        a.yaw+=Math.sin(w.time*1.7)*dt*.45;
        if(w.time>a.st.lastWhisper){a.st.lastWhisper=w.time+9;N.say(a,'poodle_hum',{prio:1});}
        return;
      }
      if(dog&&sees&&!N.onCd(a,'mirror')){
        a.st.intent='复读';a.pose='ambush';turn(a,[target.x,target.z],dt);
        if(!a.st.repeat){a.st.repeat=w.time+2.4;N.say(a,'poodle_hum',{prio:1});}
        if(w.time>a.st.repeat){
          a.st.repeat=0;N.cd(a,'mirror',14);
          w.emit('poodle:repeat',{x:a.x,z:a.z,by:a.id});
        }
        return;
      }
      a.st.intent=guard?(friendly?'护送巡场':'巡逻'):dog?'观察':'查找听众';
      if(guard&&!N.onCd(a,'radio')){
        N.cd(a,'radio',24);N.say(a,'guard_patrol_1',{prio:1});
      }
      lane(a,loops[a.id],dt,guard?1.5:dog?1.32:1.87);
    }
  };
  D.chars.guard={name:'王警卫',model:'guard',voice:true,sense:{sight:10.5,fov:2.17,crouchMul:0.43,wallMul:0.43},
    think:0.32,loco:'walk',speed:{walk:1.5,run:2.88},actions:[duty]};
  D.chars.poodle.actions.unshift(duty);
  D.chars.lecturer.actions.unshift(duty);

  // 鸭子知道工资单的去向。获得帮助后就守在卸货区，碰到追兵才出手。
  D.chars.duck.actions.unshift({
    id:'picket',score:function(){return night()&&NS.modes.state().act===1&&(!night().done.claim&&day()===3||
      NS.modes.state().run.links.duck>0)?2:0;},
    stop:function(a){a.st.intent='';},
    tick:function(a,w,dt){
      if(!night()||NS.modes.state().act!==1)return true;
      if(day()===3&&!night().done.claim){
        a.st.intent='等人对账';go(a,stand('handTruck'),1.35,dt);return;
      }
      if(!(NS.modes.state().run.links.duck>0))return true;
      var threat=w.agents.find(function(b){return b.st.pursuing&&N.dist2(a,b)<6&&N.los(a.x,a.z,b.x,b.z);});
      if(threat&&!N.onCd(a,'block')){
        N.cd(a,'block',25);threat.slipUntil=w.time+2.8;
        N.say(a,'duck_salary',{prio:2});N.relAdd(a,threat.id,-15);
        w.emit('pursuit:block',{id:a.id,other:threat.id});
      }
      a.st.intent='照看后仓';lane(a,['van','freezerA','breaker2','stock'],dt,1.66);
    }
  });
})();
