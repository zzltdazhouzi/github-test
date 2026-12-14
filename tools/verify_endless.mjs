// Play through timed waves using only walking, hiding, regular clicks and shopping.
import {browser,delay,assert,until} from './play-client.mjs';
import {duel} from './play-finale.mjs';

await browser(async open=>{
  const p=await open(),{shot,read,press,key,click,walk,face}=p;
  const info=()=>read('(()=>{let m=NS.modes.state();return{mode:m.mode,wave:m.endless.wave,phase:m.endless.phase,left:m.endless.left,affix:m.endless.affix?.id,hp:m.hp,boss:m.boss.on,gear:m.hasGun,snacks:NS.market.wallet(),hidden:!!NS.debug.G.hide,armour:m.buffs.armor,traps:NS.weapons.state().trapsLeft,clock:NS.time.state.realSec}})()');
  const limit=Number(process.env.NS_WAVES||3);
  const wait=async (fn,label,ms=12000)=>until(async()=>{await p.ready();return fn(await info());},label,ms,120);
  try{
    await p.start('[data-mode=endless]');
    for(let wave=1;wave<=limit;wave++){
      const state=await info();console.log('START',JSON.stringify(state));
      assert.equal(state.mode,'endless');assert.equal(state.wave,wave);assert(state.gear);
      assert(state.left>=70&&state.left<=75&&state.affix);
      await shot('endless-'+wave+'-entry');
      if(state.boss){
        assert.equal(wave%3,0);
        await duel(p,null,true);
      }else{
        assert(wave%3!==0);
        assert(!state.hidden);
        await walk(-13,11.3,true);await face(-13,12.6);
        await press('KeyF');
        await wait(s=>s.hidden,'take cover');
        await shot('endless-'+wave+'-cover');
        await wait(s=>s.left<53,'watch a patrol',62000);
        if((await info()).hidden)await press('KeyF');
        await wait(s=>!s.hidden,'leave cover');
        await walk(-13,-10.6,true);
        await walk(17.8,1.5,true);
        await walk(7,13.4,true);await face(7,11.9);
        await press('KeyF');
        await wait(s=>s.hidden,'service counter');
        await wait(s=>s.left<9,'last patrol',110000);
        if((await info()).hidden)await press('KeyF');
        await wait(s=>!s.hidden,'leave counter');
        await face(4,10);
        await wait(s=>s.phase==='shop','75s complete',32000);
        assert((await info()).clock-state.clock>73,'wave did not run its full duration');
      }
      const shop=await info();console.log('SHOP',JSON.stringify(shop));
      assert.equal(shop.phase,'shop');assert(shop.hp>0);
      await shot('endless-'+wave+'-shop');
      await wait(s=>s.left<shop.left-.4,'shop clock counts down',6000);
      if(wave===1){
        assert(shop.snacks>=3);
        await click('[data-id="heal"]');await delay(180);
        const healed=await info();
        assert.equal(healed.snacks,shop.snacks-3);assert.equal(healed.hp,100);
        assert.equal(healed.armour,shop.armour+1);
      }else if(shop.snacks>=2){
        await read('document.querySelector(".shop-buy[data-id=trap]").scrollIntoView({block:"center"})');
        await delay(180);await click('.shop-buy[data-id=trap]');await delay(200);
        const stocked=await info();
        assert.equal(stocked.snacks,shop.snacks-2);
        assert.equal(stocked.traps,shop.traps+2);
      }
      await click('#shop-skip');await wait(s=>s.phase==='extract','extract screen');
      await shot('endless-'+wave+'-extract');
      if(wave<limit){
        await click('#extract-stay');
        await wait(s=>s.wave===wave+1&&s.phase==='combat','next wave');
      }else{
        await click('#extract-go');await key('KeyW',true);
        try{
          await until(()=>read('NS.modes.state().finished'),'boarded scooter',42000);
        }finally{await key('KeyW',false);}
        assert(await read('document.querySelector("#awards").classList.contains("show")'));
        assert.equal(Number(await read('localStorage.getItem("nightshift.bestWave")')),wave);
        assert.equal(await read('localStorage.getItem("nightshift.v6")'),null);
        await shot('endless-awards');
      }
    }
    assert.deepEqual(p.errors,[]);
    console.log('PASS',limit,'timed waves, cover, shop and scooter');
  }catch(e){console.log('FAILED',e.message,await info(),await p.pose(),p.errors);await shot('endless-failure');throw e;}
});
