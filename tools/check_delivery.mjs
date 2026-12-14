// Cross-check ownership without a renderer. Browser tests exercise the same transitions on the wire.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';

const script=readFileSync(new URL('../js/shift-delivery.js',import.meta.url),'utf8');
function crew(coldPower){
  const state={realSec:17},noise=[],events=[],messages=[];
  const players=[{id:'mj',x:0,z:3,name:'甲'},{id:'two',x:1,z:4,name:'乙'},{id:'new',x:6,z:4,name:'丙'}];
  let visible=true,saves=0,sends=0,guest=false;
  const st={act:1,night:{cargo:[],carriers:{},done:{}},run:{flags:{coldPower},unlock:{}}};
  const NS={time:{state},marketData:{stations:{exit:{stand:[3,8]}}},market:{noise(...args){noise.push(args);}},
    modes:{nights:{near:p=>p.x===3&&p.z===8}},net:{
      localId:()=>guest?'two':'mj',worker:id=>players.find(p=>p.id===id),isGuestMatch:()=>guest,
      playersListForAI:()=>players,nightReply:(id,msg)=>messages.push([id,msg]),publishState:()=>sends++
    }};
  runInNewContext(script,{window:{NS}});
  const cargo=NS.attachDelivery(st,{clearWalk:()=>visible,saveNight:()=>saves++,A:{beep(){},click(){}},
    emit:(name,e)=>events.push({name,e}),toast:msg=>messages.push(['mj',msg])});
  return {cargo,st,noise,events,state,messages,players,visible:v=>visible=v,client:v=>guest=v,saves:()=>saves,sends:()=>sends};
}
const cold={cargo:'冷链箱'},tool={cargo:'维修箱'},food={cargo:'干粮箱'},dock={drop:'冷链箱',at:'exit'};
const cart={id:'prep',flag:'trolley'};
const a=crew(false),c=a.cargo;
assert(c.check(dock,'mj'));
c.apply(cold,'mj');
assert.equal(a.st.night.chillUntil,58);
assert(c.check(food,'mj'));
assert(c.check(cold,'two'),'no duplicate');
c.apply({drop:'干粮箱'},'two');
assert.deepEqual(c.carried('mj'),['冷链箱']);
assert(c.check(dock,'two'),'worker at door may not teleport freight');
a.visible(false);assert.equal(c.handoff('mj'),false);
a.visible(true);a.players[1].hidden=true;assert.equal(c.handoff('mj'),false);
a.players[1].hidden=false;a.client(true);assert.equal(c.handoff('mj'),false);
a.client(false);assert.equal(c.handoff('mj'),true);
assert.equal(a.events[0].name,'night:handoff');
assert.equal(a.saves(),1);assert.equal(a.sends(),1);
assert.equal(c.check(dock,'two'),'');
a.players[1].x=3;a.players[1].z=8;assert.equal(c.check(dock,'mj'),'','courier at dock may be helped');
a.state.realSec=49;c.tick();c.tick();
assert.equal(a.messages.filter(m=>m[1].includes('还剩')).length,1);
a.state.realSec=58.1;c.apply(dock,'two');
assert.equal(a.st.run.flags.chilled,false);assert(!a.st.run.unlock.icePack);
assert.equal(a.noise[0].at(-1),'coldAlarm');
const b=crew(true),d=b.cargo;
d.apply(cart,'mj');d.apply(tool,'mj');
assert.equal(d.check(cold,'mj'),'');d.apply(cold,'mj');
assert(d.check(food,'mj'));assert.equal(d.available([food],[dock],'mj')[0],dock);
assert.equal(b.st.night.chillUntil,79);
assert(d.handoff('mj'));assert(d.trolley('two'));
b.players[1].downed=true;d.tick();
assert.equal(d.carried('mj').length,2);assert(d.trolley('mj'));
d.apply(food,'new');b.players.pop();d.tick();
assert.equal(d.carried('mj').length,3,'do not lose items even after two departures');
assert.equal(new Set(d.carried('mj')).size,3);
b.st.night.carriers['冷链箱']='defunct-id';b.st.night.cartOwner='defunct-id';
d.restore();assert.equal(d.carried('mj').length,3);assert(d.trolley('mj'));assert.equal(b.st.night.chillUntil,79);
b.state.realSec=79;d.apply(dock,'mj');
assert.equal(b.st.run.flags.chilled,true);assert(b.st.run.unlock.icePack);assert(!b.noise.length);
b.st.night.done={sealTool:true,sealFood:true,sealCold:true};assert(!d.trolley('mj'));
console.log('OK  custody, distance, wall and drop checks, two departures, cart, cold deadlines, restore, warning, alarm and ice pack');
