// Numeric and line-of-sight invariants. Actual keyboard and pointer flows live in verify_quick / verify_nights.
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {readFileSync} from 'node:fs';
const script=f=>String(readFileSync(new URL('../js/'+f+'.js',import.meta.url)));
function simulation(team=1, flags={},links={}) {
  let tm=0,domain=false,kills=0,blocked=false;
  const victims=[];
  const a={x:0,z:0,path:null,radius:.3};
  const players=Array.from({length:team},(_,i)=>({x:.2*i,z:3,id:i?'p'+i:'mj'}));
  const st={boss:{},endless:{},buffs:{armor:0},run:{flags,links}};
  const M={spawns:{},zoneAt(){},spots:{cashier:[0,0],bossStand:[0,0]},stations:{cart:{stand:[0,0]}}};
  const NS={marketData:M,audio:{},npc:{get(){return null;}},market:{startDomain(){domain=true;}}};
  runInNewContext(script('boss'),{window:{NS}});
  const cues=[];
  const host={A:{beep(){}},playersList:()=>players,P:players[0],now:()=>tm,clearWalk:()=>!blocked,sub(){},toast(){},
    damageTarget(id){victims.push(id);},emit(k,d){if(k==='boss:cue')cues.push(d);}};
  const fight=NS.attachBoss(st,host,{spawn:()=>a,finish:()=>{kills++;st.boss.on=false;},hud(){},task(){}});
  fight.begin(1);
  const advance=dt=>{
    const end=tm+dt;
    while(tm<end-1e-7){
      const inc=Math.min(0.025,end-tm);tm+=inc;
      fight.tick(a,{time:tm},inc,()=>{}, {dist:(a,x,z)=>Math.hypot(a.x-x,a.z-z),face(){}});
    }
  };
  const hit=(id)=>fight.hit(a,{slime:1,damage:1e6,remotePlayer:id});
  return {st,b:st.boss,players,advance,hit,cues,victims,shield:()=>domain,block:()=>{blocked=true;},kills:()=>kills,
    until(act){for(let i=0;i<500;i++){if(st.boss.action===act)return;advance(.025);}assert.fail('no '+act);},
    break(){assert(domain);domain=false;fight.broken();}};
}
const face=simulation();
face.players[0].z=.22;
face.until('line');
assert(face.b.mark.z< -1.7,'step back before winding up');
const lock=JSON.stringify(face.b.mark);
face.players[0].x=4;face.advance(1.3);
assert.equal(JSON.stringify(face.b.mark),lock,'warning must not track a sidestepping player');
const solo=simulation();
assert.equal(solo.b.hp,420);
for(let i=0;i<70;i++)solo.hit();
assert.equal(solo.b.hp,420);
solo.until('line');assert(solo.b.mark.len>3);
solo.advance(1.62);assert.equal(solo.victims.length,0);
solo.players[0].x=3;
solo.until('rest');assert.equal(solo.victims.length,0);
for(let i=0;i<50;i++)solo.hit();
assert.equal(solo.b.hp,366);
solo.advance(.45);solo.hit();assert.equal(solo.b.hp,312);
solo.advance(.56);solo.until('rest');solo.hit();assert.equal(solo.b.hp,280);assert(solo.shield());
for(let i=0;i<100;i++){solo.hit('p'+(i%3+1));solo.advance(.5);}
assert.equal(solo.b.hp,280);assert.equal(solo.b.phase,2);assert(solo.shield());
solo.break();assert(solo.b.broken);
for(let i=0;i<2;i++){solo.advance(.61);solo.hit();}
assert.equal(solo.b.phase,3);assert.equal(solo.b.hp,140);
solo.until('blast');
const n=solo.victims.length;solo.advance(2.05);assert.equal(solo.victims.length,n);
solo.st.run.unlock={backupCard:true};
solo.advance(.46);
assert.equal(solo.victims.length,n,'the spare ID interrupts the first broadcast');
assert.equal(solo.b.usedCard,true);
solo.until('blast');solo.advance(2.45);
assert.equal(solo.victims.length,n+1,'spare ID is single use');
solo.until('blast');solo.advance(2.05);
solo.block();solo.advance(.46);assert.equal(solo.victims.length,n+1,'counter shelving blocks shock damage');
assert(solo.cues.some(v=>v.action==='soup'));
const multi=simulation(4,{guardCall:true},{guard:3});
assert.equal(multi.st.buffs.armor,2);
assert(multi.b.hp>420&&multi.b.hp<630);
multi.players[2].downed=true;multi.players[3].hidden=true;
multi.until('rest');assert(!multi.victims.includes('p2')&&!multi.victims.includes('p3'));
const hp=multi.b.hp;
for(let j=0;j<6;j++)multi.hit('p1');
multi.hit('p2');multi.hit('p3');
assert.equal(hp-multi.b.hp,162,'each player can contribute, multi-pellet hits still count once');
const blocked=simulation();
blocked.block();blocked.advance(10);assert.equal(blocked.b.cycles,0);
const endings={marketData:{}};
runInNewContext(script('night-book'),{window:{NS:endings}});
const found=new Set();
for (const flags of [{},{shared:true},{shared:true,union:true},{silence:true},{engineer:true}]){
  found.add(endings.nightBook.ending({proof:['副联','重号订单'],links:{duck:3,guard:3},flags,unlock:{dario:true}}).id);
}
assert.equal(found.size,5);
console.log('OK  boss telegraphs, volley caps, shield held 50s, phase boundaries, shielding by cover, four-player scaling and five endings');
