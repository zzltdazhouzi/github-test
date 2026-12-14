/* 七夜和快速班在同一个房间工作。客机只发当前位置与操作意图，工单、物品和收益都由房主提交。 */
(function(){
  'use strict';
  var NS=window.NS;
  NS.attachCrew=function(session,host,wire){
    var s=session, pending=null, lastRadio=null, request=0, reply=0, received=0;
    function now(){return NS.time.state.realSec;}
    function mode(){return NS.modes.state();}
    function reset(){if(NS.voice)NS.voice.resetLink();pending=null;lastRadio=null;request=reply=received=0;}
    function toHost(kind,id,seq,answer,channel){
      if(!s.matchId||s.isHost)return;
      wire.pose();
      wire.send({t:'interact',kind:kind,id:id,day:NS.time.state.day,seq:seq,answer:answer,channel:channel||0,order:++request,to:s.hostId});
    }
    function begin(id,seq,channel){
      if(s.isHost||!s.matchId)return;
      if(pending&&pending.id===id&&pending.channel===(channel||0))return;
      pending={id:id,seq:seq,channel:channel||0};
      toHost('hold',id,seq,null,channel);
    }
    function finish(id,seq,answer,channel){
      toHost('commit',id,pending&&pending.id===id?pending.seq:seq,answer,channel);
      pending=null;
    }
    function shared(id,hold){
      if(!s.matchId||s.isHost)return false;
      if(hold)begin('@'+id,-1);else finish('@'+id,-1);
      return true;
    }
    function replyTo(id,text,kind,data){
      var peer=s.peers[id];
      if(!s.isHost||!peer)return;
      if (kind==='boost')peer.boostUntil=now()+30;
      if (kind==='supply'&&peer.spent)peer.spent[peer.weapon]=0;
      peer.notice={n:++reply,text:text||'',kind:kind||'',data:data};
    }
    function receive(message){
      if(!message||message.n<=received)return;
      received=message.n;
      if(message.text)host.toast(message.text);
      if(message.kind==='supply')NS.weapons.supply('同事送来的补给');
      if(message.kind==='boost')NS.weapons.overclock(30);
      if(message.kind==='jump' && message.data){
        host.P.x=message.data[0];host.P.z=message.data[1];
        host.A.click();
      }
    }
    function actor(peer){
      return {id:peer.id,x:peer.tx,z:peer.tz,crouch:peer.crouch,flashOn:peer.flashOn,hp:peer.hp};
    }
    function available(peer){
      return !peer.downed && !peer.hidden && !s.failed && !host.G.over && !host.G.paused &&
        mode().active && !mode().finished && !mode().scooterOn && !(mode().night&&mode().night.closed);
    }
    function inReach(peer,obj){
      if(!obj||!obj.pos||!(obj.remoteEnabled?obj.remoteEnabled(peer):obj.enabled()))return false;
      var v=obj.pos, x=peer.tx,z=peer.tz, d=Math.hypot(x-v.x,z-v.z);
      if(obj.shared.indexOf('rocket-')===0&&!NS.Rocket.enabledTonight())return false;
      return d<=(obj.range||2.5)*(obj.rangeMul||1.45)+0.04 &&
        host.clearWalk(x,z,v.x,v.z,0.018,false,Math.min(1.04,Math.max(0,d-0.1)));
    }
    function inspect(peer,id,seq,channel) {
      if(!available(peer)||typeof id!=='string'||id.length>80)return;
      if(id==='@pa')return mode().night&&seq===mode().night.seq&&channel&&peer.channel===channel&&
        NS.modes.nights.near(actor(peer),'cctvDesk')?{pa:true}:null;
      if(id==='@pass')return mode().night&&seq===mode().night.seq?{pass:true}:null;
      if(id==='@trap')return seq===-1&&mode().hasGun&&!peer.channel&&NS.weapons.state().trapsLeft>0 ? {trap:true} : null;
      if(id[0]==='@'){
        var obj=host.sharedInteraction(id.slice(1));
        if(seq!==-1||!inReach(peer,obj))return;
        return {id:id,obj:obj,hold:obj.hold?obj.hold():0};
      }
      var m=mode(), n=m.night, api=NS.modes.nights;
      if(!n||m.act!==1||!Number.isSafeInteger(seq)||seq<0||seq>n.seq)return;
      // A clock-in from another station does not cancel a validated hold. New
      // requests still have to start against the current host revision.
      if(n.seq!==seq&&(!peer.holding||peer.holding.id!==id||peer.holding.seq!==seq))return;
      var a=actor(peer),job=api.choices(a).concat(api.extras(a)).find(function(t){return t.id===id;});
      if(!job||!api.near(a,job.at)||api.conditions(job,a))return;
      if(job.camera && (channel!==job.camera||peer.channel!==channel))return;
      return {id:id,job:job,hold:job.camera?1.4:job.hold||0};
    }
    function handle(peer,msg){
      if((mode().night&&msg.day!==NS.time.state.day)||!Number.isSafeInteger(msg.order)||msg.order<=(peer.order||0))return;
      peer.order=msg.order;
      var op=inspect(peer,msg.id,msg.seq,msg.channel);
      if(msg.kind==='hold'){
        peer.holding=op && op.hold>0 && (msg.channel||peer.press) ?
          {id:msg.id,seq:msg.seq,channel:msg.channel||0,at:now()} : null;
        return;
      }
      var hold=peer.holding;
      peer.holding=null;
      if(!op){replyTo(peer.id,'操作已过期或距离太远，请靠近再试。');return;}
      if(op.hold>0 && (!hold||hold.id!==msg.id||hold.seq!==msg.seq||hold.channel!==(msg.channel||0)||
          now()-hold.at+0.085<op.hold)){
        replyTo(peer.id,'长按被打断，请重新按住 E。');return;
      }
      if(op.pa){NS.modes.nights.broadcast(actor(peer),msg.channel);return;}
      if(op.pass){NS.modes.nights.delivery.handoff(peer.id);return;}
      if(op.trap){
        if(NS.weapons.placeTrap(actor(peer)))replyTo(peer.id,'奶渍已经铺好');
        wire.publish();return;
      }
      if(op.obj){
        var fn=op.obj.remote||op.obj.done||op.obj.act;
        if(fn)fn(actor(peer));
        wire.publish();
        return;
      }
      var api=NS.modes.nights,a=actor(peer);
      var before=mode().night.seq;
      if(api.perform(a,msg.id,before,msg.answer,msg.channel)&&mode().night.seq===before+1){
        replyTo(peer.id,'已完成 · '+op.job.label);
      }
    }
    function pose(){
      var channel=host.G.cctvOpen?host.G.cctvChannel:0,press=host.holdingE();
      if(pending&&(pending.channel?pending.channel!==channel:!press))pending=null;
      return {flash:!!host.G.flashOn,channel:channel,press:press,hold:pending?pending.id:null};
    }
    function updatePeer(p,m){
      p.flashOn=!!m.flash; p.channel=Number.isInteger(m.channel)?m.channel:0; p.press=!!m.press;
      p.sampleAt=now();
      var h=p.holding;
      if(h && (m.hold!==h.id||(h.channel?p.channel!==h.channel:!p.press)||!inspect(p,h.id,h.seq,h.channel)))p.holding=null;
      if(!p.downed&&!p.hidden)host.openDoors(p.tx,p.tz);
    }
    function validate(){
      Object.values(s.peers).forEach(function(peer){
        if(peer.holding&&(!available(peer)||now()-peer.sampleAt>0.85))peer.holding=null;
      });
    }
    // 只复制可观察状态。客户机不重建导演、不结算奖励，也不能用自己的位置重跑商店逻辑。
    function store(){
      var W=host.W,G=host.G;
      return {voices:NS.voice.speaking(),gear:NS.weapons.gearSnapshot(),front:G.doorOpen,goods:NS.market.network(),rocket:NS.Rocket.network(),fixtures:NS.npc.netFixtures(),
        doors:W.marketDoors.map(function(d){return (d.open?1:0)|(d.manual?2:0)|(d.locked?4:0);}),
        fridges:W.fridgeDoors.map(function(d){return +d.open;}),
        lockers:W.lockers.map(function(d){return +d.open;}),
        cams:W.camHeads.map(function(c){return c.i;}),
        micro:G.microState,remain:G.microT,oden:G.odenOn,water:G.waterOn,stall:W.stallDoor.open,can:G.canOut,
        rest:G.restLight,light:G.lightsOff,blackout:G.blackout,rear:G.rearState,radio:host.A.radioPlaying()};
    }
    function applyStore(d){
      var W=host.W,G=host.G;
      NS.market.applyNetwork(d.goods);
      NS.voice.listen(d.voices);
      G.doorOpen=!!d.front;
      if(d.gear)NS.weapons.applyGear(d.gear);NS.Rocket.applyNetwork(d.rocket);
      NS.npc.applyFixtures(d.fixtures);
      W.marketDoors.forEach(function(door,i){
        var mask=d.doors[i];
        door.open=!!(mask&1);door.manual=!!(mask&2);door.locked=!!(mask&4);
        if(door.open)door.until=now()+0.28;
      });
      W.fridgeDoors.forEach(function(door,i){door.open=!!d.fridges[i];});
      W.lockers.forEach(function(door,i){door.open=!!d.lockers[i];});
      W.camHeads.forEach(function(c,i){if(Number.isInteger(d.cams[i])&&c.i!==d.cams[i])W.setCam(c.idx,d.cams[i]);});
      G.microState=d.micro;G.microT=d.remain;W.micro.open=d.micro===1;
      G.odenOn=d.oden;G.waterOn=d.water;W.stallDoor.open=!!d.stall;
      W.can.visible=G.canOut=d.can;G.restLight=d.rest;G.blackout=d.blackout;G.rearState=d.rear;
      if(G.lightsOff!==d.light){
        G.lightsOff=d.light;W.lever.position.y=d.light?1.46:1.6;
        W.switchLed.color.setHex(d.light?0xff3b30:0x35d07f);
      }
      if(d.radio !== lastRadio){
        lastRadio=d.radio;
        if(d.radio&&!host.A.radioPlaying())host.A.radioOn(G.cold?'eerie':'mellow');
        else if(!d.radio&&host.A.radioPlaying())host.A.radioOff();
      }
    }


    return {store:store,applyStore:applyStore,reset:reset,begin:begin,finish:finish,shared:shared,reply:replyTo,receive:receive,
      available:available,handle:handle,pose:pose,updatePeer:updatePeer,validate:validate};
  };
})();
