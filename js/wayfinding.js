/* 交班夹与楼层图。目标取自正在进行的工单，路线与 NPC 共用超市的碰撞和寻路图。 */
(function(){
  'use strict';
  var NS=window.NS,M=NS.marketData;
  var $=function(id){return document.getElementById(id);};
  var ink={friendly:'#89e0bc',neutral:'#bde2eb',alert:'#ffcc60',hostile:'#ff8376'};
  function dist(a,b){return Math.hypot(b[0]-a[0],b[1]-a[1]);}
  function set(el,text){if(el.textContent!==text)el.textContent=text;}
  function aim(ms){
    if(!ms.active||ms.finished||ms.scooterOn)return;
    if(ms.night)return NS.modes.nights.focus();
    if(ms.boss.on)return NS.modes.bossGoal();
    if(ms.hasKey)return {at:ms.doorKicked?'scooter':'frontdoor',label:ms.doorKicked?'骑上小电驴':'带着钥匙打开正门'};
    if(ms.mode==='endless')return;
    if(ms.act===1){
      if(NS.modes.reportReady())return {at:'bossDesk',label:'向老板汇报工作'};
      return NS.market.focus();
    }
    if(!ms.cageOpen)return {at:'cageLock',label:'到后仓撬开围笼'};
    return ms.hasGun?{at:'register',label:'回二号收银机对质'}:{at:'cageGun',label:'进入围笼取装备'};
  }
  function route(host,points,from,to){
    // Prefer roomy diagonals. Endpoints can be off the graph, for instance directly in front of a shelf.
    function clear(p,q,r){return host.clearWalk(p[0],p[1],q[0],q[1],r,true,0,true);}
    if(clear(from,to,.325))return [to];
    function near(p){
      var best=[],ranked=points.map(function(v,i){return [dist(p,v),i];});
      ranked.sort(function(a,b){return a[0]-b[0];});
      for(var i=0;i<ranked.length&&best.length<4;i++){
        var k=ranked[i][1];
        if(ranked[i][0]<0.03)return [k];
        if(clear(p,points[k],.30))best.push(k);
      }
      return best;
    }
    var a=near(from),b=near(to),length=Infinity,path=null;
    a.forEach(function(u){b.forEach(function(v){
      var ids=host.findPath(u,v,{radius:.30,avoidLockedDoors:true});
      if(u!==v&&!ids.length)return;
      var steps=[from,points[u]].concat(ids.map(function(i){return points[i];}),[to]);
      var meters=0;
      for(var i=1;i<steps.length;i++)meters+=dist(steps[i-1],steps[i]);
      if(meters<length){length=meters;path=steps;}
    });});
    if(!path)return [];
    var out=[];
    for(var i=0;i<path.length-1;){
      var j=path.length-1;
      while(j>i+1&&!clear(path[i],path[j],.36))j--;
      if(dist(path[i],path[j])>.04||j===path.length-1)out.push(path[j]);
      i=j;
    }
    return out;
  }

  NS.attachGuide=function(host){
    var G=host.G,P=host.P,W=host.W,cam=host.camera;
    var mini=$('minimap'),large=$('floor-map'),way=$('way'),people=$('people');
    var points=host.WN.map(function(id){return host.WP[id];});
    var pin=new host.THREE.Vector3();
    var target,site,path=[],origin,destination,subject,lastPlan=-99,planKey='',lastSample=-99;
    var markers=[],visible=[],meters=0,zone='';
    var ms=function(){return NS.modes.state();};
    var now=function(){return NS.time.state.realSec;};
    function pos(){return [P.x,P.z];}
    function clear(x,z,trim){return !W.shift.cutsSight(P.x,P.z,x,z)&&host.clearWalk(P.x,P.z,x,z,.014,false,trim||.04);}
    function project(x,y,z){
      pin.set(x,y,z).project(cam);
      return {x:(1+pin.x)*innerWidth/2,y:(1-pin.y)*innerHeight/2,front:pin.z<1&&pin.z>0};
    }
    function measure(){
      var m=ms(),n=m.night,here=pos();
      zone=M.zoneNameAt(P.x,P.z);
      target=aim(m);site=target&&(M.stations[target.at]||target.site);
      if(!site || target.point){
        path=[];destination=null;planKey='';
        return;
      }
      var at=site.stand,key=at.join(',')+'/'+W.marketDoors.map(function(d){return +!!d.locked;}).join('');
      if(planKey!==key||now()<lastPlan||now()-lastPlan>2.5||
         (now()-lastPlan>.28&&(dist(origin,here)>1.9||!path.length))){
        lastPlan=now();origin=here;planKey=key;
        path=route(host,points,here,at);destination=at;
      }
      while(path.length>1&&host.clearWalk(P.x,P.z,path[1][0],path[1][1],.33,true,0,true))path.shift();
      meters=path.length?path.reduce(function(sum,v,i){return sum+dist(i?path[i-1]:here,v);},0):dist(here,at);
    }
    function scan(){
      visible=[];
      function add(a,info,top){
        var d=Math.hypot(P.x-a.x,P.z-a.z);
        if(d>13||!clear(a.x,a.z,.14))return;
        // Hidden cameos and an unobserved ambush never give themselves away with a nameplate.
        if(a.id==='antman'&&(!a.st||!a.st.found))return;
        if(a.id==='poodle'&&d>4&&(a.pose==='ambush'||a.st&&a.st.ambush))return;
        visible.push({x:a.x,z:a.z,y:top,d:d,name:info.name,label:info.label,action:info.action,side:info.attitude,id:a.id});
      }
      NS.npc.list().forEach(function(a){
        if(!a.active||!a.visible||!a.model||!a.model.group.visible)return;
        var top=a.id==='lecturer'?1.76:a.id==='duck'?1.33:a.id==='antman'?0.57:2.06;
        add(a,NS.npc.status(a),top);
      });
      var r=NS.Rocket.state();
      if(r&&NS.Rocket.enabledTonight()&&r.met&&Number.isFinite(r.x))
        add(r,{name:'火箭浣熊',label:r.rel>=45?'友善':'中立',attitude:r.rel>=45?'friendly':'neutral',action:r.rel>=45?'可支援':'交换情报'},1.34);
      visible.sort(function(a,b){return a.d-b.d;});
    }
    function nameplates(on){
      var count=0,shown=[];
      if(on)visible.forEach(function(v){
        if(count>=3||v.d>9.5||v.d<.38||v.id==='clown'&&ms().boss.on)return;
        var pt=project(v.x,v.y,v.z),x=pt.x,y=pt.y;
        if(!pt.front||y<86||y>innerHeight*.79||x<120||x>innerWidth-120||
          (y<245&&x<215)||(y<150&&x>innerWidth-320))return;
        if(shown.some(function(p){return Math.abs(p.x-x)<184&&Math.abs(p.y-y)<45;}))return;
        var el=markers[count];
        if(!el){
          el=document.createElement('div');people.appendChild(el);markers.push(el);
          el.appendChild(document.createElement('strong'));el.appendChild(document.createElement('span'));
        }
        var detail=v.d<5.3||v.side==='hostile'||v.side==='alert'||Math.abs(x-innerWidth/2)<140;
        set(el.firstChild,v.name);
        set(el.lastChild,detail?v.label+' · '+v.action:v.label);
        el.style.setProperty('--side',ink[v.side]||ink.neutral);
        el.style.transform='translate('+Math.round(x)+'px,'+Math.round(y)+'px) translate(-50%,-100%)';
        el.hidden=false;count++;shown.push(pt);
      });
      for(;count<markers.length;count++)markers[count].hidden=true;
    }
    function compass(on){
      way.hidden=!on||!site||!!target.point;
      if(way.hidden)return;
      var pt=site.point,distTo=Math.hypot(pt[0]-P.x,pt[2]-P.z);
      var direct=distTo<1.15||clear(pt[0],pt[2],Math.min(.85,distTo-.1));
      var corner=!direct&&path.length>1;
      var dest=corner?path[0]:[pt[0],pt[2]];
      var look=project(dest[0],corner?1.01:Math.min(2.5,pt[1]+.4),dest[1]);
      var pad=Math.max(62,innerWidth*.06),y=look.y,x=look.x;
      var minY=innerHeight*.21,maxY=innerHeight*.71,edge='',right=(dest[0]-P.x)*Math.cos(P.yaw)-(dest[1]-P.z)*Math.sin(P.yaw);
      if(!look.front||x<pad||x>innerWidth-pad){
        edge=right<0?'left':'right';
        x=right<0?pad:innerWidth-pad;y=innerHeight*.48;
      }else if(y<minY||y>maxY){
        edge=y<minY?'up':'down';y=y<minY?minY:maxY;
      }
      if(meters<1.8&&$('prompt').textContent.includes(target.label)){way.hidden=true;return;}
      way.dataset.edge=edge;
      way.dataset.via=corner?'turn':'goal';
      way.style.transform='translate('+Math.round(x)+'px,'+Math.round(y)+'px) translate(-50%,-50%)';
      set(way.lastChild,corner?'转弯':meters<2?'这里':Math.ceil(meters)+' m');
    }

    // Both panels use the same floor projection. Coordinates are in store metres, with north at the top.
    function paint(canvas,big){
      var g=canvas.getContext('2d'),u=canvas.width/44;
      var x=function(v){return (v+22)*u;},z=function(v){return (v+17)*u;};
      var p=canvas.width/(big?792:198);
      function line(points,color,width,dash){
        g.beginPath();g.moveTo(x(points[0][0]),z(points[0][1]));
        points.slice(1).forEach(function(v){g.lineTo(x(v[0]),z(v[1]));});
        g.lineJoin=g.lineCap='round';g.lineWidth=width*p;g.strokeStyle=color;
        if(dash)g.setLineDash([4*p,4*p]);
        g.stroke();g.setLineDash([]);
      }
      function rect(r,color){
        g.fillStyle=color;g.fillRect(x(r[0]),z(r[1]),Math.max(p,(r[2]-r[0])*u),Math.max(p,(r[3]-r[1])*u));
      }
      function text(x0,z0,t,col,size){
        g.textAlign='center';g.textBaseline='middle';
        g.font='bold '+Math.round(size*p)+'px "Microsoft YaHei", sans-serif';
        g.lineJoin='round';g.lineWidth=4*p;g.strokeStyle='#14272c';
        g.strokeText(t,x(x0),z(z0));g.fillStyle=col;g.fillText(t,x(x0),z(z0));
      }
      function dot(x0,z0,r,col,diamond){
        var a=x(x0),b=z(z0);
        g.beginPath();
        if(diamond){g.moveTo(a,b-r*p);g.lineTo(a+r*p,b);g.lineTo(a,b+r*p);g.lineTo(a-r*p,b);g.closePath();}
        else g.arc(a,b,r*p,0,Math.PI*2);
        g.strokeStyle='#132328';g.lineWidth=2*p;g.stroke();g.fillStyle=col;g.fill();
      }
      g.fillStyle='#111e22';g.fillRect(0,0,canvas.width,canvas.height);
      M.zones.forEach(function(zn){
        if(!zn.dept)return;
        var here=zn.name===zone;
        zn.rects.forEach(function(r){rect(r,here?'#295053':zn.id==='corridor'?'#25383e':'#1c3035');});
      });
      W.colliders.forEach(function(r){
        if(r[3]<-16.4||r[1]>16.3)return;
        var door=W.marketDoors.find(function(d){return r===d.col;});
        if(door){if(door.locked)rect(r,'#ef8061');return;}
        var w=r[2]-r[0],h=r[3]-r[1];
        if(w>22&&h>22)return;
        rect(r,Math.min(w,h)<.29?'#92afac':'#445e62');
      });
      if(big){
        M.zones.forEach(function(zn){
          if(!zn.dept)return;
          var title=({office:'办公室',lounge:'休息室',household:'日用',promo:'促销'})[zn.id]||zn.name;
          text(zn.center[0],zn.center[1],title,zn.name===zone?'#b9fae0':'#c5d1cf',zn.id==='corridor'?12:15);
        });
        text(-17,17.5,'1F   ·   北 ↑','#a1b4b1',13);
        text(0,17.6,'正门','#d7e6df',14);
      }
      if(big||ms().act>=2||NS.time.state.day>=3){
        M.hideSpots.forEach(function(h){
          if(big)text(h.fx,h.fz,'隐','#ceb6fc',12);
          else dot(h.fx,h.fz,1.75,'#c9acf4');
        });
      }
      if(ms().hasGun)(W.milkSupplySpots||[]).forEach(function(s){
        if(big)text(s.x,s.z,'补','#97e698',14);
        else dot(s.x,s.z,2,'#97e698');
      });
      var pa=ms().night&&ms().night.pa;
      if(pa&&pa.until>now()){
        dot(pa.x,pa.z,big?10:4,'#f4a5a3',true);
        if(big)text(pa.x,pa.z+1.15,'广播中','#ffb6af',13);
      }
      if(big && ms().night){
        NS.modes.nights.choices().forEach(function(t){
          var stand=M.stations[t.at].stand;
          if(destination&&stand[0]===destination[0]&&stand[1]===destination[1])return;
          dot(stand[0],stand[1],5,'#ffd479',true);
        });
        NS.modes.nights.extras().forEach(function(t){
          var at=M.stations[t.at].stand;
          dot(at[0],at[1],5,'#88dace',true);
        });
      }
      if(destination){
        var chain=[pos()].concat(path);
        if(path.length){line(chain,'#172427',big?5.2:3.2);line(chain,'#ffcd63',big?3:1.8);}
        dot(destination[0],destination[1],big?9:4,'#ffcb5a',true);
        if(big)text(destination[0],destination[1]-(destination[1]<-14? -1.1:1.05),site.name,'#ffd479',14);
      }
      visible.forEach(function(v){dot(v.x,v.z,big?5:2.3,ink[v.side]);});
      if(NS.net.inMatch())NS.net.players().forEach(function(v){
        if(!Number.isFinite(v.x))return;
        var color=v.downed?'#ff8475':'#94f6f2';
        dot(v.x,v.z,big?6:3.1,color);
        if(big)text(v.x,v.z+.92,(v.downed?'救援 · ':'')+v.name,color,13);
      });
      var sx=x(P.x),sy=Math.min(canvas.height-7*p,z(P.z)),k=(big?1.38:1)*p;
      g.save();g.translate(sx,sy);g.rotate(-P.yaw);g.scale(k,k);
      g.beginPath();g.moveTo(0,0);g.arc(0,0,19,-2.22,-.92);g.closePath();g.fillStyle='rgba(240,255,255,.18)';g.fill();
      g.beginPath();g.moveTo(0,-7);g.lineTo(4.7,4.6);g.lineTo(0,2.8);g.lineTo(-4.7,4.6);g.closePath();
      g.lineWidth=2;g.strokeStyle='#0e1e21';g.stroke();g.fillStyle='#fffdf4';g.fill();g.restore();
    }
    function identity(){
      var run=ms().run;
      if(!run)return '';
      var names={clown:'老板',guard:'王警卫',duck:'鸭工友',rocket:'火箭',neighbor:'林姐',ironman:'技术员',doctor:'博士'};
      return Object.keys(run.links).filter(function(id){return names[id]&&run.links[id];}).map(function(id){
        var score=run.links[id];
        return names[id]+(score>0?' +':' ')+score;
      }).join('　');
    }
    function clipboard(){
      var n=ms().night,r=ms().run,desc='';
      if(target&&site)desc=site.name+'　·　'+target.label;
      else desc=ms().mode==='endless'?'避开追兵，撑到黑市开放':'跟着当班任务行动';
      set($('floor-goal'),desc);
      set($('floor-area'),zone);
      var carry=r?r.proof.slice():[];
      if(r&&r.unlock.softSoles)carry.push('软底鞋');
      if(r&&r.unlock.grip)carry.push('手套');
      if(r&&r.unlock.icePack)carry.push('冰袋');
      if(r&&r.unlock.backupCard)carry.push('备用卡');
      else if(r&&NS.nightBook.pieces(r))carry.push('打卡纸 '+NS.nightBook.pieces(r)+'/3');
      set($('floor-proof'),carry.length?'已留存　'+carry.join('、'):'');
      set($('floor-links'),identity());
      set($('floor-clue'),n&&n.notes.length?'最近记录　'+n.notes[n.notes.length-1].text:'');
      var list=n?NS.modes.nights.choices().concat(NS.modes.nights.extras()):[];
      var jobs=list.filter(function(t){return !target||t.id!==target.id;}).slice(0,7).map(function(t){
        var prefix=t.optional?'◇  ':'·  ';
        var timer=t.expires?'　'+Math.max(0,Math.ceil(t.expires-now()))+' 秒':'';
        return prefix+M.stations[t.at].name+'  /  '+t.label+timer;
      });
      set($('floor-jobs'),jobs.join('\n'));
      paint(large,true);
    }
    function updatePanel(){
      var m=ms(),n=m.night;
      set($('zone-now'),zone);
      set($('task-head'),n&&m.act===1?'工单　'+String(Math.min(NS.modes.nights.completedRows()+1,NS.modes.nights.stepCount())).padStart(2,'0')+' / '+NS.modes.nights.stepCount() : m.boss.on?'应对办法':m.act===5?'撤离':'本班任务');
      var range=site&&destination?(meters<1?'已到达':(path.length?'':'直线 ')+Math.ceil(meters)+' 米'):'';
      set($('task-range'),range);
      var goal=site&&target&&!target.point;
      $('job-pin').hidden=!goal;
      if(goal){
        var s=M.zoneNameAt(site.stand[0],site.stand[1]),where=s===site.name?s:s+'　/　'+site.name;
        set($('job-pin'),where);
      }
      $('night-work').hidden=!(n&&m.act===1&&target);
      if(n&&m.act===1&&target){
        set($('night-work'),target.label);
        var choices=NS.modes.nights.choices(),offer=n.director&&n.director.offer;
        var hints=[];
        if(choices.length>1)hints.push('可分头做 '+choices.length+' 项 · Z 切换');
        if(target.hold)hints.push('长按 E '+target.hold+' 秒');
        if(target.camera)hints.push(target.camera+' 号画面');
        if(target.stealth)hints.push('蹲下 · 关手电');
        if(target.torch)hints.push('T 打开手电');
        if(target.panel==='safe'||target.circuit)hints.push('Q 查记录');
        set($('task-tip'),hints.join('　'));
        var extra=offer&&offer.expires>now()&&!target.optional?'J　'+offer.label+'　'+Math.ceil(offer.expires-now())+' 秒':'';
        set($('task-offer'),extra);
      }else{
        set($('task-tip'),'');set($('task-offer'),'');
      }
      var armor=m.buffs.armor||0;
      set($('guard-count'),armor?'围裙抵挡 × '+armor:'');
      var bag=NS.modes.nights.delivery,items=bag.carried(),cargo='';
      if(items.length){
        cargo=(bag.trolley()?'推车　':'手上　')+items.join('、');
        if(items.includes('冷链箱'))cargo+=n.chillUntil>now()?'　保温 '+Math.ceil(n.chillUntil-now())+' 秒':'　已超温';
        if(NS.net.inMatch()&&NS.net.peerCount())cargo+='　Y 交接';
      }else if(n&&n.cargo.length){
        var other=NS.net.worker(n.carriers[n.cargo[0]]);
        cargo=(other?other.name:'队友')+' 在运送　'+n.cargo[0];
      }
      set($('carry-tag'),cargo);
      document.body.classList.toggle('night-work',!!n&&m.act===1);
      document.body.classList.toggle('in-duel',!!m.boss.on);
      document.body.classList.toggle('in-ride',!!m.scooterOn);
    }
    function drawMini(){
      if(!ms()||!ms().active)return;
      measure();scan();paint(mini,false);
    }
    function frame(stamp,running,miniOn){
      var m=ms(),busy=!running||!m||!m.active||m.scooterOn||G.cctvOpen||G.phoneOpen||G.noteOpen;
      var open=G.rulesOpen&&!busy,live=!busy&&!open&&!G.hide&&!NS.net.isDowned()&&!NS.modes.panelOpen()&&!NS.modes.nights.choosing();
      if(!busy&&(stamp-lastSample>=105||lastSample<0)){
        lastSample=stamp;measure();scan();updatePanel();
        if(miniOn&&!open)paint(mini,false);
        if(open)clipboard();
      }
      var free=live&&document.pointerLockElement!==$('c')&&!host.dragging();
      $('relock').hidden=!free;
      compass(live);nameplates(live);
    }
    return {tick:frame,drawMini:drawMini,plan:function(a,b){return route(host,points,a,b);},
      refresh:function(){lastSample=-99;planKey='';},open:function(help){
        $('rules').dataset.page=help?'help':'map';
        measure();scan();clipboard();
      }
    };
  };
})();
