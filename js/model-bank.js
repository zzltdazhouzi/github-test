/* 本地米制模型。场景初始化前只解析一次。静态件归并到地图原来的分区，活动件共享模板资源。
   网络或单个模型失败时保留对应的程序化件，不写碰撞、不接管交互。 */
(function () {
  'use strict';
  var NS=window.NS,T=window.THREE,files=NS.modelFiles||{};
  var root=new URL('assets/models/',location.href),prototypes=new Map(),ready=false;
  var stats={total:Object.keys(files).length,loaded:0,failed:[],placed:{},batches:0,triangles:0,skipped:0,ms:0};
  var started=performance.now();
  var proxy=new URLSearchParams(location.search).get('art')==='proxy' || !T.GLTFLoader;
  var materials=new Map(), templates=new Map();
  function urlFor(path) {
    var u=new URL(path,root);
    if(u.origin!==root.origin||!u.pathname.startsWith(root.pathname)||!/\.(glb|gltf|bin|jpe?g|png|webp)$/i.test(u.pathname))throw Error('模型引用不在本地目录');
    return u.href;
  }
  function decode(buffer,url) {
    var manager=new T.LoadingManager();
    manager.setURLModifier(function(src){
      if(/^blob:/.test(src)||/^data:(image\/(png|jpeg|webp)|application\/octet-stream);base64,/.test(src))return src;
      return urlFor(src);
    });
    return new Promise(function(resolve,reject){
      new T.GLTFLoader(manager).parse(buffer,new URL('.',url).href,function(asset){resolve(asset.scene);},reject);
    });
  }
  async function loadOne(key,signal){
    var url=urlFor(files[key]);
    var r=await fetch(url,{signal:signal});
    if(!r.ok)throw Error('HTTP '+r.status);
    var source=await r.arrayBuffer();
    if(source.byteLength<12||source.byteLength>12*1024*1024)throw Error('尺寸超出限制');
    var obj=await decode(source,url);
    if(!obj)throw Error('没有可见场景');
    obj.updateMatrixWorld(true);
    var parts=[];
    obj.traverse(function(node){
      if(!node.isMesh)return;
      var g=node.geometry,a=g.attributes,m=node.material;
      if(!a.position||!a.normal||!m||Array.isArray(m)||node.isSkinnedMesh)throw Error('不支持此图元');
      var ancestor=node,anchor=null;
      while(ancestor&&ancestor!==obj){
        if(ancestor.name){if(ancestor.name==='Door_Pivot'||/^chill_door_0[1-4]$/.test(ancestor.name)||/^(can_330|pet_500|milk_gable_250|cup_noodles_105|pouch_rice_crackers_065|yoghurt_cup_120|pallet_1200|carton_small|carton_medium|carton_large)$/.test(ancestor.name))anchor=ancestor;}
        ancestor=ancestor.parent;
      }
      var part=anchor?anchor.name:(key==='upright_chiller_620'||key==='staff_locker')?'body':node.name;
      var local=node.matrixWorld.clone();
      if(anchor)local.premultiply(new T.Matrix4().copy(anchor.matrixWorld).invert());
      parts.push({name:part,geometry:g,matrix:node.matrixWorld.clone(),local:local,material:m});
    });
    if(!parts.length)throw Error('空模型');
    var bounds=new T.Box3().setFromObject(obj);
    if(bounds.isEmpty()||!Number.isFinite(bounds.min.x+bounds.max.y+bounds.min.z+bounds.max.x+bounds.min.y+bounds.max.z))throw Error('包围盒无效');
    if(!signal.aborted){prototypes.set(key,parts);stats.loaded++;}
  }
  async function prepare(){
    var keys=Object.keys(files),bar=document.getElementById('art-meter'),label=document.getElementById('art-label');
    if(!proxy){
      var controller=new AbortController(),timer;
      var worker=async function(){
        while(keys.length&&!controller.signal.aborted){
          var key=keys.shift();
          try {await loadOne(key,controller.signal);}
          catch(e){if(!controller.signal.aborted)stats.failed.push({id:key,message:String(e.message||e)});}
          if(bar)bar.value=(stats.total-keys.length)/stats.total;
          if(label)label.textContent='货架清点　'+(stats.total-keys.length)+' / '+stats.total;
        }
      };
      var workers=Array.from({length:8},worker);
      await Promise.race([Promise.all(workers),new Promise(function(done){
        timer=setTimeout(function(){controller.abort();done();},15000);
      })]);
      clearTimeout(timer);
      if(controller.signal.aborted){
        Object.keys(files).forEach(function(id){
          if(!prototypes.has(id)&&!stats.failed.some(function(f){return f.id===id;}))stats.failed.push({id:id,message:'超时'});
        });
      }
      if(stats.failed.length)console.warn('部分美术件已回退',stats.failed);
    }
    stats.ms=Math.round(performance.now()-started);
    ready=true;
  }
  function has(key){return prototypes.has(key);}
  // r128 原场景贴图以显示色值进入 Phong。只转换颜色，不把金属/粗糙度图当作颜色贴图。
  function surface(m) {
    var glass=m.transparent||m.opacity<0.995,metal=m.metalness>0.48,glow=m.emissive&&m.emissive.getHex()!==0;
    var key=[m.map?m.map.uuid:'solid',m.normalMap?m.normalMap.uuid:'-',metal?1:0,glass?Math.round(m.opacity*100):100,
      m.side,m.alphaTest||0,glow?m.emissive.getHex():0].join('.');
    if(!materials.has(key)){
      var opt={vertexColors:true,side:m.side,transparent:glass,opacity:m.opacity,depthWrite:!glass,
        alphaTest:m.alphaTest||0,specular:metal?0x43474a:0x121416,shininess:metal?38:14};
      if(m.map){opt.map=m.map; opt.map.encoding=T.LinearEncoding;opt.map.anisotropy=4;}
      if(m.normalMap){opt.normalMap=m.normalMap;opt.normalScale=new T.Vector2(0.38,0.38);}
      if(glow)opt.emissive=m.emissive.clone().convertLinearToSRGB().multiplyScalar(0.58);
      var mat=new T.MeshPhongMaterial(opt);
      mat.name='67:'+key;materials.set(key,mat);
    }
    return materials.get(key);
  }
  function transform(x,y,z,yaw,scale){
    var s=Array.isArray(scale)?scale:[scale||1,scale||1,scale||1];
    return new T.Matrix4().makeRotationY(yaw||0).scale(new T.Vector3(s[0],s[1],s[2])).setPosition(x,y,z);
  }
  function collect(bins,parts,base) {
    parts.forEach(function(p){
      var mat=surface(p.material),g=p.geometry;
      if(!bins.has(mat))bins.set(mat,{vertices:0,indices:0,pieces:[]});
      var b=bins.get(mat);
      b.vertices+=g.attributes.position.count;
      b.indices+=g.index?g.index.count:g.attributes.position.count;
      b.pieces.push({geometry:g,color:p.material.color.clone().convertLinearToSRGB(),matrix:new T.Matrix4().multiplyMatrices(base,p.matrix)});
    });
  }
  function pack(bins,object,staticPart) {
    var point=new T.Vector3(),normal=new T.Vector3(),nm=new T.Matrix3();
    bins.forEach(function(b,mat){
      var g=new T.BufferGeometry(),pos=new Float32Array(3*b.vertices),nor=new Float32Array(pos.length),colors=new Float32Array(pos.length);
      var uv=mat.map||mat.normalMap?new Float32Array(2*b.vertices):null;
      var idx=new (b.vertices>=65535?Uint32Array:Uint16Array)(b.indices),at=0,base=0;
      b.pieces.forEach(function(p){
        var geo=p.geometry,a=geo.attributes,c=p.color,n=a.position.count,ind=geo.index;
        nm.getNormalMatrix(p.matrix);
        for(var i=0;i<n;i++){
          var k=3*(base+i);
          point.fromBufferAttribute(a.position,i).applyMatrix4(p.matrix).toArray(pos,k);
          normal.fromBufferAttribute(a.normal,i).applyMatrix3(nm).normalize().toArray(nor,k);
          var div=a.color&&a.color.normalized?(a.color.array.BYTES_PER_ELEMENT===1?255:65535):1;
          colors[k]=c.r*(a.color?a.color.getX(i)/div:1);
          colors[k+1]=c.g*(a.color?a.color.getY(i)/div:1);
          colors[k+2]=c.b*(a.color?a.color.getZ(i)/div:1);
          if(uv&&a.uv){uv[(base+i)*2]=a.uv.getX(i);uv[(base+i)*2+1]=a.uv.getY(i);}
        }
        for(var j=0;j<(ind?ind.count:n);j++) idx[at++]=base+(ind?ind.getX(j):j);
        base+=n;
      });
      g.setIndex(new T.BufferAttribute(idx,1));
      g.setAttribute('position',new T.BufferAttribute(pos,3));
      g.setAttribute('normal',new T.BufferAttribute(nor,3));
      g.setAttribute('color',new T.BufferAttribute(colors,3));
      if(uv)g.setAttribute('uv',new T.BufferAttribute(uv,2));
      g.computeBoundingSphere();
      var mesh=new T.Mesh(g,mat);
      mesh.name=staticPart?'fixtures:67':'prop:67';
      mesh.receiveShadow=true;
      mesh.castShadow=!mat.transparent&&g.boundingSphere.radius<46;
      object.add(mesh);
      if(staticPart){stats.batches++;stats.triangles+=idx.length/3;}
    });
  }
  function parts(name){
    var id=name.split('#'),all=prototypes.get(id[0]);
    if(!all)return null;
    if(!id[1])return all;
    var filtered=all.filter(function(part){return part.name===id[1];}).map(function(p){return {geometry:p.geometry,matrix:p.local,material:p.material};});
    return filtered.length?filtered:null;
  }
  function count(key){
    var name=key.split('#')[0];
    stats.placed[name]=(stats.placed[name]||0)+1;
  }
  function piece(name,x,y,z,yaw,scale) {
    if(!templates.has(name)){
      var list=parts(name); if(!list)return null;
      var bins=new Map(),group=new T.Group();group.name='model:'+name;
      collect(bins,list,new T.Matrix4());pack(bins,group,false);
      templates.set(name,group);
    }
    var obj=templates.get(name).clone();
    transform(x||0,y||0,z||0,yaw,scale).decompose(obj.position,obj.quaternion,obj.scale);
    count(name);return obj;
  }
  function attach(parent,name,x,y,z,yaw,scale){
    var obj=piece(name,x,y,z,yaw,scale);if(obj)parent.add(obj);
    return obj;
  }
  function batch(){
    var zones=new Map();
    function put(name,x,y,z,yaw,scale) {
      var list=parts(name);
      if(!list){stats.skipped++;return false;}
      var zone=NS.marketData.zoneAt(x,z),id=zone?zone.id:'outdoor';
      if(!zones.has(id)) zones.set(id,new Map());
      collect(zones.get(id),list,transform(x,y,z,yaw,scale));count(name);
      return true;
    }
    put.flush=function(root,chunks) {
      zones.forEach(function(bins,id){pack(bins,chunks[id]||root,true);});
      zones.clear();
    };
    return put;
  }
  NS.models={parts:function(key){return Array.from(new Set((prototypes.get(key)||[]).map(function(p){return p.name;})));},has:has,piece:piece,attach:attach,batch:batch,stats:stats,proxy:proxy,ready:prepare(),
    isReady:function(){return ready;}};
})();
