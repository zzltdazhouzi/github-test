// Real, isolated player profiles. Only negative tests send out-of-order or incomplete requests.
import {browser,assert,until,delay} from './play-client.mjs';
import {info,playStation} from './play-station.mjs';
const week=process.env.NS_CREW_WEEK==='1';
const count=Number(process.env.NS_CREW||2);
const origin=process.env.NS_VERIFY_ORIGIN||'http://127.0.0.1:8168/';
const get=p=>p.read(`(()=>{
  const m=NS.modes.state(),n=m.night;
  return {day:NS.time.state.day,sec:NS.time.state.realSec,hp:m.hp,act:m.act,seq:n?.seq,closed:n?.closed,
    jobs:n?NS.modes.nights.choices():[],cargo:n?.cargo,carriers:n?.carriers,own:n&&NS.modes.nights.delivery.carried(),notes:n?.notes,log:n?.actionLog,wallet:NS.market.wallet(),
    mode:m.mode,peers:NS.net.peerCount(),down:NS.net.isDowned(),pursuit:n?.director?.history?.length,
    proof:m.run?.proof,links:m.run?.links,flags:m.run?.flags,paused:NS.debug.G.paused,
    seen:NS.npc.list().map(a=>a.id).sort(),err:document.querySelector('#err').textContent};
})()`);
async function profiles(n,run,all=[]){
  if(!n)return run(all);
  await browser(async open=>{
    const i=all.length;
    const page=await open(new URL(i?'?art=proxy':'',origin).href);
    await page.send('Emulation.setFocusEmulationEnabled',{enabled:true});
    await page.send('Emulation.setDeviceMetricsOverride',{width:1008,height:660,mobile:false,deviceScaleFactor:1});
    await profiles(n-1,run,[...all,page]);
  });
}
async function together(pages){
  const [host,guest]=pages;
  const everyone=fn=>Promise.all(pages.map(fn));
  const ready=async(p,target,ms=8000)=>until(async()=>{
    assert.deepEqual(p.errors,[]);
    const s=await get(p);
    if(s.err)throw Error(s.err);
    return s.seq===target&&s;
  },'crew seq '+target,ms);
  async function join(p){
    await p.read('NS.net.joinRoom(location.host)');
    await until(()=>p.read('NS.net.isActive()'),'connected client',14000);
  }
  const sites=await host.read('NS.marketData.stations');
  async function active(p,id){
    if(!(await p.pose()).lock){await p.click();await delay(350);}
    const s=await get(p),t=s.jobs.find(o=>o.id===id)||s.jobs[0];
    assert.equal(t?.id,id);
    const loc=sites[t.at];
    await p.walk(...loc.stand,true);
    await p.face(loc.point[0],loc.point[2],-.25);
    await delay(120);
    assert((await p.pose()).prompt?.includes(t.label),JSON.stringify([id,await p.pose()]));
    return t;
  }
  async function use(p,t,s,wait=true){
    if(t.hold){
      await p.key('KeyE',true);
      try{await ready(p,s+1,17000);}finally{await p.key('KeyE',false);}
    }else await p.press('KeyE');
    if(wait)await everyone(g=>ready(g,s+1));
  }
  async function same(){
    const [s,...others]=await everyone(get);
    for(const o of others){
      for(const k of ['day','seq','wallet','cargo','carriers','proof','links','flags','closed','notes','log','act','mode'])assert.deepEqual(o[k],s[k],k);
      assert(Math.abs(s.sec-o.sec)<1.1,JSON.stringify([o.sec,s.sec]));
    }
    console.log('SYNC',s.day,s.seq,s.wallet,'cargo',s.cargo,'crew',s.peers+1,'paused',s.paused);
  }
  async function handover(){
    // Alternate responsibilities, including a complete camera review by a guest.
    const cashier=['apples','ticket','basketB','change','receipt','clockOut','tape','doorTape','meet',
      'shelfA','sampleB','ledger','refund','audit_dr_milk','short','evidence','sealA','stamp','clockCard','relayNote',
      'lamp','key','plan','line_register','line_freezerA','line_paMic','inspect','badge','surge','quiet','archive','dario',
      'receipts','tapeB','backup','routeMap','supplyFood','sealFood','address','cache','seal','counter','learn','callHelp'];
    for(let i=0;i<(week?190:38);i++){
      const world=await host.read(info);
      if(world.night.closed){
        if(!week)assert.equal(world.day,1);
        assert.equal(world.run.history.length,world.day);
        const next=world.day+1;
        await guest.shot('crew-receipt-'+world.day);
        assert(await guest.read('document.getElementById("shift-next").disabled'));
        await host.click('#shift-next');
        await everyone(p=>until(()=>p.read('NS.time.state.day==='+next+'&&NS.modes.state().night?.seq===0'),'next shift',14000));
        await delay(550);await same();
        assert((await get(guest)).proof.includes('副联'));
        if(next===2)assert.equal((await get(guest)).links.clown,-1);
        assert.deepEqual((await get(guest)).proof,world.run.proof);
        assert.equal((await get(guest)).wallet,world.wallet);
        continue;
      }
      if(world.act>1){
        assert(week&&world.day===7&&world.act===2);
        for(const q of [host,guest])if(!(await q.pose()).lock){await q.click();await delay(260);}
        await (await import('./play-finale.mjs')).finale(host,guest);
        await until(()=>guest.read('NS.modes.state().finished&&document.querySelector("#awards").classList.contains("show")'),'guest escape');
        const [r1,r2]=await Promise.all([host,guest].map(q=>q.read('NS.modes.state().run')));
        assert.deepEqual(r1,r2);
        assert.equal(r1.history.length,7);assert.equal(r1.ending.id,'daylight');
        await guest.shot('crew-awards-guest');
        console.log('PASS real host and guest completed seven shifts',r1.ending.id,r1.history.map(j=>j.seconds));
        return;
      }
      const id=world.goals[0].id;
      if(id==='ticket'){
        const seq=world.night.seq;
        assert.deepEqual(world.goals.map(j=>j.id),['ticket','tidy','return']);
        // The guest starts parking a cart while the host takes the shopping list.
        const [ticket,tidy]=await Promise.all([active(host,'ticket'),active(guest,'tidy')]);
        await guest.key('KeyE',true);
        try {
          await delay(660);
          await host.press('KeyE');
          await everyone(g=>ready(g,seq+1));
          await everyone(g=>ready(g,seq+2,5200));
        }finally{await guest.key('KeyE',false);}
        const actions=(await get(host)).log.slice(-2);
        assert.deepEqual(actions.map(a=>a.id),[ticket.id,tidy.id]);
        assert(actions[0].by==='mj'&&actions[1].by!=='mj');
        await same();await guest.shot('crew-simultaneous');
        console.log('PASS concurrent hold and signing across stations');
        continue;
      }
      const p=cashier.includes(id)?guest:host;
      if(!(await p.pose()).lock){await p.click();await delay(360);}
      const {after}=await playStation(p,await p.read(info),sites);
      await everyone(q=>ready(q,after.night.seq));
      await delay(160);await same();
      if(id==='sealFood')assert(after.night.actionLog.find(j=>j.id==='supplyFood').by!=='mj');
      if(id==='meet'){
        assert((await get(guest)).links.rocket>0);
        assert.equal((await get(host)).wallet,world.wallet-1);
        assert.equal(after.night.actionLog.filter(j=>j.id==='tape').length,1);
        assert(after.night.actionLog.find(j=>j.id==='tape').by!=='mj');
        await guest.shot('crew-second-night');
        console.log('PASS crossed to night 2, two camera channels, purchase and trust');
        if(!week)return;
      }
    }
    assert.fail('missing second shift');
  }
  try {
    await host.read('NS.net.createRoom();void 0');
    await until(()=>host.read('NS.net.isActive()&&NS.net.isHost()'),'room');
    await join(guest);
    await until(()=>host.read('NS.net.peerCount()===1'),'host sees guest');
    await host.start();
    await everyoneOf([host,guest],p=>ready(p,0));
    assert((await get(guest)).mode==='nights');
    await guest.read('NS.net.requestNight("card",0);void 0');
    await delay(450);assert.equal((await get(host)).seq,0,'remote hand-in without visiting the station');
    const card=await active(guest,'card');
    await use(guest,card,0,false);
    await ready(guest,1);
    for(const p of pages.slice(2)){await join(p);await ready(p,1);}
    await everyone(p=>until(()=>p.read('NS.net.peerCount()==='+String(pages.length-1)),'all players'));
    await delay(280);await same();
    await guest.read('NS.net.requestNight("card",0);void 0');
    await delay(300);assert.equal((await get(host)).seq,1,'stale intent');
    const picker=pages.at(-1),box=await active(picker,'box');
    assert(box.hold>0);
    await picker.read('NS.net.requestNight("box",1);void 0');
    await delay(300);
    assert.equal((await get(host)).seq,1,'cannot omit the hold');
    await picker.key('KeyE',true);await delay(280);await picker.key('KeyE',false);await delay(450);
    assert.equal((await get(host)).seq,1,'partial hold');
    await use(picker,box,1);
    await same();assert.deepEqual((await get(host)).cargo,['苹果箱']);
    await picker.shot('crew-carry');
    assert.deepEqual((await get(host)).own,[]);
    assert.deepEqual((await get(picker)).own,['苹果箱']);
    await picker.press('KeyY');await delay(300);
    assert.deepEqual((await get(host)).own,[],'handoffs must be local');
    const helper=count===2?host:guest;
    if(!(await helper.pose()).lock){await helper.click();await delay(320);}
    await helper.walk(...sites.stock.stand,true);
    await delay(230);await picker.press('KeyY');
    await until(async()=>(await get(helper)).own.length===1,'handoff');
    await delay(260);await same();
    assert.deepEqual((await get(picker)).own,[]);
    await helper.shot('crew-handoff');
    await picker.read('NS.net.requestNight("@pass",2);void 0');await delay(180);
    assert.deepEqual((await get(helper)).own,['苹果箱'],'no duplicate handoff');
    const fill=await active(helper,'fill');
    await use(helper,fill,2);
    await delay(260);await same();
    assert.equal((await get(host)).wallet,4);
    assert.equal((await get(host)).log.filter(m=>m.id==='fill').length,1);
    await everyone((p,i)=>p.shot('crew-player-'+i));
    assert((await get(host)).seen.length);
    assert.deepEqual((await get(host)).seen,(await get(guest)).seen);
    const latest=await get(host);
    await picker.read('NS.net.requestNight("fill",2);void 0');
    await delay(200);assert.equal(latest.wallet,(await get(host)).wallet);
    if(week||process.env.NS_CREW_FULL==='1')await handover();
    assert(!await guest.read('!!localStorage.getItem("nightshift.v6")'),'host save must not replace the guest campaign');
    await everyone(p=>assert.deepEqual(p.errors,[]));
    console.log('PASS',count,'crew with guest jobs, duplicate rejection, items, NPCs and payroll');
  } catch(e) {
    console.log('FAILED',e.message);
    await everyone(async (p,i)=>{
      const s=await get(p);
      console.log(i,s.day,s.seq,s.jobs.map(j=>j.id),await p.pose(),p.errors.slice(0,2));
      await p.shot('crew-error-'+i);
    });
    throw e;
  }finally{await host.read('NS.net.leaveRoom();void 0').catch(()=>{});}
}
async function everyoneOf(p,op){return Promise.all(p.map(op));}
assert(count>=2&&count<=4);
await profiles(count,together);
