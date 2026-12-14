/* No debug actions. UI launch, real movement, aim via relative mouse input, E holds, number keys and human-visible choices. */
import {browser,until,delay,assert} from './play-client.mjs';
const stop=Number(process.env.NS_LAST_NIGHT || 7);
import {info,route,playStation} from './play-station.mjs';
async function play(p){
  const {read,click,shot}=p;
  const state=()=>read(info);
  await shot('lobby');
  await p.start();
  await until(()=>read('!!NS.modes.state().night'),'night start');
  await delay(600);await shot('night-1-entry');
  const sites=await read('NS.marketData.stations');
  let oldDay=0;
  for(let i=0;i<190;i++){
    await p.ready();
    const s=await state();
    assert.equal(s.err,'');
    assert.deepEqual(p.errors,[]);
    if(s.day!==oldDay){
      console.log('NIGHT',s.day,'seed',s.run.seed,s.wallet,s.run.proof,s.run.links);
      assert.equal(s.day,oldDay+1);
      assert.equal(s.run.history.length,oldDay);
      oldDay=s.day;
    }
    if(s.night.closed){
      assert(!await read('document.getElementById("shift-close").hidden'));
      await delay(420);await shot('night-'+s.day+'-receipt');
      assert.equal((await state()).time,s.time,'clock frozen on handover');
      console.log('HANDOVER',s.day,s.time,s.wallet,s.run.history.at(-1),'events',s.night.director.history.map(e=>e.id+'←'+e.cause).join(' '));
      assert.equal(await read('NS.time.formatClock(NS.time.state.shiftMin)'), '06:00');
      assert(s.night.director.history.length<=22);
      if(s.day===1){assert(s.night.director.history.some(f=>f.id==='lost'));assert(!s.night.director.entered.guard);}
      if(s.day===4)assert.equal(s.night.circuit,3);
      if(s.day>=stop)return;
      await click('#shift-next');await delay(580);
      const ns=await state();
      assert.equal(ns.day,s.day+1);assert.equal(ns.wallet,s.wallet);
      assert.deepEqual(ns.run.proof,s.run.proof);
      assert.deepEqual(ns.run.links,s.run.links);
      continue;
    }
    if(s.act!==1){assert.equal(s.day,7);return finale(p);}
    const optional=process.env.NS_SIDETRIP==='1';
    if(optional){
      const available=await read('NS.modes.nights.extras()');
      const extra=available.find(t=>/^stub[234]$/.test(t.id)||t.id==='outfit');
      if(extra){
        let selected=false;
        for(let i=0;i<=available.length+1;i++){
          await p.press('KeyJ');
          if(await read('NS.modes.nights.focus().id')===extra.id){selected=true;break;}
        }
        assert(selected,'side job navigation');
        const {after}=await playStation(p,{...s,goals:[extra]},sites);
        if(extra.id==='outfit'){
          assert.equal(after.wallet,s.wallet-5);
          assert(after.run.unlock[extra.options[0].unlock]);
        }else assert(after.run.unlock[extra.id]);
        continue;
      }
    }
    const {t,after}=await playStation(p,s,sites);
    if(t.id==='dario'&&optional)assert(after.run.unlock.backupCard);
    if(t.id==='sealCold'){
      if(s.run.flags.trolley)assert.equal(s.night.cargo.length,2);
      assert(after.night.deliveredAt>=s.time&&after.night.deliveredAt<=after.time);
      assert.equal(after.run.flags.chilled,after.night.deliveredAt<=s.night.chillUntil);
      assert.equal(!!after.run.unlock.icePack,after.run.flags.chilled);
      console.log('COLD CHAIN',after.run.flags.chilled,after.time.toFixed(2),s.night.chillUntil.toFixed(2));
    }
    if(process.env.NS_NO_RELOAD!=='1'&&(t.id==='box'||t.id==='fit')){
      await p.load();
      await click('#continue-night');await delay(650);
      const restored=await state();
      assert.equal(restored.day,s.day);assert.equal(restored.night.seq,after.night.seq);
      assert.deepEqual(restored.night.cargo,after.night.cargo);assert.equal(restored.wallet,after.wallet);
      assert.deepEqual(restored.run,after.run);
      console.log('  reloaded from lobby at',t.id);
    }
  }
  assert.fail('action budget');
}
async function finale(p){
  await (await import('./play-finale.mjs')).finale(p);
  const run=await p.read('NS.modes.state().run');
  assert(run.ending);assert.equal(run.history.length,7);
  if(route==='receipts')assert.equal(run.ending.id,'daylight');
  if(route==='cash')assert.equal(run.ending.id,'promoted');
  if(process.env.NS_SIDETRIP==='1')assert(await p.read('NS.modes.state().boss.usedCard'));
  const album=await p.read('JSON.parse(localStorage.getItem("nightshift.v6.album"))');
  assert(album.found.includes(run.ending.id));
  assert.equal(album.seconds,run.history.reduce((sum,h)=>sum+h.seconds,0));
  await p.click('#daybook summary');await delay(250);
  assert(await p.read('document.getElementById("daybook").open&&document.querySelectorAll("#daybook li").length===7'));
  await p.shot('night-7-workbook');
  console.log('ENDING',run.ending.id,run.history.map(h=>h.seconds),'seconds',album.seconds);
}
await browser(async open=>{
  const p=await open();
  try{await play(p);assert.deepEqual(p.errors,[]);console.log('PASS',route,stop);}
  catch(error){console.log('FAIL',error.stack,await p.pose(),p.errors);await p.shot('failed');throw error;}
});
