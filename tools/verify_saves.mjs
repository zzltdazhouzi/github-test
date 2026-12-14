// Exercise the real lobby, work interactions and isolated browser storage. No synthetic success checkpoints.
import {browser,assert,until,delay} from './play-client.mjs';
import {playStation,info} from './play-station.mjs';
await browser(async open=>{
  const p=await open();
  const {read,press,click,shot,load}=p;
  const current=()=>read('NS.modes.nights.readSave()');
  const start=()=>read('JSON.parse(localStorage.getItem("nightshift.v6"))?.data?.mode?.night?.seq');
  try{
    await p.start();await delay(290);
    const c=await current();
    if(!c)console.log('start failure',await read('document.getElementById("shift-save").textContent'),p.errors);
    assert.equal(c?.mode.night.seq,0);
    const sites=await read('NS.marketData.stations');
    for(let i=0;i<3;i++){
      await playStation(p,await read(info),sites);
      await until(async()=>await start()===i+1,'save '+(i+1),3000);
    }
    const filled=await current();
    assert.equal(filled.mode.night.seq,3);
    assert.equal(filled.rocket.snacks,4);
    assert.deepEqual(filled.mode.night.cargo,[]);
    assert.deepEqual(filled.mode.night.done,{card:true,box:true,fill:true});
    const errors=await read('('+function(){
      const k='nightshift.v6',a=localStorage.getItem(k),b=localStorage.getItem(k+'.prev');
      const read=()=>NS.modes.nights.readSave();
      const results={};
      function expectPrevious(id,record){
        localStorage.setItem(k,record);
        const c=read();
        results[id]=c?.mode.night.seq===2&&c?.mode.night.cargo[0]==='苹果箱'&&c?.rocket.snacks===2;
      }
      const bad={
        unknown:r=>r.format=12,
        clock:r=>r.data.time.day=9,
        hp:r=>r.data.mode.hp=null,
        duplicate:r=>r.data.mode.night.cargo.push('苹果箱','苹果箱'),
        phase:r=>r.data.mode.act=5,
        money:r=>r.data.rocket.snacks=-1,
        room:r=>r.data.P.x=49,
        work:r=>delete r.data.mode.night.director.entered,
        truncatedInventory:r=>delete r.data.market.items,
        agents:r=>r.data.npc.agents={},
        history:r=>r.data.mode.run.history.push({}),
        terminal:r=>r.data.mode.night.notes=[null]
      };
      for(const [id,fn]of Object.entries(bad)){
        const r=JSON.parse(a);delete r.check;fn(r);
        expectPrevious(id,JSON.stringify(r));
      }
      const altered=JSON.parse(a);altered.data.mode.run.proof.push('坏数据');
      expectPrevious('checksum',JSON.stringify(altered));
      expectPrevious('partial',a.slice(0,-32));
      localStorage.setItem(k+'.prev','{}');results.bothInvalid=read()===null;
      const old=JSON.parse(a);delete old.check;old.data.mode.night.page=0;
      localStorage.setItem(k,JSON.stringify(old));results.rebase=read()?.mode.night.page===3;
      localStorage.setItem(k,a);localStorage.setItem(k+'.prev',b);
      return results;
    }+')()');
    console.log('Recovery',JSON.stringify(errors));
    assert(Object.values(errors).every(Boolean));
    await read('localStorage.setItem("nightshift.v6","{")');
    await load();await shot('recovery-menu');await click('#continue-night');await delay(480);
    const restored=await read(info);
    assert.equal(restored.night.seq,2);
    assert.equal(restored.wallet,2);
    assert.deepEqual(restored.night.cargo,['苹果箱']);
    assert.equal(restored.goals[0].id,'fill');
    await playStation(p,restored,sites);
    assert.equal((await current()).rocket.snacks,4);
    assert.equal((await current()).mode.night.actionLog.filter(v=>v.id==='fill').length,1);
    await load();await click('#gobtn');await delay(150);
    assert.equal(await start(),3);
    assert(!await read('NS.modes.isActive()'));
    await click('#continue-night');await delay(390);
    assert.equal((await read(info)).night.seq,3);
    // Simulate a full browser quota for one real operation. In-memory progress should still be playable.
    await read('window.nativeSet=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw new DOMException("full","QuotaExceededError")};void 0');
    await playStation(p,await read(info),sites);
    assert.equal((await read(info)).night.seq,4);
    assert.equal((await current()).mode.night.seq,3);
    assert(await read('document.getElementById("shift-save").textContent.includes("不可用")'));
    await read('Storage.prototype.setItem=window.nativeSet;void 0');
    await playStation(p,await read(info),sites);
    assert.equal((await current()).mode.night.seq,5);
    await shot('recovered');
    assert.deepEqual(p.errors,[]);
    console.log('PASS backup, no double pay, consent to replace, corrupt records, old job ordering, quota and retry');
  }catch(e){console.log('FAIL',e.message,p.errors);await shot('failed');throw e;}
});
