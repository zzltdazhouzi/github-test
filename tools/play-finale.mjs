// Final shift and five-act regression: no teleport, no healing shortcut and no debug combat actions.
import {assert,until,delay} from './play-client.mjs';

export async function duel(p,partner,endless=false) {
  const {key,click,read,press,face,shot}=p;
  const status=()=>read(`(()=>{
    const a=NS.npc.get('clown'),m=NS.modes.state(),b=m.boss,w=NS.weapons.state(),D=NS.debug,P=D.P;
    const near=(x,z)=>D.clearWalk(P.x,P.z,x,z,.32,false);
    const clearances=Array.from({length:16},(_,i)=>{
      const yaw=i*Math.PI/8, s=Math.sin(yaw),c=Math.cos(yaw);
      let d=0;
      while(d<6&&near(P.x+s*(d+.25),P.z+c*(d+.25)))d+=.25;
      return [s,c,d];
    });
    return {x:a.x,z:a.z,d:Math.hypot(P.x-a.x,P.z-a.z),see:D.clearWalk(P.x,P.z,a.x,a.z,.02,false,.08),
      mag:w.mag,reload:w.reloading,reserve:w.reserve,hp:m.hp,act:m.act,px:P.x,pz:P.z,b,clearances,time:NS.time.state.realSec};
  })()`);
  const phases=new Set(), shown=new Set();
  let last='',flipped=false,shots=0,lastFire=-5,lastAvoid=-1,lastSeen=0;
  async function run(s,dx,dz,seconds){
    await face(s.px+dx,s.pz+dz);
    await key('ShiftLeft',true);await key('KeyW',true);
    try{await delay(seconds*1000);}finally{await key('KeyW',false);await key('ShiftLeft',false);}
  }
  for(let i=0;i<930;i++){
    await p.ready();
    const s=await status(), b=s.b;
    phases.add(b.phase);
    if(s.act===5)break;
    if(endless&&b.surrendered){
      assert.equal(await read('NS.modes.state().endless.phase'),'shop');
      break;
    }
    if(b.action==='line')assert(b.mark.len>=1.1,'a blocked lane must not be advertised');
    if(b.serial!==last){
      last=b.serial;
      console.log('  duel',s.time.toFixed(1),'P'+b.phase,b.hp,b.action,'hp',s.hp,'range',s.d.toFixed(1),'ammo',s.mag,s.reserve);
      if(!shown.has(b.action)){
        shown.add(b.action);await face(s.x,s.z,-.28);await shot('boss-'+b.phase+'-'+b.action);
      }
    }
    if(b.shield){
      assert.equal(b.phase,2);assert.equal(b.hp,Math.round(b.maxHp*2/3));
      if(s.mag<4&&!s.reload)await press('KeyR');
      const bowl=await read('NS.marketData.stations.bowl');
      const lifter=partner||p;
      if(partner){
        assert.equal(b.team,2);assert.equal(b.maxHp,487);
        await Promise.all([p.walk(...bowl.stand,true),partner.walk(...bowl.stand,true)]);
      }else await p.walk(...bowl.stand,true);
      await lifter.face(bowl.point[0],bowl.point[2],-.37);await lifter.shot('boss-2-noodles');
      assert.match((await lifter.pose()).prompt||'',/掀翻大碗/);
      await lifter.press('KeyE');await delay(120);
      if(partner)await until(()=>read('NS.modes.state().boss.broken'),'guest flipped the bowl',3000);
      flipped=true;
      assert(await read('NS.modes.state().boss.broken&&!NS.market.domainOn()'));
      continue;
    }
    if(b.mark && ['line','soup','blast'].includes(b.action) && lastAvoid!==b.serial){
      lastAvoid=b.serial;
      const m=b.mark;
      const best=s.clearances.map(([x,z,d])=>{
        d=Math.min(d,b.action==='blast'?5.3:2.55);
        const dx=s.px+d*x-m.x,dz=s.pz+d*z-m.z;
        const away=b.action==='line'?Math.abs(m.dx*dz-m.dz*dx):Math.hypot(dx,dz);
        return {x,z,d,score:away-.12*d};
      }).sort((a,b)=>b.score-a.score)[0];
      if(best.d>0.4)await run(s,best.x,best.z,Math.max(.16,best.d/5));
      continue;
    }
    if(s.see)lastSeen=s.time;
    if(s.mag<2&&!s.reload&&s.reserve>0&&(b.action!=='rest'||s.mag===0)){await press('KeyR');await delay(140);continue;}
    if(b.action==='rest'&&s.see&&s.d<6.7&&!s.reload&&s.mag>0&&b.volley<2&&s.time>lastFire+.82){
      await face(s.x,s.z,-Math.atan2(.56,s.d));
      await delay(45);await click();lastFire=s.time;shots++;await delay(220);
    }else if((s.d>6.45||(!s.see&&s.time-lastSeen>1.4)||s.d>3.5&&b.phase===3)&&!b.mark){
      if(!s.see&&s.time-lastSeen>4){
        const near=await read('(()=>{const [x,z]='+JSON.stringify([s.x,s.z])+';return Object.values(NS.debug.WP).filter(pt=>!NS.debug.collides(...pt)).sort((a,b)=>Math.hypot(a[0]-x,a[1]-z)-Math.hypot(b[0]-x,b[1]-z))[0]})()');
        if(near)await p.walk(...near,true);
        lastSeen=s.time;
      }else await run(s,s.x-s.px,s.z-s.pz,.26);
    }else{
      await face(s.x,s.z,-.16);await delay(115);
    }
  }
  const b=await read('NS.modes.state().boss');
  assert.deepEqual(Array.from(phases),[1,2,3]);assert(flipped);assert(b.broken&&b.surrendered);
  assert(b.openings>=5&&b.cycles>=4);
  assert(shots>3);
  console.log('SURRENDER',shots,'clicks after',b.cycles,'attacks',b.openings,'openings');
}
export async function finale(p,partner) {
  const {read,shot,press,interact,walk,face,pose,key}=p;
  const routeOpen=async id=>{const route=await read('(()=>{const D=NS.debug;return D.guide.plan([D.P.x,D.P.z],NS.marketData.stations.'+id+'.stand)})()');assert(route.length,id+' wayfinding after unlocking');};
  if(partner){
    await Promise.all([walk(-7.1,-11.1,true),partner.interact([-7.1,-11.1],[-7.1,-12],/撬开/,'NS.modes.state().cageOpen',true)]);
    assert(await read('NS.modes.state().cageOpen'));
  }else await interact([-7.1,-11.1],[-7.1,-12],/撬开/,'NS.modes.state().cageOpen',true);
  await routeOpen('cageGun');
  await interact([-7.1,-13.5],[-7.1,-15],/抄起/);await shot('night-7-cage');
  if(partner){
    await until(()=>partner.read('NS.modes.state().hasGun'),'both clients equipped',4000);
    await Promise.all([walk(-13,11.3,true),partner.walk(12,10.0,true)]);
  }else await walk(-13,11.3,true);
  await face(-13,12.6);
  if((await pose()).hp<60){await press('KeyF');await delay(5900);await press('KeyF');await face(-13,12.6);}
  assert.match((await pose()).prompt||'',/对质/);await press('KeyE');await delay(200);
  assert(await read('NS.modes.state().boss.on'));
  await walk(-7.3,10.0,true);
  await duel(p,partner);
  assert(await read('NS.modes.state().hasKey'));await shot('night-7-key');
  await walk(0,14.1,true);await face(0,15.9);
  assert.match((await pose()).prompt||'',/正门|踹开/);
  await press('KeyE');await delay(400);
  await routeOpen('scooter');
  await p.go(0,17.6);await p.go(1.45,17.8);await face(3.2,17.9);
  assert.match((await pose()).prompt,/跨上/);
  await press('KeyE');await key('KeyW',true);
  try{
    await delay(1500);await shot('night-7-ride');
    await until(()=>read('NS.modes.state().finished'),'finish',30000);
  }finally{await key('KeyW',false);}
  await delay(900);await shot('night-7-ending');
  assert(await read('document.querySelector("#awards").classList.contains("show")'));
  assert((await pose()).hp>0);
  console.log('NATURAL FINISH',await pose());
}
