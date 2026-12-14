// Verify the shipped manifest, actual hierarchy and failure paths, without editing assets on disk.
import {browser,assert,until} from './play-client.mjs';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {runInNewContext} from 'node:vm';
const read=f=>readFileSync(new URL('../'+f,import.meta.url));
const rows=String(read('docs/ART_MANIFEST.csv')).trim().split(/\r?\n/).slice(1);
const NS={};
runInNewContext(String(read('js/model-files.js')),{window:{NS}});
const files=NS.modelFiles;
assert.equal(rows.length,Object.keys(files).length);
const seen=new Set();
for (const line of rows) {
  const [batch,key,file,n,triangles,sha]=line.split(',');
  assert(!seen.has(key)&&batch&&+triangles>0);seen.add(key);
  assert.equal(file,'assets/models/'+files[key]);
  const b=read(file);
  assert.equal(b.length,+n);
  assert.equal(createHash('sha256').update(b).digest('hex'),sha,file);
  if (!file.endsWith('.glb')) continue;
  assert.equal(b.readUInt32LE(0),0x46546c67);
  assert.equal(b.readUInt32LE(4),2);
  assert.equal(b.readUInt32LE(8),b.length);
  const meta=JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)));
  assert(meta.meshes?.length>0&&meta.scenes?.length>0);
  for (const r of [...meta.images||[],...meta.buffers||[]]) assert(!r.uri||r.uri.startsWith('data:'),'Production GLBs are self-contained: '+file);
}
console.log('OK manifest and self-contained model checksums',seen.size);
if (process.argv.includes('--files')) process.exit(0);
const origin=process.env.NS_VERIFY_ORIGIN||'http://127.0.0.1:8168/';
const bad='/assets/models/'+files.upright_chiller_620, missing='/assets/models/'+files.pickup_milk;
const proxy=createServer(async (req,res)=>{
  if(req.url===missing){res.writeHead(404);res.end();return;}
  if(req.url===bad){res.writeHead(200,{'content-type':'model/gltf-binary'});res.end('truncated');return;}
  try{
    const url=new URL(origin);url.pathname=req.url.split('?')[0];
    const r=await fetch(url);res.writeHead(r.status,{'content-type':r.headers.get('content-type')||'text/plain'});
    res.end(Buffer.from(await r.arrayBuffer()));
  }catch(e){res.writeHead(502);res.end();}
});
proxy.listen(0,'127.0.0.1');
await once(proxy,'listening');
try {
  await browser(async open=>{
    for (const [mode,url] of [['store',origin],['damaged','http://127.0.0.1:'+proxy.address().port+'/'],['proxy',new URL('?art=proxy',origin).href]]) {
      const page=await open(url);
      const art=await page.read('NS.models.stats');
      const names=Object.keys(art.placed);
      console.log(mode,art.loaded,'loaded /',names.length,'placed',art.ms+' ms',art.batches,'batches',art.triangles,'triangles');
      assert.equal(art.total,seen.size);
      if (mode==='proxy') {
        assert.equal(art.loaded,0);assert.equal(names.length,0);
        assert.equal(await page.read('performance.getEntriesByType("resource").filter(e=>e.name.endsWith(".glb")).length'),0);
      } else {
        const faults=mode==='damaged'?['pickup_milk','upright_chiller_620']:[];
        assert.deepEqual(art.failed.map(f=>f.id).sort(),faults);
        assert.deepEqual([...seen].filter(k=>!names.includes(k)).sort(),faults);
        assert.equal(art.loaded,art.total-faults.length);
        assert(art.batches<160&&art.triangles<900000);
        assert.deepEqual(await page.read('NS.models.parts("staff_locker").sort()'),['Door_Pivot','body']);
        if (mode==='store'){
          assert.deepEqual(await page.read('NS.models.parts("upright_chiller_620").sort()'),['body','chill_door_01','chill_door_02','chill_door_03','chill_door_04']);
          assert(await page.read('NS.debug.W.fridgeDoors.every(d=>d.pivot.children.some(m=>m.isGroup))'));
        }
        await until(()=>page.read('(()=>{let a=new Set();NS.debug.W.staticMesh.traverse(o=>{if(o.material?.userData?.finish&&o.material.normalMap&&o.material.specularMap)a.add(o.material.userData.finish)});return a.has("floor")&&a.has("wcFloor")})()'),'both sets of material maps');
      }
      assert(await page.read('NS.debug.W.fridgeDoors.length>=8&&NS.debug.W.fridgeDoors.every(d=>d.pivot.children.length>0)&&NS.debug.W.micro.pivot.children.length>0&&NS.debug.W.odenLid.children.length>0'));
      if(mode==='proxy') {
        await page.click('#continue-night');
        await until(()=>page.read('NS.modes.isActive()'),'resume with fallback meshes');
      } else await page.start();
      await page.press('KeyE');await page.shot('art-'+mode);
      assert.deepEqual(page.errors,[]);
      await page.close();
    }
  });
}finally{proxy.close();proxy.closeAllConnections();}
console.log('OK model placement, animated subsets, materials, corrupt, missing and all-proxy starts');
