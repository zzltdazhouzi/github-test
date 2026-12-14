/* No debug actions. UI launch, real movement, aim via relative mouse input, E holds, number keys and human-visible choices. */
import {browser,until,delay,assert} from './play-client.mjs';
const stop=Number(process.env.NS_LAST_NIGHT || 7);
const route=process.env.NS_ROUTE || 'receipts';
const choices={receipts:{receipt:1,meet:1,refund:1,payroll:1,plan:1,badgeChoice:1,release:1,prep:1,cache:1,callHelp:1},
  cash:{receipt:2,meet:2,refund:2,payroll:3,plan:2,badgeChoice:2,release:3,prep:2,cache:2,callHelp:2}};
function answer(t,notes) {
  if(t.id==='change'){
    const nums=Array.from(t.question.matchAll(/¥(\d+)/g),m=>Number(m[1]));
    return t.options.findIndex(o=>o.text==='找 ¥'+(nums[2]-nums[0]-nums[1]))+1;
  }
  if(t.id==='temp')return 2;
  if(t.id==='stamp')return t.options.findIndex(o=>notes.some(l=>l.text.includes('盖红印的是'+o.text)))+1;
  if(t.id==='short')return t.options.findIndex(o=>notes.some(l=>l.text.includes(o.text+' · 0 箱')))+1;
  return choices[route][t.id]||1;
}
const info='(()=>{const m=NS.modes.state();return {day:NS.time.state.day,time:NS.time.state.realSec,act:m.act,hp:m.hp,night:m.night,run:m.run,wallet:NS.market.wallet(),goals:NS.modes.nights.choices(),err:document.querySelector("#err").textContent}})()';
async function play(p){
  const {read,press,click,shot,walk,face,key}=p;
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
      console.log('NIGHT',s.day,s.wallet,s.run.proof,s.run.links);
      assert.equal(s.day,oldDay+1);
      assert.equal(s.run.history.length,oldDay);
      oldDay=s.day;
    }
    if(s.night.closed){
      assert(!await read('document.getElementById("shift-close").hidden'));
      await delay(420);await shot('night-'+s.day+'-receipt');
      assert.equal((await state()).time,s.time,'clock frozen on handover');
      console.log('HANDOVER',s.day,s.time,s.wallet,s.run.history.at(-1),'events',s.night.director.history.map(e=>e.id+'←'+e.cause).join(' '));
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
    let t=s.goals[0];
    assert(t,'no active goal');
    if(t.circuit) {
      const seq=s.night.notes.find(l=>l.text.includes('分路恢复顺序')).text.split('：')[1].split(' → ');
      t=s.goals.find(v=>v.label.endsWith(seq[s.night.circuit]));
    }
    const {point,stand}=sites[t.at];
    console.log(' ',s.time.toFixed(1),s.hp,t.id,t.at,t.label);
    if((t.torch||t.stealth)&&!!await read('NS.debug.G.flashOn')!==!!t.torch)await press('KeyT');
    await walk(...stand);
    if(t.stealth)await key('ControlLeft',true);
    await face(point[0],point[2],Math.max(-.8,Math.atan2(point[1]-1.6,Math.hypot(stand[0]-point[0],stand[1]-point[2]))));
    await delay(100);
    assert((await p.pose()).prompt?.includes(t.label),JSON.stringify({t,pose:await p.pose()}));
    if(t.hold){
      await key('KeyE',true);
      try{await until(async()=>{await p.ready();return read('NS.modes.state().night.seq>'+s.night.seq)},'complete '+t.id,14500,40)}
      finally{await key('KeyE',false)}
    }else await press('KeyE');
    if(t.stealth)await key('ControlLeft',false);
    if(t.panel){
      await delay(180);await shot('night-'+s.day+'-'+t.id);
      const screen=()=>read('document.getElementById("shift-screen").textContent');
      assert.equal(await read('document.getElementById("shift-terminal").hidden'),false);
      const notes=s.night.notes.map(o=>o.text).join('\n');
      if(t.panel==='scale'){
        const goal=Number((await read('document.getElementById("shift-question").textContent')).match(/(\d+) 克/)[1]);
        let diff=goal-Math.round(parseFloat(await screen())*1000);
        while(diff){const big=Math.abs(diff)>=100;await press('Digit'+(big?(diff>0?2:1):(diff>0?4:3)));diff-=Math.sign(diff)*(big?100:25);}
        assert.equal(Math.round(parseFloat(await screen())*1000),goal);
      }else if(t.panel==='safe'){
        const value=t.id==='code'?'67'+notes.match(/067 \/ (\d+)/)[1]:notes.match(/23:(\d+)/)[1]+notes.match(/00:(\d+)，签名/)[1];
        for(const digit of value)await press('Digit'+digit);
      }else if(t.panel==='relay'){
        const status=await read('Array.from(document.querySelectorAll("#shift-screen span"),k=>k.textContent)');
        let value=status.reduce((v,k,i)=>v+(k.includes('亮')?1<<i:0),0);
        const masks=status.map(k=>['①','②','③'].reduce((v,ch,j)=>v+(k.includes(ch)?1<<j:0),0));
        const solve=Array.from({length:8},(_,i)=>i).find(at=>masks.reduce((v,x,i)=>at&(1<<i)?v^x:v,value)===7);
        assert(Number.isInteger(solve));
        for(let i=0;i<3;i++)if(solve&(1<<i))await press('Digit'+(i+1));
        assert(!(await screen()).includes('灭'));
      }
      await press('Space');
    }

    if(t.options){
      await delay(240);await shot('night-'+s.day+'-'+t.id);
      assert.equal(await read('document.getElementById("shift-terminal").hidden'),false);
      const num=answer(t,s.night.notes);assert(num);
      if(t.id==='change'){
        await press('Digit'+(num%3+1));await delay(200);
        const bad=await state();assert.equal(bad.night.seq,s.night.seq);assert.equal(bad.wallet,s.wallet);
        await press('KeyE');
      }
      await press('Digit'+num);
    }
    if(t.camera){
      assert(await read('NS.debug.G.cctvOpen'));
      await press('Digit3');
      assert.equal((await state()).night.seq,s.night.seq,'wrong camera cannot supply evidence');
      await press('Digit'+t.camera);await press('Space');
      assert.equal((await state()).night.seq,s.night.seq,'still syncing');
      await until(()=>read('document.getElementById("shift-tape").textContent.includes("空格 留证")'),'review footage',5500);
      await shot('night-'+s.day+'-monitor-'+t.camera);await press('Space');await delay(200);await press('KeyE');
    }
    await delay(170);
    const after=await state();
    assert.equal(after.night.seq,s.night.seq+1,t.id);
    if(['box','mop','claim','trip','badge','safe','sealFood','kit'].includes(t.id))await shot('night-'+s.day+'-'+t.id);
    if(t.id==='box'||t.id==='fit'){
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
async function finale(p){ return (await import('./play-finale.mjs')).finale(p); }
await browser(async open=>{
  const p=await open();
  try{await play(p);assert.deepEqual(p.errors,[]);console.log('PASS',route,stop);}
  catch(error){console.log('FAIL',error.stack,await p.pose(),p.errors);await p.shot('failed');throw error;}
});
