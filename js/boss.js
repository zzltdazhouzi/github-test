/* 七夜、快速班和无尽共用的老板行为。所有能影响胜负的字段均在 NS.modes.state().boss。
   本地只缓存预警网格与声音序号。客机不判伤、不挑目标、不推进阶段。 */
(function () {
  'use strict';
  var NS = window.NS;
  NS.attachBoss = function (st, host, hooks) {
    var M = NS.marketData, T = host.THREE;
    var paint = null, lastSound = '', lastHit = Object.create(null);
    function time() { return host.now(); }
    function list() { return host.playersList() || []; }
    function flag(f) { return !!(st.run && st.run.flags[f]); }
    function links(f) { return st.run && st.run.links[f] || 0; }
    function live(p) { return !p.hidden && !p.downed; }
    function visible(a,p,range) {
      return live(p) && Math.hypot(p.x-a.x,p.z-a.z)<=range &&
        host.clearWalk(a.x,a.z,p.x,p.z,0.025,false,0.05);
    }
    function cue(action, seconds, tip) {
      var b=st.boss;
      b.action=action; b.cue=tip;
      b.began=time(); b.until=b.began+seconds;
      b.serial=(b.serial||0)+1;
      host.emit('boss:cue',{action:action,phase:b.phase,until:b.until,serial:b.serial});
    }
    function track(delay) {
      var b=st.boss;
      b.mark=null;
      cue('track',delay,b.phase===1?'避开红线，等他撞停':b.shield?'护罩生效 · 去餐厅掀碗':b.phase===2?'别踩桌边的汤圈':'离开音圈，等喇叭过热');
    }
    function begin(scale) {
      var b=st.boss, others=Math.min(3,Math.max(0,list().filter(live).length-1));
      b.on=true; b.surrendered=false; b.phase=1; b.spawnedKey=false;
      b.slime=0; b.shield=false; b.stunUntil=0; b.weakUntil=0;
      b.team=others+1;
      b.maxHp=b.hp=Math.round(420*(scale||1)*(1+others*0.16));
      b.volley=0; b.cycles=0; b.serial=0; b.lastSeen=null; b.openings=0; b.broken=false;
      b.started=time(); b.support=flag('guardCall')?'guard':flag('techCall')?'tech':flag('duckCall')?'duck':'';
      b.supportStrong=b.support==='guard'?links('guard')>=2:b.support==='duck'?links('duck')>=2:(links('ironman')>=2||!!flag('coldPower'));
      b.heard=null; b.usedCard=false; b.chosen=''; b.pulse=0;
      lastHit=Object.create(null);
      hooks.task('act_boss','避开冲刺红线，趁老板喘气时反击',true);
      if (NS.audio.bgm) NS.audio.bgm('boss');
      var a=hooks.spawn('clown',{zone:'promo'});
      if(a) {
        b.lastSeen={x:host.P.x,z:host.P.z,t:time()};
        a.yaw=Math.atan2(host.P.x-a.x,host.P.z-a.z);
      }
      // 追逐之后给玩家一个能观察招式的干净场地。已有追兵离开，不再叠一轮追杀。
      ['lecturer','poodle','guard'].forEach(function(id){ if(NS.npc.get(id)) NS.npc.despawn(id); });
      if(b.support==='guard'){
        st.buffs.armor+=b.supportStrong?2:1;
        if(NS.net&&NS.net.protectCrew)NS.net.protectCrew(b.supportStrong?2:1);
        host.toast(b.supportStrong?'王警卫留了两件围裙':'王警卫送来备用围裙');
      }
      if(b.support==='duck') host.toast('卸货工松开了大碗面底座');
      if(b.support==='tech') host.toast('维修员接管了照明，争取更多反击时间');
      if(NS.voice) NS.voice.say('clown_boss_p1',{prio:4,force:true});
      host.sub('老板盯上了收银台。红线一停就横着躲，等他喘气再还手。',false,4800);
      track(2.0);
      host.emit('boss:phase',{phase:1,hp:b.hp});
      hooks.hud();
    }
    function phase(n) {
      var b=st.boss;
      if(n!==b.phase+1||n>3||b.shield) return;
      b.phase=n; b.slime=0; b.weakUntil=0; b.stunUntil=0; b.lastSeen=null;
      b.shield=n===2;
      if(n===2) {
        NS.market.startDomain(true);
        hooks.task('act_boss','餐厅亮蓝光的地方 · 靠近大碗按 E，或打翻它',true);
        host.sub('67 餐厅开始免单。大碗撑着护罩，打老板没有用！',false,4100);
      } else {
        hooks.task('act_boss','躲到货架后或跑出红圈，喇叭过热时反击',true);
        host.sub('广播开到最大了！找遮挡或跑出红圈，等喇叭冒烟。',false,4100);
        if(host.flickerLights)host.flickerLights(0.65);
      }
      if(NS.voice) NS.voice.say('clown_boss_p'+n,{prio:4,force:true});
      track(n===2?3.0:2.3);
      host.emit('boss:phase',{phase:n,hp:b.hp});
      hooks.hud();
    }
    function warningBonus(){
      var pace=host.difficulty?host.difficulty():'normal';
      return (st.run&&st.run.unlock&&st.run.unlock.lamp ? .58 : 0)+(pace==='easy' ? .46 : pace==='hard'?-.16:0);
    }
    function rest(seconds, tip) {
      var b=st.boss;
      var extra=(b.support==='tech'?(b.supportStrong?1.25:0.75):0) + (b.slime>=0.99?0.85:0);
      b.openings++; b.volley=0; b.slime=0; b.mark=null;
      cue('rest',seconds+extra,tip || (b.phase===3?'喇叭过热 · 反击':'老板喘气 · 反击'));
      b.weakUntil=b.until;
    }
    function broken() {
      var b=st.boss;
      if (!b.on || !b.shield || b.phase!==2) return;
      b.broken=true; b.shield=false;
      b.hp=Math.max(Math.round(b.maxHp/3)+1,b.hp-(b.support==='duck'?(b.supportStrong?68:49):32));
      hooks.task('act_boss','护罩掉了 · 小心地上的热汤，趁老板晕头反击',true);
      rest(4.6,'大碗翻了 · 破防');
      host.emit('boss:break',{hp:b.hp});
      hooks.hud();
    }
    function hit(a, h) {
      var b=st.boss, t=time(), id=h.remotePlayer||'mj';
      // 一次近身命中会生成多粒子。每位玩家每次攻击只积一次，不能重入下一阶段。
      if (!b.on || b.surrendered || b.shield) return {type:'shield',label:'护罩 · 去掀碗'};
      if (t<(lastHit[id]||0)) return {type:'duplicate',label:''};
      lastHit[id]=t+0.42;
      if (b.action!=='rest'||t>=b.until || b.volley>=2+Math.min(1,b.team-1)) {
        b.slime=Math.min(1,b.slime+(h.sausage?0.65:0.34));
        return {type:'block',label:b.slime>=0.99?'打滑 · 下次破绽延长':'围裙挡住了'};
      }
      b.volley++;
      var floor=Math.round(b.maxHp*(3-b.phase)/3), before=b.hp;
      var damage=h.melee?38:h.sausage?66:54;
      b.hp=Math.max(floor,b.hp-damage);
      a.hitAt=t; a.hitSide=(a.hitN=(a.hitN||0)+1)%2?1:-1;
      if (b.hp===floor) {
        if(b.phase===3 && b.broken) hooks.finish();
        else if(b.phase<3) phase(b.phase+1);
      } else if (b.volley>=2+Math.min(1,b.team-1)) {
        b.until=Math.min(b.until,t+0.42);b.weakUntil=b.until;
      }
      hooks.hud();
      return {type:'boss',label:'破绽  −'+(before-b.hp)};
    }

    // 记住最后一次看见的位置，听不见也看不见时去公共交汇点找人。
    function target(a,b,players) {
      var seen=players.filter(function(p){return visible(a,p,p.crouch&&!p.flashOn?7:15);});
      seen.sort(function(x,y){
        function cost(p){return Math.hypot(p.x-a.x,p.z-a.z)+(p.id===b.chosen&&b.team>1?4:0);}
        return cost(x)-cost(y);
      });
      var p=seen[0];
      if(p)b.lastSeen={x:p.x,z:p.z,t:time()};
      return p;
    }
    function hurt(p,x,z,amount,push) {
      var d=Math.max(0.3,Math.hypot(p.x-x,p.z-z));
      host.damageTarget(p.id,'clown',amount,(p.x-x)*push/d,(p.z-z)*push/d,false);
    }
    function windup(b,a,p) {
      var len=Math.max(0.01,Math.hypot(p.x-a.x,p.z-a.z)), m;
      // 追逐与起跑采用一致的净空，沿墙时先找能站稳的助跑位置。
      if(b.phase===1) {
        var dx=(p.x-a.x)/len,dz=(p.z-a.z)/len;
        if(len<0.12){dx=Math.sin(a.yaw);dz=Math.cos(a.yaw);}
        var l=0, max=Math.min(8.4,len+1.8);
        var clearance=Math.min(0.26,(a.radius||0.32)*0.80);
        while(l<max && host.clearWalk(a.x,a.z,a.x+dx*(l+0.16),a.z+dz*(l+0.16),clearance,false))l+=0.16;
        if(l<Math.max(1.1,len-0.6)){
          var sign=b.serial%2?1:-1;
          var ax=a.x-dz*sign*1.3-dx*0.7,az=a.z+dx*sign*1.3-dz*0.7;
          if(!host.clearWalk(a.x,a.z,ax,az,clearance,false)){
            ax=a.x+dz*sign*1.3-dx*0.7;az=a.z-dx*sign*1.3-dz*0.7;
          }
          if(!host.clearWalk(a.x,a.z,ax,az,clearance,false)){
            ax=M.stations.cart.stand[0];az=M.stations.cart.stand[1];
          }
          b.runup={x:ax,z:az};
          cue('align',0.87,'老板在找空当 · 留出横移空间');
          return;
        }
        m={x:a.x,z:a.z,dx:dx,dz:dz,len:l,r:0.86,clearance:clearance,step:0};
        cue('line',1.8+warningBonus(),'冲刺锁定 · 横移');
      } else if (b.phase===2) {
        m={x:p.x,z:p.z,r:b.support==='duck'?1.5:2.0};
        cue('soup',2.15+warningBonus(),'当心热汤 · 离开圆圈');
      } else {
        m={x:a.x,z:a.z,r:b.team>=3?5.7:5.0};
        cue('blast',2.35+warningBonus(),'广播倒数 · 躲到货架后');
      }
      b.chosen=p.id; b.cycles++;
      a.path=null;a.speed=0;
      b.mark=m;
    }
    // 贴脸时退至能看见起跑动作的位置。只在预警前走小步，不能把已锁定的警戒区挪到玩家脚下。
    function giveSpace(a,p,dist,room,dt) {
      var dir=dist<.02?a.yaw||0:Math.atan2(p.x-a.x,p.z-a.z);
      var step=Math.min(room-dist,2.5*dt);
      var turns=[0,.84,-.84,1.43,-1.43];
      for(var i=0;i<turns.length;i++){
        var x=a.x-Math.sin(dir+turns[i])*step,z=a.z-Math.cos(dir+turns[i])*step;
        if(!host.clearWalk(a.x,a.z,x,z,.26,false)||!host.clearWalk(x,z,p.x,p.z,.025,false,.05))continue;
        a.path=null;a.x=x;a.z=z;
        return true;
      }
      return false;
    }
    function tick(a,w,dt,moveTo,N) {
      var b=st.boss,t=time(),players=list();
      a.alert=true;
      var done=t>=b.until,mark=b.mark;
      if (b.action==='track') {
        var p=target(a,b,players), dist=p?N.dist(a,p.x,p.z):Infinity;
        var near=b.phase===1?7.7:b.phase===2?11:4.1;
        var dining=M.spots.bossStand, search=b.phase===1?M.spots.cashier:b.phase===2?dining:M.stations.cart.stand;
        var last=b.lastSeen && (t-b.lastSeen.t<6 || N.dist(a,b.lastSeen.x,b.lastSeen.z)>0.9) ? b.lastSeen : null;
        if (b.shield) last=null;
        var gx=last?last.x:search[0],gz=last?last.z:search[1];
        var room=b.phase===3?2.9:2.25;
        if(!b.shield&&p&&dist<room-.08){
          a.speed=giveSpace(a,p,dist,room,dt)?1.35:0;
          a.pose=a.speed?'walk':'talk';
        } else if ((b.shield||dist>room+.24) && N.dist(a,gx,gz)>0.4) {
          moveTo(a,gx,gz,(b.shield?4.4:b.phase===3?3.35:2.93)*(st.endless.affix?.id==='nitro'?1.12:1),dt);
          a.pose='chase';
        } else {a.speed=0;a.pose='talk';}
        if(p)N.face(a,p.x,p.z,Math.min(1,dt*7));
        if(done && p && dist<near) windup(b,a,p);
        else if(done && !p && !b.shield && (!last||t-last.t>6)) {
          // 店内广播报出最近经过的区域，按区域入口寻人，不能隔墙锁定坐标。
          var lead=players.find(live), zone=lead&&M.zoneAt(lead.x,lead.z);
          var at=zone&&M.spawns[zone.id]&&M.spawns[zone.id][0];
          if(at)b.lastSeen={x:at[0],z:at[1],t:t};
        }
      } else if (b.action==='align') {
        a.pose='chase';moveTo(a,b.runup.x,b.runup.z,2.9,dt);
        if(done){b.runup=null;track(0.12);}
      } else if (b.action==='rest') {
        a.speed=0;a.pose='slip';
        if(done)track(b.phase===3?2.35:1.65);
      } else if (b.action==='line') {
        a.speed=0;a.pose='brace';a.yaw=Math.atan2(mark.dx,mark.dz);
        if(done)cue('rush',1.3,'别站在红线上');
      } else if (b.action==='rush') {
        a.pose='chase';a.speed=8.8;
        var advance=Math.min(mark.len-mark.step,dt*8.8);
        while(advance>0.0001){
          var d=Math.min(advance,0.12),x=a.x+mark.dx*d,z=a.z+mark.dz*d;
          if(!host.clearWalk(a.x,a.z,x,z,mark.clearance,false)){done=true;break;}
          a.x=x;a.z=z;mark.step+=d;advance-=d;
          players.forEach(function(player){
            if(visible(a,player,mark.r))hurt(player,mark.x,mark.z,16,3.5);
          });
        }
        if(done || mark.step>=mark.len-0.001)rest(3.35);
      } else if(b.action==='soup'||b.action==='blast') {
        a.pose=b.action==='soup'?'eat':'shockwave';a.speed=0;
        if(done) {
          var blast=b.action==='blast';
          if(blast&&st.run&&st.run.unlock&&st.run.unlock.backupCard&&!b.usedCard){
            b.usedCard=true;host.A.beep();
            rest(4.1,'备用工号签退 · 广播被拦截，趁现在反击');
            host.emit('boss:intercept',{id:'067a'});
            return;
          }
          players.forEach(function(player){if(visible(mark,player,mark.r))hurt(player,mark.x,mark.z,blast?19:12,blast?4:1.5);});
          b.pulse=t;b.flash={x:mark.x,z:mark.z,r:mark.r};
          if(b.shield)track(4.0);else rest(blast?3.6:3.25);
        }
      }
      return false;
    }
    function label(){
      var b=st.boss, wait=['line','soup','blast','rest'].includes(b.action)?'　'+Math.max(0,b.until-time()).toFixed(1)+' s':'';
      return ['','清场','免单','红温'][b.phase]+'　'+(b.cue||'')+wait;
    }
    function goal(){
      var b=st.boss,a=NS.npc.get('clown');
      if (b.shield) return {at:'bowl',label:'到餐厅掀翻大碗面'};
      return {at:b.phase===1?'register':'bowl', point:a?[a.x,1.25,a.z]:null,label:b.cue||'迎战老板'};
    }


    function clean() {
      if(paint)NS.disposeModel(paint.group);
      paint=null;lastSound='';
    }
    function graphics() {
      if(paint)return paint;
      var g=new T.Group();g.name='boss-telegraphs';host.scene.add(g);
      function mark(geo,color,opacity){
        var m=new T.MeshBasicMaterial({color:color,transparent:true,depthWrite:false,opacity:opacity,side:T.DoubleSide});
        var o=new T.Mesh(geo,m);
        o.rotation.x=-Math.PI/2;o.visible=false;g.add(o);
        return o;
      }
      var r=mark(new T.RingGeometry(0.958,1,72),0xff613e,0.95);
      var core=mark(new T.CircleGeometry(1,64),0xff310d,0.14);
      var progress=mark(new T.RingGeometry(0.978,1,72),0xffe59e,0.8);
      var lane=mark(new T.PlaneGeometry(1,1),0xff350c,0.42);
      var edge=[-1,1].map(function(){return mark(new T.PlaneGeometry(0.056,1),0xffe192,0.94);});
      var ankle=mark(new T.RingGeometry(0.83,1,52),0x56ecff,0.96);
      var bath=mark(new T.RingGeometry(0.913,1,52),0x5ddaff,0.94);
      paint={group:g,r:r,core:core,progress:progress,lane:lane,edge:edge,ankle:ankle,bath:bath};
      return paint;
    }
    function draw() {
      var b=st.boss;
      if (!b.on) { if(paint)clean();return; }
      var ui=graphics(), t=time(),m=b.mark, a=NS.npc.get('clown');
      ui.group.children.forEach(function(o){o.visible=false;});
      function circle(o,x,z,r,y) {o.position.set(x,y||0.057,z);o.scale.set(r,r,1);o.visible=true;}
      function strip(o,x,z,dx,dz,len) {
        o.position.set(x,0.055,z);o.scale.y=Math.max(0.05,len);
        o.rotation.order='YXZ';o.rotation.y=Math.atan2(dx,dz);o.visible=true;
      }
      if(a) {
        var color=b.shield?0x4cceff:b.action==='rest'?0x91faca:0xff5a36;
        ui.ankle.material.color.setHex(color);
        circle(ui.ankle,a.x,a.z,0.71+0.047*Math.sin(7*t));
      }
      if(b.shield)circle(ui.bath,M.spots.food[0],M.spots.food[1],1.42+0.1*Math.sin(4*t));
      var progress=Math.max(0,Math.min(1,(t-b.began)/Math.max(0.01,b.until-b.began)));
      if(m && (b.action==='line'||b.action==='rush')){
        var len=Math.max(m.len,0.3),cx=m.x+m.dx*len/2,cz=m.z+m.dz*len/2;
        strip(ui.lane,cx,cz,m.dx,m.dz,len);ui.lane.scale.x=2*m.r;
        ui.lane.material.opacity=0.17+0.28*progress;
        ui.edge.forEach(function(o,i){
          var f=i?m.r:-m.r;strip(o,cx+m.dz*f,cz-m.dx*f,m.dx,m.dz,len);
        });
      } else if(m && (b.action==='soup'||b.action==='blast')){
        circle(ui.r,m.x,m.z,m.r);
        circle(ui.core,m.x,m.z,m.r,0.04);
        circle(ui.progress,m.x,m.z,m.r*(1-progress),0.066);
        ui.core.material.opacity=0.09+progress*0.16;
      } else if(b.pulse>0 && t-b.pulse<0.48 && a){
        circle(ui.r,b.flash.x,b.flash.z,0.3+b.flash.r*2*(t-b.pulse));
      }
      if(lastSound!==b.serial) {
        lastSound=b.serial;
        if (['line','soup','blast'].includes(b.action)) host.A.beep();
        else if (b.action==='rest') {
          if(b.phase===3&&host.A.bossShockwave)host.A.bossShockwave();
          else if(host.A.slipFall) host.A.slipFall(a?host.panOf(a.x,a.z):0);
        }
      }
    }
    return {begin:begin,tick:tick,hit:hit,draw:draw,clean:clean,broken:broken,goal:goal,label:label};
  };
})();
