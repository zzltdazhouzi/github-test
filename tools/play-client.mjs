// Local Chromium test client. Reads telemetry and issues keyboard and pointer input only.
import {spawn} from 'node:child_process';
import {existsSync,readFileSync,mkdtempSync,rmSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
export {delay,assert};
export async function until(test,label,ms=15000,poll=60) {
  const end=Date.now()+ms;
  do { const value=await test(); if(value) return value; await delay(poll); } while(Date.now()<end);
  throw Error('timeout: '+label);
}
export async function browser(run){
  const bin=[process.env.NS_VERIFY_BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/chromium','/usr/bin/google-chrome'].find(x=>x&&existsSync(x));
  assert(bin,'Set NS_VERIFY_BROWSER');
  const dir=mkdtempSync(path.join(tmpdir(),'market67-v6-'));
  const p=spawn(bin,['--headless=new','--enable-unsafe-swiftshader','--no-first-run','--disable-extensions','--disable-background-networking','--disable-renderer-backgrounding','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--remote-debugging-port=0','--window-size=1440,900','--user-data-dir='+dir,'about:blank'],{stdio:'ignore',windowsHide:true});
  const done=new Promise(r=>p.once('exit',r)),sockets=[];
  try {
    const f=path.join(dir,'DevToolsActivePort');
    const dev='http://127.0.0.1:'+await until(()=>{
      try {const [port,path]=readFileSync(f,'utf8').trim().split(/\r?\n/);return path&&/^\d+$/.test(port)&&port;}
      catch(e){if(!['ENOENT','EBUSY','EACCES'].includes(e.code))throw e;}
    },'browser port');
    async function page(origin=process.env.NS_VERIFY_ORIGIN||'http://127.0.0.1:8168/'){
      const target=await fetch(dev+'/json/new?about:blank',{method:'PUT'}).then(r=>r.json());
      const ws=new WebSocket(target.webSocketDebuggerUrl);
      sockets.push(ws);
      await new Promise((res,rej)=>{ws.onopen=res; ws.onerror=rej;});
      let n=0;
      const queue=new Map(),errors=[];
      ws.onmessage=({data})=>{
        const m=JSON.parse(data);
        if(m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);
        const item=queue.get(m.id);
        if(!item) return;
        queue.delete(m.id); clearTimeout(item.timer);
        if(m.error) item.rej(Error(m.error.message)); else item.res(m.result);
      };
      const send=(method,params={})=>new Promise((res,rej)=>{
        const id=++n;
        const timer=setTimeout(()=>{queue.delete(id);rej(Error('CDP '+method));},40000);
        queue.set(id,{timer,res,rej}); ws.send(JSON.stringify({id,method,params}));
      });
      async function read(expression){
        const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
        if(r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
        return r.result.value;
      }
      const key=(code,down)=>send('Input.dispatchKeyEvent',{code,type:down?'rawKeyDown':'keyUp'});
      async function press(code){await key(code,true);await key(code,false)}
      async function click(sel='#c'){
        const [x,y]=await read('(()=>{const b=document.querySelector('+JSON.stringify(sel)+').getBoundingClientRect();return [b.x+b.width/2,b.y+b.height/2]})()');
        for(const type of ['mousePressed','mouseReleased']) await send('Input.dispatchMouseEvent',{type,button:'left',x,y,clickCount:1});
      }
      async function shot(name){
        if(!process.env.NS_SHOTS)return;
        mkdirSync(process.env.NS_SHOTS,{recursive:true});
        const r=await send('Page.captureScreenshot',{format:'jpeg',quality:91,fromSurface:true});
        writeFileSync(path.join(process.env.NS_SHOTS,name+'.jpg'),Buffer.from(r.data,'base64'));
      }
      async function load(){
        await send('Page.navigate',{url:origin});
        await until(()=>read('!!window.NS?.debug && document.readyState==="complete"'),'game scripts '+origin,60000);
        await delay(350);
      }
      await send('Runtime.enable');
      await send('Page.bringToFront');
      await load();
      async function start(selector){
        if(selector) await click(selector);
        await click('#gobtn');await press('KeyE');
        await until(()=>read('NS.modes.isActive()'),'start');
        await delay(230);
      }
      const close=async()=>{const response=await fetch(dev+'/json/close/'+target.id);assert(response.ok);ws.close();};
      const api={close,send,errors,read,key,press,click,shot,load,start};
      return Object.assign(api,controls(api));
    }
    await run(page);
  }finally{
    // Chromium on Windows may still be writing the isolated profile after the main process exits.
    const open=sockets.find(s=>s.readyState===1);
    if(open)open.send(JSON.stringify({id:2147483646,method:'Browser.close'}));
    if(open)await Promise.race([done,delay(2400)]);
    for(const s of sockets)s.close();
    if(p.exitCode===null&&p.signalCode===null)p.kill();
    await Promise.race([done,delay(3000)]);
    assert.equal(path.dirname(dir),path.resolve(tmpdir()));
    assert(/^market67-v6-[a-zA-Z0-9]+$/.test(path.basename(dir)));
    for(let i=0;i<18;i++){
      try{rmSync(dir,{recursive:true,force:true});break;}
      catch(e){if(i===17||!['EPERM','EACCES','EBUSY','ENOTEMPTY'].includes(e.code))throw e;await delay(180+i*80);}
    }
  }
}
function controls({read,click,key,press,errors}){
  const pose=()=>read('(({x,z,yaw,pitch})=>({x,z,yaw,pitch,paused:NS.debug.G.paused,over:NS.debug.G.over,lock:!!document.pointerLockElement,hp:NS.modes.state().hp,prompt:NS.debug.find("E"),time:NS.time.state.realSec}))(NS.debug.P)');
  async function ready(){
    assert.deepEqual(errors,[]);
    let s=await pose();
    if(s.over) throw Error('run ended '+JSON.stringify(s));
    if(s.paused){await click('#resumebtn');await delay(220);s=await pose();}
    return s;
  }
  const delta=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
  async function face(x,z,pitch=-0.11){
    const s=await ready();
    const dx=-Math.round(delta(Math.atan2(s.x-x,s.z-z),s.yaw)/0.0023);
    const dy=Math.round((s.pitch-pitch)/0.0023);
    // Pointer lock consumes movementX/Y, not absolute viewport coordinates.
    const steps=Math.max(1,Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))/78));
    await read('(()=>{const dx='+dx+',dy='+dy+',n='+steps+';for(let i=0;i<n;i++)document.dispatchEvent(new MouseEvent("mousemove",{movementX:Math.round(dx*(i+1)/n)-Math.round(dx*i/n),movementY:Math.round(dy*(i+1)/n)-Math.round(dy*i/n),bubbles:true}));})()');
  }
  async function go(x,z,tol=0.145){
    let last=Infinity,stuck=0;
    for(let i=0;i<9;i++){
      const s=await ready(),d=Math.hypot(x-s.x,z-s.z);
      if(d<tol)return;
      await face(x,z);
      if((await read('NS.debug.find("E")')||'').match(/(推开|打开|开门).*(后仓|卫生间)|后仓.*推开/)){
        await press('KeyE');await delay(300);
      }
      // Low frame rates can overshoot a short step. Take the same precision step as a player.
      const fine=d<.66;
      if(fine)await key('ControlRight',true);
      let t=Date.now(),best=d;
      await key('KeyW',true);
      try {
        while(true){
          const u=await pose(),left=Math.hypot(x-u.x,z-u.z);
          if(u.paused||u.over||left<tol||left>best+.035||Date.now()-t>580)break;
          if(left<best-.03){best=left;t=Date.now();}
          if(Math.abs(delta(Math.atan2(u.x-x,u.z-z),u.yaw))>0.10)break;
          await delay(10);
        }
      } finally{await key('KeyW',false);if(fine)await key('ControlRight',false);}
      const u=await pose();
      if(Math.hypot(x-u.x,z-u.z)>last-.02)stuck++; else stuck=0;
      last=Math.hypot(x-u.x,z-u.z);
      if(stuck>=2) {
        if(/开门|推开/.test(u.prompt)){await press('KeyE');await delay(300);}
        else throw Error('blocked '+JSON.stringify({x,z,u}));
      }
    }
    const s=await pose();assert(Math.hypot(x-s.x,z-s.z)<tol,JSON.stringify({x,z,s}));
  }
  async function walk(x,z,run=false){
    const route=await read('('+plan.toString()+')('+x+','+z+')');
    assert(route,'No route '+JSON.stringify({from:await pose(),x,z}));
    if(run)await key('ShiftLeft',true);
    try{
      for(const [a,b] of route) await go(a,b,0.11);
    } finally{if(run)await key('ShiftLeft',false);}
  }
  async function interact(at,look,what,holdUntil,run=false){
    await walk(...at,run); await face(...look);
    const s=await pose();console.log(Math.round(s.time)+'s',s.hp,s.prompt);
    assert.match(s.prompt||'',what);
    if(!holdUntil)await press('KeyE');
    else{
      await key('KeyE',true);
      try {await until(async()=>{await ready();return read(holdUntil)},'hold '+what,18000,38);}
      finally{await key('KeyE',false);}
    }
    await delay(90);
  }
  return {pose,ready,face,go,walk,interact};
}
// Plan a route with the actual player's clearance. Do not move or modify the player.
function plan(x,z){
  const D=window.NS.debug,P=D.P,from=[P.x,P.z],to=[x,z];
  const clear=(a,b,r=.335)=>D.clearWalk(...a,...b,r,true,0,true);
  if(clear(from,to))return [to];
  const points=D.WN.map(k=>D.WP[k]);
  const near=p=>points.map((v,i)=>[i,Math.hypot(v[0]-p[0],v[1]-p[1])]).filter(([i])=>clear(p,points[i],.32)).sort((a,b)=>a[1]-b[1]).slice(0,6);
  const a=near(from),b=near(to);
  let best=Infinity,path;
  for(const [u]of a)for(const [v]of b){
    const ids=D.findPath(u,v,{radius:.32,avoidLockedDoors:true});
    if(u!==v&&!ids.length)continue;
    const steps=[from,points[u],...ids.map(i=>points[i]),to];
    let len=0;
    for(let i=1;i<steps.length;i++)len+=Math.hypot(steps[i][0]-steps[i-1][0],steps[i][1]-steps[i-1][1]);
    if(len<best){best=len;path=steps;}
  }
  if(!path)return null;
  const out=[];
  for(let i=0;i<path.length-1;){
    let j=path.length-1;
    while(j>i+1&&!clear(path[i],path[j],.395))j--;
    out.push(path[j]);i=j;
  }
  return out;
}
