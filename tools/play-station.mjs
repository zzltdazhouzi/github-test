/* Shared first-person inputs for every shift and multiplayer hand-off. */
import {until,delay,assert} from './play-client.mjs';
export const route=process.env.NS_ROUTE || 'receipts';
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
export const info='(()=>{const m=NS.modes.state();return {day:NS.time.state.day,time:NS.time.state.realSec,act:m.act,hp:m.hp,night:m.night,run:m.run,wallet:NS.market.wallet(),goals:NS.modes.nights.choices(),err:document.querySelector("#err").textContent}})()';
export async function playStation(p,s,sites){
  const {read,press,shot,walk,face,key}=p, state=()=>read(info);
  let t=s.goals[0];
  if(s.run.flags.trolley&&s.night.done.supplyCold&&!s.night.done.supplyTool&&s.night.cargo.length===1){
    t=s.goals.find(o=>o.id==='supplyTool');assert(t,'a second trolley slot must be available');await press('KeyZ');
  }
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
  if(t.optional)await shot('night-'+s.day+'-'+t.id+'-before');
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
    if(t.id==='tape'){
      await press('KeyF');
      const alarm=await until(async()=>(await state()).night.pa,'PA lure',4000);
      assert.equal(alarm.channel,3);
      await press('Digit4');await press('KeyF');await delay(240);
      assert.deepEqual((await state()).night.pa,alarm,'shared cooldown');
    }
    await press('Digit'+t.camera);await press('Space');
    assert.equal((await state()).night.seq,s.night.seq,'still syncing');
    await until(()=>read('document.getElementById("shift-tape").textContent.includes("空格 留证")'),'review footage',5500);
    await shot('night-'+s.day+'-monitor-'+t.camera);await press('Space');await delay(200);await press('KeyE');
  }
  await delay(170);
  await until(()=>read('NS.modes.state().night.seq>'+s.night.seq),'confirmation for '+t.id,3000);
  const after=await state();
  assert.equal(after.night.seq,s.night.seq+1,t.id);
  if(['box','mop','claim','trip','badge','safe','sealFood','kit'].includes(t.id))await shot('night-'+s.day+'-'+t.id);
  return {t,after};
}
