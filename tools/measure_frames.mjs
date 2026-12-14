// A local performance sample, not an FPS promise. Keep the browser, machine and window size constant.
import {browser,delay,assert} from './play-client.mjs';
const origin=process.env.NS_VERIFY_ORIGIN||'http://127.0.0.1:8168/';
const span=Math.max(2000,Number(process.env.NS_FRAME_SAMPLE_MS)||4500);
const pages=process.env.NS_FRAME_BOTH==='1'?['models','proxy']:['models'];
for(const mode of pages)await browser(async open=>{
  const u=new URL(origin);u.searchParams.set('seed','671101');
  if(mode==='proxy')u.searchParams.set('art','proxy');
  const p=await open(u.href);
  const {read,shot,walk,face}=p;
  await p.start();
  async function measure(label){
    await delay(1300);
    const report=await read('('+function(span){
      const r=NS.debug.renderer,gl=r.getContext();
      return new Promise(resolve=>{
        const gaps=[],draw=[],tris=[];let start,last;
        function collect(now){
          if(!start)start=now;
          if(last)gaps.push(now-last);
          last=now;draw.push(r.info.render.calls);tris.push(r.info.render.triangles);
          if(now-start<span){requestAnimationFrame(collect);return;}
          const mid=(v,q=.5)=>Math.round(10*v.sort((a,b)=>a-b)[Math.floor(q*(v.length-1))])/10;
          resolve({width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,preset:NS.debug.SET.qual,
            fps:Math.round(gaps.length*10000/(now-start))/10,p50ms:mid(gaps),p95ms:mid(gaps,.95),
            long:gaps.filter(dt=>dt>50).length,frames:gaps.length,drawCalls:mid(draw),triangles:mid(tris),
            geometries:r.info.memory.geometries,textures:r.info.memory.textures,webglLost:gl.isContextLost()});
        }
        requestAnimationFrame(collect);
      });
    }+')('+span+')');
    console.log(mode,label,JSON.stringify(report));
    assert(!report.webglLost&&report.frames>2&&report.drawCalls>0&&report.triangles>1000);
    assert.deepEqual(p.errors,[]);
    await shot(mode+'-'+label);
  }
  await measure('entrance');
  await walk(-13,11.3);await face(-8,2,-.145);await measure('cashier');
  await walk(17.8,1.5);await face(-10,1.5,-.075);await measure('aisle');
  await walk(7,13.4);await face(7,11.9,-.22);await measure('service');
});
