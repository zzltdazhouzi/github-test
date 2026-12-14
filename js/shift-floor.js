/* 可移动陈列物。静态陈列和碰撞仍由 world.js 生成，动作来自同一份当班数据。 */
(function(){
  'use strict';
  var NS=window.NS,M=NS.marketData;
  NS.makeShiftFloor=function(host){
    var T=host.THREE,root=new T.Group(),paper='"Microsoft YaHei",sans-serif',pi=Math.PI;
    host.scene.add(root);root.name='shift-floor';
    var cube=new T.BoxGeometry(1,1,1),plane=new T.PlaneGeometry(1,1),paints={};
    function block(g,x,y,z,w,h,d,color){
      var mat=paints[color]||(paints[color]=NS.lam({color:color}));
      var obj=new T.Mesh(cube,mat);obj.position.set(x,y,z);obj.scale.set(w,h,d);g.add(obj);return obj;
    }
    function print(g,x,y,z,w,h,yaw,draw){
      var canvas=document.createElement('canvas');canvas.width=512;canvas.height=Math.round(h*512/w);
      var c=canvas.getContext('2d'),H=canvas.height;
      c.textBaseline='middle';draw(c,H);
      var texture=new T.CanvasTexture(canvas);texture.anisotropy=4;
      var obj=new T.Mesh(plane,NS.lam({map:texture,side:T.DoubleSide}));
      obj.scale.set(w,h,1);obj.position.set(x,y,z);obj.rotation.y=yaw;g.add(obj);return obj;
    }
    function barcode(c,x,y,w,h){
      c.fillStyle='#19201c';
      for(var i=0;i<w-4;i+=3+((i*13)%4))c.fillRect(x+i,y,1+(i%3),h);
    }
    // These are the actual scanner prices. The label stays behind on an empty
    // facing and gives the player a physical reference during the audit.
    M.shelves.slice(0,8).forEach(function(product,i){
      var item=product.item;
      var tag=print(root,item[0]-.30,.702,item[2],.39,.148,-pi/2,function(c,H){
        c.fillStyle='#fdf4cf';c.fillRect(0,0,512,H);
        c.fillStyle=i%3===1?'#bc3120':'#176360';c.fillRect(0,0,512,44);
        c.fillStyle='#fffae5';c.font='bold 27px '+paper;
        c.fillText('67 超市　　'+(i%3===1?'本周特价':'明码标价'),14,23);
        c.font='bold 17px monospace';c.fillText('00'+(21+i*7)+'-067',395,24);
        c.fillStyle='#152c27';c.font='bold 45px '+paper;c.fillText(product.name,17,86);
        barcode(c,18,126,162,41);
        c.fillStyle='#b02211';c.font='bold 52px Arial';c.fillText('¥',215,122);
        c.font='900 103px Arial';c.fillText(String(NS.nightBook.price(product.id)),254,120);
        c.font='bold 47px Arial';c.fillText('.00',NS.nightBook.price(product.id)>=10?377:316,116);
      });
      block(root,item[0]-.251,.746,item[2],.09,.023,.095,0x727d75);
      tag.rotation.set(-.46,-pi/2,0,'YXZ');
      tag.name='price-'+product.id;
    });
    // Blue carbon copies are visible in-world after a lead is discovered.
    var scraps=[];
    [[2,11.74,.96,5.42,-pi/2],[3,17.79,1.14,6.08,pi],[4,8.39,.78,-14.68,0]].forEach(function(v){
      var note=print(root,v[1],v[2],v[3],.205,.278,v[4],function(c,H){
        c.fillStyle='#b5d5de';c.fillRect(0,0,512,H);
        c.fillStyle='#2e4a64';c.fillRect(20,23,472,86);
        c.font='bold 55px '+paper;c.fillStyle='#c1e7ef';c.fillText('考勤存根　乙联',45,67);
        c.fillStyle='#243f59';c.font='bold 104px monospace';c.fillText(['','','067 a','23:67','达 _ _'][v[0]],35,221);
        for(var j=0;j<5;j++)c.fillRect(35,310+45*j,438,2);
        c.save();c.rotate(-.15);c.fillStyle='#9b403d';c.font='bold 78px '+paper;c.fillText('待核对',132,470);c.restore();
        barcode(c,46,H-117,405,70);
      });
      note.rotation.set(-.27,v[4],v[0]===3?-.09:.13,'YXZ');
      note.name='stub'+v[0];scraps.push({mesh:note,day:v[0]});
    });
    var outfit=print(root,8.43,1.52,-15.54,1.07,.54,0,function(c,H){
      c.fillStyle='#f2e7cb';c.fillRect(0,0,512,H);
      c.fillStyle='#15473b';c.fillRect(0,0,512,71);c.fillStyle='#fff7db';
      c.font='bold 39px '+paper;c.fillText('劳保用品领用处',27,36);
      c.fillStyle='#26382d';c.font='bold 31px '+paper;c.fillText('软底鞋　　防滑手套',28,126);
      c.font='25px '+paper;c.fillText('夜班员工凭工牌登记 · 每班限领一项',26,183);
      c.fillStyle='#953923';c.fillRect(23,217,463,4);
    });
    var desk=M.serviceDesk;
    // The ID and service sign sit on top of the actual counter, not on a separate interaction hotspot.
    var badge=new T.Group();root.add(badge);badge.position.set(desk.x+.12,1.08,desk.z+.08);
    block(badge,0,.014,0,.24,.027,.16,0x1b3335);
    block(badge,-.085,.149,-.013,.018,.30,.018,0xbdb194);
    var card=print(badge,.005,.154,.03,.234,.278,0,function(c,H){
      c.fillStyle='#fff6dd';c.fillRect(0,0,512,H);
      c.fillStyle='#c73525';c.fillRect(0,0,512,115);
      c.fillStyle='#fff5d8';c.font='900 63px '+paper;c.fillText('67 超市',29,62);
      c.fillStyle='#1c3836';c.font='bold 84px '+paper;c.fillText('夜 班',38,198);
      c.font='bold 127px Arial';c.fillText('067',38,341);
      barcode(c,42,431,425,99);
      c.font='bold 32px '+paper;c.fillText('限当班员工使用',40,H-39);
    });
    card.rotation.z=-.09;
    block(badge,0,.303,.026,.052,.05,.021,0xc42c1c);
    var key=new T.Mesh(new T.TorusGeometry(.042,.005,6,16),paints[0xbdb194]);
    key.rotation.x=pi/2;key.position.set(.115,.035,.01);badge.add(key);
    block(badge,.168,.026,.059,.09,.009,.024,0xbdb194).rotation.y=-.64;
    var sign=print(root,desk.x,2.39,desk.z,1.88,.43,0,function(c,h){
      c.fillStyle='#126a6c';c.fillRect(0,0,512,h);
      c.fillStyle='#fffacb';c.fillRect(0,h-9,512,9);c.font='900 48px '+paper;c.fillText('服务台',32,45);
      c.font='bold 19px '+paper;c.fillText('便民服务　·　退换货　·　失物招领',34,88);
      c.fillStyle='#f9ead0';c.font='italic 900 83px Arial';c.fillText('67',380,60);
    });
    [-.71,.71].forEach(function(off){block(root,desk.x+off,2.96,desk.z,.012,.76,.012,0x424d4f);});
    sign.name='service sign';
    var barrier=M.smokePartition;
    var roll=new T.Group();root.add(roll);roll.position.set(barrier.x,2.98,barrier.z);
    var slats=print(roll,0,-barrier.height/2,0,barrier.width,barrier.height,pi/2,function(c,h){
      c.fillStyle='#8d837a';c.fillRect(0,0,512,h);
      for(var y=0;y<h;y+=16){
        c.fillStyle='#544b45';c.fillRect(0,y,512,2);c.fillStyle='#b9aea4';c.fillRect(0,y+2,512,2);
      }
      c.fillStyle='#8c2f26';c.fillRect(0,151,512,112);
      c.textAlign='center';c.font='bold 45px '+paper;c.fillStyle='#fff2df';c.fillText('防火软帘',256,193);
      c.font='bold 24px '+paper;c.fillText('放慢脚步　低头通过',256,238);
      c.fillStyle='#2a201d';c.fillRect(0,h-37,512,37);
      for(var i=0;i<12;i++){
        c.fillStyle='#d2aa55';c.beginPath();c.moveTo(44*i,h);c.lineTo(44*i+22,h-37);c.lineTo(44*i+44,h-37);c.lineTo(44*i+22,h);c.fill();
      }
    });
    slats.material.side=T.DoubleSide;
    block(root,barrier.x,2.98,barrier.z,.20,.16,barrier.width+.05,0x843f35);
    var cart=new T.Group();root.add(cart);
    if(!NS.models.attach(cart,'shopping_cart',0,0,0)){
      block(cart,0,.625,0,.54,.36,.81,0x839196);
      block(cart,0,.93,-.45,.59,.06,.07,0x9f362c);
      [-1,1].forEach(function(x){
        [-1,1].forEach(function(z){block(cart,.21*x,.10,z*.34,.08,.2,.14,0x303336);});
        block(cart,.21*x,.51,-.39,.035,.83,.04,0x879194);
      });
    }
    var cases=[];
    function pack(label,color,id){
      var c=new T.Group();
      block(c,0,.125,0,.418,.25,.326,color);block(c,0,.126,0,.061,.255,.329,0xb68c59);
      var slip=print(c,-.06,.257,0,.215,.123,pi,function(ctx,h){
        ctx.fillStyle='#f9f0db';ctx.fillRect(0,0,512,h);ctx.fillStyle=id===0?'#217695':'#a43b2e';
        ctx.fillRect(0,0,512,26);ctx.font='bold 82px '+paper;ctx.fillText(label,30,101);
        barcode(ctx,34,174,260,77);ctx.font='bold 72px Arial';ctx.fillText('0'+(id+1),344,218);
      });
      slip.rotation.x=pi/2;cart.add(c);cases.push(c);
    }
    pack('冷链箱',0x82a99f,0);pack('维修箱',0xa06e4a,1);pack('干粮箱',0xc19c60,2);
    var boxes=['冷链箱','维修箱','干粮箱'],park=M.stations.cart.point;
    function push(t,n){
      var at=NS.modes.nights.delivery;
      var mover=n.cartOwner&&at.trolley(n.cartOwner)&&NS.net.worker(n.cartOwner);
      var x=park[0],z=park[2],yaw=-.3;
      if(mover){
        yaw=mover.yaw+pi;
        var dx=Math.sin(yaw),dz=Math.cos(yaw),d=1.01;
        // Ease the basket back in a narrow aisle rather than sending it through a counter.
        while(d>.5&&!host.clearWalk(mover.x,mover.z,mover.x+dx*(d+.38),mover.z+dz*(d+.38),.255,false))d-=.12;
        x=mover.x+dx*d;z=mover.z+dz*d;
        cart.visible=!mover.hidden&&d>.5;
      }else{
        var parked=NS.nightBook.cartAt(t,n);
        x=parked.x;z=parked.z;yaw=parked.yaw;
        cart.visible=true;
      }
      cart.position.set(x,0,z);cart.rotation.y=yaw;
      var loads=mover?at.carried(n.cartOwner):[];
      cases.forEach(function(c,i){
        var index=loads.indexOf(boxes[i]);c.visible=index>=0;
        if(c.visible)c.position.set(0,.594,loads.length===2 ? .175*(index===0?1:-1):.015);
      });
    }
    function sync(){
      var m=NS.modes.state(),n=m.night,t=host.now();
      var inStore=m.active&&n&&!m.finished&&!m.scooterOn;
      badge.visible=!!(inStore&&NS.time.state.day===1&&!n.done.card);
      scraps.forEach(function(rec){
        var hint=NS.nightBook.scraps[rec.day];
        rec.mesh.visible=!!(inStore&&rec.day===NS.time.state.day&&n.done[hint.after]&&!m.run.unlock[rec.mesh.name]);
      });
      outfit.visible=!!(inStore&&NS.time.state.day>=2&&NS.time.state.day<=5);
      roll.visible=false;
      if(inStore&&n.curtainUntil>t){
        var left=n.curtainUntil-t;
        roll.visible=true;roll.scale.y=Math.max(.01,Math.min(1,(9-left)*2.3,left*2.3));
      }
      if(inStore)push(t,n);
      else {cart.visible=!m.scooterOn;cart.position.set(park[0],0,park[2]);cart.rotation.y=-.3;cases.forEach(function(c){c.visible=false;});}
    }
    function cutsSight(x,z,tx,tz){
      if(!roll.visible||roll.scale.y<.68||Math.abs(x-tx)<.001)return false;
      var a=(roll.position.x-x)/(tx-x);
      return a>0&&a<1&&Math.abs(z+a*(tz-z)-roll.position.z)<barrier.width/2;
    }
    sync();
    return {sync:sync,cutsSight:cutsSight,cart:cart,curtain:roll,badge:badge};
  };
})();
