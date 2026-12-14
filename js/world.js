/* 夜班 · 67超市：场景搭建。
   几何体 / 碰撞体 / 灯 / 门 / 道具 / 商品 / 探头 / 交互点全部从 NS.marketData 读，
   这里不再出现任何手写坐标表（唯一例外是纯装饰：远处楼群、月亮、墙面小件）。 */
(function () {
  'use strict';
  var NS = (window.NS = window.NS || {});
  var THREE = window.THREE;

  var FONT = '"Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif';
  var WHITE = 0xffffff, DARK = 0x2a2d33, BLUE = 0x1e6fd9, ORANGE = 0xff8a1f;

  /* ---------- 画布贴图 ---------- */
  function ctex(w, h, draw) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    var t = new THREE.CanvasTexture(c);
    t.anisotropy = 8;
    return t;
  }
  function speckle(g, w, h, n, alpha, light) {
    for (var i = 0; i < n; i++) {
      var v = Math.random();
      g.fillStyle = light ? 'rgba(255,255,255,' + (alpha * v) + ')' : 'rgba(0,0,0,' + (alpha * v) + ')';
      g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
  }
  function plane(w, h, tex, o) {
    o = o || {};
    var mat = o.lit
      ? NS.lam({ map: tex, transparent: !!o.transparent, depthWrite: !o.transparent })
      : new THREE.MeshBasicMaterial({ map: tex, transparent: !!o.transparent, fog: o.fog !== false });
    if (o.double) mat.side = THREE.DoubleSide;
    if (o.color !== undefined) mat.color.setHex(o.color);
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  }
  function boxMesh(w, h, d, color, basic) {
    return new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      basic ? new THREE.MeshBasicMaterial({ color: color }) : NS.lam({ color: color })
    );
  }
  /* 商品包装随机取图集里的一格，再用顶点色做一点明暗差 */
  function tint() { var v = 0.78 + Math.random() * 0.22; return new THREE.Color(v, v, v); }

  function signTex(w, h, bg, fg, lines) {
    return ctex(w, h, function (g) {
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.strokeStyle = fg; g.lineWidth = 4; g.strokeRect(6, 6, w - 12, h - 12);
      g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
      lines.forEach(function (l, i) {
        g.font = (l[1] || 700) + ' ' + (l[2] || 40) + 'px ' + FONT;
        g.fillText(l[0], w / 2, h * (i + 1) / (lines.length + 1), w - 30);
      });
    });
  }

  /* 房间地板：只有这三间用画布贴图（地毯 / 地板胶 / 木地板） */
  var FLOOR_UV = { carpet: 1 / 1.2, lino: 1 / 1.6, wood: 1 / 1.8 };
  var FLOOR_TEX = {
    carpet: function () {
      return ctex(256, 256, function (g, w, h) {
        g.fillStyle = '#3b4654'; g.fillRect(0, 0, w, h);
        for (var i = 0; i < 5200; i++) {
          var v = 40 + Math.random() * 50;
          g.fillStyle = 'rgba(' + (v - 6) + ',' + (v + 4) + ',' + (v + 18) + ',0.5)';
          g.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5);
        }
      });
    },
    lino: function () {
      return ctex(256, 256, function (g, w, h) {
        g.fillStyle = '#9aa58f'; g.fillRect(0, 0, w, h);
        speckle(g, w, h, 3000, 0.10, false); speckle(g, w, h, 1400, 0.10, true);
        g.strokeStyle = 'rgba(60,70,56,0.35)'; g.lineWidth = 2;
        g.strokeRect(0, 0, w, h);
      });
    },
    wood: function () {
      return ctex(256, 256, function (g, w, h) {
        g.fillStyle = '#6b4a2e'; g.fillRect(0, 0, w, h);
        for (var i = 0; i < 4; i++) {
          g.fillStyle = 'rgba(0,0,0,' + (0.05 + Math.random() * 0.12) + ')';
          g.fillRect(0, i * 64, w, 64);
          g.strokeStyle = 'rgba(30,18,8,0.6)'; g.lineWidth = 2;
          g.beginPath(); g.moveTo(0, i * 64); g.lineTo(w, i * 64); g.stroke();
          var x = Math.random() * w;
          g.beginPath(); g.moveTo(x, i * 64); g.lineTo(x, i * 64 + 64); g.stroke();
        }
        speckle(g, w, h, 1200, 0.08, false);
      });
    }
  };

  function wetGlassMaterial() {
    var map = ctex(256, 256, function (g, w, h) {
      for (var i = 0; i < 74; i++) {
        var len = 3 + Math.random() * Math.random() * 37;
        var x = Math.random() * w, y = len + 2 + Math.random() * (h - len - 5);
        var glint = g.createLinearGradient(0, y - len, 0, y);
        glint.addColorStop(0, 'rgba(171,203,232,0)');
        glint.addColorStop(1, 'rgba(202,227,248,0.55)');
        g.strokeStyle = glint;
        g.lineWidth = 0.45 + Math.random() * 0.7;
        g.beginPath();
        g.moveTo(x + 1.6, y - len);
        g.quadraticCurveTo(x - 1.4, y - len * 0.55, x, y);
        g.stroke();
        g.fillStyle = 'rgba(214,238,255,0.38)';
        g.beginPath(); g.ellipse(x, y, 0.8, 1.3, 0, 0, Math.PI * 2); g.fill();
      }
    });
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    var mat = new THREE.MeshBasicMaterial({
      map: map, transparent: true, opacity: 0.60, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    if (NS.tex) NS.tex.loadHero('glass_rain.png', { repeat: true, noMaps: true }, function (rec) {
      mat.map = rec.tex; mat.opacity = 0.52; mat.needsUpdate = true;
    });
    return mat;
  }
  function runoffPane(w, h, material) {
    var geo = new THREE.PlaneGeometry(w, h);
    var uv = geo.getAttribute('uv');
    for (var i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * w / h);
    return new THREE.Mesh(geo, material);
  }

  /* 店外雨：店门前（玻璃外侧）一排 + 停车场一排，路灯下偏暖 */
  function outdoorRain(scene, lampX, lampZ, z0, z1) {
    var floor = 0.07, height = 6.8, width = 44, near = z0 + 3.4;
    var drops = Array.from({ length: 360 }, function (_, i) {
      var z = i < 150 ? z0 + Math.random() * (near - z0) : near + Math.random() * (z1 - near);
      return {
        x: (Math.random() - 0.5) * width, y: floor + Math.random() * height, z: z,
        speed: 5.8 + Math.random() * 4, length: 0.12 + Math.random() * 0.31
      };
    });
    var positions = new THREE.BufferAttribute(new Float32Array(drops.length * 6), 3);
    positions.setUsage(THREE.DynamicDrawUsage);
    var colors = new Float32Array(drops.length * 6);
    drops.forEach(function (drop, i) {
      var lamp = Math.max(0, 1 - Math.hypot(drop.x - lampX, drop.z - lampZ) / 9);
      var shade = 0.28 + lamp * 0.52;
      colors.set([shade * (0.57 + lamp * 0.43), shade * 0.81, shade * (1 - lamp * 0.38)], i * 6);
    });
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', positions);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 3.4, (z0 + z1) / 2), (z1 - z0) / 2 + 12);
    scene.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, opacity: 0.53, depthWrite: false, blending: THREE.AdditiveBlending
    })));
    function update(dt) {
      drops.forEach(function (drop, i) {
        drop.y -= dt * drop.speed;
        if (drop.y < floor) drop.y += height;
        var fall = height + floor - drop.y;
        var x = drop.x + fall * 0.14, z = drop.z + fall * 0.03;
        var end = Math.min(drop.length, height + floor - drop.y);
        positions.setXYZ(i * 2, x, drop.y, z);
        positions.setXYZ(i * 2 + 1, x - end * 0.14, drop.y + end, z - end * 0.03);
      });
      positions.needsUpdate = true;
    }
    update(0);
    return update;
  }

  function pavementGlints(scene, zShop, zRoad) {
    var map = ctex(128, 128, function (g, w, h) {
      g.save();
      g.translate(0, h * 0.35);
      g.scale(1, 0.30);
      var glow = g.createRadialGradient(w * 0.5, h * 0.5, 0, w * 0.5, h * 0.5, w * 0.5);
      glow.addColorStop(0, 'rgba(255,255,255,0.58)');
      glow.addColorStop(0.42, 'rgba(255,255,255,0.28)');
      glow.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = glow; g.fillRect(0, 0, w, h);
      g.restore();
      g.globalCompositeOperation = 'destination-out';
      for (var y = 48; y < 80; y += 2 + Math.random() * 3) {
        g.fillStyle = 'rgba(0,0,0,' + (0.18 + Math.random() * 0.3) + ')';
        g.fillRect(0, y, w, 0.5 + Math.random() * 1.2);
      }
    });
    var road = new THREE.MeshBasicMaterial({
      map: map, color: 0xffa864, opacity: 0.23, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false
    });
    var shop = road.clone();
    shop.color.setHex(0xa0c9ff);
    shop.opacity = 0.29;
    var geo = new THREE.PlaneGeometry(1, 1);
    [[-9.5, zShop, 7.0, 1.9, 0.064, shop], [-2.5, zShop + 0.3, 3.4, 1.8, 0.064, shop],
     [6.0, zShop, 6.4, 1.9, 0.064, shop],
     [2.6, zRoad, 5.6, 7.4, 0.012, road], [7.0, zRoad + 3.0, 3.2, 5.0, 0.012, road],
     [-3.2, zRoad + 1.6, 4.0, 5.8, 0.012, road]].forEach(function (p) {
      var m = new THREE.Mesh(geo, p[5]);
      m.rotation.x = -Math.PI / 2;
      m.scale.set(p[2], p[3], 1);
      m.position.set(p[0], p[4], p[1]);
      scene.add(m);
    });
    return shop;
  }

  /* 电驴：逃亡用。位置 / 朝向 / 碰撞体都来自 M.escape 与 M.solids */
  function parkedScooter(scene, W, M) {
    var esc = M.escape, group = new THREE.Group();
    group.position.set(esc.scooter[0], esc.scooter[1] - 0.49, esc.scooter[2]);
    group.rotation.y = esc.scooterYaw;
    var rubber = NS.lam({ color: 0x171b1f, specular: 0x282828 });
    var metal = NS.lam({ color: 0x89939a, specular: 0x50575e, shininess: 32 });
    var body = NS.lam({ color: 0x537078, specular: 0x4b5c66, shininess: 42 });
    var lamp = new THREE.MeshBasicMaterial({ color: 0x74848b });
    var round = new THREE.SphereGeometry(1, 14, 8), up = new THREE.Vector3(0, 1, 0);
    function shape(geometry, material, x, y, z, parent) {
      var mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z); (parent || group).add(mesh);
      return mesh;
    }
    function oval(material, x, y, z, w, h, d, parent) {
      var mesh = shape(round, material, x, y, z, parent);
      mesh.scale.set(w, h, d);
      return mesh;
    }
    function rod(from, to, radius, material, parent) {
      var start = new THREE.Vector3().fromArray(from), end = new THREE.Vector3().fromArray(to);
      var delta = end.clone().sub(start), center = start.addScaledVector(delta, 0.5);
      var mesh = shape(new THREE.CylinderGeometry(radius, radius, delta.length(), 8), material, center.x, center.y, center.z, parent);
      mesh.quaternion.setFromUnitVectors(up, delta.normalize());
    }
    var wheelR = shape(new THREE.CylinderGeometry(0.23, 0.23, 0.109, 20), rubber, -0.62, 0.23, 0); wheelR.rotation.x = Math.PI / 2;
    var wheelF = shape(new THREE.CylinderGeometry(0.23, 0.23, 0.109, 20), rubber, 0.62, 0.23, 0); wheelF.rotation.x = Math.PI / 2;
    [-0.62, 0.62].forEach(function (x) {
      shape(new THREE.CylinderGeometry(0.134, 0.134, 0.121, 14), metal, x, 0.23, 0).rotation.x = Math.PI / 2;
      oval(body, x, 0.47, 0, 0.26, 0.078, 0.11);
    });
    oval(body, -0.37, 0.53, 0, 0.42, 0.22, 0.177);
    oval(rubber, -0.34, 0.75, 0, 0.38, 0.079, 0.178);
    oval(body, 0.075, 0.34, 0, 0.46, 0.062, 0.159);
    oval(body, 0.42, 0.60, 0, 0.146, 0.28, 0.18).rotation.z = -0.24;
    var handleGroup = new THREE.Group();
    handleGroup.position.set(0.34, 0.96, 0);
    group.add(handleGroup);
    oval(rubber, 0.13, -0.09, 0, 0.12, 0.092, 0.145, handleGroup);
    oval(lamp, 0.232, -0.087, 0, 0.03, 0.068, 0.09, handleGroup);
    oval(new THREE.MeshBasicMaterial({ color: 0x692922 }), -0.747, 0.59, 0, 0.032, 0.04, 0.098);
    [-0.07, 0.07].forEach(function (z) { rod([0.62, 0.23, z], [0.43, 0.85, z], 0.024, metal); });
    rod([0.43, 0.85, 0], [0.34, 1.01, 0], 0.036, metal);
    rod([0, 0.05, -0.25], [0, 0.05, 0.25], 0.019, metal, handleGroup);
    [-1, 1].forEach(function (side) {
      rod([0, 0.05, side * 0.19], [0, 0.05, side * 0.31], 0.031, rubber, handleGroup);
    });
    rod([-0.30, 0.30, 0.08], [-0.42, 0.012, 0.24], 0.018, metal);

    var headLight = new THREE.SpotLight(0xfff4d6, 0, 26, 0.52, 0.5, 1);
    headLight.position.set(0.58, 0.88, 0);
    headLight.target.position.set(6.0, 0.2, 0);
    group.add(headLight); group.add(headLight.target);

    /* 联机逃亡拖挂的超市手推车（平时隐藏，多人上车时出现） */
    var cartGroup = new THREE.Group();
    cartGroup.position.set(-1.55, 0, 0);
    cartGroup.visible = false;
    if (!NS.models.attach(cartGroup,'shopping_cart',0,0,0,Math.PI/2)) {
      shape(new THREE.BoxGeometry(0.86, 0.42, 0.54), NS.lam({ color: 0x9aa0a6 }), 0, 0.56, 0, cartGroup);
      shape(new THREE.BoxGeometry(0.82, 0.04, 0.50), metal, 0, 0.36, 0, cartGroup);
      shape(new THREE.BoxGeometry(0.04, 0.04, 0.56), NS.lam({ color: 0xc5281c }), -0.45, 0.92, 0, cartGroup);
      rod([-0.42, 0.77, -0.24], [-0.45, 0.92, -0.24], 0.02, metal, cartGroup);
      rod([-0.42, 0.77, 0.24], [-0.45, 0.92, 0.24], 0.02, metal, cartGroup);
    }
    rod([0.42, 0.42, 0], [0.85, 0.48, 0], 0.018, metal, cartGroup);
    if (!NS.models.has('shopping_cart')) {
      [[-0.34, -0.22], [0.34, -0.22], [-0.34, 0.22], [0.34, 0.22]].forEach(function (w) {
        shape(new THREE.CylinderGeometry(0.08, 0.08, 0.04, 12), rubber, w[0], 0.08, w[1], cartGroup).rotation.x = Math.PI / 2;
        shape(new THREE.BoxGeometry(0.03, 0.28, 0.03), metal, w[0], 0.22, w[1], cartGroup);
      });
    }
    group.add(cartGroup);

    scene.add(group);
    var col = M.solid('scooter') ? M.solid('scooter').rect : null;
    W.scooterLight = lamp;
    W.scooter = {
      group: group, home: { x: esc.scooter[0], y: esc.scooter[1] - 0.49, z: esc.scooter[2], yaw: esc.scooterYaw },
      lamp: lamp, headLight: headLight, wheelF: wheelF, wheelR: wheelR,
      handle: handleGroup, cart: cartGroup, col: col
    };
  }

  /* ================================================================== */
  NS.buildWorld = function (scene, renderer) {
    var M = NS.marketData;
    if (!M) throw new Error('market-data.js 未加载');
    var W = { colliders: M.colliders.slice(), poi: {} };
    scene.background = new THREE.Color(0x04060a);
    scene.fog = new THREE.FogExp2(0x04060a, 0.034);

    var regions = [];
    M.zones.forEach(function (z) { z.rects.forEach(function (r) { regions.push({ id: z.id, rect: r }); }); });
    var b = NS.createZoneBatch(regions);
    var art = NS.models.batch(), has = NS.models.has, mount=NS.models.attach;
    var lighting = W.lighting = NS.createLighting(scene);

    var PUBLIC = { cashier: 1, entrance: 1, service: 1, dining: 1, grocery: 1, drinks: 1, promo: 1, snacks: 1, household: 1, frozen: 1, fresh: 1 };
    function zoneAt(x, z) { return M.zoneAt(x, z); }
    function inRoom(x, z) {
      for (var k = 0; k < M.rooms.length; k++) {
        var r = M.rooms[k].rect;
        if (x > r[0] + 0.01 && x < r[2] - 0.01 && z > r[1] + 0.01 && z < r[3] - 0.01) return true;
      }
      return false;
    }
    function wallTop(z) { return z <= -9.2 ? 4.2 : (z >= 15.8 ? 4.2 : 3.2); }

    /* 接触阴影：全部家具的落地阴影合并成一个网格（一次 draw call） */
    var contactQuads = [];
    function contact(x, z, w, d) { contactQuads.push([x - w / 2, z - d / 2, x + w / 2, z + d / 2]); }

    /* ------------------------------------------------------------------ */
    /*  地板 / 天花板                                                      */
    /* ------------------------------------------------------------------ */
    var FLOOR_TAG = { floor: 'floor', tile: 'tile', bathFloor: 'bathFloor', concFloor: 'concFloor' };
    M.rooms.forEach(function (rm) {
      var r = rm.rect, w = r[2] - r[0], d = r[3] - r[1], cx = (r[0] + r[2]) / 2, cz = (r[1] + r[3]) / 2;
      var tag = rm.id === 'restroom' ? 'wcFloor' : FLOOR_TAG[rm.floor];
      if (tag) b.quad(cx, 0, cz, w, d, 'y+', WHITE, tag);
      else {
        var tex = FLOOR_TEX[rm.floor]();
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(w * FLOOR_UV[rm.floor], d * FLOOR_UV[rm.floor]);
        var fm = new THREE.Mesh(new THREE.PlaneGeometry(w, d), NS.lam({ map: tex }));
        fm.rotation.x = -Math.PI / 2; fm.position.set(cx, 0, cz); fm.receiveShadow = true;
        scene.add(fm);
      }
      b.quad(cx, rm.ceil, cz, w, d, 'y-', rm.ceil > 3.2 ? 0xb8b8b8 : WHITE, rm.ceil > 3.2 ? 'concFloor' : 'ceil');
    });
    /* 卖场里的分区地面：餐厅 / 生鲜是瓷砖，冷冻区是防滑地砖 */
    M.zones.forEach(function (zn) {
      if (zn.floor !== 'tile' && zn.floor !== 'bathFloor') return;
      if (zn.id === 'restroom') return;
      zn.rects.forEach(function (r) {
        b.quad((r[0] + r[2]) / 2, 0.002, (r[1] + r[3]) / 2, r[2] - r[0], r[3] - r[1], 'y+',
          zn.floor === 'bathFloor' ? 0xd4e8ff : WHITE, zn.floor);
      });
    });
    /* 正门门槛（房间地板没覆盖到的那 0.2m 墙厚） */
    b.quad(0, 0.001, 15.9, 3.2, 0.2, 'y+', WHITE, 'tile');
    /* 店外：人行道 / 路沿 / 停车场 / 逃亡公路 */
    b.box(0, 0.03, 17.1, 42, 0.06, 2.2, 0xb4b4b4, 'concFloor');
    if (!art('storefront_curb',0,0,18.2)) {
      b.box(0, 0.07, 18.2, 42, 0.14, 0.16, 0x8a8c8e, 'concFloor');
    }
    b.quad(0, -0.02, 43, 90, 50, 'y+', WHITE, 'asphalt');
    b.box(0, 0.002, 43, 15, 0.01, 50, 0x1c1f23, 'asphalt');
    if (!art('parking_stripes',0,0,21.6)) {
      for (var px = -13; px <= 13; px += 4) b.box(px, 0.004, 21.6, 0.12, 0.01, 4.6, 0xb4b4aa);
    }
    for (var lz = 31; lz <= 66; lz += 3.6) b.quad(0, 0.006, lz, 0.22, 1.8, 'y+', 0xf4c430);
    /* 逃亡路上的路灯杆 */
    [-7.6, 7.6].forEach(function (x) {
      [33, 45].forEach(function (z) {
        if (!art('finale_road_lamp',x,-0.02,z,x>0?Math.PI:0)) {
          b.box(x, 2.4, z, 0.14, 4.8, 0.14, 0x3b4048, 'steel');
          b.box(x > 0 ? x - 0.5 : x + 0.5, 4.75, z, 1.1, 0.1, 0.16, 0x3b4048, 'steel');
        }
        var sl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.18), new THREE.MeshBasicMaterial({ color: 0xffd166 }));
        sl.position.set(x > 0 ? x - 0.85 : x + 0.85, 4.68, z);
        scene.add(sl);
      });
    });
    (function buildExitArch() {
      var az = M.escape.archZ;
      if (!art('finale_exit_arch',0,0,az)) {
        b.box(-4.8, 2.3, az, 0.34, 4.6, 0.34, 0x222831, 'steel');
        b.box(4.8, 2.3, az, 0.34, 4.6, 0.34, 0x222831, 'steel');
        b.box(0, 4.75, az, 10.2, 0.65, 0.42, 0x161a22, 'dark');
      }
      var archSign = plane(6.4, 0.9, ctex(768, 128, function (g, w, h) {
        g.fillStyle = '#0e131a'; g.fillRect(0, 0, w, h);
        g.strokeStyle = '#ffd54f'; g.lineWidth = 8; g.strokeRect(8, 8, w - 16, h - 16);
        g.fillStyle = '#ffd54f'; g.font = '700 62px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('67超市出口 · 狂飙自由大道', w / 2, h / 2 + 2);
      }), { lit: false });
      archSign.position.set(0, 4.75, az - 0.24);
      archSign.rotation.y = Math.PI;
      scene.add(archSign);
    })();

    /* ------------------------------------------------------------------ */
    /*  墙体：碰撞体来自 M.walls，这里只负责网格 + 腰线 / 踢脚线              */
    /* ------------------------------------------------------------------ */
    var glassMat = new THREE.MeshBasicMaterial({ color: 0x9fc4e8, transparent: true, opacity: 0.09, depthWrite: false, side: THREE.DoubleSide });
    var runoffMat = wetGlassMaterial();
    function storefront(x0, x1) {
      var cx = (x0 + x1) / 2, w = x1 - x0;
      b.box(cx, 0.15, 15.9, w, 0.3, 0.2, DARK, 'dark');
      b.box(cx, 3.55, 15.9, w, 1.3, 0.2, DARK, 'dark');
      var gp = new THREE.Mesh(new THREE.PlaneGeometry(w, 2.6), glassMat);
      gp.position.set(cx, 1.6, 15.9); scene.add(gp);
      var rp = runoffPane(w, 2.6, runoffMat);
      rp.position.set(cx, 1.6, 15.904); scene.add(rp);
    }
    /* 腰线 / 踢脚线要按分区切段：一条 32m 的西墙会同时经过卖场、通道、后仓 */
    function stripe(fx, fz, sx, sz, zid, dir) {
    var alongX = sx > sz, ry = alongX ? (dir>0 ? 0 : Math.PI) : dir*Math.PI/2;
    if (art(zid && PUBLIC[zid] ? 'wall_protection_public' : 'wall_protection_service',
        fx-(alongX?0:dir*0.011),0,fz-(alongX?dir*0.011:0),ry,[Math.max(sx,sz),1,1])) return;
      if (zid && PUBLIC[zid]) {
        b.box(fx, 1.05, fz, sx, 0.16, sz, BLUE);
        b.box(fx, 0.93, fz, sx, 0.05, sz, ORANGE);
      }
      b.box(fx, 0.05, fz, sx, 0.1, sz, DARK, 'dark');
    }
    function cutsAt(fixed, axis) {
      var out = [];
      M.zones.forEach(function (zn) {
        zn.rects.forEach(function (r) {
          if (axis === 'z' ? (fixed > r[0] && fixed < r[2]) : (fixed > r[1] && fixed < r[3])) out.push(axis === 'z' ? r[1] : r[0], axis === 'z' ? r[3] : r[2]);
        });
      });
      return out;
    }
    function segments(a, b, cuts) {
      var list = [a, b];
      cuts.forEach(function (c) { if (c > a + 0.02 && c < b - 0.02) list.push(c); });
      list.sort(function (p, q) { return p - q; });
      var out = [];
      for (var i = 0; i + 1 < list.length; i++) if (list[i + 1] - list[i] >= 0.03) out.push([list[i], list[i + 1]]);
      return out;
    }
    M.walls.forEach(function (w) {
      var x0 = w[0], z0 = w[1], x1 = w[2], z1 = w[3], h = wallTop(z1) > w[4] && z1 <= -9.2 ? 4.2 : w[4];
      var cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, ww = x1 - x0, wd = z1 - z0;
      if (z0 >= 15.8 && z1 <= 16.0) return;          // 店面玻璃墙在下面单独建
      b.box(cx, h / 2, cz, ww, h, wd, WHITE, w[5]);
      if (ww <= wd) {
        [[x0 - 0.05, x0 - 0.011], [x1 + 0.05, x1 + 0.011]].forEach(function (f) {
          if (!inRoom(f[0], cz)) return;
          segments(z0, z1, cutsAt(f[0], 'z')).forEach(function (s) {
            var mz = (s[0] + s[1]) / 2, zn = zoneAt(f[0], mz);
            stripe(f[1], mz, 0.02, s[1] - s[0], zn && zn.id, f[0] > cx ? 1 : -1);
          });
        });
      } else {
        [[z0 - 0.05, z0 - 0.011], [z1 + 0.05, z1 + 0.011]].forEach(function (f) {
          if (!inRoom(cx, f[0])) return;
          segments(x0, x1, cutsAt(f[0], 'x')).forEach(function (s) {
            var mx = (s[0] + s[1]) / 2, zn = zoneAt(mx, f[0]);
            stripe(mx, f[1], s[1] - s[0], 0.02, zn && zn.id, f[0] > cz ? 1 : -1);
          });
        });
      }
    });
    /* 正门西侧一段做成实心宣传栏（导向图挂在上面），其余是玻璃 */
    b.box(-3.0, 2.1, 15.9, 2.8, 4.2, 0.2, 0x33373d, 'dark');
    [-20.94, -16.85, -12.7, -8.55, -4.4, 1.66, 5.48, 9.36, 13.24, 17.12, 20.94].forEach(function (x) {
      if (!art('fixed_storefront_mullion',x,0.3,15.9)) {
        b.box(x, 1.6, 15.9, 0.12, 2.6, 0.2, DARK, 'dark');
      }
    });
    storefront(-21.0, -4.4);
    storefront(1.6, 21.0);
    /* 正门门楣 + 风幕机 */
    b.box(0, 3.35, 15.9, 3.2, 1.7, 0.2, DARK, 'dark');
    if (!art('entry_air_curtain',0,2.5,15.7)) {
      b.box(0, 2.62, 15.7, 1.9, 0.2, 0.2, 0xd8dadb);
      b.box(0, 2.51, 15.7, 1.7, 0.02, 0.14, DARK, 'dark');
    }
    /* 门厅：地垫 + 一摞购物篮 */
    if (!art('entry_ribbed_mat',0,0,14.6)) {
      b.quad(0, 0.008, 14.6, 2.6, 1.4, 'y+', WHITE, 'mat');
    }
    for (var bk = 0; bk < 5; bk++) {
      if (!art('hand_basket',2,bk*0.075,15.35)) {
        b.box(2.0, 0.1 + bk * 0.075, 15.35, 0.44, 0.2, 0.32, 0xc5281c);
        b.box(2.0, 0.2 + bk * 0.075, 15.35, 0.46, 0.02, 0.34, 0x8f1c14);
      }
    }

    /* ------------------------------------------------------------------ */
    /*  门洞：过梁 + 门框                                                   */
    /* ------------------------------------------------------------------ */
    function frame(x0, z0, x1, z1, h) {
      var cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, wx = x1 - x0, wz = z1 - z0, t = 0.05, e = 0.03;
      if (wx <= wz) {
        if (!art('portal_jamb',cx,0,z0+t/2,-Math.PI/2,[1,h,1])) {
          b.box(cx, h / 2, z0 + t / 2, wx + 2 * e, h, t, DARK, 'dark');
        }
        if (!art('portal_jamb',cx,0,z1-t/2,Math.PI/2,[1,h,1])) {
          b.box(cx, h / 2, z1 - t / 2, wx + 2 * e, h, t, DARK, 'dark');
        }
        if (!art('portal_header',cx,h-t/2,z0+.049,-Math.PI/2,[wz-.098,1,1])) {
          b.box(cx, h - t / 2, cz, wx + 2 * e, t, wz, DARK, 'dark');
        }
      } else {
        if (!art('portal_jamb',x0+t/2,0,cz,0,[1,h,1])) {
          b.box(x0 + t / 2, h / 2, cz, t, h, wz + 2 * e, DARK, 'dark');
        }
        if (!art('portal_jamb',x1-t/2,0,cz,Math.PI,[1,h,1])) {
          b.box(x1 - t / 2, h / 2, cz, t, h, wz + 2 * e, DARK, 'dark');
        }
        if (!art('portal_header',x0+.049,h-t/2,cz,0,[wx-.098,1,1])) {
          b.box(cx, h - t / 2, cz, wx, t, wz + 2 * e, DARK, 'dark');
        }
      }
    }
    M.openings.forEach(function (o) {
      if (o.id === 'o_front') return;
      var top = Math.max(o.top, wallTop(o.z));
      b.box((o.x0 + o.x1) / 2, (o.h + top) / 2, o.z, o.x1 - o.x0, top - o.h, 0.2, WHITE, 'wall');
      frame(o.x0, o.z - 0.1, o.x1, o.z + 0.1, o.h);
    });

    /* ------------------------------------------------------------------ */
    /*  天花板设备：出风口 / 烟感 / 喷淋                                     */
    /* ------------------------------------------------------------------ */
    [[-10.6, 1.5], [10.6, 1.5], [-10.6, 8.15], [10.6, 8.15], [0, -4.7], [0, 12.6]].forEach(function (p) {
      if (!art('ceil_square_diffuser',p[0],3.2,p[1])) {
        b.box(p[0], 3.185, p[1], 0.96, 0.03, 0.96, 0xd8dadb);
        b.quad(p[0], 3.168, p[1], 0.86, 0.86, 'y-', WHITE, 'vent');
      }
    });
    [[-16, 5], [16, 5], [-5, 11], [5, 11], [0, 1.5], [-14, -2], [14, -2]].forEach(function (p) {
      if (!art('ceil_smoke_alarm',p[0],3.2,p[1])) {
        b.box(p[0], 3.18, p[1], 0.11, 0.04, 0.11, 0xe4e6e6);
        b.box(p[0], 3.155, p[1], 0.05, 0.012, 0.05, 0xc9cccc);
      }
    });
    [-16, -8, 0, 8, 16].forEach(function (x) {
      [-5, 0.5, 5.5, 11].forEach(function (z) {
        if (!art('ceil_sprinkler_head',x+1.4,3.2,z)) {
          b.box(x + 1.4, 3.17, z, 0.05, 0.06, 0.05, 0x9aa0a6, 'metal');
          b.box(x + 1.4, 3.135, z, 0.07, 0.012, 0.07, 0xb02a2a);
        }
      });
    });

    /* ------------------------------------------------------------------ */
    /*  墙面小件：插座 / 开关 / 钟 / 灭火器 / 急救箱                          */
    /* ------------------------------------------------------------------ */
    function socket(x, y, z, ax, sgn) {
    if (art('wall_socket_shell',x,y,z,ax==='x'?sgn*Math.PI/2:sgn>0?0:Math.PI)) return;
      if (ax === 'x') {
        b.box(x + sgn * 0.006, y, z, 0.012, 0.086, 0.086, 0xe6e6e0);
        b.box(x + sgn * 0.013, y + 0.014, z, 0.004, 0.02, 0.012, 0x1a1c1f);
        b.box(x + sgn * 0.013, y - 0.014, z, 0.004, 0.02, 0.012, 0x1a1c1f);
      } else {
        b.box(x, y, z + sgn * 0.006, 0.086, 0.086, 0.012, 0xe6e6e0);
        b.box(x, y + 0.014, z + sgn * 0.013, 0.012, 0.02, 0.004, 0x1a1c1f);
        b.box(x, y - 0.014, z + sgn * 0.013, 0.012, 0.02, 0.004, 0x1a1c1f);
      }
    }
    socket(-20.8, 0.35, -1.2, 'x', 1); socket(-20.8, 0.35, 3.4, 'x', 1);
    socket(20.8, 0.35, 6.8, 'x', -1); socket(20.8, 0.35, -5.0, 'x', -1);
    socket(-4.3, 0.35, -9.2, 'z', 1); socket(5.2, 0.35, -9.2, 'z', 1);
    socket(-9.4, 0.35, -7.0, 'z', -1); socket(14.4, 0.35, -7.0, 'z', -1);

    /* 店灯总开关（收银区西墙） */
    if (!art('sales_master_light_bezel',-20.8,1.3,10.2,Math.PI/2)) {
      b.box(-20.785, 1.3, 10.2, 0.02, 0.16, 0.1, 0xe8e8e8);
    }
    var swLed = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.05, 0.03), new THREE.MeshBasicMaterial({ color: 0x35d07f }));
    swLed.position.set(-20.772, 1.3, 10.2); scene.add(swLed);
    W.switchLed = swLed.material;

    /* 收银区挂钟 */
    var clock = { c: document.createElement('canvas') };
    clock.c.width = 256; clock.c.height = 128;
    clock.g = clock.c.getContext('2d');
    clock.tex = new THREE.CanvasTexture(clock.c);
    clock.tex.anisotropy = 8;
    var clockM = plane(0.62, 0.31, clock.tex, {});
    clockM.position.set(-20.788, 2.5, 10.2); clockM.rotation.y = Math.PI / 2; scene.add(clockM);
    art('checkout_clock_bezel',-20.788,2.5,10.2,Math.PI/2);
    W.clock = clock;
    W.drawClock = function (s) {
      var g = clock.g;
      g.fillStyle = '#070808'; g.fillRect(0, 0, 256, 128);
      g.fillStyle = '#ff3b2f'; g.font = '700 84px "Consolas","Courier New",monospace';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.shadowColor = '#ff3b2f'; g.shadowBlur = 18;
      g.fillText(s, 128, 68, 234);
      g.shadowBlur = 0;
      clock.tex.needsUpdate = true;
    };
    W.drawClock('00:00');

    /* 员工通道：配电箱 + 电闸 + 灭火器 + 急救箱 + 安全出口灯 */
    var brk = M.poi.breaker2;
    if (!art('corridor_breaker_shell',brk[0],brk[1],-9.17)) {
      b.box(brk[0], brk[1], -9.17, 0.5, 0.7, 0.12, 0x8a9096, 'paintMetal');
      b.box(brk[0], brk[1], -9.105, 0.42, 0.6, 0.01, 0x6f757b, 'paintMetal');
      b.box(brk[0], brk[1] + 0.22, -9.098, 0.14, 0.08, 0.012, 0xffd166);
    }
    var lever = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.05), new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
    lever.position.set(brk[0], 1.6, -9.08); scene.add(lever);
    W.lever = lever;
    [[-13.2, -9.14], [9.0, -9.14]].forEach(function (p) {
      if (!art('corridor_extinguisher',p[0],0.205,-9.1285)) {
        b.box(p[0], 0.42, p[1], 0.34, 0.6, 0.16, 0xb02a2a, 'dark');
        b.quad(p[0], 0.5, p[1] + 0.082, 0.26, 0.13, 'z+', WHITE, 'fire');
        b.box(p[0], 0.76, p[1], 0.1, 0.08, 0.1, 0x1a1c1f, 'dark');
      }
    });
    art('corridor_extinguisher',-4.25,0.56,-9.1285);
    if (!art('corridor_firstaid_case',-2.1,1.5,-9.176)) {
      b.box(-2.1, 1.5, -9.17, 0.32, 0.24, 0.06, 0xe8e8e4);
      b.box(-2.1, 1.5, -9.138, 0.04, 0.14, 0.004, 0xc5281c);
      b.box(-2.1, 1.5, -9.138, 0.14, 0.04, 0.004, 0xc5281c);
    }
    if (!art('staff_exit_housing',-17.4,2.74,-7.012)) {
      b.box(-17.4, 2.74, -6.99, 0.46, 0.2, 0.03, 0x1a1c1f, 'dark');
    }
    var exitM = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.16),
      new THREE.MeshBasicMaterial({ map: NS.surf.tex.exit(), fog: false }));
    exitM.position.set(-17.4, 2.74, -7.012); exitM.rotation.y = Math.PI; scene.add(exitM);
    var exitL = lighting.source(scene, 0x35d07f, 0.2, 4, 1, 'emergency');
    exitL.position.set(-17.4, 2.6, -7.3);
    W.exitLight = exitL;
    W.exitSign = exitM; W.exitGreen = exitM.material.map; W.exitRed = NS.surf.tex.exit(true);

    /* ------------------------------------------------------------------ */
    /*  收银台                                                             */
    /* ------------------------------------------------------------------ */
    function smallRegister(r) {
      if (!art('checkout_lane_220',r.x,0,r.z)) {
        b.box(r.x, 0.52, r.z, r.w, 1.04, r.d, 0x4a515c, 'lam');
        b.box(r.x, 1.06, r.z, r.w + 0.1, 0.04, r.d + 0.1, 0xd6d9dc, 'metal');
        b.box(r.x, 0.55, r.z + r.d / 2 + 0.005, r.w - 0.1, 0.7, 0.02, BLUE);
        b.box(r.x + 0.5, 1.18, r.z + 0.08, 0.46, 0.2, 0.36, 0x24272c, 'dark');
        b.box(r.x + 0.5, 1.4, r.z + 0.14, 0.44, 0.3, 0.06, 0x24272c, 'dark');
      }
      contact(r.x, r.z, r.w + 0.3, r.d + 0.3);
    }
    M.registers.forEach(function (r) {
      if (!r.manned) { smallRegister(r); return; }
      /* 值夜班的那台：台面下中空，店员侧敞开（躲藏点 counter） */
      var x = r.x, z = r.z;
      b.box(x - 0.78, 0.52, z, 0.64, 1.04, 0.8, 0x4a515c, 'lam');
      b.box(x + 0.78, 0.52, z, 0.64, 1.04, 0.8, 0x4a515c, 'lam');
      b.box(x, 1.06, z, 2.2, 0.04, 0.9, 0xd6d9dc, 'metal');
      b.box(x - 0.78, 0.55, z + 0.41, 0.6, 0.7, 0.02, BLUE);
      b.box(x + 0.78, 0.55, z + 0.41, 0.6, 0.7, 0.02, BLUE);
      b.box(x, 0.36, z + 0.39, 0.92, 0.72, 0.02, BLUE);
      b.box(x, 0.91, z + 0.39, 0.92, 0.18, 0.02, BLUE);
      b.box(x - 0.78, 0.62, z - 0.39, 0.6, 0.5, 0.02, 0x6a717c, 'lam');
      b.box(x + 0.78, 0.62, z - 0.39, 0.6, 0.5, 0.02, 0x6a717c, 'lam');
      b.box(x, 0.99, z - 0.37, 0.92, 0.1, 0.06, 0x6a717c, 'paintMetal');
      contact(x, z, 2.5, 1.1);
      /* 收银机 */
      if (!art('checkout_pos',x+0.7,1.42,z+0.105)) {
        b.box(x + 0.7, 1.18, z + 0.08, 0.52, 0.2, 0.4, 0x24272c, 'dark');
        b.box(x + 0.7, 1.42, z + 0.14, 0.5, 0.34, 0.06, 0x24272c, 'dark');
        b.box(x + 0.48, 1.1, z - 0.14, 0.14, 0.04, 0.14, 0x3a3e45, 'dark');
        b.box(x + 0.48, 1.16, z - 0.14, 0.05, 0.1, 0.05, 0x3a3e45, 'dark');
      }
      /* 监控显示器 */
      if (!art('checkout_cctv_casing',x-0.5,1.42,z+0.105)) {
        b.box(x - 0.5, 1.14, z + 0.12, 0.24, 0.12, 0.2, 0x24272c, 'dark');
        b.box(x - 0.5, 1.42, z + 0.14, 0.66, 0.44, 0.06, 0x1c1f24, 'dark');
      }
      /* 收音机 */
      if (!art('checkout_counter_radio',x-1,1.08,z+0.06)) {
        b.box(x - 1.0, 1.17, z + 0.06, 0.38, 0.18, 0.16, 0x4a382e, 'lam');
        b.box(x - 1.0, 1.18, z - 0.025, 0.3, 0.1, 0.01, 0x1a1512, 'dark');
        b.box(x - 0.86, 1.2, z - 0.03, 0.09, 0.09, 0.02, 0x8c8c8c, 'metal');
      }
      /* 小票机 */
      if (!art('checkout_receipt_printer',x+1.02,1.08,z+0.02)) {
        b.box(x + 1.02, 1.15, z + 0.02, 0.24, 0.14, 0.28, 0x34373d, 'dark');
        b.box(x + 1.02, 1.225, z + 0.02, 0.16, 0.012, 0.06, 0x0c0d0e, 'dark');
      }
      /* 柜台前的小货架：口香糖、电池、打火机 */
      var impulse=art('checkout_impulse_trays',x,1.08,z);
      [0, 1, 2].forEach(function (t) {
        if (!impulse) {
          b.box(x, 1.1 + t * 0.07, z + 0.3 - t * 0.04, 0.9, 0.02, 0.12, 0xd9dbde, 'metal');
        }
        for (var gx = x - 0.38; gx < x + 0.42; gx += 0.1) {
          if (Math.random() < 0.12) continue;
          b.box(gx, 1.15 + t * 0.07, z + 0.3 - t * 0.04, 0.08, 0.08, 0.06, tint(), 'prod');
        }
      });
      /* 招财猫：收银台上唯一"像活物"的东西 */
      (function () {
        var g = new THREE.Group(), white = new THREE.MeshPhongMaterial({ color: 0xf3f0e8, emissive: 0x1a1917, specular: 0x2a2a2a, shininess: 36 });
        var body = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 10), white); body.scale.set(1, 1.15, 0.9); body.position.y = 0.085; g.add(body);
        var head = new THREE.Group(); head.position.y = 0.2; g.add(head);
        var skull = new THREE.Mesh(new THREE.SphereGeometry(0.062, 14, 10), white); head.add(skull);
        [-1, 1].forEach(function (s) {
          var ear = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.045, 4), white); ear.position.set(s * 0.04, 0.058, 0); head.add(ear);
          var eye = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.008, 0.004), new THREE.MeshBasicMaterial({ color: 0x111111 }));
          eye.position.set(s * 0.024, 0.008, 0.059); head.add(eye);
        });
        var nose = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.008, 0.004), new THREE.MeshBasicMaterial({ color: 0xb0281c }));
        nose.position.set(0, -0.014, 0.061); head.add(nose);
        var paw = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.09, 8), white); paw.position.set(0.062, 0.2, 0.02); paw.rotation.z = -0.35; g.add(paw);
        var coin = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.008, 12), NS.lam({ color: 0xd9a520 }));
        coin.rotation.x = Math.PI / 2; coin.position.set(-0.012, 0.12, 0.07); g.add(coin);
        var collar = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 6, 14), NS.lam({ color: 0xc5281c }));
        collar.rotation.x = Math.PI / 2; collar.position.y = 0.158; g.add(collar);
        g.position.set(x + 0.25, 1.08, z + 0.25); g.rotation.y = 0.25; scene.add(g);
        W.cat = { group: g, head: head, paw: paw };
      })();
      /* 动态屏幕：POS / 监控 / 报警 */
      var reg = { c: document.createElement('canvas') };
      reg.c.width = 320; reg.c.height = 200;
      reg.g = reg.c.getContext('2d');
      reg.tex = new THREE.CanvasTexture(reg.c);
      reg.tex.anisotropy = 8;
      var regM = plane(0.46, 0.29, reg.tex, {});
      regM.position.set(x + 0.7, 1.42, z + 0.105); regM.rotation.y = Math.PI; scene.add(regM);
      W.reg = reg; W.regScreen = regM.material;
      W.drawReg = function (o) {
        var g = reg.g;
        g.fillStyle = o.warn ? '#240608' : '#062a2e'; g.fillRect(0, 0, 320, 200);
        g.fillStyle = o.warn ? '#8e2019' : '#12b8a6'; g.fillRect(0, 0, 320, 34);
        g.fillStyle = o.warn ? '#ffe4de' : '#04211f'; g.font = '700 20px ' + FONT; g.textAlign = 'left'; g.textBaseline = 'middle';
        g.fillText('67超市 POS', 12, 18);
        g.fillStyle = o.warn ? '#ff6356' : '#bff5ee'; g.font = '22px ' + FONT;
        g.fillText(o.line1 || '', 14, 68);
        if (o.warn) g.fillStyle = '#ffa59e';
        g.fillText(o.line2 || '', 14, 104);
        g.font = '700 30px "Consolas",monospace'; g.fillStyle = '#ffffff';
        g.fillText(o.line3 || '', 14, 152);
        g.fillStyle = o.warn ? '#ff6a5e' : '#7fe0d2'; g.font = '16px ' + FONT;
        g.fillText(o.line4 || '', 14, 186);
        reg.tex.needsUpdate = true;
      };
      W.drawReg({ line1: '夜班  00:00', line2: '收银员：临时工', line3: '¥ 0.00', line4: '等待顾客' });
      var cctvTex = ctex(256, 160, function (g, w, h) {
        g.fillStyle = '#020a05'; g.fillRect(0, 0, w, h);
        g.strokeStyle = '#1f7a3d'; g.lineWidth = 2;
        for (var i = 0; i < 9; i++) { g.beginPath(); g.moveTo(Math.random() * w, 0); g.lineTo(Math.random() * w, h); g.stroke(); }
        g.strokeRect(2, 2, w - 4, h - 4); g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
        g.fillStyle = '#35d07f'; g.font = '700 14px "Consolas",monospace'; g.fillText('CAM 01-08', 8, 18);
        g.fillStyle = '#ff3b30'; g.fillText('REC', w - 40, 18);
      });
      var cctvM = plane(0.6, 0.38, cctvTex, {});
      cctvM.position.set(x - 0.5, 1.42, z + 0.105); cctvM.rotation.y = Math.PI; scene.add(cctvM);
      W.cctvScreen = cctvM.material;
      var alarmTex = ctex(256, 160, function (g, w, h) {
        g.fillStyle = '#4d0809'; g.fillRect(0, 0, w, h);
        g.strokeStyle = '#ef5143'; g.lineWidth = 3; g.strokeRect(5, 5, w - 10, h - 10);
        g.fillStyle = '#ff9787'; g.font = '700 30px ' + FONT; g.textAlign = 'center';
        g.fillText('后区通道', w / 2, 68); g.fillText('信号异常', w / 2, 108);
      });
      W.cctvAlarm = plane(0.6, 0.38, alarmTex, {});
      W.cctvAlarm.position.copy(cctvM.position); W.cctvAlarm.position.z -= 0.003;
      W.cctvAlarm.rotation.y = cctvM.rotation.y; W.cctvAlarm.visible = false;
      scene.add(W.cctvAlarm);
      var dial = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.03), new THREE.MeshBasicMaterial({ color: 0x1a1a1a }));
      dial.position.set(x - 1.0, 1.2, z - 0.032); dial.rotation.y = Math.PI; scene.add(dial);
      W.radioDial = dial.material;
      var receipt = new THREE.Mesh(new THREE.PlaneGeometry(0.075, 0.34), NS.lam({ color: 0xf5f2e8, side: THREE.DoubleSide }));
      receipt.position.set(x + 1.02, 1.08, z - 0.14); receipt.rotation.y = Math.PI; receipt.rotation.x = 0.25;
      receipt.visible = false; scene.add(receipt);
      W.receipt = receipt;
    });

    /* ------------------------------------------------------------------ */
    /*  服务台：微波炉 + 关东煮（躲藏点 serviceDesk 在台面下）                 */
    /* ------------------------------------------------------------------ */
    (function () {
      var sd = M.serviceDesk, x = sd.x, z = sd.z, w = sd.w, d = sd.d;
      if (!art('service_counter_cabinet',x,0,z)) {
        b.box(x - w / 2 + 0.2, 0.52, z, 0.4, 1.04, d, 0x4a515c, 'lam');
        b.box(x + w / 2 - 0.2, 0.52, z, 0.4, 1.04, d, 0x4a515c, 'lam');
        b.box(x, 0.55, z - d / 2 + 0.05, w, 1.04, 0.04, 0x4a515c, 'lam');
        b.box(x, 1.06, z, w, 0.04, d + 0.1, 0xd6d9dc, 'metal');
        b.box(x, 0.62, z - d / 2 + 0.028, w - 0.9, 0.5, 0.02, BLUE);
      }
      contact(x, z, w + 0.3, d + 0.3);
      /* 微波炉：炉门朝店员侧（南） */
      var mx = x - 1.4, mz = z;
      if (!art('service_microwave_shell',mx,1.09,mz)) {
        b.box(mx, 1.25, mz, 0.52, 0.32, 0.38, 0x24272c, 'dark');
      }
      var mwPivot = new THREE.Group(); mwPivot.position.set(mx + 0.26, 1.25, mz + 0.19);
      if (!mount(mwPivot,'service_microwave_door')) {
        var mwDoor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.26, 0.03), NS.lam({ color: 0x2f3339 }));
        mwDoor.position.set(-0.17, 0, 0); mwPivot.add(mwDoor);
      }
        scene.add(mwPivot);
      var mwGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.2), new THREE.MeshBasicMaterial({ color: 0x0a0a0a }));
      mwGlow.position.set(mx, 1.25, mz + 0.195); scene.add(mwGlow);
      W.micro = { pivot: mwPivot, open: false, a: 0 };
      W.microGlow = mwGlow.material;
      /* 关东煮：实拍 6 格高汤食材贴图覆在锅顶 */
      var ox = x - 0.4;
      if (!art('service_oden_warmer',ox,1.08,mz)) {
        b.box(ox, 1.2, mz, 0.5, 0.24, 0.36, 0x9aa0a6, 'metal');
        b.box(ox, 1.31, mz, 0.46, 0.03, 0.34, 0x2a1a12, 'dark');
      }
      var odenMat = NS.lam({ color: 0x5c3a22, specular: 0x3a3228, shininess: 36 });
      var odenSoup = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.34), odenMat);
      odenSoup.rotation.x = -Math.PI / 2;
      odenSoup.position.set(ox, 1.326, mz); scene.add(odenSoup);
      if (NS.tex) NS.tex.loadHero('oden_soup.jpg', { repeat: false, normStrength: 0.6 }, function (rec) {
        odenMat.color.setHex(0xffffff); odenMat.map = rec.tex;
        if (rec.normal) { odenMat.normalMap = rec.normal; odenMat.normalScale.set(0.35, 0.35); }
        odenMat.needsUpdate = true;
      });
      var lidPivot = new THREE.Group(); lidPivot.position.set(ox - 0.18, 1.33, mz);
      if (!mount(lidPivot,'service_oden_lid')) {
        var lid = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.02, 0.34), NS.lam({ color: 0x9aa0a6 }));
        lid.position.set(0.18, 0, 0); lidPivot.add(lid);
      }
        scene.add(lidPivot);
      W.odenLid = lidPivot;
      /* 服务台上的宣传立牌 */
      var promo = plane(1.3, 0.5, signTex(520, 200, '#f4f1e6', '#1e6fd9',
        [['服务台 · 失物招领', 700, 44], ['兑换棍母辣条 · 代收快递', 400, 28]]), { lit: true });
      promo.position.set(x + 1.0, 1.42, z - 0.1); scene.add(promo);
      if (!art('lost_and_found_cradle',x+1,1.08,z-0.1)) {
        b.box(x + 1.0, 1.14, z - 0.12, 1.34, 0.06, 0.04, 0x2b2f36, 'dark');
      }
    })();

    /* ------------------------------------------------------------------ */
    /*  货架（gondola）：hole = 整格挖空（躲藏），face = 单面缺货（补货位），      */
    /*  slot = 给可拿取商品让出的货位                                          */
    /* ------------------------------------------------------------------ */
    function gondola(g, gaps) {
      var x = g.x, z0 = g.z0, z1 = g.z1, len = z1 - z0, zc = (z0 + z1) / 2;
      gaps = gaps || [];
      var hole = gaps.filter(function (q) { return q.kind === 'hole'; })[0];
      function blocked(sx, z, w, y) {
        for (var i = 0; i < gaps.length; i++) {
          var q = gaps[i];
          if (q.kind === 'slot' && Math.abs(y - 0.62) > 0.04) continue;
          if (q.kind === 'hole') { if (z > q.z0 - 0.1 && z + w < q.z1 + 0.1) return true; }
          else if (q.side === sx && z + w > q.z0 - 0.04 && z < q.z1 + 0.04) return true;
        }
        return false;
      }
      var metal=!hole && art('gondola_360',x,0,zc,0,[1,1,len/3.612]);
      if (!metal) {
        b.box(x, 0.075, zc, 1.0, 0.15, len, 0x33373d, 'dark');
        if (hole) {
          b.box(x, 0.95, (z0 + hole.z0) / 2, 0.04, 1.7, hole.z0 - z0, 0xd0d3d6, 'metal');
          b.box(x, 0.95, (hole.z1 + z1) / 2, 0.04, 1.7, z1 - hole.z1, 0xd0d3d6, 'metal');
        } else b.box(x, 0.95, zc, 0.04, 1.7, len, 0xd0d3d6, 'metal');
        b.box(x, 1.82, zc, 1.0, 0.04, len, 0x33373d, 'dark');
      }
      [0.2, 0.62, 1.04, 1.46].forEach(function (y) {
        [-1, 1].forEach(function (sx) {
          if (!metal) {
            if (hole) {
              b.box(x + sx * 0.26, y, (z0 + hole.z0) / 2, 0.46, 0.03, hole.z0 - z0, 0xdadde0, 'metal');
              b.box(x + sx * 0.26, y, (hole.z1 + z1) / 2, 0.46, 0.03, z1 - hole.z1, 0xdadde0, 'metal');
            } else b.box(x + sx * 0.26, y, zc, 0.46, 0.03, len, 0xdadde0, 'metal');
            b.quad(x + sx * 0.492, y, zc, len, 0.045, sx > 0 ? 'x+' : 'x-', WHITE, 'tag', [0, 0, len / 0.24, 1]);
          }
          var faced=false;
          for (var z = z0 + 0.1; z < z1 - 0.12;) {
            var w = 0.2 + Math.random() * 0.14, h = 0.12 + Math.random() * 0.17, d = 0.24 + Math.random() * 0.1;
            if (z + w > z1 - 0.06) break;
            if (!blocked(sx, z, w, y) && Math.random() > 0.06) {
              var kind=g.dept==='household' ? (y>1?'soft_tissues':'laundry_liquid') :
                'shelf_products_06#'+['can_330','pet_500','milk_gable_250','cup_noodles_105','pouch_rice_crackers_065','yoghurt_cup_120'][Math.abs(Math.floor(x*5+y*7+z))%6];
              if(!faced&&y>0.4&&w>0.225&&art(kind,x+sx*0.31,y+0.015,z+w/2,sx*Math.PI/2))faced=true;
              else b.box(x + sx * (0.49 - d / 2 - 0.02), y + 0.015 + h / 2, z + w / 2, d, h, w, tint(), 'prod');
            }
            z += w + 0.02 + Math.random() * 0.03;
          }
        });
      });
      if (!metal) {
        b.box(x, 0.95, z0 - 0.02, 1.0, 1.8, 0.04, BLUE);
        b.box(x, 0.95, z1 + 0.02, 1.0, 1.8, 0.04, BLUE);
      }
      contact(x, zc, 1.5, len + 0.5);
    }
    var GONDOLA_GAPS = {
      gBn: [{ kind: 'hole', z0: -2.75, z1: -1.45 }],
      gHs: [{ kind: 'hole', z0: 4.55, z1: 5.85 }],
      gEn: [{ kind: 'face', side: 1, z0: -2.7, z1: -1.3 }]
    };
    /* 可拿取商品要在货架上有个看得见的位置：按 M.shelves 自动让出货位 */
    M.shelves.forEach(function (s) {
      var g = M.gondolas.filter(function (q) {
        return s.item[2] > q.z0 && s.item[2] < q.z1 && Math.abs(s.item[0] - q.x) < 0.55;
      })[0];
      if (!g) return;
      (GONDOLA_GAPS[g.id] || (GONDOLA_GAPS[g.id] = [])).push({
        kind: 'slot', side: s.item[0] < g.x ? -1 : 1, z0: s.item[2] - 0.115, z1: s.item[2] + 0.115
      });
    });
    M.gondolas.forEach(function (g) { gondola(g, GONDOLA_GAPS[g.id]); });
    (function () {
      var face = null;
      Object.keys(GONDOLA_GAPS).forEach(function (id) {
        GONDOLA_GAPS[id].forEach(function (q) {
          if (q.kind !== 'face') return;
          face = { g: M.gondolas.filter(function (x) { return x.id === id; })[0], q: q };
        });
      });
      if (!face) return;
      W.restockGap = {
        x: face.g.x + face.q.side * 0.33, side: face.q.side,
        ys: [0.2, 0.62, 1.04, 1.46], z0: face.q.z0, z1: face.q.z1, step: 0.24
      };
    })();

    /* 促销堆头：stack = 纸箱堆，tower = 四柱展示架（躲藏点 promoTower 在 p3） */
    M.promos.forEach(function (p) {
      if (!art(p.kind==='stack'?'promo_pallet':'promo_tower',p.x,0,p.z)) {
        if (p.kind === 'stack') {
          b.box(p.x, 0.07, p.z, p.w, 0.14, p.d, 0xb89a6a, 'pallet');
          [[-0.26, 0.36, -0.2], [0.26, 0.36, -0.2], [-0.26, 0.36, 0.2], [0.26, 0.36, 0.2],
           [-0.13, 0.84, -0.1], [0.13, 0.84, 0.1], [0, 1.3, 0]].forEach(function (q) {
            b.box(p.x + q[0], q[1], p.z + q[2], 0.46, 0.44, 0.36, tint(), 'card');
          });
          b.box(p.x, 1.62, p.z, 0.5, 0.2, 0.06, 0xd7263d);
        } else {
          [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) {
            b.box(p.x + c[0] * (p.w / 2 - 0.05), 0.8, p.z + c[1] * (p.d / 2 - 0.05), 0.06, 1.6, 0.06, 0x33373d, 'dark');
          });
          b.box(p.x, 1.62, p.z, p.w, 0.06, p.d, 0x33373d, 'dark');
          b.box(p.x, 0.12, p.z, p.w, 0.06, p.d, 0x33373d, 'dark');
          /* 东面敞开（朝出口），其余三面码货 */
          b.box(p.x - p.w / 2 + 0.12, 0.85, p.z, 0.2, 1.4, p.d - 0.2, tint(), 'prod');
          b.box(p.x, 0.85, p.z - p.d / 2 + 0.12, p.w - 0.2, 1.4, 0.2, tint(), 'prod');
          b.box(p.x, 0.85, p.z + p.d / 2 - 0.12, p.w - 0.2, 1.4, 0.2, tint(), 'prod');
          b.box(p.x, 1.72, p.z, 0.7, 0.22, 0.06, 0xd7263d);
        }
      }
      contact(p.x, p.z, p.w + 0.3, p.d + 0.3);
    });

    /* ------------------------------------------------------------------ */
    /*  冷藏柜 / 冷冻柜 / 生鲜台                                             */
    /* ------------------------------------------------------------------ */
    var fridgeLabels = new NS.Batch();
    var glowMat = new THREE.MeshBasicMaterial({ color: 0xd8efff });
    W.fridgeGlow = glowMat;
    W.fridgeDoors = [];
    M.coolers.forEach(function (c, ci) {
      var w = c.x1 - c.x0, cx = (c.x0 + c.x1) / 2, zf = c.z + c.depth / 2, zb = c.z - c.depth / 2;
      var artCooler=c.depth>=1.2 && has('upright_chiller_620') && NS.models.parts('upright_chiller_620').length===5;
      var scaleX=w/6.2;
      if(artCooler)art(ci===0||ci===2?'upright_chiller_620#body':'upright_chiller_620',cx,0,c.z,0,[scaleX,1,1]);
      if (!artCooler) {
        b.box(cx, 1.2, zb + 0.1, w, 2.0, 0.2, 0x1b1e23, 'dark');
        b.box(cx, 2.32, c.z, w, 0.24, c.depth, BLUE);
        b.box(cx, 0.1, c.z, w, 0.2, c.depth, 0x2a2d33, 'dark');
        b.box(c.x0 + 0.05, 1.2, c.z, 0.1, 2.0, c.depth, 0x1b1e23, 'dark');
        b.box(c.x1 - 0.05, 1.2, c.z, 0.1, 2.0, c.depth, 0x1b1e23, 'dark');
      }
      for (var fy = 0.42; fy < 2.1; fy += 0.42) {
        if (!artCooler) {
          b.box(cx, fy, c.z + 0.05, w - 0.2, 0.02, c.depth - 0.3, 0xd3d9de, 'metal');
        }
        for (var bx = c.x0 + 0.25; bx < c.x1 - 0.15; bx += 0.22) {
          if (Math.random() < 0.1) continue;
          var bc = tint();
          b.box(bx, fy + 0.155, zf - 0.16, 0.09, 0.26, 0.09, bc, 'lam');
          b.box(bx, fy + 0.30, zf - 0.16, 0.05, 0.035, 0.05, bc, 'lam');
          fridgeLabels.quad(bx, fy + 0.15, zf - 0.113, 0.085, 0.20, 'z+', bc, 'prod');
        }
      }
      var glow = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.2, 1.9), glowMat);
      glow.position.set(cx, 1.2, zf - 0.2); scene.add(glow);
      var doors = ci === 0 || ci === 2 ? 4 : 0;
      if (doors) {
        var dw = w / doors;
        if (!artCooler) {
          for (var i = 0; i <= doors; i++) b.box(c.x0 + i * dw, 1.2, zf - 0.03, 0.06, 2.0, 0.06, 0x33373d, 'dark');
        }
        for (var k = 0; k < doors; k++) {
          var px = c.x0 + k * dw;
          var pv = new THREE.Group(); pv.position.set(px + 0.03, 1.2, zf - 0.03);
          if (!artCooler || !mount(pv,'upright_chiller_620#chill_door_0'+(k+1),0,0,0,0,[scaleX,1,1])) {
            var gl = new THREE.Mesh(new THREE.PlaneGeometry(dw - 0.06, 1.95),
              new THREE.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide }));
            gl.position.set((dw - 0.06) / 2, 0, 0); pv.add(gl);
            var hd = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.5, 0.05), NS.lam({ color: 0x9aa0a6 }));
            hd.position.set(dw - 0.1, 0, 0.03); pv.add(hd);
          }
          scene.add(pv);
          var d = { pivot: pv, open: false, a: 0, x: px + dw / 2, z: zf, active: k % 2 === 0, fog: null };
          if (d.active) {
            var fog = new THREE.Mesh(new THREE.PlaneGeometry(dw - 0.1, 1.85),
              new THREE.MeshBasicMaterial({ color: 0xdcefff, transparent: true, opacity: 0, depthWrite: false }));
            fog.position.set(d.x, 1.2, zf - 0.12); scene.add(fog);
            d.fog = fog.material;
          }
          W.fridgeDoors.push(d);
        }
      } else if (!artCooler) {
        for (var j = 1; j < 4; j++) b.box(c.x0 + j * w / 4, 1.2, zf - 0.03, 0.06, 2.0, 0.06, 0x33373d, 'dark');
        var sg = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.1, 1.95),
          new THREE.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.11, depthWrite: false, side: THREE.DoubleSide }));
        sg.position.set(cx, 1.2, zf - 0.03); scene.add(sg);
      }
      contact(cx, c.z, w + 0.4, c.depth + 0.5);
    });
    W.fridgeLabels = fridgeLabels.build();
    W.fridgeLabels.traverse(function (m) { if (m.isMesh) m.receiveShadow = true; });
    scene.add(W.fridgeLabels);
    /* 两台冷藏柜之间的夹缝（躲藏点 coolerGap）加个顶棚 */
    if (!art('coolergap_canopy_base',-8.4,0,-6.2)) {
      b.box(-8.4, 2.32, -6.2, 0.8, 0.24, 1.2, BLUE);
      b.box(-8.4, 0.05, -6.2, 0.8, 0.1, 1.2, 0x2a2d33, 'dark');
    }

    M.freezers.forEach(function (f) {
      if (!art('island_freezer_320',f.x,0,f.z,0,[f.w/3.202,0.93,1])) {
        b.box(f.x, 0.44, f.z, f.w, 0.88, f.d - 0.3, 0xdfe4e8, 'metal');
        b.box(f.x, 0.9, f.z, f.w - 0.06, 0.06, f.d - 0.38, 0xbfe0f5, 'gloss');
        b.box(f.x, 0.05, f.z, f.w - 0.04, 0.1, f.d - 0.28, 0x24272c, 'dark');
        b.box(f.x, 0.5, f.z + f.d / 2 - 0.145, f.w - 0.1, 0.3, 0.01, BLUE);
        b.box(f.x, 0.5, f.z - f.d / 2 + 0.145, f.w - 0.1, 0.3, 0.01, BLUE);
      }
      contact(f.x, f.z, f.w + 0.3, f.d + 0.3);
    });
    /* 冷库门（装饰，常闭）：躲藏点 freezer 就在它和东墙之间的凹位里 */
    if (!art('coldroom_door',20.1,0,-6.72)) {
      b.box(20.1, 1.1, -6.72, 1.2, 2.2, 0.1, 0xc9d2d8, 'metal');
      b.box(20.1, 1.1, -6.66, 0.03, 0.3, 0.06, 0x9aa0a6, 'metal');
      b.box(20.1, 1.55, -6.665, 0.34, 0.34, 0.02, 0x0a0f14, 'dark');
    }
    if (!art('coldroom_alcove',20.1,0,-5.9)) {
      b.box(19.52, 1.15, -5.9, 0.06, 2.3, 1.6, 0x8a9096, 'paintMetal');
      b.box(20.68, 1.15, -5.9, 0.06, 2.3, 1.6, 0x8a9096, 'paintMetal');
      b.box(20.1, 2.33, -5.9, 1.3, 0.06, 1.7, 0x8a9096, 'paintMetal');
    }

    /* 生鲜台上要给电子秤和可拿取商品让出位置 */
    var RESERVED = M.shelves.map(function (s) { return s.item; }).concat([M.poi.freshScale]);
    function taken(x, z) {
      for (var i = 0; i < RESERVED.length; i++) {
        if (Math.abs(RESERVED[i][0] - x) < 0.28 && Math.abs(RESERVED[i][2] - z) < 0.28) return true;
      }
      return false;
    }
    M.produce.forEach(function (p) {
      if (!art('produce_island_counter',p.x,0,p.z)) {
        b.box(p.x, 0.42, p.z, p.w, 0.84, p.d, 0x3d4249, 'dark');
        b.box(p.x, 0.86, p.z, p.w + 0.04, 0.04, p.d + 0.04, 0xd6d9dc, 'metal');
        b.box(p.x, 0.06, p.z, p.w - 0.06, 0.12, p.d - 0.06, 0x24272c, 'dark');
        b.box(p.x, 0.5, p.z + p.d / 2 + 0.005, p.w - 0.1, 0.5, 0.01, BLUE);
        b.box(p.x, 0.5, p.z - p.d / 2 - 0.005, p.w - 0.1, 0.5, 0.01, BLUE);
      }
      var fruit = p.kind === 'fruit' ? 0xb3261e : 0x3f8f3a;
      for (var ix = 0; ix < 7; ix++) for (var iz = 0; iz < 3; iz++) {
        var fx = p.x - p.w / 2 + 0.3 + ix * 0.43, fz = p.z - p.d / 2 + 0.28 + iz * 0.42;
        if (Math.random() < 0.12 || taken(fx, fz)) continue;
        if (!art(ix===3&&iz===0?'produce_tray_empty':p.kind==='fruit'?'produce_tray_apples':'produce_tray_greens',fx,0.88,fz,(ix+iz)%4*Math.PI/2)) {
          b.box(fx, 0.93, fz, 0.32, 0.1, 0.32, Math.random() < 0.3 ? 0xe8a33a : fruit, 'lam');
        }
      }
      contact(p.x, p.z, p.w + 0.3, p.d + 0.3);
    });
    /* 电子秤 */
    var fs = M.poi.freshScale;
    if (!art('fresh_counter_scale',fs[0],0.88,fs[2],Math.PI)) {
      b.box(fs[0], 0.92, fs[2], 0.26, 0.04, 0.22, 0x9aa0a6, 'metal');
      b.box(fs[0], 0.96, fs[2], 0.2, 0.06, 0.18, 0x3a3e45, 'dark');
      b.box(fs[0], 1.06, fs[2] - 0.12, 0.22, 0.2, 0.03, 0x24272c, 'dark');
    }

    /* ------------------------------------------------------------------ */
    /*  躲藏用的小围挡：货筐堆 / 托盘围挡                                     */
    /* ------------------------------------------------------------------ */
    function hideNook(sp, face) {
      var s = M.solid(sp.id);
      if (!s) {
        var pal = M.pallets.filter(function (p) { return Math.abs(p.x - sp.x) < 0.05 && Math.abs(p.z - sp.z) < 0.05; })[0];
        if (pal) s = M.solid(pal.id);
      }
      if (!s) return;
      var r = s.rect, cx = (r[0] + r[2]) / 2, cz = (r[1] + r[3]) / 2, w = r[2] - r[0], d = r[3] - r[1];
      var wall = 0.05, hgt = 1.15;
      if (sp.id!=='produceBin' || !art('fresh_produce_hide_crates',cx,0,cz)) {
        b.box(cx, hgt, cz, w + 0.04, 0.05, d + 0.04, 0x3a3f45, 'dark');
        if (face !== 'x+') b.box(r[2] - wall / 2, hgt / 2, cz, wall, hgt, d, 0x2f6f4a, 'lam');
        if (face !== 'x-') b.box(r[0] + wall / 2, hgt / 2, cz, wall, hgt, d, 0x2f6f4a, 'lam');
        if (face !== 'z+') b.box(cx, hgt / 2, r[3] - wall / 2, w, hgt, wall, 0x3a7f58, 'lam');
        if (face !== 'z-') b.box(cx, hgt / 2, r[1] + wall / 2, w, hgt, wall, 0x3a7f58, 'lam');
        /* 开口一侧码一排矮箱，探头刚好从上面看出去 */
        var lx = face === 'x+' ? r[2] - 0.12 : face === 'x-' ? r[0] + 0.12 : cx;
        var lz = face === 'z+' ? r[3] - 0.12 : face === 'z-' ? r[1] + 0.12 : cz;
        var lw = face === 'x+' || face === 'x-' ? 0.2 : w - 0.12, ld = face === 'x+' || face === 'x-' ? d - 0.12 : 0.2;
        b.box(lx, 0.2, lz, lw, 0.4, ld, tint(), 'card');
      }
      contact(cx, cz, w + 0.4, d + 0.4);
    }
    var NOOK_FACE = { produceBin: 'z-', dockPallet: 'z+' };
    Object.keys(NOOK_FACE).forEach(function (id) {
      hideNook(M.hideSpots.filter(function (h) { return h.id === id; })[0], NOOK_FACE[id]);
    });

    /* ------------------------------------------------------------------ */
    /*  67餐厅：6 张餐桌（t5 是四腿桌，躲藏点 diningBooth 在桌下）              */
    /* ------------------------------------------------------------------ */
    M.tables.forEach(function (t) {
      if (!art(t.id==='t5'?'dining_hide_table':'dining_pedestal',t.x,0,t.z)) {
        b.box(t.x, 0.74, t.z, t.w, 0.05, t.d, 0xd9d2c0, 'lam');
        if (t.id === 't5') {
          [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) {
            b.box(t.x + c[0] * (t.w / 2 - 0.08), 0.36, t.z + c[1] * (t.d / 2 - 0.08), 0.07, 0.72, 0.07, 0x3a3f45, 'dark');
          });
        } else {
          b.box(t.x, 0.36, t.z, 0.16, 0.72, 0.16, 0x3a3f45, 'dark');
          b.box(t.x, 0.03, t.z, 0.6, 0.06, 0.6, 0x2b2f36, 'dark');
        }
      }
      if (!art('dining_red_tray',t.x+0.14,0.765,t.z-0.12,t.x*0.1)) {
        [0, 1, 2, 3].forEach(function (i) {
          b.box(t.x + (i % 2 ? 0.22 : -0.22), 0.79, t.z + (i < 2 ? 0.22 : -0.22), 0.24, 0.04, 0.24,
            i === 1 ? 0xb3261e : 0xf1eee4, 'gloss');
        });
      }
      if(t.id!=='t5') art('dining_tube_chair',t.x,0,t.z+(t.z>12?0.71:-0.71),t.z>12?Math.PI:0);
      contact(t.x, t.z, t.w + 0.3, t.d + 0.3);
    });
    /* 餐厅取餐口 + 菜单灯箱 */
    if (!art('menu_lightbox',19.6,1.3,15.7)) {
      b.box(19.6, 1.3, 15.7, 2.2, 1.2, 0.16, 0x24272c, 'dark');
    }
    var menu = plane(2.0, 1.0, signTex(640, 320, '#12233f', '#ffd23a',
      [['67 餐厅', 700, 86], ['巧克力酱拌面 ¥5', 400, 34], ['红肠酱拌面 ¥5', 400, 34]]), { lit: true });
    menu.position.set(19.6, 1.3, 15.61); menu.rotation.y = Math.PI; scene.add(menu);
    art('takeout_sill',19.6,0.648,15.7);

    /* ------------------------------------------------------------------ */
    /*  后仓：托盘货架 / 货堆 / 武器围笼                                      */
    /* ------------------------------------------------------------------ */
    var STEEL = 0x4a5058, STEEL_D = 0x2f343a;
    function palletLoad(xc, y, z, maxH) {
      if (!art('backroom_pallet_cartons#pallet_1200',xc,y,z)) {
        b.box(xc, y + 0.07, z, 1.2, 0.14, 1.0, 0xb89a6a, 'pallet');
      }
      if (Math.random() < 0.3) {
        var hh = Math.min(maxH, 0.6 + Math.random() * 0.7);
        b.box(xc, y + 0.14 + hh / 2, z, 1.1, hh, 0.92, WHITE, 'wrap');
        return;
      }
      var layers = 1 + ((Math.random() * 3) | 0), yy = y + 0.14;
      for (var l = 0; l < layers; l++) {
        var bh = 0.26 + Math.random() * 0.16, nx = 2 + ((Math.random() * 2) | 0), bw = 1.12 / nx, bd = 0.92 / 2;
        if (yy + bh - y - 0.14 > maxH) break;
        for (var a = 0; a < nx; a++) for (var c = 0; c < 2; c++) {
          if (l === layers - 1 && Math.random() < 0.08) continue;
          b.box(xc - 0.56 + (a + 0.5) * bw, yy + bh / 2, z - 0.46 + (c + 0.5) * bd, bw - 0.02, bh, bd - 0.02, tint(), 'card');
        }
        yy += bh;
      }
    }
    function rackRow(r, hide) {
      var z = r.z, x0 = r.x0, x1 = r.x1, bays = r.bays, dep = r.depth, H = 3.6, i, s;
      var bl = (x1 - x0) / bays;
      var hideBay = hide ? Math.floor((hide.x - x0) / bl) : -1;
      if (!art('warehouse_rack_5bay',(x0+x1)/2,0,z)) {
        for (i = 0; i <= bays; i++) {
          var x = x0 + i * bl;
          for (s = -1; s <= 1; s += 2) {
            var zz = z + s * (dep / 2 - 0.045);
            b.box(x, H / 2, zz, 0.09, H, 0.07, WHITE, 'rackB');
            b.box(x, 0.006, zz, 0.17, 0.012, 0.15, WHITE, 'rust');
            b.box(x, 0.17, zz, 0.105, 0.3, 0.085, WHITE, 'rust');
          }
          [0.3, 1.5, 2.7].forEach(function (y) { b.box(x, y, z, 0.035, 0.035, dep - 0.16, WHITE, 'rackB'); });
          [[0.3, 1.5], [1.5, 2.7]].forEach(function (p, k) {
            var sg = k % 2 ? -1 : 1;
            b.beam([x, p[0], z + sg * (dep / 2 - 0.09)], [x, p[1], z - sg * (dep / 2 - 0.09)], 0.03, 0.03, WHITE, 'rackB');
          });
        }
        [1.55, 2.75].forEach(function (y) {
          for (i = 0; i < bays; i++) for (s = -1; s <= 1; s += 2) {
            b.box(x0 + (i + 0.5) * bl, y, z + s * (dep / 2 - 0.045), bl - 0.09, 0.12, 0.05, WHITE, 'rackO');
          }
        });
      }
      [0, 1.61, 2.81].forEach(function (y, lv) {
        for (i = 0; i < bays; i++) {
          if ((i === hideBay && lv <= 1) || Math.random() < 0.16) continue;
          palletLoad(x0 + (i + 0.5) * bl, y, z, [1.3, 1.05, 0.7][lv]);
        }
      });
      if (hide) {
        var aisle = Math.sign(hide.fz - z), coverZ = z + aisle * 0.39;
        b.box(x0 + (hideBay + 0.5) * bl, 1.58, z, bl - 0.12, 0.055, dep - 0.05, 0x977a54, 'pallet');
        b.box(hide.x - 0.54, 0.35, coverZ - aisle * 0.11, 0.40, 0.70, 0.44, 0xb29a7b, 'card');
        b.box(hide.x + 0.54, 0.25, coverZ - aisle * 0.11, 0.42, 0.50, 0.44, 0x9e866d, 'card');
        b.box(hide.x + 0.54, 0.66, coverZ - aisle * 0.12, 0.36, 0.32, 0.36, 0xb39a79, 'card');
        b.box(hide.x, 0.09, coverZ, 0.72, 0.18, 0.20, 0x977a54, 'pallet');
        b.box(hide.x, 0.40, z - aisle * 0.44, 0.80, 0.80, 0.10, 0x977a54, 'pallet');
      }
      contact((x0 + x1) / 2, z, x1 - x0 + 0.8, dep + 0.9);
    }
    var whHide = M.hideSpots.filter(function (h) { return h.id === 'whRack'; })[0];
    M.racks.forEach(function (r) { rackRow(r, whHide); });

    /* 托盘堆（做了躲藏围挡的那几块已经在上面建好） */
    M.pallets.forEach(function (p) {
      if (M.hideSpots.some(function (h) { return Math.abs(h.x - p.x) < 0.05 && Math.abs(h.z - p.z) < 0.05; })) return;
      if (!art('backroom_pallet_cartons#pallet_1200',p.x,0,p.z)) {
        b.box(p.x, 0.07, p.z, 1.2, 0.14, 1.0, 0xb89a6a, 'pallet');
      }
      if (!p.stack || p.id==='pl7' || !art(p.stack>2?'wrap_paper_tall':'wrap_mixed_low',p.x,0.14,p.z)) {
        if (p.stack) b.box(p.x, 0.14 + p.stack * 0.14, p.z, 1.1, p.stack * 0.28, 0.9, tint(), 'card');
      }
      contact(p.x, p.z, 1.6, 1.4);
      if(p.id==='pl1')art('warehouse_pallet_jack',p.x,0,p.z+0.61,Math.PI);
    });
    /* 补货点：刚拆出来的一托货 */
    var sp = M.solid('stockPallet').rect;
    if (!art('backroom_pallet_cartons#pallet_1200',(sp[0]+sp[2])/2,0,(sp[1]+sp[3])/2)) {
      b.box((sp[0] + sp[2]) / 2, 0.07, (sp[1] + sp[3]) / 2, 1.2, 0.14, 1.0, 0xb89a6a, 'pallet');
    }
    if (!art('restock_carton_stack',(sp[0]+sp[2])/2,0,(sp[1]+sp[3])/2)) {
      [[-0.28, 0.38, -0.23], [0.28, 0.38, -0.23], [-0.28, 0.38, 0.23], [0.28, 0.38, 0.23], [0, 0.86, 0]].forEach(function (q) {
        b.box((sp[0] + sp[2]) / 2 + q[0], q[1], (sp[1] + sp[3]) / 2 + q[2], 0.5, 0.48, 0.42, tint(), 'card');
      });
    }
    contact((sp[0] + sp[2]) / 2, (sp[1] + sp[3]) / 2, 1.7, 1.5);
    /* 纸箱堆 */
    var bp = M.solid('boxPile').rect;
    [[0.25, 0.3, 0.25], [0.75, 0.3, 0.3], [0.3, 0.3, 0.75], [0.7, 0.3, 0.7], [0.5, 0.85, 0.5]].forEach(function (q) {
      b.box(bp[0] + q[0], q[1], bp[1] + q[2], 0.44, 0.5, 0.44, tint(), 'card');
    });
    contact((bp[0] + bp[2]) / 2, (bp[1] + bp[3]) / 2, 1.5, 1.3);

    /* 武器围笼（后仓东北角）：西面 + 南面 + 北面是钢丝网，东面是墙 */
    (function () {
      var C = M.cage, CX0 = C.x0, CX1 = C.x1, CZ0 = C.z0, CZ1 = C.z1, CH = C.h;
      var CGX0 = C.gate.x0, CGX1 = C.gate.x1;
      function meshQuad(x0, z0, x1, z1) {
        var len = Math.sqrt((x1 - x0) * (x1 - x0) + (z1 - z0) * (z1 - z0)), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
        if (Math.abs(x1 - x0) < 0.01) b.quad(cx, CH / 2, cz, len, CH, 'x+', WHITE, 'mesh', [0, 0, len / 0.5, CH / 0.5]);
        else b.quad(cx, CH / 2, cz, len, CH, 'z+', WHITE, 'mesh', [0, 0, len / 0.5, CH / 0.5]);
      }
      meshQuad(CX0, CZ0, CX0, CZ1);
      meshQuad(CX0, CZ0, CX1, CZ0);
      meshQuad(CX0, CZ1, CGX0, CZ1);
      meshQuad(CGX1, CZ1, CX1, CZ1);
      [[CX0, CZ0], [CX0, CZ1], [CGX0, CZ1], [CGX1, CZ1]].forEach(function (p) {
        b.box(p[0], CH / 2, p[1], 0.06, CH, 0.06, STEEL, 'steel');
      });
      b.box(CX0, CH, (CZ0 + CZ1) / 2, 0.06, 0.06, CZ1 - CZ0, STEEL, 'steel');
      b.box((CX0 + CX1) / 2, CH, CZ0, CX1 - CX0, 0.06, 0.06, STEEL, 'steel');
      b.box((CX0 + CX1) / 2, CH, CZ1, CX1 - CX0, 0.06, 0.06, STEEL, 'steel');
      b.box(CX0, 1.3, (CZ0 + CZ1) / 2, 0.05, 0.05, CZ1 - CZ0, STEEL, 'steel');
      b.box((CX0 + CGX0) / 2, 1.3, CZ1, CGX0 - CX0, 0.05, 0.05, STEEL, 'steel');
      b.box((CGX1 + CX1) / 2, 1.3, CZ1, CX1 - CGX1, 0.05, 0.05, STEEL, 'steel');

      var cagePivot = new THREE.Group();
      cagePivot.position.set(CGX0, 0, CZ1);
      var gateMesh = new THREE.Mesh(new THREE.PlaneGeometry(CGX1 - CGX0, CH), NS.surf.mat('mesh', true));
      gateMesh.material.side = THREE.DoubleSide;
      gateMesh.position.set((CGX1 - CGX0) / 2, CH / 2, 0);
      cagePivot.add(gateMesh);
      var gateFrameT = new THREE.Mesh(new THREE.BoxGeometry(CGX1 - CGX0, 0.05, 0.05), NS.surf.mat('steel', true));
      gateFrameT.position.set((CGX1 - CGX0) / 2, CH - 0.025, 0); cagePivot.add(gateFrameT);
      var gateFrameM = gateFrameT.clone(); gateFrameM.position.y = 1.3; cagePivot.add(gateFrameM);
      var gateLock = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.15, 0.08), new THREE.MeshBasicMaterial({ color: 0xffd166 }));
      gateLock.position.set(CGX1 - CGX0 - 0.14, 1.25, 0.05); cagePivot.add(gateLock);
      scene.add(cagePivot);
      var cageDoorCol = [CGX0, CZ1 - 0.08, CGX1, CZ1 + 0.08];
      W.colliders.push(cageDoorCol);
      W.cageDoor = {
        pivot: cagePivot, lock: gateLock, open: false, a: 0, col: cageDoorCol,
        pos: new THREE.Vector3((CGX0 + CGX1) / 2, 1.25, CZ1)
      };

      /* 里面的货架 */
      [0.5, 1.1, 1.7].forEach(function (y) {
        b.box(-8.68, y, -13.9, 0.5, 0.04, 3.1, 0x5a6068, 'dark');
        for (var z = -15.3; z < -12.5; z += 0.42) b.box(-8.68, y + 0.15, z + 0.18, 0.34, 0.26, 0.3, tint(), 'prod');
      });
      /* 武器台 + M870 拾取模型 + 白色粘液弹药箱 */
      var gun = C.gun, ammo = C.ammo;
      b.box(gun[0], 0.45, gun[2], 1.2, 0.9, 0.65, 0x2b3038, 'dark');
      b.box(gun[0], 0.92, gun[2], 1.26, 0.04, 0.70, 0xffd166, 'paintMetal');
      var gunPickup = new THREE.Group();
      gunPickup.position.set(gun[0], 0.98, gun[2]);
      var gmBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.65, 10), NS.lam({ color: 0x22262c }));
      gmBarrel.rotation.z = Math.PI / 2; gmBarrel.position.set(0.08, 0.05, 0); gunPickup.add(gmBarrel);
      var gmTube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.45, 10), NS.lam({ color: 0x333840 }));
      gmTube.rotation.z = Math.PI / 2; gmTube.position.set(0.02, 0.02, 0); gunPickup.add(gmTube);
      var gmBody = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.075, 0.048), NS.lam({ color: 0x1b1e24 }));
      gmBody.position.set(-0.1, 0.035, 0); gunPickup.add(gmBody);
      var gmPump = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.045, 0.045), NS.lam({ color: 0x7c4a26 }));
      gmPump.position.set(0.08, 0.015, 0); gunPickup.add(gmPump);
      var gmStock = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.09, 0.042), NS.lam({ color: 0x6a3c1e }));
      gmStock.position.set(-0.34, 0.01, 0); gmStock.rotation.z = 0.14; gunPickup.add(gmStock);
      var gunGlow = lighting.source(gunPickup, 0x78f0ff, 1.35, 6.5, 1.4);
      gunGlow.position.set(0, 0.55, 0);
      scene.add(gunPickup);
      W.gunPickup = gunPickup;
      W.shotgunPickup = { group: gunPickup, taken: false, pos: [gun[0], gun[1] + 0.15, gun[2]] };

      var ammoCrate = new THREE.Group();
      ammoCrate.position.set(ammo[0], 0, ammo[2]);
      var acBox = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.46, 0.46), NS.lam({ color: 0xf4f1e6 }));
      acBox.position.y = 0.23; ammoCrate.add(acBox);
      var acBand = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.1, 0.48), NS.lam({ color: 0x1e6fd9 }));
      acBand.position.y = 0.24; ammoCrate.add(acBand);
      scene.add(ammoCrate);
      W.warehouseAmmo = { group: ammoCrate, pos: [ammo[0], ammo[1], ammo[2]] };

      var cageSign = plane(1.35, 0.28, ctex(480, 104, function (g, w, h) {
        g.fillStyle = '#c9a227'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#16181a'; g.font = '700 34px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('后仓重器 · 镇店霰弹枪（上锁）', w / 2, h / 2 + 2);
      }), { lit: true });
      cageSign.position.set((CGX0 + CGX1) / 2, 2.25, CZ1 + 0.04); scene.add(cageSign);
      W.milkSupplySpots = [
        new THREE.Vector3(ammo[0], 0.5, ammo[2]),
        new THREE.Vector3(M.poi.freshShelfA[0], 1.0, M.poi.freshShelfA[2]),
        new THREE.Vector3(M.poi.coolerB[0], 1.1, M.poi.coolerB[2])
      ];
      W.cageGunPos = new THREE.Vector3(gun[0], gun[1], gun[2]);
      contact((CX0 + CX1) / 2, (CZ0 + CZ1) / 2, CX1 - CX0 + 0.4, CZ1 - CZ0 + 0.4);
    })();

    /* 后仓 / 卸货区吊灯：state 1 = 正常，2 = 接触不良，0 = 坏了 */
    W.whFix = M.whFix; W.whPanels = [];
    M.whFix.forEach(function (f) {
      var x = f[0], z = f[1], y = 3.5;
      if (!art('loading_batten_housing',x,y+0.012,z)) {
        b.box(x, y + 0.05, z, 1.5, 0.07, 0.2, 0x6a7078, 'steel');
      }
      [-0.6, 0.6].forEach(function (dx) { b.beam([x + dx, y + 0.08, z], [x + dx, 4.2, z], 0.02, 0.02, 0x8a8a8a, 'paintMetal'); });
      var pm = new THREE.MeshBasicMaterial({ color: f[2] ? 0xe8f0ff : 0x30343a });
      var pn = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.14), pm);
      pn.rotation.x = Math.PI / 2; pn.position.set(x, y + 0.012, z); scene.add(pn);
      W.whPanels.push(pm);
    });
    /* 后仓地面标线 + 仓库存货须知 */
    if (!art('line_warehouse',-10.6,0.004,-12.5,Math.PI/2)) {
      b.quad(-10.6, 0.004, -12.5, 0.1, 6.6, 'y+', WHITE, 'line', [0, 0, 1, 16.5]);
    }
    if (!art('line_warehouse',-19.9,0.004,-12.5,Math.PI/2)) {
      b.quad(-19.9, 0.004, -12.5, 0.1, 6.6, 'y+', WHITE, 'line', [0, 0, 1, 16.5]);
    }
    var notice = plane(0.9, 0.62, ctex(450, 310, function (g, w, h) {
      g.fillStyle = '#e9e6dc'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#8a1c16'; g.fillRect(0, 0, w, 62);
      g.fillStyle = '#f2efe6'; g.font = '700 34px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('仓库存货须知', w / 2, 32);
      g.fillStyle = '#25221c'; g.font = '25px ' + FONT; g.textAlign = 'left';
      ['一、叉车作业时，人员不得靠近', '二、严禁攀爬货架', '三、贵重品围笼随手锁门', '四、寄放物品不得移动', '五、下班前检查卷帘门'].forEach(function (t, i) {
        g.fillText(t, 26, 98 + i * 44);
      });
    }), { lit: true });
    notice.position.set(-13.0, 1.62, -9.412); notice.rotation.y = Math.PI; scene.add(notice);
    art('backroom_notice_holder',-13,1.62,-9.412);
    /* 卸货区：卷帘门（装饰）+ 手推车 + 地面黄线 */
    var ru = M.poi.rollup;
    if (!art('loading_shutter',ru[0],0,-15.72)) {
      b.quad(ru[0], 1.5, -15.75, 3.0, 3.0, 'z+', WHITE, 'shutter');
      b.box(ru[0] - 1.56, 1.5, -15.72, 0.12, 3.0, 0.08, 0x8a9096, 'paintMetal');
      b.box(ru[0] + 1.56, 1.5, -15.72, 0.12, 3.0, 0.08, 0x8a9096, 'paintMetal');
      b.box(ru[0], 3.08, -15.72, 3.24, 0.16, 0.1, 0x8a9096, 'paintMetal');
    }
    b.box(ru[0] + 1.9, 1.4, -15.7, 0.22, 0.3, 0.1, 0xd4a81e, 'hazard');
    art('loading_notice',19.52,2.11,-15.792);
    var ht = M.poi.handTruck;
    if (!art('dock_hand_truck',ht[0],0,ht[2])) {
      [-0.2, 0.2].forEach(function (dz) {
        b.beam([ht[0] - 0.1, 0.12, ht[2] + dz], [ht[0] + 0.12, 1.3, ht[2] + dz], 0.035, 0.035, 0xa8281e, 'paintMetal');
        b.box(ht[0] - 0.12, 0.11, ht[2] + dz + (dz > 0 ? 0.05 : -0.05), 0.05, 0.22, 0.05, 0x1a1c1f, 'dark');
      });
      [0.45, 0.8, 1.15].forEach(function (y) { b.box(ht[0] - 0.1 + (y - 0.12) * 0.173, y, ht[2], 0.03, 0.03, 0.4, 0xa8281e, 'paintMetal'); });
      b.box(ht[0] - 0.22, 0.012, ht[2], 0.26, 0.02, 0.44, 0x8a8f96, 'paintMetal');
    }
    if (!art('line_dock_union',17.6,0.004,-12.5)) {
      b.quad(16.0, 0.004, -12.5, 0.1, 6.4, 'y+', 0xffd23a, 'line', [0, 0, 1, 16]);
      b.quad(19.2, 0.004, -12.5, 0.1, 6.4, 'y+', 0xffd23a, 'line', [0, 0, 1, 16]);
      b.quad(17.6, 0.004, -15.2, 3.4, 0.1, 'y+', 0xffd23a, 'line', [0, 0, 8.5, 1]);
    }
    /* 油桶 */
    var drumGeo = new THREE.CylinderGeometry(0.29, 0.29, 0.88, 14), drumMat = NS.surf.mat('drum', true);
    [[-20.2, -9.75, 0.3], [-19.5, -9.8, 1.9], [14.9, -9.8, 4.1], [15.6, -9.75, 2.2]].forEach(function (p) {
      if (!art('warehouse_steel_drum',p[0],0,p[1],p[2])) {
        var d = new THREE.Mesh(drumGeo, drumMat); d.position.set(p[0], 0.44, p[1]); d.rotation.y = p[2]; scene.add(d);
      }
      contact(p[0], p[1], 0.9, 0.9);
    });

    /* ------------------------------------------------------------------ */
    /*  卫生间                                                             */
    /* ------------------------------------------------------------------ */
    var PORC = 0xf2f4f3;
    var sk = M.solid('wcSink').rect, ss = M.solid('stallSide').rect;
    var sf = M.solid('stallFront').rect, dr = M.solid('wcDryer').rect;
    (function () {
      var r = M.zone('restroom').rects[0], x0 = r[0], z0 = r[1], x1 = r[2];
      var zs = -9.4, cx = (x0 + x1) / 2, cz = (z0 + zs) / 2, w = x1 - x0, d = zs - z0;
      /* 墙砖到 1.9m（南墙实际在 z = -9.4，房间矩形多算了 0.2 的墙厚） */
      b.quad(x0 + 0.012, 0.95, cz, d, 1.9, 'x+', PORC, 'tile');
      b.quad(x1 - 0.012, 0.95, cz, d, 1.9, 'x-', PORC, 'tile');
      b.quad(cx, 0.95, z0 + 0.012, w, 1.9, 'z+', PORC, 'tile');
      var od = M.openings.filter(function (o) { return o.id === 'o_wc'; })[0];
      b.quad((x0 + od.x0) / 2, 0.95, zs - 0.012, od.x0 - x0, 1.9, 'z-', PORC, 'tile');
      b.quad((od.x1 + x1) / 2, 0.95, zs - 0.012, x1 - od.x1, 1.9, 'z-', PORC, 'tile');
      /* 隔间（东南角） */
      b.box((ss[0] + ss[2]) / 2, 1.1, (ss[1] + ss[3]) / 2, ss[2] - ss[0], 1.9, ss[3] - ss[1], 0x8b9698, 'paintMetal');
      b.box((sf[0] + sf[2]) / 2, 1.1, (sf[1] + sf[3]) / 2, sf[2] - sf[0], 1.9, sf[3] - sf[1], 0x8b9698, 'paintMetal');
      b.box((ss[0] + x1) / 2, 2.09, sf[1], x1 - ss[0], 0.06, 0.05, 0x8b9698, 'paintMetal');
      /* 马桶：盖子掀着，里面是黑的 */
      var tl = M.solid('toilet').rect, tx = (tl[0] + tl[2]) / 2;
      if (!art('washroom_toilet',tx,0,-15.425)) {
        b.box(tx, 0.2, tl[1] + 0.38, 0.38, 0.4, 0.5, PORC, 'gloss');
        b.box(tx, 0.6, tl[1] + 0.08, 0.42, 0.36, 0.16, PORC, 'gloss');
        b.box(tx, 0.405, tl[1] + 0.4, 0.3, 0.02, 0.38, 0x0c0e10);
        b.box(tx, 0.66, tl[1] + 0.18, 0.38, 0.44, 0.03, PORC, 'gloss');
      }
      function handprint(x, y, z, ry) {
        var g = new THREE.Group();
        var mat = new THREE.MeshBasicMaterial({ color: 0x1a0b0b, transparent: true, opacity: 0.8, depthWrite: false });
        g.add(new THREE.Mesh(new THREE.CircleGeometry(0.08, 8), mat));
        for (var f = 0; f < 4; f++) {
          var a = -0.5 + f * 0.33;
          var fg = new THREE.Mesh(new THREE.CircleGeometry(0.018, 6), mat);
          fg.scale.set(1, 3.4, 1);
          fg.position.set(Math.sin(a) * 0.12, Math.cos(a) * 0.12, 0);
          fg.rotation.z = -a;
          g.add(fg);
        }
        g.position.set(x, y, z); g.rotation.y = ry; scene.add(g);
        return g;
      }
      handprint(ss[0] - 0.005, 1.25, ss[1] + 0.7, -Math.PI / 2);
      /* 洗手台 + 水龙头 + 镜子框 */
      var sx = (sk[0] + sk[2]) / 2, sz = (sk[1] + sk[3]) / 2;
      if (!art('wc_pedestal_basin',-4.78,0,sz)) {
        b.box(sx, 0.82, sz, sk[2] - sk[0], 0.1, sk[3] - sk[1], PORC, 'gloss');
        b.box(sk[0] + 0.08, 0.42, sz, 0.16, 0.72, 0.3, PORC, 'gloss');
        b.box(sk[0] + 0.14, 0.98, sz, 0.04, 0.22, 0.04, 0x9aa0a6, 'metal');
        b.box(sk[0] + 0.1, 1.08, sz, 0.14, 0.03, 0.04, 0x9aa0a6, 'metal');
      }
      if (!art('wc_mirror_frame_open',-5,1.55,sz)) {
        b.box(sk[0] + 0.01, 1.55, sz, 0.02, 0.92, 0.72, 0x2b3036, 'dark');
      }
      /* 烘手机 + 垃圾桶 + 开关面板 */
      var bn = M.solid('wcBin').rect;
      if (!art('restroom_dryer',(dr[0]+dr[2])/2,1.25,(dr[1]+dr[3])/2)) {
        b.box((dr[0] + dr[2]) / 2, 1.25, (dr[1] + dr[3]) / 2, dr[2] - dr[0], 0.32, dr[3] - dr[1], 0xd8dcdc, 'gloss');
      }
      if (!art('restroom_open_bin',(bn[0]+bn[2])/2,0,(bn[1]+bn[3])/2)) {
        b.box((bn[0] + bn[2]) / 2, 0.25, (bn[1] + bn[3]) / 2, bn[2] - bn[0], 0.5, bn[3] - bn[1], 0x3a3f45, 'dark');
      }
      b.box(-2.1, 1.3, zs - 0.012, 0.1, 0.14, 0.02, 0xe8e8e8);
      var restPanel = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.04, 0.3), new THREE.MeshBasicMaterial({ color: 0xf2fff8 }));
      restPanel.position.set(cx, 2.87, cz); scene.add(restPanel);
      W.restPanel = restPanel.material;
      /* 镜子：一张实时重画的画布 */
      var mir = { c: document.createElement('canvas') };
      mir.c.width = 192; mir.c.height = 256;
      mir.g = mir.c.getContext('2d');
      mir.tex = new THREE.CanvasTexture(mir.c);
      var mirM = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.86), new THREE.MeshBasicMaterial({ map: mir.tex }));
      mirM.position.set(sk[0] + 0.022, 1.55, sz); mirM.rotation.y = Math.PI / 2; scene.add(mirM);
      W.mirror = mir;
      var stream = new THREE.Mesh(new THREE.PlaneGeometry(0.03, 0.2),
        new THREE.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
      stream.position.set(sk[0] + 0.2, 0.97, sz); stream.rotation.y = Math.PI / 2; stream.visible = false; scene.add(stream);
      W.stream = stream;
      var pool = new THREE.Mesh(new THREE.CircleGeometry(0.13, 10),
        new THREE.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.55, depthWrite: false }));
      pool.rotation.x = -Math.PI / 2; pool.position.set(sk[0] + 0.26, 0.875, sz); pool.visible = false; scene.add(pool);
      W.pool = pool;
      /* 隔间门：铰链在侧隔板，门扇占满 stallSide 与 stallFront 之间的缺口 */
      var stPivot = new THREE.Group(); stPivot.position.set(ss[2], 0, (sf[1] + sf[3]) / 2);
      if (!mount(stPivot,'stall_hinged_leaf',0,0,0)) {
        var stDr = boxMesh(0.74, 1.84, 0.04, 0x9aa5a7); stDr.position.set(0.37, 1.07, 0);
        stPivot.add(stDr);
      }
        scene.add(stPivot);
      var stallCol = [ss[2], sf[1] - 0.02, sf[0], sf[3] + 0.02];
      W.colliders.push(stallCol);
      W.stallDoor = { pivot: stPivot, open: false, a: 0, col: stallCol };
    })();

    /* ------------------------------------------------------------------ */
    /*  监控室 / 员工休息室 / 老板办公室                                     */
    /* ------------------------------------------------------------------ */
    (function () {
      var dk = M.solid('cctvDesk').rect, dcx = (dk[0] + dk[2]) / 2, dcz = (dk[1] + dk[3]) / 2;
      if (!art('security_console',dcx,0,dcz)) {
        b.box(dcx, 0.37, dcz, dk[2] - dk[0], 0.74, dk[3] - dk[1], 0x3a3f47, 'dark');
        b.box(dcx, 0.76, dcz, dk[2] - dk[0] + 0.1, 0.04, dk[3] - dk[1] + 0.06, 0x4a515c, 'lam');
      }
      [-1.2, -0.4, 0.4, 1.2].forEach(function (dx, i) {
        var scr = plane(0.62, 0.38, ctex(256, 160, function (g, w, h) {
          g.fillStyle = '#020a05'; g.fillRect(0, 0, w, h);
          g.strokeStyle = '#1f7a3d'; g.lineWidth = 2;
          for (var k = 0; k < 7; k++) { g.beginPath(); g.moveTo(Math.random() * w, 0); g.lineTo(Math.random() * w, h); g.stroke(); }
          g.strokeRect(2, 2, w - 4, h - 4);
          g.fillStyle = '#35d07f'; g.font = '700 15px "Consolas",monospace';
          g.fillText(['CAM 01 门厅', 'CAM 02 收银', 'CAM 03 卖场', 'CAM 04 生鲜'][i], 8, 20);
          g.fillStyle = '#ff3b30'; g.fillText('REC', w - 44, 20);
        }), {});
        scr.position.set(dcx + dx, 1.05, dcz - 0.17); scene.add(scr);
        if (!art('security_monitor_shell',dcx+dx,1.05,dcz-0.17)) {
          b.box(dcx + dx, 1.05, dcz - 0.2, 0.68, 0.44, 0.04, 0x16181c, 'dark');
          b.box(dcx + dx, 0.83, dcz - 0.2, 0.1, 0.08, 0.06, 0x16181c, 'dark');
        }
      });
      var ch = M.solid('cctvChair').rect, ccx = (ch[0] + ch[2]) / 2, ccz = (ch[1] + ch[3]) / 2;
      if (!art('cctv_duty_chair',ccx,0,ccz)) {
        b.box(ccx, 0.45, ccz, 0.46, 0.06, 0.46, 0x2b2f36, 'dark');
        b.box(ccx, 0.72, ccz - 0.22, 0.44, 0.5, 0.06, 0x2b2f36, 'dark');
        b.box(ccx, 0.22, ccz, 0.06, 0.44, 0.06, 0x8a8f96, 'paintMetal');
        b.box(ccx, 0.03, ccz, 0.5, 0.04, 0.5, 0x24272c, 'dark');
      }
      var mic = M.poi.paMic;
      if (!art('pa_mic_floor_stand',mic[0],0,mic[2])) {
        b.box(mic[0], 0.02, mic[2], 0.3, 0.04, 0.3, 0x24272c, 'dark');
        b.box(mic[0], 0.6, mic[2], 0.03, 1.16, 0.03, 0x8a8f96, 'paintMetal');
        b.box(mic[0], 1.2, mic[2], 0.06, 0.14, 0.06, 0x1a1c1f, 'dark');
      }
      contact(dcx, dcz, dk[2] - dk[0] + 0.4, 1.1);
    })();

    (function () {
      /* 储物柜：门朝东，pivot 在柜门南端 */
      var lockerEdgeMat = NS.surf.mat('paintMetal', true).clone();
      lockerEdgeMat.color.setHex(0x4a6a8a);
      var lockerFaceMats = [lockerEdgeMat.clone(), lockerEdgeMat.clone(), lockerEdgeMat.clone()];
      W.lockers = [];
      ['lockerA', 'lockerC', 'lockerB'].forEach(function (id, idx) {
        var s = M.solid(id).rect, cz = (s[1] + s[3]) / 2, w = s[3] - s[1];
        var newLocker=NS.models.parts('staff_locker').includes('Door_Pivot') && art('staff_locker#body',(s[0]+s[2])/2,0,cz);
        if (!newLocker) {
          b.box((s[0] + s[2]) / 2, 0.95, cz, s[2] - s[0], 1.9, w, 0x4a6a8a, 'paintMetal');
        }
        var pv = new THREE.Group(); pv.position.set(s[2] + 0.015, 0.95, cz - w / 2 + 0.04);
        if (!newLocker || !mount(pv,'staff_locker#Door_Pivot',0,0,0)) {
          var mats = [lockerEdgeMat, lockerEdgeMat, lockerEdgeMat, lockerEdgeMat, lockerFaceMats[idx], lockerFaceMats[idx]];
          var dr = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.72, w - 0.08), mats);
          dr.position.set(0, 0, (w - 0.08) / 2); pv.add(dr);
          var hd = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.03), NS.lam({ color: 0x9aa0a6 }));
          hd.position.set(0.03, 0, w - 0.16); pv.add(hd);
        }
        scene.add(pv);
        W.lockers.push({ pivot: pv, open: false, a: 0, dir: -1, pos: new THREE.Vector3(s[2] + 0.3, 1.2, cz) });
      });
      if (NS.tex) NS.tex.loadHero('locker_door.jpg', { repeat: false, normStrength: 0.9 }, function (rec) {
        lockerFaceMats.forEach(function (fm, idx) {
          var t = idx === 1 ? rec.tex.clone() : rec.tex;
          if (idx === 1) { t.wrapS = THREE.RepeatWrapping; t.repeat.x = -1; t.offset.x = 1; t.needsUpdate = true; }
          fm.color.setHex(0xffffff); fm.map = t;
          if (rec.normal) {
            var nt = idx === 1 ? rec.normal.clone() : rec.normal;
            if (idx === 1) { nt.wrapS = THREE.RepeatWrapping; nt.repeat.x = -1; nt.offset.x = 1; nt.needsUpdate = true; }
            fm.normalMap = nt; fm.normalScale.set(0.65, 0.65);
          }
          fm.needsUpdate = true;
        });
      });
      var so = M.solid('sofa').rect, scx = (so[0] + so[2]) / 2, scz = (so[1] + so[3]) / 2;
      if (!art('staff_sofa',scx,0,scz)) {
        b.box(scx, 0.22, scz, so[2] - so[0], 0.44, so[3] - so[1], 0x6b5a48, 'lam');
        b.box(scx, 0.62, so[1] + 0.07, so[2] - so[0], 0.5, 0.14, 0x6b5a48, 'lam');
        b.box(so[0] + 0.06, 0.4, scz, 0.12, 0.6, so[3] - so[1], 0x5a4b3c, 'lam');
        b.box(so[2] - 0.06, 0.4, scz, 0.12, 0.6, so[3] - so[1], 0x5a4b3c, 'lam');
      }
      contact(scx, scz, so[2] - so[0] + 0.4, 1.1);
      var lt = M.solid('loungeTable').rect, ltx = (lt[0] + lt[2]) / 2, ltz = (lt[1] + lt[3]) / 2;
      if (!art('staff_lounge_table',ltx,0,ltz)) {
        b.box(ltx, 0.4, ltz, lt[2] - lt[0], 0.04, lt[3] - lt[1], 0x8a6a44, 'lam');
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c) {
          b.box(ltx + c[0] * 0.34, 0.19, ltz + c[1] * 0.24, 0.05, 0.38, 0.05, 0x2b2f36, 'dark');
        });
      }
      var wt = M.solid('water').rect, wtx = (wt[0] + wt[2]) / 2, wtz = (wt[1] + wt[3]) / 2;
      if (!art('water_dispenser',wtx,0,wtz)) {
        b.box(wtx, 0.55, wtz, 0.44, 1.1, 0.44, 0xe6e9ec, 'lam');
        b.box(wtx, 1.25, wtz, 0.3, 0.3, 0.3, 0x7fc4ee, 'gloss');
        b.box(wtx, 0.75, wtz - 0.23, 0.2, 0.16, 0.02, 0x24272c, 'dark');
      }
      contact(wtx, wtz, 0.8, 0.8);
      art('tea_cabinet',9.17,0,-12.03,Math.PI/2);
      /* 会晃的吊灯（L.back 的宿主） */
      var bl = M.lights.filter(function (l) { return l.role === 'back'; })[0];
      var lamp = new THREE.Group(); lamp.position.set(bl.x, 3.2, bl.z);
      var cord = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.7, 0.02), NS.lam({ color: 0x111111 }));
      cord.position.y = -0.35; lamp.add(cord);
      if (!mount(lamp,'staff_pendant_shade',0,-0.72,0)) {
        var shade = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.17, 6), NS.lam({ color: 0x2a2d31, flatShading: true }));
        shade.position.y = -0.72; lamp.add(shade);
      }
      var bulb = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe2a8 }));
      bulb.position.y = -0.81; lamp.add(bulb);
      scene.add(lamp);
      W.lamp = lamp; W.backBulb = bulb.material;
    })();

    (function () {
      var bd = M.solid('bossDesk').rect, bcx = (bd[0] + bd[2]) / 2, bcz = (bd[1] + bd[3]) / 2;
      if (!art('boss_desk',bcx,0,bcz)) {
        b.box(bcx, 0.37, bcz, bd[2] - bd[0], 0.74, bd[3] - bd[1], 0x5b4630, 'lam');
        b.box(bcx, 0.76, bcz, bd[2] - bd[0] + 0.1, 0.04, bd[3] - bd[1] + 0.08, 0x7a5c3c, 'lam');
        b.box(bd[0] + 0.15, 0.37, bcz, 0.3, 0.7, bd[3] - bd[1] - 0.1, 0x4a3826, 'lam');
        b.box(bd[2] - 0.15, 0.37, bcz, 0.3, 0.7, bd[3] - bd[1] - 0.1, 0x4a3826, 'lam');
      }
      contact(bcx, bcz, bd[2] - bd[0] + 0.4, 1.2);
      var ph = M.poi.bossPhone;
      if (!art('boss_landline',ph[0],0.78,ph[2])) {
        b.box(ph[0], 0.81, ph[2], 0.2, 0.05, 0.22, 0x24272c, 'dark');
        b.box(ph[0], 0.85, ph[2] - 0.08, 0.22, 0.05, 0.07, 0x1a1c1f, 'dark');
      }
      var ch = M.solid('bossChair').rect, ccx = (ch[0] + ch[2]) / 2, ccz = (ch[1] + ch[3]) / 2;
      if (!art('boss_office_chair',ccx,0,ccz)) {
        b.box(ccx, 0.45, ccz, 0.5, 0.07, 0.5, 0x3a2f28, 'lam');
        b.box(ccx, 0.75, ch[1] + 0.04, 0.48, 0.55, 0.07, 0x3a2f28, 'lam');
        b.box(ccx, 0.22, ccz, 0.06, 0.44, 0.06, 0x8a8f96, 'paintMetal');
        b.box(ccx, 0.03, ccz, 0.52, 0.04, 0.52, 0x24272c, 'dark');
      }
      var sf = M.solid('bossSafe').rect, sfx = (sf[0] + sf[2]) / 2, sfz = (sf[1] + sf[3]) / 2;
      if (!art('boss_office_cash_cabinet',sfx,0,sfz)) {
        b.box(sfx, 0.55, sfz, 0.6, 1.1, 0.7, 0x4a5058, 'paintMetal');
        b.box(sfx, 0.55, sf[3] + 0.01, 0.5, 1.0, 0.02, 0x3a4048, 'paintMetal');
        b.box(sfx + 0.15, 0.6, sf[3] + 0.025, 0.16, 0.16, 0.03, 0x9aa0a6, 'metal');
        b.box(sfx - 0.15, 0.6, sf[3] + 0.025, 0.16, 0.16, 0.03, 0x9aa0a6, 'metal');
      }
      var pa = M.solid('bossPA').rect, pax = (pa[0] + pa[2]) / 2, paz = (pa[1] + pa[3]) / 2;
      if (!art('boss_office_pa_rack',pax,0,paz)) {
        b.box(pax, 0.5, paz, 0.8, 1.0, 0.7, 0x3a3f47, 'dark');
        b.box(pax, 1.02, paz, 0.84, 0.04, 0.74, 0x4a515c, 'lam');
        b.box(pax - 0.05, 1.14, paz, 0.1, 0.2, 0.5, 0x24272c, 'dark');
        b.box(pax - 0.11, 1.12, paz + 0.2, 0.02, 0.06, 0.06, 0x35d07f);
      }
      /* 花名册（办公室南墙内侧）+ 招牌 */
      var ro = M.poi.bossRoster;
      var roster = plane(1.0, 0.7, ctex(400, 280, function (g, w, h) {
        g.fillStyle = '#e9e6dc'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#254931'; g.fillRect(0, 0, w, 54);
        g.fillStyle = '#f1eee4'; g.font = '700 30px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('67 超市 · 员工花名册', w / 2, 28);
        g.fillStyle = '#2a2620'; g.font = '22px ' + FONT; g.textAlign = 'left';
        ['老板  小丑', '夜班  MJ（爱慕杰）', '理货  阿强', '收银  小美', '卸货  大刘'].forEach(function (t, i) {
          g.fillText(t, 28, 86 + i * 38);
          g.strokeStyle = '#8a8272'; g.lineWidth = 1; g.strokeRect(20, 70 + i * 38, w - 40, 32);
        });
      }), { lit: true });
      roster.position.set(ro[0], ro[1], -9.412); roster.rotation.y = Math.PI; scene.add(roster);
      var logo = plane(1.7, 0.62, signTex(512, 186, '#12233f', '#ffd23a', [['67 超市', 700, 96], ['老板办公室', 400, 30]]), { lit: true });
      logo.position.set(bcx, 2.25, -15.788); scene.add(logo);
      art('boss_office_logo_mount',12,2.25,-15.788);
    })();

    /* ------------------------------------------------------------------ */
    /*  员工通道：拖把桶 + 警示牌                                            */
    /* ------------------------------------------------------------------ */
    var mb = M.solid('mopBucket').rect, mbcx = (mb[0] + mb[2]) / 2, mbcz = (mb[1] + mb[3]) / 2;
    if (!art('mop_trolley',mbcx,0,mbcz)) {
      b.box(mbcx, 0.2, mbcz, 0.36, 0.4, 0.36, 0x2f5d8a, 'dark');
      b.box(mbcx + 0.12, 0.75, mbcz + 0.05, 0.04, 1.3, 0.04, 0x8a6a3c, 'lam');
    }
    var warn = plane(0.9, 0.5, signTex(360, 200, '#e8c81e', '#16181a',
      [['员工通道', 700, 46], ['非工作人员 禁止入内', 700, 30]]), { lit: true });
    warn.position.set(-10.6, 1.7, -6.788); warn.rotation.y = 0; scene.add(warn);
    art('staff_only_placard',-10.6,1.7,-6.788);

    /* ------------------------------------------------------------------ */
    /*  悬挂区域标识 / 货架编号 / 墙面导向图 / 促销海报                        */
    /* ------------------------------------------------------------------ */
    M.hangSigns.forEach(function (s) {
      var tex = ctex(512, 128, function (g, w, h) {
        g.fillStyle = s.color; g.fillRect(0, 0, w, h);
        g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = '700 56px ' + FONT; g.fillText(s.text, w / 2, 46, w - 30);
        g.font = '400 26px ' + FONT; g.fillStyle = 'rgba(255,255,255,0.86)';
        g.fillText(s.sub, w / 2, 100, w - 30);
      });
      var detailedSign=art('hanger_frame_'+Math.round(s.w*10),s.x,2.5,s.z);
      if (!detailedSign) {
        b.box(s.x, 2.5, s.z, s.w, 0.52, 0.04, DARK, 'dark');
      }
      [-1, 1].forEach(function (side) {
        var face = plane(s.w - 0.06, 0.46, tex);
        face.position.set(s.x, 2.5, s.z + side * 0.022);
        face.rotation.y = side < 0 ? Math.PI : 0;
        scene.add(face);
      });
      if (!detailedSign) {
        [-1, 1].forEach(function (dx) { b.box(s.x + dx * (s.w / 2 - 0.2), 2.86, s.z, 0.02, 0.68, 0.02, 0x8a8f96, 'paintMetal'); });
      }
    });
    M.aisleTags.forEach(function (t) {
      var tex = ctex(160, 96, function (g, w, h) {
        g.fillStyle = '#f4f1e6'; g.fillRect(0, 0, w, h);
        g.fillStyle = '#1e6fd9'; g.fillRect(0, 0, w, 22);
        g.fillStyle = '#16181a'; g.font = '700 54px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(t.label, w / 2, 62);
      });
      var face = plane(0.5, 0.3, tex, { lit: true });
      face.position.set(t.x, 1.5, t.z + (t.z < 0 ? 0.005 : -0.005));
      face.rotation.y = t.z < 0 ? 0 : Math.PI;
      scene.add(face);
      art('aisle_tag_bezel',t.x,1.5,face.position.z,face.rotation.y);
    });
    /* 墙面导向图（可交互查看的大地图） */
    M.directory.forEach(function (d) {
      var r = M.rooms[0].rect;
      var tex = ctex(768, 544, function (g, w, h) {
        g.fillStyle = '#12233f'; g.fillRect(0, 0, w, h);
        g.strokeStyle = '#ffd23a'; g.lineWidth = 6; g.strokeRect(10, 10, w - 20, h - 20);
        g.fillStyle = '#ffd23a'; g.font = '700 40px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(d.name, w / 2, 46);
        var sx = (w - 60) / (r[2] - r[0]), sz = (h - 110) / (r[3] - r[1]);
        M.zones.forEach(function (zn) {
          zn.rects.forEach(function (zr) {
            if (zr[1] > r[3] || zr[3] < r[1] || zr[0] > r[2] || zr[2] < r[0]) return;
            var x = 30 + (Math.max(zr[0], r[0]) - r[0]) * sx, y = 80 + (Math.max(zr[1], r[1]) - r[1]) * sz;
            var ww = (Math.min(zr[2], r[2]) - Math.max(zr[0], r[0])) * sx, hh = (Math.min(zr[3], r[3]) - Math.max(zr[1], r[1])) * sz;
            g.fillStyle = zn.id === 'corridor' ? '#3a4a63' : zn.id === 'warehouse' || zn.id === 'dock' ? '#4a3f33' : '#24507a';
            g.fillRect(x + 1, y + 1, ww - 2, hh - 2);
            g.fillStyle = '#e8ecef'; g.font = '700 15px ' + FONT;
            if (ww > 60) g.fillText(zn.name, x + ww / 2, y + hh / 2, ww - 8);
          });
        });
        g.fillStyle = '#ff6b5e'; g.font = '700 20px ' + FONT; g.textAlign = 'left';
        g.fillText('● 您在这里', 30, h - 28);
      });
      var board = plane(d.w, d.h, tex, { lit: true });
      var off = 0.012, rot = { 'z+': 0, 'z-': Math.PI, 'x+': Math.PI / 2, 'x-': -Math.PI / 2 }[d.dir];
      var nx = d.dir === 'x+' ? 1 : d.dir === 'x-' ? -1 : 0, nz = d.dir === 'z+' ? 1 : d.dir === 'z-' ? -1 : 0;
      board.position.set(d.x + nx * off, d.y, d.z + nz * off);
      board.rotation.y = rot;
      scene.add(board);
      if (!art(d.z>0?'directory_entrance':'directory_rear',d.x,d.y,d.z,rot)) {
        var back = boxMesh(d.w + 0.08, d.h + 0.08, 0.04, 0x1a1c1f);
        back.position.set(d.x - nx * 0.02, d.y, d.z - nz * 0.02);
        back.rotation.y = rot;
        scene.add(back);
      }
    });

    /* 海报：坐标就是墙面，搭建时向外偏 1.2cm */
    function posterTex(copy, bg, band) {
      var tex = ctex(384, 512, function (g, w, h) {
        g.fillStyle = bg; g.fillRect(0, 0, w, h);
        speckle(g, w, h, 400, 0.06, false);
        g.fillStyle = band; g.fillRect(0, 0, w, 96);
        g.fillStyle = '#ffffff'; g.font = '700 56px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(copy.title, w / 2, 50, 342);
        g.fillStyle = '#22252b'; g.font = '700 40px ' + FONT;
        copy.lines.forEach(function (t, i) { g.fillText(t, w / 2, 170 + i * 62, 342); });
      });
      function footer(s) {
        var g = tex.image.getContext('2d');
        g.fillStyle = bg; g.fillRect(24, 392, 336, 70);
        g.fillStyle = '#40444a'; g.font = '24px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(s || copy.footer, 192, 428, 330); tex.needsUpdate = true;
      }
      footer();
      return { tex: tex, footer: footer };
    }
    function drawRulesCanvas(g, w, h, paperImg) {
      if (paperImg) g.drawImage(paperImg, 0, 0, w, h);
      else { g.fillStyle = '#e9e2cd'; g.fillRect(0, 0, w, h); speckle(g, w, h, 320, 0.04, false); }
      g.fillStyle = '#2e3c36'; g.font = '700 54px ' + FONT; g.textAlign = 'center';
      g.fillText('夜班工作清单', w / 2, 92);
      g.fillStyle = '#6b6252'; g.font = '22px ' + FONT;
      g.fillText('67超市 24H', w / 2, 134);
      g.textAlign = 'left'; g.fillStyle = '#2a2620'; g.strokeStyle = '#2a2620'; g.lineWidth = 2; g.font = '26px ' + FONT;
      NS.story.checklist.forEach(function (t, i) {
        var y = 215 + i * 62;
        g.strokeRect(42, y - 22, 24, 24); g.fillText(t, 86, y);
      });
    }
    var rulesTex = ctex(512, 720, function (g, w, h) { drawRulesCanvas(g, w, h, null); });
    if (NS.tex) NS.tex.loadImage('paper_old.jpg', function (im) {
      var c = rulesTex.image;
      drawRulesCanvas(c.getContext('2d'), c.width, c.height, im);
      rulesTex.needsUpdate = true;
    });
    var hiring = posterTex(NS.story.posters.hiring, '#f1eee4', '#254931');
    var food = posterTex(NS.story.posters.food, '#eef2f7', '#1e6fd9');
    var sale = posterTex({ title: '本期特卖', lines: ['满 67 减 6', '辣条第二包半价'], footer: '67超市 · 促销堆头' }, '#fdf3e3', '#d7263d');
    W.posterTime = hiring.footer;
    M.posters.forEach(function (p) {
      var tex = p.kind === 'rules' ? rulesTex : p.kind === 'hire' ? hiring.tex : p.kind === 'noodle' ? food.tex : sale.tex;
      var m = plane(0.6, 0.8, tex, { lit: true });
      var off = 0.012, rot = { 'z+': 0, 'z-': Math.PI, 'x+': Math.PI / 2, 'x-': -Math.PI / 2 }[p.dir];
      m.position.set(p.x + (p.dir === 'x+' ? off : p.dir === 'x-' ? -off : 0), p.y,
        p.z + (p.dir === 'z+' ? off : p.dir === 'z-' ? -off : 0));
      m.rotation.y = rot;
      scene.add(m);
      art(p.kind==='rules'?'notice_poster_corner_mount':'poster_snap_rails',p.x,p.y,p.z,rot);
      if (p.kind === 'rules' && p.dir === 'x+') W.rulesMesh = m;
    });

    /* 店招霓虹（挂在玻璃内侧，内外两面都能读） */
    var neonTex = ctex(512, 256, function (g, w, h) {
      g.clearRect(0, 0, w, h);
      g.shadowColor = '#ff8a1f'; g.shadowBlur = 24;
      g.fillStyle = '#ffb347'; g.font = '900 120px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('24H', w / 2, 90);
      g.shadowColor = '#3d8bff'; g.shadowBlur = 18;
      g.fillStyle = '#8fc0ff'; g.font = '700 54px ' + FONT;
      g.fillText('67超市', w / 2, 200);
    });
    if (!art('storefront_neon_frame',-6.6,1.85,15.83)) {
      b.box(-6.6, 2.30, 15.83, 1.8, 0.015, 0.02, 0x20232a, 'paintMetal');
      [-0.65, 0.65].forEach(function (dx) { b.box(-6.6 + dx, 2.41, 15.83, 0.012, 0.22, 0.012, 0x20232a, 'paintMetal'); });
    }
    var neonMat = new THREE.MeshBasicMaterial({ map: neonTex, transparent: true, depthWrite: false });
    [[15.84, 0], [15.82, Math.PI]].forEach(function (p) {
      var nm = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.9), neonMat);
      nm.position.set(-6.6, 1.85, p[0]); nm.rotation.y = p[1]; scene.add(nm);
    });
    W.neonMat = neonMat;

    /* ------------------------------------------------------------------ */
    /*  门：统一的门注册表（后仓通道门 / 后仓铁门 / 卫生间门 / 监控室门 / 老板门） */
    /* ------------------------------------------------------------------ */
    var utilDoorEdge = NS.lam({ color: 0x4b5560 });
    var utilDoorFace = new THREE.MeshPhongMaterial({ color: 0x4b5560, specular: 0x2a2f36, shininess: 24 });
    if (NS.tex) NS.tex.loadHero('util_door.jpg', { repeat: false, normStrength: 0.85 }, function (rec) {
      utilDoorFace.color.setHex(0xffffff); utilDoorFace.map = rec.tex;
      if (rec.normal) { utilDoorFace.normalMap = rec.normal; utilDoorFace.normalScale.set(0.6, 0.6); }
      utilDoorFace.needsUpdate = true;
    });
    var PLATE = {
      backDoor: '后仓通道', rearDoor: '后仓', wcDoor: '卫生间', cctvDoor: '监控室', bossDoor: '老板办公室'
    };
    W.marketDoors = [];
    M.doors.forEach(function (d) {
      var hx = d.hinge[0], hz = d.hinge[1], w = d.width - 0.1, h = 2.06;
      var sgn = hz > -8 ? -1 : 1;                       // 把手 / 观察窗朝员工通道那一侧
      var pivot = new THREE.Group(); pivot.position.set(hx, 0, hz);
      if (d.id!=='backDoor'||!mount(pivot,'staff_passage_door')) {
        var leaf = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.06),
          [utilDoorEdge, utilDoorEdge, utilDoorEdge, utilDoorEdge, utilDoorFace, utilDoorFace]);
        leaf.position.set(d.dir * w / 2, h / 2 + 0.01, 0); pivot.add(leaf);
        var win = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.46), new THREE.MeshBasicMaterial({ color: 0x0a0f14 }));
        win.position.set(d.dir * w / 2, 1.45, sgn * 0.032); if (sgn < 0) win.rotation.y = Math.PI; pivot.add(win);
        var hd = boxMesh(0.14, 0.04, 0.1, 0x9aa0a6); hd.position.set(d.dir * (w - 0.12), 1.02, sgn * 0.05); pivot.add(hd);
      }
      var plate = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.11),
        new THREE.MeshBasicMaterial({ map: signTex(320, 88, '#16233a', '#e8ecef', [[PLATE[d.id] || d.name, 700, 44]]) }));
      plate.position.set(d.dir * w / 2, 1.78, sgn * 0.033); if (sgn < 0) plate.rotation.y = Math.PI; pivot.add(plate);
      if (d.id === 'backDoor') {
        /* 门上的寄存单：四具服装店模特暂放在后仓 */
        var slip = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.32), NS.lam({ map: NS.surf.tex.slip() }));
        slip.position.set(d.dir * w / 2, 0.98, -sgn * 0.034); slip.rotation.y = sgn > 0 ? Math.PI : 0; slip.rotation.z = 0.04;
        pivot.add(slip);
        W.slip = slip;
      }
      scene.add(pivot);
      var th = d.openYaw, ex = hx + d.dir * Math.cos(th) * d.width, ez = hz - d.dir * Math.sin(th) * d.width;
      var openCol = [Math.min(hx, ex) - 0.05, Math.min(hz, ez) - 0.05, Math.max(hx, ex) + 0.05, Math.max(hz, ez) + 0.05];
      var e = {
        id: d.id, name: d.name, pivot: pivot, col: d.col, openCol: openCol,
        open: false, a: 0, openYaw: d.openYaw, dir: d.dir, locked: false,
        x: (d.col[0] + d.col[2]) / 2, z: hz, pos: new THREE.Vector3((d.col[0] + d.col[2]) / 2, 1.1, hz)
      };
      W.colliders.push(d.col);
      W.marketDoors.push(e);
    });
    function doorById(id) { return W.marketDoors.filter(function (d) { return d.id === id; })[0]; }
    W.backDoor = doorById('backDoor');
    W.rearDoor = doorById('rearDoor');
    W.wcDoor = doorById('wcDoor');
    /* 后仓铁门的门禁灯 */
    var rd = W.rearDoor;
    var led = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), new THREE.MeshBasicMaterial({ color: 0x35d07f }));
    led.position.set(rd.col[0] - 0.25, 1.35, rd.z + 0.12); scene.add(led);
    art('staff_access_housing',led.position.x,led.position.y,led.position.z,Math.PI);
    rd.led = led.material;

    /* 正门：两扇能滑开的玻璃门 */
    var fd0 = M.frontDoor, fw = (fd0.x1 - fd0.x0) / 2;
    var leafMat = new THREE.MeshBasicMaterial({ color: 0x9fc4e8, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
    var leafL = new THREE.Group(), leafR = new THREE.Group();
    [[-1, leafL], [1, leafR]].forEach(function (p) {
      var gl = new THREE.Mesh(new THREE.PlaneGeometry(fw, 2.44), leafMat); gl.position.set(0, 1.22, 0); p[1].add(gl);
      var ro = runoffPane(fw, 2.44, runoffMat);
      ro.position.set(0, 1.22, 0.006); p[1].add(ro);
      if (!mount(p[1],p[0]<0?'sliding_leaf_left':'sliding_leaf_right')) {
        var st = new THREE.Mesh(new THREE.BoxGeometry(0.04, 2.44, 0.05), NS.lam({ color: 0x23262b }));
        st.position.set(-p[0] * (fw / 2 - 0.02), 1.22, 0); p[1].add(st);
        var tp = new THREE.Mesh(new THREE.BoxGeometry(fw, 0.05, 0.05), NS.lam({ color: 0x23262b }));
        tp.position.set(0, 2.44, 0); p[1].add(tp);
        if (p[0] === 1) {
          var hdm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.5, 0.06), NS.lam({ color: 0x9aa0a6 }));
          hdm.position.set(-fw / 2 + 0.3, 1.15, -0.05); p[1].add(hdm);
        }
      }
      p[1].position.set(p[0] * fw / 2, 0, 15.86); scene.add(p[1]);
    });
    W.frontDoor = { l: leafL, r: leafR, open: false, a: 0, col: fd0.col, base: fw / 2, slide: fw, locked: false };
    W.colliders.push(fd0.col);

    /* ------------------------------------------------------------------ */
    /*  商品：每件一个独立网格（火箭浣熊会打碎、顾客会拿、灭霸打响指会消失）      */
    /* ------------------------------------------------------------------ */
    W.marketItems = {};
    var S = { items: {}, spills: {}, doors: {} };
    var itemModels={gr_rice:['rice_pouch',-0.07,-Math.PI/2],gr_oil:['oil_bottle',-0.07,-Math.PI/2],
      dr_milk:['pickup_milk'],dr_juice:['pickup_juice'],sn_chips:['pickup_chips'],un_can:['pickup_tin'],
      fz_dump:['frozen_dumplings'],fz_ice:['frozen_popsicle'],fr_veg:['produce_tray_greens',-0.07],fr_apple:['produce_tray_apples',-0.07],
      hh_paper:['soft_tissues',-0.07,-Math.PI/2],hh_soap:['laundry_liquid',-0.07,-Math.PI/2],sn_spicy:['shelf_products_06#pouch_rice_crackers_065',-0.07,-Math.PI/2]};
    M.shelves.forEach(function (s) {
      var g = new THREE.Group();
      g.position.set(s.item[0], s.item[1], s.item[2]);
      var by = s.zone === 'dock' ? -0.18 : -0.07;
      var artItem=itemModels[s.id];
      if (!artItem||!mount(g,artItem[0],0,artItem[1]||0,0,artItem[2]||0)) {
        if (s.kind === 'produce') {
          g.add(boxMesh(0.34, 0.03, 0.26, 0xb89a6a));
          [[-0.1, 0.05, -0.06], [0, 0.05, -0.07], [0.1, 0.05, -0.05], [-0.06, 0.05, 0.05], [0.06, 0.05, 0.06], [0, 0.11, 0]]
            .forEach(function (p, i) {
              var a = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), NS.lam({ color: i % 3 ? 0xb3261e : 0x8fae3a }));
              a.position.set(p[0], by + p[1], p[2]); g.add(a);
            });
        } else if (s.kind === 'bottle') {
          var body = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.2, 12), NS.lam({ color: 0xf2f4f6 }));
          body.position.y = by + 0.1; g.add(body);
          var neck = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.06, 10), NS.lam({ color: 0x1e6fd9 }));
          neck.position.y = by + 0.23; g.add(neck);
          var lab = new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.047, 0.07, 12), NS.lam({ color: 0x1e6fd9 }));
          lab.position.y = by + 0.1; g.add(lab);
        } else if (s.kind === 'carton') {
          var c1 = boxMesh(0.2, 0.3, 0.14, 0xc9a15c); c1.position.y = by + 0.15; g.add(c1);
          var c2 = boxMesh(0.205, 0.05, 0.145, 0x8a1c16); c2.position.y = by + 0.2; g.add(c2);
        } else {
          var can = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.14, 14), NS.lam({ color: 0x9aa0a6 }));
          can.position.y = by + 0.07; g.add(can);
          var lid = new THREE.Mesh(new THREE.CylinderGeometry(0.057, 0.057, 0.02, 14), NS.lam({ color: 0xb02a2a }));
          lid.position.y = by + 0.12; g.add(lid);
        }
      }
      scene.add(g);
      W.marketItems[s.id] = { mesh: g, def: s };
      S.items[s.id] = { mesh: g, def: s, broken: false, vanished: false, debris: null };
    });
    /* 水渍 / 霜渍（默认关，由 marketFx.setSpill 控制） */
    [['freshSpill', 0x0d1a22, 0.55], ['frostSpill', 0xe4f2ff, 0.5], ['aisleSpill', 0x0d1a22, 0.5]].forEach(function (sp) {
      var p = M.poi[sp[0]]; if (!p) return;
      var tex = ctex(128, 128, function (g, w, h) {
        for (var i = 0; i < 7; i++) {
          var x = w / 2 + (Math.random() - 0.5) * w * 0.4, y = h / 2 + (Math.random() - 0.5) * h * 0.4;
          var r = w * (0.14 + Math.random() * 0.16), gr = g.createRadialGradient(x, y, 0, x, y, r);
          gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.75, 'rgba(255,255,255,0.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
        }
      });
      var m = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5),
        new THREE.MeshBasicMaterial({ map: tex, color: sp[1], transparent: true, opacity: sp[2], depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.position.set(p[0], 0.012, p[2]); m.visible = false;
      scene.add(m); S.spills[sp[0]] = m;
    });
    W.marketDoors.forEach(function (d) { S.doors[d.id] = d; });

    /* ------------------------------------------------------------------ */
    /*  湿脚印 / 玻璃手印 / 三页日记（事件触发后才出现）                       */
    /* ------------------------------------------------------------------ */
    var pm = new THREE.MeshBasicMaterial({ color: 0x050303, transparent: true, opacity: 0.8, depthWrite: false });
    function pathAng(tr, i) {
      var n = tr[Math.min(i + 1, tr.length - 1)], q = tr[Math.max(i - 1, 0)];
      return Math.atan2(n[0] - q[0], n[1] - q[1]);
    }
    var prints = new THREE.Group();
    var trail = [[-6.0, -8.0], [-4.6, -8.0], [-3.2, -8.0], [-1.8, -8.0], [-0.6, -7.9], [-0.4, -6.9], [-0.4, -5.6],
      [-0.2, -4.4], [0, -3.2], [0, -2.0], [0, -0.8], [0, 0.4], [0, 1.5]];
    trail.forEach(function (p, i) {
      var a = pathAng(trail, i), side = (i % 2 ? 1 : -1) * 0.11;
      var m = new THREE.Mesh(new THREE.CircleGeometry(0.095, 8), pm);
      m.scale.set(1, 1.9, 1);
      m.rotation.set(-Math.PI / 2, 0, Math.PI - a);
      m.position.set(p[0] + Math.cos(a) * side, 0.013, p[1] - Math.sin(a) * side);
      prints.add(m);
    });
    prints.visible = false; scene.add(prints); W.footprints = prints;
    var entryPrints = new THREE.Group();
    for (var ei = 0; ei < 2; ei++) {
      var wet = new THREE.Mesh(new THREE.CircleGeometry(0.085, 12), pm);
      wet.scale.set(0.8, 1.65, 1); wet.rotation.x = -Math.PI / 2;
      wet.position.set(ei ? 0.11 : -0.11, 0.014, 15.3 - ei * 0.34); entryPrints.add(wet);
    }
    entryPrints.visible = false; scene.add(entryPrints); W.entryPrints = entryPrints;
    var hands = new THREE.Group();
    var hm = new THREE.MeshBasicMaterial({ color: 0x1a0b0b, transparent: true, opacity: 0.85, depthWrite: false });
    [[-6.4, 1.38, 0.12], [-9.2, 1.12, -0.18], [8.4, 1.52, 0.05]].forEach(function (h) {
      var palm = new THREE.Mesh(new THREE.CircleGeometry(0.09, 8), hm);
      palm.position.set(h[0], h[1], 15.86); palm.rotation.set(0, Math.PI, h[2]); hands.add(palm);
      for (var f = 0; f < 4; f++) {
        var a = -0.5 + f * 0.33 + h[2];
        var fg = new THREE.Mesh(new THREE.CircleGeometry(0.02, 6), hm);
        fg.scale.set(1, 3.4, 1);
        fg.position.set(h[0] + Math.sin(a) * 0.135, h[1] + Math.cos(a) * 0.135, 15.86);
        fg.rotation.set(0, Math.PI, -a); hands.add(fg);
      }
    });
    hands.visible = false; scene.add(hands); W.handprints = hands;

    var NOTE_SPOTS = [
      { p: [M.poi.lockerA[0], 1.13, M.poi.lockerA[2]], r: [0, Math.PI / 2, 0.1] },
      { p: [M.poi.wcSink[0] + 0.02, 0.878, M.poi.wcSink[2]], r: [-Math.PI / 2, 0, 0.3] },
      { p: [-12.4, 0.623, -15.2], r: [-Math.PI / 2, 0, -0.2] }
    ];
    var noteGeo = new THREE.PlaneGeometry(0.26, 0.30);
    var noteMat = NS.lam({ color: 0xece5d0, side: THREE.DoubleSide, emissive: 0x2e2a22 });
    W.notes = NOTE_SPOTS.map(function (s) {
      var mesh = new THREE.Mesh(noteGeo, noteMat);
      mesh.position.fromArray(s.p); mesh.rotation.fromArray(s.r);
      mesh.visible = false; scene.add(mesh);
      return mesh;
    });

    /* ------------------------------------------------------------------ */
    /*  店外：电驴 / 路灯 / 车 / 垃圾桶 / 雨 / 反光 / 远处楼群 / 月亮           */
    /* ------------------------------------------------------------------ */
    parkedScooter(scene, W, M);
    var lampS = M.lights.filter(function (l) { return l.role === 'street'; })[0];
    if (!art('parking_lamp',lampS.x,0,lampS.z)) {
      b.box(lampS.x + 0.0, 3.25, lampS.z, 0.16, 6.5, 0.16, 0x2b2e32, 'dark');
      b.box(lampS.x - 0.6, 6.42, lampS.z, 1.4, 0.1, 0.12, 0x2b2e32, 'dark');
      b.box(lampS.x - 1.2, 6.34, lampS.z, 0.62, 0.1, 0.3, 0x3a3d41, 'dark');
    }
    var lampHead = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.22), new THREE.MeshBasicMaterial({ color: 0xffc078, fog: false }));
    lampHead.rotation.x = Math.PI / 2; lampHead.position.set(lampS.x - 1.2, 6.28, lampS.z); scene.add(lampHead);
    var car = M.solid('parkedCar').rect, ccx2 = (car[0] + car[2]) / 2, ccz2 = (car[1] + car[3]) / 2;
    if (!art('parked_compact_sedan',ccx2,0,ccz2)) {
      b.box(ccx2, 0.55, ccz2, 4.3, 0.6, 1.8, 0x262b33, 'gloss');
      b.box(ccx2 - 0.25, 1.1, ccz2, 2.3, 0.52, 1.62, 0x14181d, 'gloss');
      [[-1.3, -0.85], [1.3, -0.85], [-1.3, 0.85], [1.3, 0.85]].forEach(function (p) {
        b.box(ccx2 + p[0], 0.3, ccz2 + p[1], 0.6, 0.6, 0.22, 0x0a0a0a, 'dark');
      });
    }
    var ob = M.solid('outBin').rect;
    if (!art('entrance_street_bin',(ob[0]+ob[2])/2,0.06,(ob[1]+ob[3])/2)) {
      b.box((ob[0] + ob[2]) / 2, 0.5, (ob[1] + ob[3]) / 2, 0.5, 1.0, 0.5, 0x2c4636, 'dark');
    }
    contact(ccx2, ccz2, 5.0, 2.6);
    var updateOutdoorRain = outdoorRain(scene, lampS.x - 1.2, lampS.z, 16.2, 31);
    var shopGlint = pavementGlints(scene, 17.0, 21.5);
    W.updateWeather = function (dt, powered) {
      updateOutdoorRain(dt);
      runoffMat.map.offset.y = (runoffMat.map.offset.y + dt * 0.033) % 1;
      var target = powered ? 0.29 : 0.04;
      shopGlint.opacity += (target - shopGlint.opacity) * Math.min(1, dt * 4);
    };
    /* 自动售货机（收银区西南角） */
    var vd = M.solid('vend').rect, vcx = (vd[0] + vd[2]) / 2, vcz = (vd[1] + vd[3]) / 2;
    if (!art('cashier_vending_chassis',vcx,0,vcz,Math.PI/2)) {
      b.box(vcx, 0.95, vcz, vd[2] - vd[0], 1.9, vd[3] - vd[1], BLUE, 'dark');
      b.box(vd[2] + 0.005, 0.3, vcz, 0.02, 0.24, 0.8, 0x0d1014, 'dark');
    }
    var vendTex = ctex(128, 256, function (g, w, h) {
      g.fillStyle = '#0e1520'; g.fillRect(0, 0, w, h);
      var vc = ['#e03131', '#f08c00', '#2f9e44', '#1971c2', '#f1f3f5'];
      for (var r = 0; r < 5; r++) {
        g.fillStyle = '#24303f'; g.fillRect(6, 14 + r * 44, w - 12, 34);
        for (var c = 0; c < 5; c++) { g.fillStyle = vc[(r + c) % 5]; g.fillRect(12 + c * 22, 20 + r * 44, 14, 26); }
      }
    });
    var vendGlass = plane(1.0, 1.25, vendTex, {});
    vendGlass.position.set(vd[2] + 0.007, 1.15, vcz); vendGlass.rotation.y = Math.PI / 2; scene.add(vendGlass);
    var canMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.12, 8), NS.lam({ color: 0xe03131 }));
    canMesh.position.set(vd[2] + 0.07, 0.24, vcz); canMesh.rotation.x = Math.PI / 2; canMesh.visible = false; scene.add(canMesh);
    W.can = canMesh;

    /* 远处楼群（不受雾影响） */
    if (!mount(scene,'skyline_shells')) {
      var bMat = new THREE.MeshBasicMaterial({ color: 0x080b11, fog: false });
      var wMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, fog: false });
      var wMat2 = new THREE.MeshBasicMaterial({ color: 0x9ecbff, fog: false });
      [[-30, 7, 76, 12, 14, 6], [-12, 10, 78, 14, 20, 6], [8, 6, 75, 12, 12, 6], [26, 13, 77, 14, 26, 6], [-48, 9, 77, 12, 18, 6]]
        .forEach(function (d) {
          var m = new THREE.Mesh(new THREE.BoxGeometry(d[3], d[4], d[5]), bMat);
          m.position.set(d[0], d[1], d[2]); scene.add(m);
          for (var yy = 2; yy < d[4] - 1; yy += 1.6) {
            for (var xx = -d[3] / 2 + 0.9; xx < d[3] / 2 - 0.5; xx += 1.4) {
              if (Math.random() > 0.16) continue;
              var wm = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.8), Math.random() < 0.75 ? wMat : wMat2);
              wm.position.set(d[0] + xx, yy, d[2] - d[5] / 2 - 0.02); wm.rotation.y = Math.PI; scene.add(wm);
            }
          }
        });
    }
    var moon = new THREE.Mesh(new THREE.CircleGeometry(1.7, 24), new THREE.MeshBasicMaterial({ color: 0xc9d4e6, fog: false }));
    moon.position.set(-30, 34, 95); moon.rotation.y = Math.PI; scene.add(moon);

    /* ------------------------------------------------------------------ */
    /*  灯具                                                               */
    /*  注意：r128 非物理光照模式下，distance=0 的点光源不做任何距离衰减，      */
    /*  所以这里必须给 distance（截止距离），才会按 (1-d/distance)^decay 衰减  */
    /* ------------------------------------------------------------------ */
    function sourceOf(o, parent) {
      var pl = lighting.source(parent || scene, o.color, o.role === 'emg' ? 0 : o.intensity, o.range, 1,
        o.role === 'emg' ? 'emergency' : 'normal');
      pl.position.set(o.x, o.y, o.z);
      pl.userData.base = o.base !== undefined ? o.base : o.intensity;
      pl.userData.col = pl.color.clone();
      if (o.mkt) pl.userData.mkt = true;
      return pl;
    }
    var L = {};
    L.ceil = M.lights.filter(function (l) { return l.role === 'ceil'; }).map(function (l) { return sourceOf(l); });
    L.fridge = M.lights.filter(function (l) { return l.role === 'fridge'; }).map(function (l) { return sourceOf(l); });
    var backL = M.lights.filter(function (l) { return l.role === 'back'; })[0];
    L.back = lighting.source(W.lamp, backL.color, backL.intensity, backL.range, 1);
    L.back.position.set(0, -0.86, 0); L.back.userData.base = backL.intensity; L.back.userData.col = L.back.color.clone();
    L.counter = sourceOf(M.lights.filter(function (l) { return l.role === 'counter'; })[0]);
    L.rest = sourceOf(M.lights.filter(function (l) { return l.role === 'rest'; })[0]);
    L.street = sourceOf(lampS);
    L.wh = M.whFix.filter(function (f) { return f[2] > 0; }).map(function (f) {
      var pl = lighting.source(scene, 0xdfe8ff, 0.7, 14, 1);
      pl.position.set(f[0], 3.45, f[1]); pl.userData.base = 0.7; pl.userData.col = pl.color.clone(); return pl;
    });
    L.whFill = M.lights.filter(function (l) { return l.role === 'whFill'; }).map(function (l) { return sourceOf(l); });
    L.whFix = W.whFix;
    L.amb = new THREE.AmbientLight(0x8fa3c4, 0.1); scene.add(L.amb);
    /* 猎杀用的红色应急灯：平时强度为 0（着色器里一直存在，不会临时重编译卡顿） */
    L.emg = M.lights.filter(function (l) { return l.role === 'emg'; }).map(function (o) {
      var pl = sourceOf(o);
      var box = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.07, 0.14), new THREE.MeshBasicMaterial({ color: 0x2a0a08 }));
      box.position.set(o.x, o.z < -9.2 ? 4.17 : 3.16, o.z); scene.add(box);
      pl.userData.box = box;
      return pl;
    });
    L.flash = new THREE.SpotLight(0xfff0d8, 0, 24, 0.46, 0.55, 1);
    L.flash.shadow.mapSize.set(512, 512);
    L.flash.shadow.camera.near = 0.2;
    L.flash.shadow.camera.far = 22;
    L.flash.shadow.bias = -0.0015;
    L.flash.position.set(0.15, -0.1, 0);
    L.flash.target.position.set(0, 0, -1);
    W.lights = L;
    W.panels = L.ceil.map(function (pl) { return lighting.panelPair(pl.position.x, 3.17, pl.position.z, 1.6, 1.2); });
    W.panelCounter = new THREE.MeshBasicMaterial({ color: 0xffffff });
    var cp = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.04, 0.46), W.panelCounter);
    cp.position.set(L.counter.position.x, 3.17, L.counter.position.z); scene.add(cp);
    W.strips = [];
    W.swayStrips = function () {};

    /* ------------------------------------------------------------------ */
    /*  交互点 / 黑暗里的眼睛                                               */
    /* ------------------------------------------------------------------ */
    function v3(a) { return new THREE.Vector3(a[0], a[1], a[2]); }
    W.eyeSpots = [
      [-19.9, 1.2, -14.6, 1], [-5.6, 1.3, -14.8, 1], [-10.6, 1.25, -15.3, 1],
      [-2.0, 1.0, -15.4, 0], [-0.9, 1.2, -13.0, 0], [3.9, 1.2, -15.2, 0], [8.9, 1.3, -15.2, 0],
      [13.9, 1.2, -15.3, 0], [19.9, 1.3, -15.2, 0], [-20.2, 1.3, 15.2, 0], [20.2, 1.2, -5.9, 0], [20.2, 1.2, 15.2, 0]
    ];
    var reg = M.registers.filter(function (r) { return r.manned; })[0];
    var skz = (sk[1] + sk[3]) / 2;
    W.poi = {
      register: v3(M.poi.register),
      cctv: new THREE.Vector3(reg.x - 0.5, 1.4, reg.z - 0.15),
      radio: new THREE.Vector3(reg.x - 1.0, 1.2, reg.z - 0.1),
      rules: new THREE.Vector3(-20.6, 1.62, -4.7),
      backdoor: new THREE.Vector3(W.backDoor.x, 1.1, W.backDoor.z),
      reardoor: new THREE.Vector3(W.rearDoor.x, 1.1, W.rearDoor.z),
      boxes: new THREE.Vector3((M.solid('boxPile').rect[0] + M.solid('boxPile').rect[2]) / 2, 0.6,
        (M.solid('boxPile').rect[1] + M.solid('boxPile').rect[3]) / 2),
      stock: v3(M.poi.stock),
      restock: v3(M.poi.restock),
      spill: v3(M.poi.aisleSpill),
      receipt: new THREE.Vector3(reg.x + 1.02, 1.15, reg.z - 0.15),
      frontdoor: v3(M.poi.frontdoor),
      items: [-0.22, 0, 0.22].map(function (dx) { return new THREE.Vector3(reg.x + dx, 1.12, reg.z - 0.05); }),
      lightSwitch: new THREE.Vector3(-20.7, 1.3, 10.2),
      micro: new THREE.Vector3(M.serviceDesk.x - 1.4, 1.25, M.serviceDesk.z + 0.4),
      oden: new THREE.Vector3(M.serviceDesk.x - 0.4, 1.25, M.serviceDesk.z + 0.4),
      vend: new THREE.Vector3(vd[2] + 0.15, 1.0, vcz),
      posterA: new THREE.Vector3(-20.6, 1.75, 6.0),
      posterB: new THREE.Vector3(20.6, 1.75, 5.0),
      breaker: new THREE.Vector3(brk[0], brk[1], -9.1),
      wcDoor: v3(M.poi.wcDoor),
      wcLight: new THREE.Vector3(-2.1, 1.3, -9.55),
      faucet: new THREE.Vector3(sk[0] + 0.14, 1.0, skz),
      mirror: new THREE.Vector3(sk[0] + 0.06, 1.55, skz),
      flush: v3(M.poi.wcStall),
      stall: new THREE.Vector3((ss[2] + sf[0]) / 2, 1.1, sf[1]),
      dryer: new THREE.Vector3((dr[0] + dr[2]) / 2, 1.25, (dr[1] + dr[3]) / 2),
      steam: new THREE.Vector3(M.serviceDesk.x - 0.4, 1.36, M.serviceDesk.z),
      mop: new THREE.Vector3(mbcx, 0.9, mbcz),
      slip: new THREE.Vector3(W.backDoor.x, 1.0, W.backDoor.z),
      directory: v3(M.poi.directory),
      directory2: v3(M.poi.directory2),
      bossRoster: new THREE.Vector3(M.poi.bossRoster[0], M.poi.bossRoster[1], -9.5)
    };

    /* ------------------------------------------------------------------ */
    /*  监控机位                                                           */
    /* ------------------------------------------------------------------ */
    [[-8,7],[8,7],[0,-2.8],[-16,-4.3],[17,10]].forEach(function(p){art('ceiling_speaker',p[0],3.2,p[1]);});
    function cam(px, py, pz, tx, ty, tz) {
      var c = new THREE.PerspectiveCamera(72, 1, 0.1, 120);
      c.position.set(px, py, pz); c.lookAt(tx, ty, tz); return c;
    }
    W.cams = [];
    var CAM_PRESETS = [];
    W.camHeads = [];
    var camFlangeGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.026, 12);
    var camFlangeMat = NS.lam({ color: 0x8a8f96 });
    function addCamHead(c, i, ceilY) {
      var p = c.position;
      b.box(p.x, (p.y + ceilY) / 2, p.z, 0.03, ceilY - p.y, 0.03, 0x8a8f96, 'paintMetal');
      var flange = new THREE.Mesh(camFlangeGeo, camFlangeMat);
      flange.position.set(p.x, ceilY - 0.013, p.z); scene.add(flange);
      var g = new THREE.Group(); g.position.copy(c.position);
      if (!mount(g,'cctv_head_shell')) {
        var body = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.24), NS.lam({ color: 0xd0d0d0 }));
        var lens = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.02), new THREE.MeshBasicMaterial({ color: 0x111111 }));
        lens.position.z = 0.13;
      g.add(body); g.add(lens);
      }
      var led2 = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.01), new THREE.MeshBasicMaterial({ color: 0xff3b30 }));
      led2.position.set(0.04, 0.03, 0.125);
      g.add(led2);
      scene.add(g);
      var t = CAM_PRESETS[i][0];
      g.lookAt(t[0], t[1], t[2]);
      return { g: g, i: 0, idx: i };
    }
    M.cams.forEach(function (c) {
      var mc = cam(c.pos[0], c.pos[1], c.pos[2], c.look[0], c.look[1], c.look[2]);
      var idx = W.cams.length, cy = 3.2;
      M.rooms.forEach(function (rm) {
        var r = rm.rect;
        if (c.pos[0] >= r[0] && c.pos[0] <= r[2] && c.pos[2] >= r[1] && c.pos[2] <= r[3]) cy = rm.ceil;
      });
      W.cams.push(mc);
      /* 第二档预设：绕探头水平转约 50°，和「一转一档」手感一致 */
      var dx = c.look[0] - c.pos[0], dz = c.look[2] - c.pos[2], cs = Math.cos(0.9), sn = Math.sin(0.9);
      CAM_PRESETS.push([[c.look[0], c.look[1], c.look[2]], [c.pos[0] + dx * cs - dz * sn, c.look[1], c.pos[2] + dx * sn + dz * cs]]);
      W.camHeads.push(addCamHead(mc, idx, cy));
    });
    W.setCam = function (i, k) {
      var t = CAM_PRESETS[i][k];
      W.cams[i].lookAt(t[0], t[1], t[2]);
      W.camHeads[i].g.lookAt(t[0], t[1], t[2]);
      W.camHeads[i].i = k;
    };
    W.getCeilingAt = function (x, z) {
      for (var k = 0; k < M.rooms.length; k++) {
        var r = M.rooms[k].rect;
        if (x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3]) return M.rooms[k].ceil;
      }
      return Infinity;
    };

    /* ------------------------------------------------------------------ */
    /*  接触阴影：合并成一个网格                                             */
    /* ------------------------------------------------------------------ */
    (function () {
      if (!contactQuads.length) return;
      var n = contactQuads.length, pos = new Float32Array(n * 12), uv = new Float32Array(n * 8), idx = new Uint16Array(n * 6);
      contactQuads.forEach(function (q, i) {
        var x0 = q[0], z0 = q[1], x1 = q[2], z1 = q[3];
        pos.set([x0, 0.006, z0, x0, 0.006, z1, x1, 0.006, z1, x1, 0.006, z0], i * 12);
        uv.set([0, 0, 0, 1, 1, 1, 1, 0], i * 8);
        idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
      });
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      var tex = ctex(64, 64, function (g, w, h) {
        g.clearRect(0, 0, w, h);
        var grd = g.createRadialGradient(w / 2, h / 2, w * 0.2, w / 2, h / 2, w * 0.5);
        grd.addColorStop(0, 'rgba(0,0,0,1)');
        grd.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grd; g.fillRect(0, 0, w, h);
      });
      var mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        map: tex, transparent: true, opacity: 0.5, depthWrite: false
      }));
      mesh.renderOrder = 1;
      scene.add(mesh);
    })();

    W.zoneMeshes = {};
    var staticMesh = b.build(W.zoneMeshes);
    art.flush(staticMesh,W.zoneMeshes);
    scene.add(staticMesh);
    W.staticMesh = staticMesh;

    /* ---------- 环境反射：站在店中央把场景拍成一张立方体图 ---------- */
    var envProbe = new THREE.Object3D();
    envProbe.position.set(0, 1.3, 0);
    function bakeEnv() {
      lighting.prepare(envProbe, performance.now());
      NS.surf.bakeEnv(renderer, scene, 0, 1.3, 0);
    }
    bakeEnv();
    if (NS.tex) NS.tex.onStoreReady(bakeEnv);

    /* ================================================================== */
    /*  运行期状态改写接口（存档恢复要能反复、可逆地改）                        */
    /* ================================================================== */
    NS.marketFx = {
      setBroken: function (id, on) {
        var it = S.items[id]; if (!it) return;
        it.broken = !!on;
        if (it.broken && !it.debris) {
          var s = it.def, g = new THREE.Group();
          g.position.set(s.floor[0], 0.02, s.floor[1]);
          var col = s.kind === 'produce' ? 0xa83228 : s.kind === 'can' ? 0x9aa0a6 : 0xc9a15c;
          for (var k = 0; k < 9; k++) {
            var m = new THREE.Mesh(new THREE.BoxGeometry(0.03 + Math.random() * 0.05, 0.012, 0.02 + Math.random() * 0.04), NS.lam({ color: col }));
            m.position.set((Math.random() - 0.5) * 0.5, 0.006, (Math.random() - 0.5) * 0.5); m.rotation.y = Math.random() * 3.14;
            g.add(m);
          }
          var puddle = new THREE.Mesh(new THREE.CircleGeometry(0.24, 14),
            new THREE.MeshBasicMaterial({ color: 0x0d1216, transparent: true, opacity: 0.5, depthWrite: false }));
          puddle.rotation.x = -Math.PI / 2; puddle.position.y = 0.004; g.add(puddle);
          if (it.mesh.parent) it.mesh.parent.add(g);
          it.debris = g;
        }
        it.mesh.visible = !it.broken && !it.vanished;
        if (it.debris) it.debris.visible = it.broken && !it.vanished;
      },
      setVanished: function (id, on) {
        var it = S.items[id]; if (!it) return;
        it.vanished = !!on;
        it.mesh.visible = !it.broken && !it.vanished;
        if (it.debris) it.debris.visible = it.broken && !it.vanished;
      },
      setSpill: function (id, on) {
        var m = S.spills[id]; if (m) m.visible = !!on;
      },
      setDoor: function (id, open, a) {
        var d = S.doors[id]; if (!d) return;
        d.open = !!open;
        if (a !== undefined) d.a = a;
        d.pivot.rotation.y = d.openYaw * d.a;
      },
      doorIds: function () { return W.marketDoors.map(function (d) { return d.id; }); }
    };

    return W;
  };
})();
