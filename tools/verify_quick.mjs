import {finale} from './play-finale.mjs';
import {browser,delay,assert,until} from './play-client.mjs';
await browser(async open=>{
 const p=await open();
 const {read,shot,press,interact,walk,face,pose,click,key}=p;
 try{
 await shot('00-menu');await p.start('[data-mode=story]');await shot('01-start');
 await until(()=>read("NS.market.jobs().restock_fresh.state==='active'"),"first job",28000);
 await interact([-13,-10.6],[-13,-11.6],/搬起/);await shot('02-carry');
 await interact([17.8,1.5],[17.8,2.7],/放下/);await shot('03-stock');
 await until(()=>read("NS.market.jobs().clean_fresh.state==='active'"),"second job");
 await interact([14.9,3.8],[14.9,2,-.5],/清理/,"NS.market.jobs().clean_fresh.state==='done'");
 await interact([11.9,-12.4],[12,-14.9],/汇报/);await shot('04-report');
 await finale(p);
 }catch(e){console.log(e.stack,await pose(),p.errors,await read('NS.npc.list().map(a=>[a.id,a.x,a.z,a.actId])'));await shot('failed');throw e}
});
