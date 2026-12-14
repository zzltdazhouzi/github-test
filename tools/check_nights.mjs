/* 离线规则回归。完整键鼠通关在 verify_nights.mjs，不能用这些样本替代。 */
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const w={};
const ctx=vm.createContext({window:w,console});
for (const f of ['core/event-bus','core/time-system','market-data','night-book','night-events']){
  vm.runInContext(readFileSync(new URL('../js/'+f+'.js',import.meta.url),'utf8'),ctx,{filename:f});
}
const {marketData:M,nightBook:book,nightEvents:E}=w.NS;
const variations=[null,...Array.from({length:7},()=>new Set())];
for(let seed=0;seed<512;seed++){
  const run={flags:{borrowed:seed%2===0},seed};
  for(let day=1;day<=7;day++){
    const pages=book.schedule(day,run,{}), rows=pages.flat();
    assert.deepEqual(pages,book.schedule(day,run,{}));
    assert(rows.length>=5);
    assert.equal(new Set(rows.map(t=>t.id)).size,rows.length);
    assert.equal(rows.filter(t=>t.close).length,day===7?0:1);
    assert.equal(rows.filter(t=>t.finale).length,day===7?1:0);
    assert(rows.at(-1)[day===7?'finale':'close']);
    const cargo=new Set();
    for(const t of rows){
      assert(M.stations[t.at],'night '+day+': '+t.id+' missing '+t.at);
      assert(Number.isFinite(t.hold)&&t.hold>=0);
      if(t.camera)assert(t.camera>=1&&t.camera<=9);
      if(t.cargo){assert(!cargo.has(t.cargo));cargo.add(t.cargo);}
      if(t.drop)assert(cargo.delete(t.drop));
      if(t.options){
        assert(t.options.length>=2&&t.options.length<=4);
        assert(t.options.some(o=>!o.wrong&&!o.cost),'must always be affordable');
        if(t.options.some(o=>o.wrong))assert.equal(t.options.filter(o=>!o.wrong).length,1);
      }
    }
    assert.equal(cargo.size,0);
    if(day===3){const samples=rows.filter(t=>t.audit);assert.equal(samples.filter(t=>t.missing===t.audit).length,1);}
    if(day===4)assert.equal(rows.filter(t=>t.circuit).map(t=>t.circuit).join(','),'1,2,3');
    // Complete all parallel work in varying orders. A join may never hide work.
    const done={};
    let at=0;
    for(let i=0;i<rows.length;i++){
      const pending=book.offers(day,pages,done,at);
      assert(pending.length,'blocked on day '+day+' page '+at);
      assert(!pending.some(t=>done[t.id]));
      for(const t of pending){
        if(t.id==='short')assert(rows.filter(r=>r.audit).every(a=>done[a.id]));
        if(t.id==='change')assert(done.basketA&&done.basketB);
        if(t.id==='fit')assert(done.lamp&&done.key&&done.meter&&done.plan);
        if(t.id==='callHelp')assert(done.learn&&done.kit&&done.lastLocker);
        if(t.id==='receipt')assert(done.change&&done.returnBin&&done.docket);
        if(t.id==='clockOut'||t.id==='break')assert.equal(i,rows.length-1);
      }
      const t=pending[(seed+i*13)%pending.length];
      done[t.id]=true;
      while(at<pages.length&&pages[at].every(k=>done[k.id]))at++;
    }
    assert.equal(at,pages.length);
    variations[day].add(JSON.stringify(rows));
  }
}
for(const i of [1,2,3,4,5])assert(variations[i].size>=2,'no variation for night '+i);
console.log('OK  512 seeds × 7 shifts: valid stations, affordable decisions, inventory and handover');
const c={time:26,day:6,progress:.43,age:26,idle:7,go:'exit',load:1,balance:2,lost:4,down:false,flags:{trusted:true},
  knows:{},links:{rocket:1},evidence:4,zones:['warehouse','entrance'],players:2,split:true,busy:false,pressure:0.5,
  cast:['ironman','thanos','strange','guard','duck','clown'],alert:false,quiet:false,dark:false,broken:'light',
  locked:false,troubled:true,evidenceRoom:false,revolt:true,cooling:0,read:true};
const rule=id=>[E.rules.find(r=>r.id===id)];
let x=E.fresh(232,0);
assert.equal(E.choose(c,x,rule('audit')),null,'no alert without noise');
x.signals.commotion={by:'cart',until:31};
let selected=E.choose(c,x,rule('audit'));
assert.equal(selected.id,'audit');
E.credit(selected,c,x);
assert.equal(x.history.at(-1).cause,'cart');
x.signals.commotion={by:'item',until:99};
assert.equal(E.choose(c,x,rule('audit')),null,'cooldown');
assert.equal(E.choose({...c,time:71},x,rule('audit')).id,'audit');
assert.equal(E.choose({...c,time:71,down:true},x,rule('audit')),null);
assert.equal(E.choose({...c,time:71,pressure:0.95},x,rule('audit')),null);
assert.equal(E.choose({...c,time:71,day:7},x),null);
assert.equal(E.choose({...c,time:71,players:0},x),null);
x.signals.command={by:'ironman',until:80};
assert.equal(E.choose(c,x,rule('override')).id,'override');
assert.equal(E.choose({...c,knows:{bypass:1}},x,rule('override')),null);
x.groups.other=90;
assert.equal(E.choose(c,x),null,'mutual exclusion, maximum two active groups');
x=E.fresh(979,0);
const sequence=seed=>{
  const state=E.fresh(seed,0);
  for(let i=0;i<400;i++){
    const world={...c,time:i*1.5};
    const r=E.choose(world,state);
    if(r)E.credit(r,world,state);
  }
  for(const [id,n] of Object.entries(state.counts))assert(n<=rule(id)[0].cap);
  assert(state.history.length<=22);
  return state.history.map(h=>h.id).join(',');
};
assert.equal(sequence(19),sequence(19));
assert(new Set(Array.from({length:50},(_,i)=>sequence(i))).size>8);
console.log('OK  event selection, causes, pressure limits, cooldowns, budget, relationship bypass and deterministic seeds');
// Six in-game hours can pass between jobs. Real-time timers must not accelerate or run during a pause.
const time=w.NS.time;
time.restore({day:5});
let fired=0;
time.scheduleGame(20,()=>fired++);
for(let i=0;i<160;i++){
  const f=time.tick(.05,{progress:.8});
  time.runTimers(f);
}
time.runTimers(time.tick(40,{paused:true,progress:.8}));
assert.equal(fired,0);
assert(Math.abs(time.state.realSec-8)<1e-6);
assert(time.state.shiftMin>30&&time.state.shiftMin<60);
time.runTimers(time.tick(13,{progress:.8}));
assert.equal(fired,1);
for(let i=0;i<1600;i++)time.tick(1,{progress:.95});
assert.equal(time.formatClock(time.state.shiftMin),'05:59');
time.endShift();
assert.equal(time.formatClock(time.state.shiftMin),'06:00');
console.log('OK  shift clock tracks work while movement, warnings and recovery keep real seconds');
