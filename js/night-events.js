/* 七夜导演。NS.director 唯一调度入口，所有可延续的因果和冷却写回 modes.night。
   选择器只看上下文，执行时再查一次角色和货品。不能靠随机事件打开必经路线。 */
(function () {
  'use strict';
  var NS=window.NS,M=NS.marketData,N=NS.npcApi;
  var host, lastStep={}, day=function(){return NS.time.state.day;},now=function(){return NS.time.state.realSec;};
  function state(){return NS.modes.state();}
  function allowed(m){return !!(m&&m.night&&m.active&&m.act===1&&!m.finished&&!m.night.closed&&!NS.net.isGuestMatch());}
  function context(m){
    var n=m.night,x=n.director,ts=N.targets(),live=ts.filter(function(p){return !p.downed&&!p.hidden;});
    var zones=live.map(function(p){var z=M.zoneAt(p.x,p.z);return z?z.id:'outside';});
    var people=NS.npc.list().filter(function(a){return a.active;});
    var damage=NS.market.loss(),goal=NS.modes.nights.focus(),power=day()===4&&!n.done.restore;
    return {time:now(),day:day(),progress:NS.modes.nights.completedRows()/Math.max(1,NS.modes.nights.stepCount()),age:now()-n.started,
      idle:now()-n.changed,go:goal&&goal.at,load:n.cargo.length,balance:NS.market.wallet(),lost:damage,down:ts.some(function(p){return p.downed;}),
      flags:m.run.flags,knows:m.run.unlock,links:m.run.links,evidence:m.run.proof.length,zones:zones,players:live.length,
      split:new Set(zones).size>1,busy:people.some(function(a){return !!(a.st.warning||a.st.pursuing);}),
      pressure:NS.tension.level(),cast:people.map(function(a){return a.id;}),alert:x.alarm>now(),
      quiet:live.length&&live.every(function(p){return p.crouch&&!p.flashOn;}),dark:power,broken:NS.market.firstBroken(),
      locked:NS.market.broken('door')||(host.W.marketDoors||[]).some(function(d){return d.locked;}),
      troubled:people.some(function(a){return a.anger>30;}),evidenceRoom:zones.includes('cctv'),
      revolt:people.some(function(a){return a.id==='duck'&&(a.rel.clown||0)<-10;}),
      cooling:n.circuit,read:n.done.tape||n.done.evidence||n.done.inspect||n.done.archive};
  }
  function fresh(seed,t){
    return {seed:seed>>>0,at:t,decide:t+7,counts:{},cd:{},groups:{},history:[],signals:{},entered:{},
      alarm:0,dimTo:0,heat:0,ledger:0,failures:0,offer:null,revision:0,started:t};
  }
  function rand(x){x.seed=(Math.imul(x.seed,1664525)+1013904223)>>>0;return x.seed/4294967296;}
  function signal(x,key,by,ttl) {
    x.signals[key]={by:by||key,until:now()+(ttl||22)};
  }
  function causes(x,k,tm){var s=x.signals[k];return s&&s.until>tm?s.by:'';}
  function at(id){return M.stations[id].stand;}
  function person(id){var a=NS.npc.get(id);return a&&a.active?a:null;}
  function add(id,p,stage){
    var a=person(id);
    if(a)return a;
    if(NS.npc.get(id))NS.npc.despawn(id);
    a=NS.npc.spawn(id,{x:p[0],z:p[1],yaw:p[1]>0?Math.PI:0});
    if(!a)return;
    a.directorOwned=true;
    a.rel.mj=(state().run.links[id]||0)*14;
    if(stage)a.st.stage=stage;
    if(id==='guard' || id==='lecturer' || id==='poodle')N.cd(a,'reset',5);
    if(id==='duck')a.rel.clown=state().run.flags.union?-35:-12;
    return a;
  }
  function arrival(x,id,p,stage){
    if(x.entered[id])return;
    x.entered[id]=now()+0.001;
    add(id,p,stage);host.emit('night:entry',{id:id});
  }
  function cast(x,n,d) {
    var age=now()-n.started;
    if(d<=2){
      arrival(x,'neighbor',d===1?at('fr_veg'):M.spots.queue[0]);
      if(d===1&&age>=19)arrival(x,'courier',at('rollup'));
      if(d===2&&n.done.tape)arrival(x,'courier',M.spots.doorIn);
    }
    if(d===1&&n.done.delivery||d===3&&n.done.claim||d===5&&age>19||d===7)arrival(x,'clown',at('bossDesk'));
    if(d===3||d===6&&state().run.links.duck>0)arrival(x,'duck',at('handTruck'));
    if(d===3&&n.done.stockList)arrival(x,'thanos',M.spots.doorOut);
    if(d===4){
      arrival(x,'poodle',at('freezerA'));
      if(n.done.trip)arrival(x,'ironman',M.spots.doorOut);
      if(n.done.fit)arrival(x,'lecturer',at('dining'));
    }
    if(d===5||d===6)arrival(x,'guard',at('bossRoster'));
    if(d===5&&n.done.archive)arrival(x,'poodle',at('freezerA'));
    if(d===6&&n.done.brief)arrival(x,'ironman',M.spots.doorOut);
    if(d===6&&n.done.prep)arrival(x,'strange',at('dining'),'shop');
    if(d===6&&n.cargo.length)arrival(x,'lecturer',at('freshScale'));
    if((d===3||d===6)&&causes(x,'rumor',now())&&person('thanos')&&person('thanos').st.stage==='shop'&&!state().run.unlock.antman) {
      var t=person('thanos');
      arrival(x,'antman',[t.x,t.z]);
    }
  }
  function notify(message,sender) {
    NS.modes.nights.note(message,sender||'值班台');
    if(!host.G.cctvOpen&&!NS.modes.nights.choosing())host.toast(message);
  }
  function jitter(c,x) {return 1+(c.split?0.5:0)+(c.alert?1:0)+(x.heat*0.25);}
  function call(id,group,cd,cap,weight,act,trigger) {
    return {id:id,group:group,cd:cd,cap:cap,weight:weight,act:act,trigger:trigger};
  }
  function incident(x,id,station,label,hold,ttl,who) {
    if(x.offer)return false;
    x.offer={id:'side_'+id+'_'+(x.counts[id]||0),kind:id,at:station,label:label,hold:hold,expires:now()+ttl,who:who||''};
    x.revision++;
    notify('临时工单 · '+M.stations[station].name+'，'+label+'。可不接。',who);
  }
  var rules=[
    call('lost','service',90,1,function(c,x){return c.day===1&&c.age>18&&!x.offer?6:0;},function(c,x){
      return incident(x,'lost','sofa','取回顾客落下的布包',1.2,100,'林姐');
    }),
    call('guide','aid',65,2,function(c){
      return c.day>=2&&c.day<7&&c.idle>22&&c.go&&c.read?2+(c.links.rocket||0)*0.25:0;
    },function(c,x){
      var a=M.stations[c.go];if(!a)return false;
      x.routeTo=now()+32;
      NS.Rocket.guide(a.stand);
      notify(M.zoneNameAt(a.stand[0],a.stand[1])+'，靠近'+a.name+'。我先过去看看。','火箭浣熊');
    }),
    call('rattle','hazard',68,2,function(c){
      if(c.day<2||c.day===7||!c.read&&c.day<3||c.quiet)return 0;
      return (c.flags.trusted?0.55:1.65)+(c.load?1.2:0);
    },function(){return NS.Rocket.mischief();}),
    call('temper','conflict',42,2,function(c,x){
      return c.cast.includes('thanos')&&(c.lost||c.revolt||c.troubled)?jitter(c,x)*2.6:0;
    },function(c,x){
      var a=person('thanos'); if(!a||a.st.stage==='out'||a.conv)return false;
      var duck=person('duck');
      if(duck&&N.dist2(a,duck)<9) {N.relAdd(a,'duck',-15);N.angerAdd(duck,14);}
      N.angerAdd(a,c.lost?47:26);
      if(a.anger<70)N.say(a,'thanos_queue',{prio:1});
      signal(x,'rumor','柜台争执',50);
    }),
    call('contest','conflict',60,1,function(c){
      return c.day===3&&c.cast.includes('duck')&&c.cast.includes('clown')&&!c.links.duck&&c.progress>0.14?6:0;
    },function(c,x){
      var a=person('duck');if(a.conv||person('clown').conv||person('clown').alert)return false;
      N.relAdd(a,'clown',-20);NS.npc.force('duck','wageRun');signal(x,'rumor','运单争议',50);
      NS.market.noise(a.x,a.z,10,4,'wage');
    }),
    call('leak','hazard',78,1,function(c,x){
      return c.day>=3&&c.day<=6&&!x.offer&&(c.lost||c.load||c.dark)?(c.flags.coldPower?0.62:1.95):0;
    },function(c,x){
      NS.market.showSpill('aisleSpill',true);
      return incident(x,'leak','aisleSpill','擦干饮料过道',2.2,66,'保洁组');
    }),
    call('audit','security',38,2,function(c,x){
      return c.cast.includes('guard')&&!(c.flags.cleared&&!c.lost)&&!c.busy?4*jitter(c,x):0;
    },function(c,x){
      x.alarm=now()+14;
      var a=person('guard');
      N.say(a,'guard_intercom',{prio:2});
      if(c.split)signal(x,'assist','分头调查');
      notify('巡查升级，放轻脚步。听见哨声就离开他的视线。','对讲机');
    },'commotion'),
    call('fault','power',72,2,function(c,x){
      if(c.broken||c.day<4||c.day>=7||c.day===4&&c.cooling>=3||c.locked&&c.evidenceRoom||c.knows.bypass)return 0;
      return (c.dark?2.6:0.95)*jitter(c,x);
    },function(c,x){
      if(!NS.market.breakFac('light','overload'))return false;
      x.fixBy=now()+27;signal(x,'repair','照明过载',25);
      host.A.breaker();notify('西排灯跳了。配电箱可手动恢复，过载保护器稍后也会复位。','电工');
    }),
    call('fix','power',26,2,function(c){return c.broken&&c.cast.includes('ironman')?7:0;},function(c,x){
      var a=person('ironman');if(!a||a.st.stage==='out'||a.conv||a.actId==='repair')return false;
      a.st.fixReq=c.broken;N.cd(a,'repair',0);NS.npc.force('ironman','repair');
      x.command=now()+21;signal(x,'command','维修指令',19);
    },'repair'),
    call('override','interference',84,1,function(c,x){
      return c.cast.includes('ironman')&&c.broken&&!c.knows.bypass&&(c.links.ironman||0)<2?4.1:0;
    },function(c,x){
      var a=person('ironman');
      if(!a||a.actId!=='repair'||!NS.market.broken(a.d.f))return false;
      a.stunUntil=now()+3.2;x.dimTo=now()+12;x.dimZone=c.zones[0]||'cashier';
      N.relAdd(a,'jarvis',-25);N.say(a,'iron_jarvis_no',{prio:2});
      NS.market.noise(a.x,a.z,11,7,'relay');
      notify('贾基巴把照明指令转发给了电动门。附近一组灯暂时熄灭。','维修组');
      host.G.emptyDoorUntil=now()+4;host.A.slide();
      host.emit('jarvis:rebel',{by:'ironman',x:a.x,z:a.z});
    },'command'),
    call('cover','aid',50,2,function(c,x){
      return c.busy&&c.day>=4&&c.flags.trusted&&c.links.rocket>0?7:0;
    },function(c,x){
      var a=NS.npc.list().find(function(b){return b.st.pursuing;});
      if(!a)return false;
      var p=NS.Rocket.state();
      if(Math.hypot(a.x-p.x,a.z-p.z)>14){NS.Rocket.guide([a.x,a.z]);return false;}
      a.stunUntil=now()+3.2;N.cd(a,'reset',6);a.st.pursuing=false;a.st.warning=0;
      NS.market.noise(p.x,p.z,13,4,'speaker');
      notify('喂！往我这边看！','火箭浣熊');
    },'chase'),
    call('shortcut','aid',65,1,function(c){
      return c.cast.includes('strange')&&c.load&&(c.split||c.busy||c.alert||c.progress>0.16)?3.1:0;
    },function(c,x){
      var a=person('strange'),p=at(c.flags.coldReady?'cart':'exit');
      if(!a||NS.npc.portalList().length||a.conv)return false;
      var err=c.alert&&rand(x)<0.35;if(err)p=at('dining');
      NS.npc.portal(a,p[0],p[1],{dur:30});
      notify('有一扇单程门，通向'+(err?'餐厅':'门厅')+'。先到先用。','奇异博士');
    }),
    call('relief','service',74,1,function(c,x){
      return c.day>=2&&c.day<7&&!x.offer&&(c.balance<5||c.busy||c.down||c.load)?2.6:0;
    },function(c,x){return incident(x,'relief','water','补充饮水和创可贴',1.3,105,'值班台');})
  ];
  function choose(c,x,list){
    var pool=[],sum=0;
    if(!c.players||c.day===7||c.progress>=0.96)return null;
    var live=Object.values(x.groups).filter(function(k){return k>c.time;}).length;
    if(live>=2)return null;
    (list||rules).forEach(function(r){
      if((x.counts[r.id]||0)>=r.cap||x.cd[r.id]>c.time||x.groups[r.group]>c.time)return;
      if(r.trigger&&!causes(x,r.trigger,c.time))return;
      if((c.down||c.busy||c.pressure>0.8||c.idle>55)&&['security','hazard','conflict','power','interference'].includes(r.group))return;
      if(c.idle>40&&r.group==='service')return;
      var w=r.weight(c,x);
      if(!(w>0)||!Number.isFinite(w))return;
      if(r.group==='aid'&&c.down)w*=2;
      if(c.evidence>2&&r.id==='guide')w+=1;
      pool.push({r:r,w:w});sum+=w;
    });
    if(!sum)return null;
    var lottery=rand(x)*sum;
    for(var i=0;i<pool.length;i++)if((lottery-=pool[i].w)<=0)return pool[i].r;
    return pool[pool.length-1].r;
  }
  function credit(r,c,x){
    var cause=r.trigger?causes(x,r.trigger,c.time):c.go;
    x.counts[r.id]=(x.counts[r.id]||0)+1;x.cd[r.id]=c.time+r.cd;
    x.groups[r.group]=c.time+9;
    x.history.push({sec:Math.round(c.time-x.started),id:r.id,cause:cause||'营业中',zones:c.zones.slice(0,4)});
    if(x.history.length>22)x.history.shift();
    if(r.trigger)delete x.signals[r.trigger];
    x.decide=c.time+6+rand(x)*5;
  }
  function observe(ev,d){
    var m=state();if(!allowed(m))return;
    var n=m.night,x=n.director;
    if(ev==='night:start'){
      lastStep={};x=n.director=fresh(m.run.seed+97*day(),now());
      cast(x,n,day());return;
    }
    if(!x)return;
    if(ev==='noise'&&d.radius>=6){
      x.heat=Math.min(6,x.heat+0.65);
      if(d.radius>=8||x.heat>=2)signal(x,'commotion',d.kind||d.by);
    } else if(ev==='item:broken'||ev==='item:vanish'&&d.by!=='manifest'){
      signal(x,'commotion',d.by||ev);
      var t=person('thanos');
      if(t&&d.x!==undefined&&N.hears(t,d.x,d.z,11)){
        N.angerAdd(t,18);N.relAdd(t,d.by||'mj',-8);
      }
    } else if(ev==='repair:need')signal(x,'repair',d.by||d.id,35);
    else if(ev==='pursuit:start'||ev==='pursuit:warn'){
      if(ev==='pursuit:start'){signal(x,'chase',d.id,7);x.decide=Math.min(x.decide,now()+0.64);}
      var warning=ev==='pursuit:warn'?'被注意了 · 关灯，蹲下绕过货架':'离开视线，或按 F 躲藏';
      if(d.target==='mj')host.toast(warning);
      else if(d.target)NS.net.nightReply(d.target,warning);
    } else if(ev==='pursuit:block')host.toast('卸货工拦下了追兵');
    else if(ev==='antman:rumor')signal(x,'rumor',d.by);
    else if(ev==='antman:cameo'&&!m.run.unlock.antman){
      m.run.unlock.antman=true;NS.market.payNight('little',2);n.earnings+=2;
      notify('小号考勤卡背面有两包辣条。','失物招领');
    } else if(ev==='poodle:repeat'){
      NS.market.noise(d.x,d.z,9,5,'复读');
      if(Math.hypot(host.P.x-d.x,host.P.z-d.z)<9)host.phone('广播回声',n.notes.length?n.notes[n.notes.length-1].text:'请一号员工到收银台。');
    } else if(ev==='night:work'){
      if(d.id==='claim')signal(x,'rumor','卸货员的传闻',100);
      if(d.id==='payroll'){
        var a=person('duck');if(a){N.angerAdd(a,m.run.links.duck>0?-80:75);N.relAdd(a,'clown',m.run.flags.union?-26:8);}
      }
      if(d.id==='meet')NS.Rocket.guide(at('dr_milk'));
      if(d.id==='prep'&&m.run.flags.trolley)NS.market.noise(d.x,d.z,9,4,'cart');
      if(d.id==='archive'&&m.run.proof.length>1){m.run.unlock.dario=true;}
      if(d.id==='restore'){NS.market.repair('light','mj');x.dimTo=0;}
    }
  }
  function darkAt(px,pz){
    var m=state();if(!m.night||!m.active||m.act!==1)return false;
    var n=m.night,x=n.director,z=M.zoneAt(px,pz),f=m.run.flags;
    if(!z)return false;
    if(x&&x.dimTo>now()&&x.dimZone===z.id)return true;
    if(NS.market.broken('light')&&px<0)return true;
    if(day()!==4||n.done.restore)return false;
    if(['warehouse','dock','office','corridor','restroom','lounge'].includes(z.id))return !f.hallPower;
    if(['fresh','frozen','household'].includes(z.id))return !(n.done.line_freezerA||f.coldPower);
    if(['entrance','cashier','service'].includes(z.id))return !n.done.line_register;
    return !n.done.line_paMic;
  }
  function cartContact(n,t){
    var p=NS.nightBook.cartAt(t,n);
    if(!p.rolling||n.cartHit===n.cartReady||n.cartOwner)return;
    var a=NS.npc.list().find(function(a){return a.active&&!a.modeOwned&&a.id!=='antman'&&
      a.id!=='clown'&&Math.hypot(p.x-a.x,p.z-a.z)<.96;});
    if(!a)return;
    n.cartHit=n.cartReady;
    a.slipUntil=t+2.1;a.slipCd=t+6;
    a.st.pursuing=false;a.st.warning=0;a.alert=false;a.mem.seen={};N.cd(a,'reset',4);
    NS.market.noise(a.x,a.z,13,6,'cart');
    host.emit('npc:slip',{id:a.id,x:a.x,z:a.z,by:'cart'});
    if(a.id==='thanos')N.angerAdd(a,36);
    host.A.thud();
  }
  function moveNoise(m,t){
    N.targets().forEach(function(p){
      var cart=m.night.cartOwner===p.id&&NS.modes.nights.delivery.carried(p.id).length;
      if(!Number.isFinite(p.x)||p.hidden||p.downed||p.crouch){delete lastStep[p.id];return;}
      var prev=lastStep[p.id];
      lastStep[p.id]={t:t,x:p.x,z:p.z,cd:prev&&prev.cd||0};
      if(!prev||t<=prev.t||t<prev.cd)return;
      var speed=Math.hypot(p.x-prev.x,p.z-prev.z)/(t-prev.t);
      if(speed>1.15&&(cart||speed>3.8)){
        lastStep[p.id].cd=t+(cart?2.75:2.2);
        NS.market.noise(p.x,p.z,cart?10:6,3,cart?'cart':'run');
        if(cart&&p.id==='mj')host.A.thud();
      }
    });
  }
  function clearOffer(x){
    if(x.offer&&x.offer.kind==='leak')NS.market.showSpill('aisleSpill',false);
    x.offer=null;x.revision++;
  }
  function tick(){
    var m=state();
    if(!allowed(m))return;
    var n=m.night,t=now(),x=n.director;
    if(!x){observe('night:start',{});x=n.director;}
    if(t<x.at)return;
    x.at=t+0.36;
    cast(x,n,day());
    x.heat=Math.max(0,x.heat-0.045);
    if(day()>=3){moveNoise(m,t);cartContact(n,t);}
    if(x.offer&&x.offer.expires<=t)clearOffer(x);
    if(x.fixBy&&x.fixBy<=t){NS.market.repair('light','relay');x.fixBy=0;}
    if(t<x.decide)return;
    x.decide=t+2;
    var c=context(m),r=choose(c,x);
    if(!r)return;
    if(r.act(c,x)===false){x.cd[r.id]=t+6;return;}
    credit(r,c,x);
    host.emit('night:event',x.history[x.history.length-1]);
  }
  NS.nightEvents={
    init:function(h){host=h; NS.bus.observe(observe);},
    tick:tick,darkAt:darkAt,clearOffer:clearOffer,
    rules:rules,fresh:fresh,choose:choose,credit:credit,
    describe:function(){var m=state();return allowed(m)&&m.night.director?context(m):null;}
  };
})();
