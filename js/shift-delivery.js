/* 七夜货物是工单的一部分。这里仅操作 modes.state().night，货值由 market 结算。 */
(function(){
  'use strict';
  var NS=window.NS,M=NS.marketData;
  NS.attachDelivery=function(st,host){
    var clock=function(){return NS.time.state.realSec;};
    var local=function(){return NS.net.localId();};
    function carried(id){
      var n=st.night;
      if(!n)return [];
      return n.cargo.filter(function(item){return (n.carriers[item]||'mj')===(id||local());});
    }
    function trolley(id){
      var n=st.night;
      return !!(n&&n.cartOwner&&n.cartOwner===(id||local())&&!finished());
    }
    function finished(){var d=st.night.done;return !!(d.sealTool&&d.sealCold&&d.sealFood);}
    function restore(){
      // A resumed LAN game has new connection IDs. The host takes custody until the crew meets again.
      var n=st.night;
      n.carriers={};
      n.cargo.forEach(function(item){n.carriers[item]='mj';});
      if(n.cartOwner||n.done.prep&&st.run.flags.trolley)n.cartOwner='mj';
      if(n.cargo.includes('冷链箱')&&!Number.isFinite(n.chillUntil))n.chillUntil=clock()+38;
      n.transfer=n.transfer||0;
    }
    function message(id,text){
      if(id&&id!=='mj')NS.net.nightReply(id,text);
      else host.toast(text);
    }
    function capacity(id){return trolley(id)?2:1;}
    function nearby(id){
      var src=NS.net.worker(id);
      if(!src||src.hidden||src.downed)return null;
      var qty=carried(id).length;
      if(!qty)return null;
      return NS.net.playersListForAI().filter(function(p){
        return p.id!==id&&!p.downed&&!p.hidden&&carried(p.id).length+qty<=(trolley(id)?2:capacity(p.id))&&
          Math.hypot(src.x-p.x,src.z-p.z)<2.65&&host.clearWalk(src.x,src.z,p.x,p.z,.025,false);
      }).sort(function(a,b){return Math.hypot(src.x-a.x,src.z-a.z)-Math.hypot(src.x-b.x,src.z-b.z);})[0];
    }
    function handoff(id){
      var n=st.night,to=nearby(id);
      if(!n||n.closed||st.act!==1||NS.net.isGuestMatch())return false;
      if(!to){message(id,'请靠近能接货的队友，距离要在 2.6 米内。');return false;}
      var items=carried(id);
      if(!items.length)return false;
      if(n.cartOwner===id)n.cartOwner=to.id;
      items.forEach(function(item){n.carriers[item]=to.id;});
      n.transfer=(n.transfer||0)+1;
      message(id,'已交给 '+NS.net.worker(to.id).name+' · '+items.join('、'));
      message(to.id,'接过了 '+items.join('、'));
      host.A.click();
      host.emit('night:handoff',{from:id,to:to.id,items:items});
      host.saveNight();NS.net.publishState();return true;
    }
    function returnUnattended(){
      var n=st.night;
      if(!n.cargo.length&&!n.cartOwner)return;
      var list=NS.net.playersListForAI().filter(function(p){return !p.downed;});
      if(!list.length)return;
      var ownerIds=new Set(Object.values(n.carriers));
      if(n.cartOwner)ownerIds.add(n.cartOwner);
      ownerIds.forEach(function(id){
        if(list.some(function(p){return p.id===id;}))return;
        var dest=list.slice().sort(function(a,b){return carried(a.id).length-carried(b.id).length;})[0].id;
        if(n.cartOwner===id)n.cartOwner=dest;
        var items=carried(id);
        items.forEach(function(item){n.carriers[item]=dest;});
        n.transfer=(n.transfer||0)+1;
        message(dest,'同事离岗，接手 '+(items.join('、')||'推车'));
      });
    }
    function check(job,id){
      var n=st.night;
      if(job.cargo&&n.cargo.includes(job.cargo))return '已经领过这件货了。';
      if(job.drop&&(!n.cargo.includes(job.drop)||!n.carriers[job.drop]))return '还没领到这件货。';
      if(job.cargo&&carried(id).length>=capacity(id))return '拿不下了，先送手里的货。';
      if(job.drop&&n.carriers[job.drop]!==id){
        var other=NS.net.worker(n.carriers[job.drop]);
        if(!other||other.downed||other.hidden||!NS.modes.nights.near(other,job.at))
          return '等'+(other?other.name:'队友')+'把'+job.drop+'送到这里，或靠近后让对方按 Y 交接。';
      }
      return '';
    }
    function apply(job,id){
      var n=st.night,r=st.run;
      if(job.id==='prep'&&job.flag==='trolley')n.cartOwner=id;
      if(job.cargo){
        n.cargo.push(job.cargo);n.carriers[job.cargo]=id;
        if(job.cargo==='冷链箱'){
          n.chillUntil=clock()+(r.flags.coldPower?62:41);
          n.chillWarned=false;
          message(id,'保温 '+Math.round(n.chillUntil-clock())+' 秒，先去门厅接入冷源。');
        }
      }
      if(job.drop){
        var loaded=n.cargo.indexOf(job.drop);
        if(loaded<0)return;
        n.cargo.splice(loaded,1);
        delete n.carriers[job.drop];
        if(job.drop==='冷链箱'){
          n.deliveredAt=clock();
          r.flags.chilled=n.deliveredAt<=n.chillUntil;
          if(r.flags.chilled){
            r.unlock.icePack=true;
            message(id,'冷链完好，留下一只冰袋，明晚能恢复 20 点心态。');
          }else{
            NS.market.noise(M.stations.exit.stand[0],M.stations.exit.stand[1],13,5,'coldAlarm');
            message(id,'箱温超标，货物隔离。蜂鸣器把附近的人引来了。');
          }
        }
      }
    }
    function available(pending,returns,id){
      var mine=carried(id),full=mine.length>=capacity(id);
      var drop=returns.filter(function(t){return st.night.cargo.includes(t.drop);});
      if(full)return drop;
      // In a team, couriers can pick separate loads. A lone player can put down the first case before taking two more.
      return pending.concat(drop);
    }
    function tick(){
      var n=st.night;
      if(!n||st.act!==1||n.closed||NS.net.isGuestMatch())return;
      returnUnattended();
      if(!n.chillWarned&&n.cargo.includes('冷链箱')&&n.chillUntil-clock()<10){
        n.chillWarned=true;host.A.beep();
        message(n.carriers['冷链箱'],'冷链还剩 10 秒。优先接入门厅冷源。');
      }
    }
    function handle(){
      if(NS.net.isGuestMatch())NS.net.requestNight('@pass',st.night.seq);
      else handoff('mj');
    }
    return {carried:carried,trolley:trolley,check:check,available:available,restore:restore,apply:apply,
      handoff:handoff,handle:handle,tick:tick};
  };
})();
