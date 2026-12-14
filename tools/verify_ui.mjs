/* Public controls only. Check layout in desktop WebView and compact window sizes. */
import {browser,assert,delay,until} from './play-client.mjs';
const screens=[[1440,900],[1024,660],[800,600]];
await browser(async open=>{
  const p=await open();
  const {read,shot,press,click}=p;
  async function size([width,height]){
    await p.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await delay(390);
  }
  async function layout(selectors,inside=[]){
    const regions=await read('('+function(s){
      const result={},outside=[];
      for(let key of s){
        const item=document.querySelector(key);
        if(!item)throw Error('missing '+key);
        const b=item.getBoundingClientRect();
        if(b.width&&b.height){
          if(b.left<-.5||b.top<-.5||b.right>innerWidth+.5||b.bottom>innerHeight+.5)outside.push(key);
          result[key]=[b.left,b.top,b.right,b.bottom];
        }
      }
      return {outside,result};
    }+')('+JSON.stringify(selectors)+')');
    const boxes=Object.entries(regions.result);
    assert.deepEqual(regions.outside,[],'overflow '+JSON.stringify(regions));
    for(const [i,[a,rect]] of boxes.entries())for(const [b,other]of boxes.slice(i+1)){
      if(inside.includes(a)||inside.includes(b))continue;
      const [l,t,r,d]=rect,[x,y,u,v]=other;
      assert(l>=u||x>=r||t>=v||y>=d,'overlap '+a+' and '+b+' '+JSON.stringify(regions));
    }
  }
  try{
    assert(await read('[...document.styleSheets].some(s=>s.href?.endsWith("assets/ui/shift.css")&&s.cssRules.length>40)'));
    for(const dims of screens){
      await size(dims);await shot('lobby-'+dims[0]);
      await layout(['#start h1','#start-intro','.mode-group','#gobtn','#team-panel']);
    }
    await size(screens[0]);
    await click('#team-panel summary');await delay(350);
    assert(await read('document.querySelector("#btn-lan-create").getBoundingClientRect().width>0'));
    await shot('team');await click('#team-panel summary');
    await p.start();await delay(480);
    for(const dims of screens){
      await size(dims);
      await shot('floor-'+dims[0]);
      await layout(['#clock','#clocksub','#zone-now','#minimap','#tasks','#toasts','#hp-hud','#keys','#snack','#coach']);
      await press('Tab');await delay(280);
      await shot('map-'+dims[0]);
      assert(await read('NS.debug.G.rulesOpen&&document.querySelector("#floor-goal").textContent.includes("工牌")'));
      await layout(['#floor-map','#floor-layout section','#rules header']);
      assert(await read('document.querySelector("#rules").scrollHeight<=document.querySelector("#rules").clientHeight+1'));
      await press('KeyH');await delay(220);
      await shot('help-'+dims[0]);await layout(['#floor-help','#rules header']);
      await press('KeyH');await delay(120);
      assert(!await read('NS.debug.G.rulesOpen'));
    }
    await press('KeyN');assert(!await read('document.querySelector("#minimap").offsetWidth'));
    await press('KeyN');await press('KeyQ');await delay(190);await shot('phone');
    assert(await read('NS.debug.G.phoneOpen'));await press('KeyQ');
    await press('KeyP');await delay(140);assert(!await read('document.querySelector("#coach").classList.contains("on")'));
    const coverage=await read('('+function(){
      const D=NS.debug,sites=NS.marketData.stations,out=[],start=[D.P.x,D.P.z];
      for(const [id,station]of Object.entries(sites)){
        const path=D.guide.plan(start,station.stand);
        if(!path.length){out.push([id,'no route']);continue;}
        let prev=start;
        for(const step of path){
          if(!D.clearWalk(...prev,...step,.295,true,0,true))out.push([id,prev,step]);
          prev=step;
        }
      }
      return {count:Object.keys(sites).length,unreachable:out};
    }+')()');
    console.log('GUIDE',JSON.stringify(coverage));
    // A safe route must not lead through either locked gate. play-finale asserts both routes after opening.
    assert.equal(coverage.count,49);
    assert.deepEqual(coverage.unreachable,[['cageGun','no route'],['scooter','no route']]);
    await size(screens[0]);
    const site=await read('NS.marketData.stations.serviceDesk');
    await p.walk(...site.stand);
    await p.face(site.point[0],site.point[2],-.33);
    await delay(180);await shot('service');
    await press('KeyE');
    await until(()=>read('NS.modes.state().night?.done.card'),'badge');
    await delay(200);await shot('warehouse-route');
    await press('Tab');await delay(290);await shot('warehouse-plan');
    await press('Tab');await delay(220);await press('KeyQ');await delay(350);
    await shot('phone-after');
    assert(await read('document.getElementById("ph-body").textContent.includes("后仓")'));
    await press('KeyQ');await delay(220);
    await p.walk(-19.3,10.2,true);await p.face(-20.7,10.2,-.17);
    await delay(160);
    assert.match((await p.pose()).prompt||'',/关掉店灯/);
    await press('KeyE');
    await until(()=>read('NS.debug.G.lightsOff&&NS.debug.G.flashOn'),'switch off with emergency torch');
    await shot('store-off');
    assert.match((await p.pose()).prompt||'',/打开店灯/);
    await press('KeyE');
    await until(()=>read('!NS.debug.G.lightsOff'),'switch on');
    await shot('store-on');
    assert.deepEqual(p.errors,[]);
    console.log('PASS menu, coaching, small and large floor maps, help, waypoint visibility, phone and wall switch');
  }catch(e){console.log('FAIL',e.message,p.errors);await shot('ui-failure');throw e;}
});
