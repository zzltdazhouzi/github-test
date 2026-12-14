// Browser component test. Does not advance the campaign. Sample the actual Web Audio
// bus and use geometry from the running store to check the listener calculation.
import {browser,assert,delay} from './play-client.mjs';
await browser(async open=>{
  const p=await open();
  await p.start();await delay(640);
  const result=await p.read(`(async()=>{
    const A=NS.audio,V=NS.voice,c=A.ctx(),l=NS.debug.P,wait=ms=>new Promise(r=>setTimeout(r,ms));
    const meter=c.createAnalyser();meter.fftSize=2048;A.bus().connect(meter);
    const data=new Float32Array(meter.fftSize);
    const rms=()=>{meter.getFloatTimeDomainData(data);return Math.sqrt(data.reduce((sum,x)=>sum+x*x,0)/data.length);};
    const pick=(x,z,wall)=>V.spatial(x,z,18,wall);
    const across=Object.values(NS.marketData.nodes).map(([x,z])=>[pick(x,z,1),pick(x,z,.4)])
      .filter(([s])=>s.d<15&&s.occ>=.66).sort((a,b)=>a[0].d-b[0].d)[0];
    const points=[1,-1].map(k=>pick(l.x+k*2*Math.cos(l.yaw),l.z-k*2*Math.sin(l.yaw),.55));
    const near=pick(l.x,l.z,.45),far=pick(l.x+21,l.z,.45);
    const base=A.mixState();A.setSpeechMix(2);const talk=A.mixState();A.setSpeechMix(0);
    const recovered=A.mixState();
    A.paChime({vol:.7,pan:0,muffle:0});
    const levels=[];
    for(const id of ['guard','lecturer','poodle']){
      A.patrolCue(id,{vol:.8,pan:-.6,muffle:.25});await wait(175);levels.push(rms());
    }
    A.toggleMute();await wait(450);const muted=rms();A.toggleMute();
    await wait(190);A.paChime({vol:.9,pan:.4,muffle:0});await wait(120);const unmuted=rms();
    A.bus().disconnect(meter);
    return {state:c.state,near:near.gain,far:far.gain,pan:points.map(p=>p.pan),
      occluded:across&&across.map(s=>s.gain),base:base.musicTarget,talk:talk.musicTarget,
      recovered:recovered.musicTarget,levels,muted,unmuted,voiceFiles:V.loaded().filter(f=>f.includes("/voice/")).length,
      day1:NS.tension.level()};
  })()`);
  console.log(JSON.stringify(result));
  assert.equal(result.state,'running');
  assert(result.pan[0]>.96&&result.pan[1]<-.96);
  assert.equal(result.near,1);assert.equal(result.far,0);
  assert(result.occluded&&result.occluded[0]>.01&&result.occluded[1]<result.occluded[0]*.7);
  assert(result.levels.every(v=>v>.00003&&v<1));
  assert(result.muted<.0005&&result.unmuted>result.muted*20);
  assert(result.talk<result.base*.5);assert.equal(result.recovered,result.base);
  assert.equal(result.day1,0);
  for(const name of ['shift','closing','outage','chase','armed','boss','escape']){
    const result=await p.read(`(async()=>{
      const ctx=NS.audio.ctx();
      const res=await fetch("assets/audio/bgm_${name}.mp3");
      const decoded=await ctx.decodeAudioData(await res.arrayBuffer());
      const ch=decoded.getChannelData(0);
      let square=0,peak=0;
      for(const v of ch){square+=v*v;peak=Math.max(peak,Math.abs(v));}
      return {length:decoded.duration,stereo:decoded.numberOfChannels,peak,rms:Math.sqrt(square/ch.length),
        jump:Math.abs(ch[0]-ch[ch.length-1])};
    })()`);
    assert.equal(result.stereo,2);
    assert(result.length>30&&result.rms>.01&&result.peak<.91&&result.jump<.06,JSON.stringify({name,result}));
    console.log(name,JSON.stringify(result));
  }
  const mix=await p.read('NS.audio.musicInfo()');
  assert(mix.name==='shift'&&mix.file&&mix.seconds>60&&mix.cached.length<=2);
  assert.deepEqual(p.errors,[]);
  console.log('PASS stereo bearing, floor-plan attenuation, alert cues, mute, music mix and day-one silence');
});
