/* 夜班 · 24H 便利店：MJ宇宙 NPC 模型与动作 —— 低面数写实恐怖风格
   全部几何与贴图都在运行时用代码生成（three.js 基本几何体 + canvas），不依赖任何外部资源。

   约定：模型朝 +Z（脸在 +Z），原点在脚底中心，站在 y = 0；L = -x、R = +x（与 entities.js 的 armL / armR 一致）。

   用法：
     var m = NS.npcModels.guard();
     scene.add(m.group);
     m.animate(dt, { speed: 0, moving: false, talk: 0, alert: false, pose: 'idle', look: 0 });
   animate 只做姿态：不读玩家坐标，不移动 group 的 x / z。
   调试：st.t（可选）覆盖内部时钟，便于截图自检。 */
(function () {
  'use strict';
  var NS = (window.NS = window.NS || {});
  var THREE = window.THREE;

  /* ==================== 小工具 ==================== */
  function mk(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function rng(seed) { var s = seed >>> 0; return function () { s = (Math.imul(s, 1664525) + 1014525405) >>> 0; return s / 4294967296; }; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(t) { return t * t * (3 - 2 * t); }

  /* 材质统一走 NS.lam（逐像素 Phong、关高光），flatShading 做低面数硬边 */
  function mat(p) { p.flatShading = true; return NS.lam ? NS.lam(p) : new THREE.MeshPhongMaterial(p); }

  function box(parent, w, h, d, m, x, y, z) {
    var o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    o.position.set(x || 0, y || 0, z || 0); parent.add(o); return o;
  }
  function cyl(parent, rt, rb, h, n, m, x, y, z) {
    var o = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, n || 8), m);
    o.position.set(x || 0, y || 0, z || 0); parent.add(o); return o;
  }
  /* 一段肢体：原点在顶端，向 -y 延伸 */
  function seg(parent, rt, rb, len, m, n) {
    var g = new THREE.CylinderGeometry(rt, rb, len, n || 8);
    g.translate(0, -len / 2, 0);
    var o = new THREE.Mesh(g, m); parent.add(o); return o;
  }
  function sph(parent, r, m, x, y, z, ws, hs) {
    var o = new THREE.Mesh(new THREE.SphereGeometry(r, ws || 10, hs || 7), m);
    o.position.set(x || 0, y || 0, z || 0); parent.add(o); return o;
  }

  /* ==================== 贴图 ==================== */
  var texCache = {};
  /* 灰度布纹 / 毛纹：细节交给贴图，颜色交给材质的 color */
  function grainTex(seed) {
    if (texCache[seed]) return texCache[seed];
    var W = 128, H = 128, c = mk(W, H), g = c.getContext('2d'), r = rng(seed), i;
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
    for (i = 0; i < 26; i++) {
      g.fillStyle = 'rgba(0,0,0,' + (0.03 + r() * 0.05) + ')';
      g.beginPath(); g.ellipse(r() * W, r() * H, 6 + r() * 18, 4 + r() * 12, r() * 3.14, 0, 6.283); g.fill();
    }
    for (i = 0; i < 700; i++) {
      var x = r() * W, y = r() * H;
      g.strokeStyle = r() < 0.5 ? 'rgba(0,0,0,0.10)' : 'rgba(255,255,255,0.10)';
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 3, y + 2 + r() * 5); g.stroke();
    }
    var t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2); t.anisotropy = 4;
    texCache[seed] = t;
    return t;
  }

  /* 传送门：橙色发光的旋涡盘 */
  function portalTex() {
    if (texCache.portal) return texCache.portal;
    var W = 128, c = mk(W, W), g = c.getContext('2d'), r = rng(4099), i;
    var gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    gr.addColorStop(0.00, 'rgba(255,236,190,0.95)');
    gr.addColorStop(0.45, 'rgba(255,150,40,0.78)');
    gr.addColorStop(0.86, 'rgba(206,78,10,0.60)');
    gr.addColorStop(1.00, 'rgba(120,30,0,0.0)');
    g.fillStyle = gr; g.fillRect(0, 0, W, W);
    for (i = 0; i < 90; i++) {
      var a = r() * 6.283, rad = 12 + r() * 48;
      g.strokeStyle = 'rgba(255,222,150,' + (0.15 + r() * 0.35) + ')';
      g.lineWidth = 1;
      g.beginPath(); g.arc(64, 64, rad, a, a + 0.25 + r() * 0.5); g.stroke();
    }
    var t = new THREE.CanvasTexture(c);
    t.anisotropy = 4;
    texCache.portal = t;
    return t;
  }

  /* ==================== 几何：披风 / 碗 ==================== */
  /* 一片披风：nx × ny 的网格，下缘按 teeth 做成锯齿，wrap 让两侧向前收，x0 把内侧边挪到 x = 0 */
  function capeGeo(w, h, nx, ny, teeth, wrap, x0) {
    var pos = [], uv = [], idx = [], i, j;
    for (j = 0; j <= ny; j++) {
      var v = j / ny;
      for (i = 0; i <= nx; i++) {
        var u = i / nx, q = 2 * u - 1, y = -v * h;
        if (j === ny && teeth && (i % 2)) y += 0.1;
        pos.push((u - 0.5) * w + (x0 || 0), y, wrap * q * q);
        uv.push(u, 1 - v);
      }
    }
    for (j = 0; j < ny; j++) {
      for (i = 0; i < nx; i++) {
        var a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  /* 一碗面：碗口敞开的碗 + 面 + 筷子 */
  function noodleBowl(M) {
    var g = new THREE.Group();
    var bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.06, 0.085, 12, 1, true), M.bowl);
    bowl.position.y = -0.04; g.add(bowl);
    cyl(g, 0.06, 0.06, 0.012, 12, M.bowl, 0, -0.082, 0);
    var nd = sph(g, 0.098, M.noodle, 0, -0.006, 0, 10, 6); nd.scale.set(1, 0.3, 1);
    box(g, 0.012, 0.012, 0.22, M.chop, 0.035, 0.004, 0.02).rotation.z = 0.35;
    return g;
  }

  /* ==================== 骨架 ==================== */
  /* group（脚底 y = 0）→ body（起伏 / 前倾 / 扭转 / 侧倾）→ torso + 两腿；torso → 头 + 两臂 */
  function skeleton(o) {
    var g = new THREE.Group(), body = new THREE.Group();
    g.add(body);
    var J = { group: g, body: body };
    var torso = new THREE.Group(); torso.position.y = o.hipY; body.add(torso); J.torso = torso;
    [-1, 1].forEach(function (sd) {
      var s = sd < 0 ? 'L' : 'R';
      var leg = new THREE.Group(); leg.position.set(sd * o.hipW, o.hipY, 0); body.add(leg);
      var knee = new THREE.Group(); knee.position.y = -o.thigh; leg.add(knee);
      var foot = new THREE.Group(); foot.position.y = -o.shin; knee.add(foot);
      J['leg' + s] = leg; J['knee' + s] = knee; J['foot' + s] = foot;
      var arm = new THREE.Group(); arm.position.set(sd * o.shoulderW, o.shoulderY, 0); torso.add(arm);
      var elbow = new THREE.Group(); elbow.position.y = -o.upper; arm.add(elbow);
      var hand = new THREE.Group(); hand.position.y = -o.fore; elbow.add(hand);
      J['arm' + s] = arm; J['elbow' + s] = elbow; J['hand' + s] = hand;
    });
    var head = new THREE.Group(); head.position.set(0, o.headY, 0); torso.add(head); J.head = head;
    return J;
  }

  function blobShadow(g, r) {
    var b = new THREE.Mesh(new THREE.CircleGeometry(r, 14),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false }));
    b.rotation.x = -Math.PI / 2; b.position.y = 0.012; g.add(b);
    return b;
  }

  function finish(g) {
    g.traverse(function (m) {
      if (m.isMesh && !m.material.transparent) { m.castShadow = true; m.receiveShadow = true; }
    });
    return g;
  }

  /* ==================== 动画引擎 ==================== */
  var HKEYS = ['bodyY', 'lean', 'twist', 'tilt', 'legL', 'legR', 'kneeL', 'kneeR', 'footL', 'footR',
    'armL', 'armR', 'armLz', 'armRz', 'elbowL', 'elbowR', 'handL', 'handR', 'headX', 'headY', 'headZ', 'jaw'];

  /* 姿态在 0.22 秒内从上一帧的实际姿态过渡到新姿势，所以任何动作都能随时切换、不会跳变；
     每个姿势的取值只取决于当前 st，不留残留。 */
  function animator(keys, base, poseFn, applyFn) {
    var st = { name: '', blend: 1, prev: null, applied: null, phase: 0, clock: 0, poseT: 0 };
    function blank() {
      var o = {}, i, k;
      for (i = 0; i < keys.length; i++) { k = keys[i]; o[k] = (base && base[k]) || 0; }
      return o;
    }
    function copy(p) {
      var o = {}, i, k;
      for (i = 0; i < keys.length; i++) { k = keys[i]; o[k] = p[k]; }
      return o;
    }
    return {
      step: function (dt, s) {
        dt = clamp(dt || 0, 0, 0.05);
        s = s || {};
        var name = s.pose || 'idle';
        if (name !== st.name) {
          st.name = name;
          st.prev = st.applied ? copy(st.applied) : blank();
          st.blend = 0; st.poseT = 0;
        } else { st.poseT += dt; }
        if (!st.applied) st.blend = 1;                     /* 第一次直接到位，不从零姿态过渡 */
        st.clock = (typeof s.t === 'number') ? s.t : st.clock + dt;
        st.phase += dt * Math.max(0, s.speed || 0) * (name === 'run' || name === 'chase' ? 3.2 : 4.6);
        if (st.phase > 12.566) st.phase -= 12.566;
        var target = blank();
        poseFn(name, target, s, st.phase, st.clock, st.poseT);
        st.blend = Math.min(1, st.blend + dt / 0.22);
        var w = smooth(st.blend), applied = blank(), i, k;
        for (i = 0; i < keys.length; i++) { k = keys[i]; applied[k] = st.prev[k] + (target[k] - st.prev[k]) * w; }
        st.applied = applied;
        /* 受击：叠在最终姿态上的一记抽动，0.34 秒内自己收掉。
           叠在 applied 的副本上，免得污染下一次换姿势时的起始姿态。 */
        var out = applied, hit = clamp(s.hit || 0, 0, 1);
        if (hit > 0.001) {
          out = copy(applied);
          var hk = hit * hit, add = {
            lean: -0.36 * hk, headX: -0.4 * hk, twist: 0.3 * hk * (s.hitSide || 1),
            armL: -0.85 * hk, armR: -0.55 * hk, elbowL: -0.9 * hk, elbowR: -0.6 * hk, bodyY: -0.045 * hk
          };
          for (var hkey in add) { if (out[hkey] !== undefined) out[hkey] += add[hkey]; }
        }
        applyFn(out, s, dt, st.clock, st.poseT);
      }
    };
  }

  /* 通用步态：叠加在当前姿态上，speed 决定摆幅（站着不动时不摆腿） */
  function gait(p, s, ph, c) {
    var spd = Math.max(0, s.speed || 0);
    var k = spd > 0.02 ? clamp(spd / c.ref, 0.4, 1.15) : 0;
    var sn = Math.sin(ph), cs = Math.cos(ph), amp = c.amp * k;
    p.legL += sn * amp; p.legR -= sn * amp;
    p.kneeL += Math.max(0, -cs) * c.knee * k; p.kneeR += Math.max(0, cs) * c.knee * k;
    p.footL -= sn * amp * 0.3; p.footR += sn * amp * 0.3;
    p.bodyY += (0.5 - Math.abs(sn)) * c.bob * k;
    p.lean += c.lean;
    p.twist += sn * c.twist * k;
    p.tilt += sn * 0.03 * k;
    p.armL -= sn * c.swing * k; p.armR += sn * c.swing * k;
    p.armLz = -0.12; p.armRz = 0.12;
    p.elbowL -= c.elbow + Math.max(0, sn) * 0.2 * k;
    p.elbowR -= c.elbow + Math.max(0, -sn) * 0.2 * k;
  }

  /* 屈膝下蹲：脚留在原地，身体下降 */
  function crouch(p, a, thigh, shin) {
    p.legL -= a; p.legR -= a; p.kneeL += 2 * a; p.kneeR += 2 * a; p.footL -= a; p.footR -= a;
    p.bodyY -= (thigh + shin) * (1 - Math.cos(a));
  }

  /* 人形通用姿势：idle / walk / run / talk / chase / ambush / hide，其余交给 hk.special */
  function humanPose(c, hk) {
    hk = hk || {};
    return function (name, p, s, ph, t, pt) {
      var talk = s.talk || 0;
      if (hk.special && hk.special(name, p, s, ph, t, pt)) { /* 专属动作 */ }
      else if (name === 'walk') { gait(p, s, ph, c.walk); p.jaw = talk * 0.35; if (hk.loco) hk.loco(p, s, ph, t); }
      else if (name === 'run') { gait(p, s, ph, c.run); p.headX -= 0.06; p.jaw = talk * 0.35; if (hk.loco) hk.loco(p, s, ph, t); }
      else if (name === 'chase') {
        gait(p, s, ph, c.run);
        p.lean += 0.12;
        p.armL = -1.3 + Math.sin(ph) * 0.1; p.armR = -1.3 - Math.sin(ph) * 0.1;
        p.armLz = -0.1; p.armRz = 0.1;
        p.elbowL = -0.35; p.elbowR = -0.35;
        p.headX = -0.16; p.jaw = 0.35;
        if (hk.chase) hk.chase(p, s, ph, t);
      }
      else if (name === 'talk') {
        p.bodyY += Math.sin(t * 2.1) * 0.006;
        p.lean += 0.04 + Math.sin(t * 1.3) * 0.02;
        p.tilt += Math.sin(t * 1.1) * 0.04;
        p.armL += -0.1 + Math.sin(t * 1.6) * 0.1;
        p.armR += -0.3 + Math.sin(t * 1.9) * 0.18;
        p.armLz += -0.14; p.armRz += 0.14;
        p.elbowL += -0.35;
        p.elbowR += -0.95 + Math.sin(t * 2.3) * 0.25;
        p.headX += Math.sin(t * 5.2) * 0.07;               /* 说话时头部轻微点动 */
        p.headY += Math.sin(t * 0.9) * 0.12;
        p.headZ += Math.sin(t * 1.4) * 0.04;
        p.jaw = 0.1 + talk * 0.5;
        if (hk.talk) hk.talk(p, s, t);
      }
      else if (name === 'ambush') {
        /* 一动不动，只有头缓慢歪向一侧 */
        p.headZ += 0.36 * smooth(clamp(pt / 3.2, 0, 1)) + Math.sin(t * 0.6) * 0.015;
      }
      else if (name === 'hide') {
        crouch(p, 0.75, c.thigh, c.shin);
        p.lean += 0.45; p.headX += 0.3;
        p.armL = -1.9; p.armR = -1.9; p.elbowL = -1.6; p.elbowR = -1.6; p.armLz = 0.3; p.armRz = -0.3;
      }
      else {
        p.bodyY += Math.sin(t * 1.6) * 0.006;
        p.lean += 0.03 + Math.sin(t * 0.9) * 0.015;
        p.tilt += Math.sin(t * 0.55) * 0.03;
        p.twist += Math.sin(t * 0.55 + 0.7) * 0.04;
        p.armL += Math.sin(t * 1.2) * 0.04; p.armR += Math.sin(t * 1.2 + 1.2) * 0.04;
        p.armLz += -0.1; p.armRz += 0.1;
        p.elbowL += -0.2; p.elbowR += -0.2;
        p.headX += Math.sin(t * 0.8) * 0.04;
        p.headY += Math.sin(t * 0.43) * 0.22;
        p.headZ += Math.sin(t * 0.61) * 0.04;
        p.jaw = talk * 0.4;
        if (hk.idle) hk.idle(p, s, t, pt);
      }
      if (s.alert && name !== 'ambush') { p.headX -= 0.08; p.lean += 0.03; p.bodyY += 0.004; }
    };
  }

  function applyHuman(J, p, s) {
    var look = clamp(s.look || 0, -0.8, 0.8);
    J.body.position.y = p.bodyY;
    J.body.rotation.set(p.lean, p.twist, p.tilt);
    J.legL.rotation.x = p.legL; J.legR.rotation.x = p.legR;
    J.kneeL.rotation.x = p.kneeL; J.kneeR.rotation.x = p.kneeR;
    J.footL.rotation.x = p.footL; J.footR.rotation.x = p.footR;
    J.armL.rotation.set(p.armL, 0, p.armLz); J.armR.rotation.set(p.armR, 0, p.armRz);
    J.elbowL.rotation.x = p.elbowL; J.elbowR.rotation.x = p.elbowR;
    J.handL.rotation.x = p.handL; J.handR.rotation.x = p.handR;
    J.head.rotation.set(p.headX, p.headY + look * 0.7, p.headZ);
  }

  /* 组装成对外的 model（含通用白色粘液糊身图层） */
  function attachSlime(J) {
    var slimeMat = new THREE.MeshPhongMaterial({ color: 0xfbf8ef, specular: 0xffffff, shininess: 90, emissive: 0x201f1b });
    var blobs = [];
    function blob(parent, r, x, y, z, sx, sy, sz) {
      var m = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), slimeMat);
      m.position.set(x, y, z); m.scale.set(sx || 1, sy || 1, sz || 1);
      m.visible = false; parent.add(m);
      blobs.push({ mesh: m, sx: sx || 1, sy: sy || 1, sz: sz || 1 });
    }
    if (J.head) {
      blob(J.head, 0.08, 0.04, 0.06, 0.09, 1.1, 0.7, 0.6);
      blob(J.head, 0.065, -0.05, 0.02, 0.1, 1.0, 1.2, 0.5);
    }
    if (J.torso) {
      blob(J.torso, 0.13, 0.06, 0.34, 0.14, 1.2, 0.9, 0.6);
      blob(J.torso, 0.11, -0.09, 0.22, 0.13, 1.0, 1.1, 0.6);
      blob(J.torso, 0.09, 0.18, 0.5, 0.04, 1.0, 0.6, 1.0);
      blob(J.torso, 0.09, -0.18, 0.5, 0.04, 1.0, 0.6, 1.0);
    }
    return function setSlime(lv) {
      lv = clamp(lv || 0, 0, 1);
      var count = Math.ceil(lv * blobs.length);
      var k = 0.65 + lv * 0.55;
      for (var i = 0; i < blobs.length; i++) {
        var b = blobs[i];
        b.mesh.visible = i < count;
        if (b.mesh.visible) b.mesh.scale.set(b.sx * k, b.sy * k, b.sz * k);
      }
    };
  }
  function model(J, o) {
    if (o.scale) J.group.scale.setScalar(o.scale);
    blobShadow(J.group, o.blob || o.radius * 1.15);
    var setSlime = attachSlime(J);
    finish(J.group);
    var A = animator(o.keys || HKEYS, o.base, o.pose, o.apply);
    A.step(0, { pose: 'idle' });                             /* 构造时先摆好待机姿势 */
    return {
      group: J.group, height: o.height, radius: o.radius, placeholder: !!o.placeholder,
      parts: o.parts, setSlime: setSlime,
      animate: function (dt, st) {
        if (st && st.slime !== undefined) setSlime(st.slime);
        A.step(dt, st);
      }
    };
  }

  function joints(J) {
    return { head: J.head, torso: J.torso, armL: J.armL, armR: J.armR, legL: J.legL, legR: J.legR };
  }

  /* ==================== 王警卫：蝙蝠衣、尖耳头罩、锯齿披风、橡胶棍 ==================== */
  function buildGuard() {
    var M = {
      armor: mat({ color: 0x20242c, map: grainTex(11) }),
      plate: mat({ color: 0x31363f, map: grainTex(11) }),
      cloth: mat({ color: 0x14161b, map: grainTex(12) }),
      cape: mat({ color: 0x17191f, map: grainTex(13), side: THREE.DoubleSide }),
      skin: mat({ color: 0xa88f7a }),
      belt: mat({ color: 0x5d4f27 }),
      eye: mat({ color: 0x101216, emissive: 0x8d99ad }),
      boot: mat({ color: 0x0c0d0f }),
      baton: mat({ color: 0x0b0c0e })
    };
    var J = skeleton({ hipY: 0.95, hipW: 0.1, thigh: 0.46, shin: 0.42, shoulderW: 0.3, shoulderY: 0.52, upper: 0.3, fore: 0.27, headY: 0.7 });
    var T = J.torso, H = J.head;

    box(T, 0.34, 0.18, 0.21, M.cloth, 0, 0.06, 0);
    box(T, 0.31, 0.16, 0.19, M.armor, 0, 0.22, 0);
    box(T, 0.43, 0.27, 0.25, M.armor, 0, 0.4, 0.005);
    box(T, 0.24, 0.17, 0.02, M.plate, 0, 0.42, 0.135);
    box(T, 0.55, 0.09, 0.22, M.armor, 0, 0.53, 0);
    box(T, 0.35, 0.05, 0.225, M.belt, 0, 0.15, 0);
    cyl(T, 0.058, 0.075, 0.09, 8, M.cloth, 0, 0.6, 0);
    cyl(T, 0.11, 0.15, 0.07, 8, M.cape, 0, 0.585, -0.02);           /* 披风领 */

    /* 头：尖耳头罩，看不见脸，只露下巴 */
    var skull = sph(H, 0.12, M.armor, 0, 0, 0, 12, 9); skull.scale.set(0.95, 1.05, 1.0);
    box(H, 0.12, 0.06, 0.08, M.skin, 0, -0.09, 0.065);
    box(H, 0.16, 0.035, 0.06, M.plate, 0, -0.035, 0.09);
    [-1, 1].forEach(function (sd) {
      box(H, 0.05, 0.014, 0.02, M.eye, sd * 0.048, 0.03, 0.112);
      var ear = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.13, 4), M.armor);
      ear.position.set(sd * 0.075, 0.145, -0.01); H.add(ear);
    });

    [-1, 1].forEach(function (sd) {
      var s = sd < 0 ? 'L' : 'R';
      seg(J['leg' + s], 0.078, 0.062, 0.46, M.cloth, 8);
      seg(J['knee' + s], 0.062, 0.048, 0.42, M.armor, 8);
      box(J['knee' + s], 0.1, 0.09, 0.05, M.plate, 0, -0.02, 0.055);
      box(J['foot' + s], 0.11, 0.07, 0.27, M.boot, 0, -0.035, 0.05);
      seg(J['arm' + s], 0.06, 0.05, 0.3, M.armor, 8);
      box(J['arm' + s], 0.13, 0.09, 0.14, M.plate, 0, -0.02, 0);
      seg(J['elbow' + s], 0.05, 0.042, 0.27, M.armor, 8);
      box(J['elbow' + s], 0.085, 0.12, 0.085, M.plate, 0, -0.16, 0);
      box(J['hand' + s], 0.07, 0.09, 0.05, M.cloth, 0, -0.045, 0);
    });

    /* 橡胶棍：握在右手，顺着前臂伸出去 */
    var baton = new THREE.Group(); baton.position.set(0, -0.05, 0.01); J.handR.add(baton);
    cyl(baton, 0.024, 0.024, 0.12, 6, M.plate, 0, -0.02, 0);
    cyl(baton, 0.017, 0.021, 0.44, 6, M.baton, 0, -0.3, 0);

    /* 披风：中间一片 + 左右两片（chase 时张开） */
    var cape = new THREE.Group(); cape.position.set(0, 0.55, -0.13); T.add(cape);
    var mid = new THREE.Mesh(capeGeo(0.46, 1.16, 6, 4, true, 0.02, 0), M.cape); cape.add(mid);
    var wingL = new THREE.Group(), wingR = new THREE.Group();
    wingL.position.set(-0.23, 0, 0); wingR.position.set(0.23, 0, 0);
    wingL.add(new THREE.Mesh(capeGeo(0.3, 1.1, 4, 4, true, 0, -0.15), M.cape));
    wingR.add(new THREE.Mesh(capeGeo(0.3, 1.1, 4, 4, true, 0, 0.15), M.cape));
    cape.add(wingL); cape.add(wingR);

    var parts = joints(J);
    parts.cape = cape; parts.capeL = wingL; parts.capeR = wingR; parts.baton = baton;

    var cfg = {
      thigh: 0.46, shin: 0.42,
      walk: { ref: 1.4, amp: 0.4, knee: 0.7, bob: 0.02, lean: 0.04, twist: 0.08, swing: 0.38, elbow: 0.2 },
      run: { ref: 3.2, amp: 0.6, knee: 1.15, bob: 0.04, lean: 0.18, twist: 0.14, swing: 0.65, elbow: 0.55 }
    };
    var pose = humanPose(cfg, {
      loco: function (p) { p.capeOpen = 0.22; p.handR = -0.45; },
      chase: function (p, s, ph) {
        p.capeOpen = 1;                                           /* 披风张开 */
        p.armR = -1.75 + Math.sin(ph) * 0.12; p.elbowR = -0.7; p.handR = -0.15;
      },
      idle: function (p) { p.handR = -0.5; }
    });

    return model(J, {
      height: 1.86, radius: 0.36, keys: HKEYS.concat(['capeOpen']), parts: parts, pose: pose,
      apply: function (p, s) {
        applyHuman(J, p, s);
        var open = p.capeOpen;
        wingR.rotation.set(0, lerp(1.2, -0.35, open), open * 0.25);
        wingL.rotation.set(0, -lerp(1.2, -0.35, open), -open * 0.25);
        mid.rotation.x = -0.06 - open * 0.22;
      }
    });
  }

  /* ==================== 讲解师：军装、光头、轮椅、手枪 ==================== */
  function buildLecturer() {
    var M = {
      uni: mat({ color: 0x4b5233, map: grainTex(21) }),
      uniD: mat({ color: 0x393f28, map: grainTex(21) }),
      skin: mat({ color: 0xc2a084 }),
      gold: mat({ color: 0x9c8434 }),
      boot: mat({ color: 0x0e0e10 }),
      chair: mat({ color: 0x2a2d31, map: grainTex(22) }),
      tire: mat({ color: 0x0d0d0e }),
      metal: mat({ color: 0x6d7178 }),
      gun: mat({ color: 0x141518 })
    };
    var J = skeleton({ hipY: 0.58, hipW: 0.1, thigh: 0.42, shin: 0.42, shoulderW: 0.27, shoulderY: 0.43, upper: 0.28, fore: 0.26, headY: 0.65 });
    var T = J.torso, H = J.head, G = J.group;

    /* 轮椅 */
    var chair = new THREE.Group(); G.add(chair);
    box(chair, 0.42, 0.04, 0.4, M.chair, 0, 0.5, 0);
    box(chair, 0.42, 0.4, 0.04, M.chair, 0, 0.72, -0.2);
    [-1, 1].forEach(function (sd) {
      box(chair, 0.03, 0.03, 0.12, M.chair, sd * 0.2, 0.93, -0.26);   /* 推把 */
      box(chair, 0.04, 0.03, 0.28, M.chair, sd * 0.24, 0.7, -0.02);   /* 扶手 */
      box(chair, 0.03, 0.2, 0.03, M.chair, sd * 0.24, 0.6, 0.1);
      box(chair, 0.03, 0.38, 0.03, M.metal, sd * 0.24, 0.33, 0.19);   /* 前腿 */
      box(chair, 0.03, 0.38, 0.03, M.metal, sd * 0.24, 0.33, -0.19);  /* 后腿 */
      box(chair, 0.15, 0.02, 0.12, M.metal, sd * 0.11, 0.085, 0.47);  /* 脚踏 */
      var cas = cyl(chair, 0.055, 0.055, 0.03, 10, M.tire, sd * 0.2, 0.055, 0.34); cas.rotation.z = Math.PI / 2;
    });
    function makeWheel(sd) {
      var w = new THREE.Group(); w.position.set(sd * 0.3, 0.3, -0.02);
      var tg = new THREE.TorusGeometry(0.275, 0.02, 6, 18); tg.rotateY(Math.PI / 2);
      w.add(new THREE.Mesh(tg, M.tire));
      for (var i = 0; i < 3; i++) {
        var sp = box(w, 0.012, 0.54, 0.012, M.metal, 0, 0, 0);
        sp.rotation.x = i * Math.PI / 3;
      }
      var hub = cyl(w, 0.03, 0.03, 0.06, 8, M.metal, 0, 0, 0); hub.rotation.z = Math.PI / 2;
      chair.add(w);
      return w;
    }
    var wheelL = makeWheel(-1), wheelR = makeWheel(1);

    /* 坐着的上半身 */
    box(T, 0.36, 0.14, 0.26, M.uniD, 0, 0.02, 0);
    box(T, 0.38, 0.3, 0.22, M.uni, 0, 0.24, 0);
    box(T, 0.5, 0.09, 0.2, M.uni, 0, 0.43, 0);
    box(T, 0.39, 0.04, 0.235, M.boot, 0, 0.11, 0);                 /* 腰带 */
    cyl(T, 0.05, 0.06, 0.08, 8, M.skin, 0, 0.5, 0);
    box(T, 0.1, 0.02, 0.07, M.gold, -0.2, 0.485, 0);               /* 肩章 */
    box(T, 0.1, 0.02, 0.07, M.gold, 0.2, 0.485, 0);
    for (var b = 0; b < 4; b++) box(T, 0.024, 0.024, 0.012, M.gold, 0, 0.18 + b * 0.065, 0.115);
    box(T, 0.12, 0.03, 0.02, M.uniD, 0, 0.4, 0.1);                  /* 领口 */

    /* 光头 */
    var skull = sph(H, 0.12, M.skin, 0, 0, 0, 12, 9); skull.scale.set(0.95, 1.0, 1.0);
    box(H, 0.02, 0.05, 0.04, M.skin, -0.112, 0, 0);
    box(H, 0.02, 0.05, 0.04, M.skin, 0.112, 0, 0);
    var eyeM = mat({ color: 0x0b0b0c });
    box(H, 0.034, 0.022, 0.02, eyeM, -0.045, 0.025, 0.11);
    box(H, 0.034, 0.022, 0.02, eyeM, 0.045, 0.025, 0.11);
    box(H, 0.11, 0.012, 0.02, eyeM, 0, -0.058, 0.108);
    box(H, 0.1, 0.014, 0.02, mat({ color: 0x2a211a }), 0, 0.055, 0.112);   /* 眉 */

    [-1, 1].forEach(function (sd) {
      var s = sd < 0 ? 'L' : 'R';
      seg(J['leg' + s], 0.075, 0.06, 0.42, M.uniD, 8);
      seg(J['knee' + s], 0.06, 0.045, 0.42, M.uniD, 8);
      box(J['foot' + s], 0.1, 0.07, 0.24, M.boot, 0, -0.035, 0.04);
      seg(J['arm' + s], 0.055, 0.045, 0.28, M.uni, 8);
      seg(J['elbow' + s], 0.045, 0.04, 0.26, M.uni, 8);
      box(J['hand' + s], 0.07, 0.08, 0.05, M.skin, 0, -0.04, 0);
    });

    /* 手枪：握在右手，枪口顺着手臂方向 */
    var gun = new THREE.Group(); J.handR.add(gun);
    box(gun, 0.028, 0.15, 0.036, M.gun, 0, -0.125, 0.012);
    box(gun, 0.026, 0.045, 0.085, M.gun, 0, -0.03, -0.04);

    var parts = joints(J);
    parts.wheelL = wheelL; parts.wheelR = wheelR; parts.gun = gun; parts.chair = chair;

    function pose(name, p, s, ph, t, pt) {
      var talk = s.talk || 0, sn = Math.sin(ph);
      p.legL = -1.5; p.legR = -1.5; p.kneeL = 1.5; p.kneeR = 1.5;   /* 坐姿 */
      if (name === 'walk' || name === 'run' || name === 'push') {
        /* 推轮椅前进：双手握住轮圈前后推 */
        p.lean = 0.16 + sn * 0.03;
        p.armL = 0.3 - sn * 0.24; p.armR = 0.3 + sn * 0.24;
        p.armLz = -0.22; p.armRz = 0.22;
        p.elbowL = -0.4 + sn * 0.15; p.elbowR = -0.4 - sn * 0.15;
        p.headX = -0.1; p.wheel = 1;
      } else if (name === 'drift') {
        /* 涡轮漂移模式：身体前压甩尾，车轮疯狂空转 */
        p.lean = 0.32; p.wheel = 2.6;
        p.armL = -0.7; p.elbowL = -0.9; p.armLz = -0.25;
        p.armR = -1.6; p.elbowR = -0.15; p.armRz = 0.12;
        p.headX = -0.18; p.headZ = (s.driftTilt || 0.25);
      } else if (name === 'bite') {
        /* 疯狂啃咬：头和上身猛往前探 */
        var ch = Math.sin(t * 18);
        p.lean = 0.45 + ch * 0.18; p.wheel = 0.4;
        p.armL = -1.2; p.elbowL = -0.4; p.armR = -1.2; p.elbowR = -0.4;
        p.headX = 0.2 + ch * 0.25; p.jaw = 0.5 + ch * 0.5;
      } else if (name === 'chase') {
        p.lean = 0.12; p.wheel = 1;
        p.armL = -0.5; p.elbowL = -0.8; p.armLz = -0.15;
        p.armR = -1.5; p.elbowR = -0.1; p.armRz = 0.05;            /* 举枪 */
        p.headX = -0.08;
      } else if (name === 'talk') {
        p.lean = 0.05 + Math.sin(t * 1.3) * 0.02;
        p.armL = -0.35; p.elbowL = -1.1 + Math.sin(t * 2.1) * 0.2; p.armLz = -0.2;
        p.armR = -0.25; p.elbowR = -1.25; p.armRz = 0.12;
        p.headX = Math.sin(t * 5.2) * 0.07; p.headY = Math.sin(t * 0.9) * 0.12;
        p.jaw = 0.1 + talk * 0.5;
      } else if (name === 'ambush') {
        p.headZ = 0.36 * smooth(clamp(pt / 3.2, 0, 1)) + Math.sin(t * 0.6) * 0.015;
        p.armR = -0.25; p.elbowR = -1.25;
      } else if (name === 'hide') {
        p.lean = 0.4; p.headX = 0.3;
        p.armL = -1.2; p.elbowL = -1.9; p.armR = -1.2; p.elbowR = -1.9;
      } else {
        p.bodyY = Math.sin(t * 1.6) * 0.004;
        p.lean = 0.03 + Math.sin(t * 0.9) * 0.015;
        p.armL = -0.3; p.elbowL = -0.9; p.armLz = -0.18;            /* 手搭在扶手上 */
        p.armR = -0.25; p.elbowR = -1.25; p.armRz = 0.12;           /* 握枪的手放在腿上 */
        p.headX = Math.sin(t * 0.8) * 0.04;
        p.headY = Math.sin(t * 0.43) * 0.22;
        p.jaw = talk * 0.4;
      }
      if (s.alert && name !== 'ambush') { p.headX -= 0.08; p.lean += 0.03; }
    }

    return model(J, {
      height: 1.35, radius: 0.55, blob: 0.5, keys: HKEYS.concat(['wheel']), parts: parts, pose: pose,
      apply: function (p, s, dt) {
        var look = clamp(s.look || 0, -0.8, 0.8);
        J.body.position.y = p.bodyY;
        J.torso.rotation.x = p.lean;                              /* 腰以上前倾，腿和轮椅不动 */
        J.legL.rotation.x = p.legL; J.legR.rotation.x = p.legR;
        J.kneeL.rotation.x = p.kneeL; J.kneeR.rotation.x = p.kneeR;
        J.armL.rotation.set(p.armL, 0, p.armLz); J.armR.rotation.set(p.armR, 0, p.armRz);
        J.elbowL.rotation.x = p.elbowL; J.elbowR.rotation.x = p.elbowR;
        J.head.rotation.set(p.headX, p.headY + look * 0.7, p.headZ);
        chair.rotation.z = (s.pose === 'drift') ? (s.driftTilt || 0) * 0.35 : 0;
        var spin = dt * Math.max(0.2, s.speed || 0) / 0.3 * p.wheel;
        wheelL.rotation.x += spin; wheelR.rotation.x += spin;
      }
    });
  }

  /* ==================== 贵宾犬：后腿站立、前爪垂在身前、球状毛 ==================== */
  function buildPoodle() {
    var M = {
      fur: mat({ color: 0xd6d3cb, map: grainTex(31) }),
      furD: mat({ color: 0xbab6ad, map: grainTex(31) }),
      puff: mat({ color: 0xe2dfd8, map: grainTex(32) }),
      dark: mat({ color: 0x0b0b0c }),
      pad: mat({ color: 0x2a2624 })
    };
    var J = skeleton({ hipY: 0.82, hipW: 0.09, thigh: 0.38, shin: 0.38, shoulderW: 0.15, shoulderY: 0.48, upper: 0.26, fore: 0.24, headY: 0.68 });
    var T = J.torso, H = J.head;
    H.scale.setScalar(1.3);                                   /* 狗头比人身大一号 */

    box(T, 0.22, 0.16, 0.19, M.fur, 0, 0.05, 0);
    box(T, 0.2, 0.2, 0.18, M.fur, 0, 0.22, 0);
    box(T, 0.26, 0.24, 0.21, M.fur, 0, 0.4, 0);
    box(T, 0.3, 0.08, 0.18, M.fur, 0, 0.5, 0);
    var chest = sph(T, 0.115, M.puff, 0, 0.4, 0.09, 10, 7); chest.scale.set(1.15, 1.0, 0.6);
    cyl(T, 0.055, 0.07, 0.16, 8, M.fur, 0, 0.58, 0.02);

    /* 头：长吻、黑眼睛、垂耳、头顶球状毛 */
    sph(H, 0.105, M.fur, 0, 0, 0, 10, 8);
    box(H, 0.075, 0.065, 0.15, M.fur, 0, -0.035, 0.12);        /* 长吻 */
    box(H, 0.04, 0.032, 0.03, M.dark, 0, -0.012, 0.2);         /* 黑鼻头 */
    box(H, 0.05, 0.008, 0.02, M.dark, 0, -0.066, 0.14);
    box(H, 0.024, 0.024, 0.02, M.dark, -0.046, 0.022, 0.095);  /* 黑眼睛，表情平板 */
    box(H, 0.024, 0.024, 0.02, M.dark, 0.046, 0.022, 0.095);
    sph(H, 0.085, M.puff, 0, 0.1, -0.01, 10, 7);              /* 头顶的球状毛 */
    [-1, 1].forEach(function (sd) {
      var ear = sph(H, 0.05, M.furD, sd * 0.115, -0.05, -0.01, 8, 6);   /* 垂耳 */
      ear.scale.set(0.55, 2.1, 0.95); ear.rotation.z = sd * 0.15;
    });

    [-1, 1].forEach(function (sd) {
      var s = sd < 0 ? 'L' : 'R';
      seg(J['leg' + s], 0.07, 0.05, 0.38, M.fur, 8);
      seg(J['knee' + s], 0.045, 0.035, 0.38, M.fur, 8);
      sph(J['knee' + s], 0.05, M.puff, 0, -0.33, 0, 8, 6);       /* 后爪的球状毛 */
      box(J['foot' + s], 0.09, 0.06, 0.2, M.fur, 0, -0.03, 0.04);
      seg(J['arm' + s], 0.04, 0.035, 0.26, M.fur, 8);
      seg(J['elbow' + s], 0.035, 0.03, 0.24, M.fur, 8);
      sph(J['elbow' + s], 0.058, M.puff, 0, -0.2, 0, 8, 6);         /* 腕部的球状毛 */
      box(J['hand' + s], 0.06, 0.08, 0.05, M.fur, 0, -0.04, 0);
      box(J['hand' + s], 0.05, 0.02, 0.04, M.pad, 0, -0.085, 0);
    });

    /* 尾巴：短短一截，末端一个毛球 */
    var tail = new THREE.Group(); tail.position.set(0, 0.12, -0.1); tail.rotation.x = 2.1; T.add(tail);
    seg(tail, 0.022, 0.016, 0.2, M.fur, 6);
    sph(tail, 0.058, M.puff, 0, -0.22, 0, 8, 6);

    var parts = joints(J);
    parts.tail = tail; parts.pawL = J.handL; parts.pawR = J.handR;

    var cfg = {
      thigh: 0.38, shin: 0.38,
      walk: { ref: 1.3, amp: 0.34, knee: 0.55, bob: 0.02, lean: 0.03, twist: 0.07, swing: 0.25, elbow: 0.1 },
      run: { ref: 3.0, amp: 0.5, knee: 0.9, bob: 0.035, lean: 0.12, twist: 0.12, swing: 0.45, elbow: 0.4 }
    };
    var base = { legL: -0.35, legR: -0.35, kneeL: 0.7, kneeR: 0.7, footL: -0.35, footR: -0.35,
      bodyY: -0.046, armL: -0.8, armR: -0.8, elbowL: -0.5, elbowR: -0.5, lean: 0.06 };   /* 前爪像人手一样垂在身前 */
    var pose = humanPose(cfg, {
      talk: function (p, s, t) { p.armR += -0.5 + Math.sin(t * 3.1) * 0.2; p.tailWag = Math.sin(t * 6) * 0.2; },
      idle: function (p, s, t) { p.tailWag = Math.sin(t * 1.7) * 0.25; },
      loco: function (p, s, ph) { p.tailWag = Math.sin(ph * 2) * 0.18; }
    });

    return model(J, {
      height: 1.7, radius: 0.34, keys: HKEYS.concat(['tailWag']), base: base, parts: parts, pose: pose,
      apply: function (p, s) {
        applyHuman(J, p, s);
        tail.rotation.z = p.tailWag;
      }
    });
  }

  /* ==================== 大禹治水鸭：白身、橙嘴、橙蹼、黄色安全帽 ==================== */
  function buildDuck() {
    var M = {
      body: mat({ color: 0xd6d3ca, map: grainTex(41) }),
      wing: mat({ color: 0xc5c1b7, map: grainTex(41) }),
      beak: mat({ color: 0xb0601c }),
      foot: mat({ color: 0xa65a1a }),
      hat: mat({ color: 0xb08c28 }),
      dark: mat({ color: 0x0c0c0d })
    };
    var J = skeleton({ hipY: 0.3, hipW: 0.08, thigh: 0.15, shin: 0.13, shoulderW: 0.2, shoulderY: 0.3, upper: 0.16, fore: 0.14, headY: 0.65 });
    var T = J.torso, H = J.head;

    var bodyM = sph(T, 0.26, M.body, 0, 0.18, 0, 12, 9); bodyM.scale.set(1.0, 0.92, 1.25);
    var tail = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.2, 6), M.body);
    tail.position.set(0, 0.27, -0.3); tail.rotation.x = -0.9; T.add(tail);

    /* 脖子 + 头 */
    var neck = new THREE.Group(); neck.position.set(0, 0.36, 0.12); T.add(neck);
    cyl(neck, 0.06, 0.075, 0.28, 8, M.body, 0, 0.13, 0);
    neck.add(H); H.position.set(0, 0.27, 0.02);
    sph(H, 0.115, M.body, 0, 0, 0, 12, 8);
    box(H, 0.075, 0.03, 0.13, M.beak, 0, -0.005, 0.14);
    var jawG = new THREE.Group(); jawG.position.set(0, -0.025, 0.08); H.add(jawG);
    box(jawG, 0.065, 0.02, 0.11, M.beak, 0, -0.005, 0.055);
    box(H, 0.022, 0.022, 0.02, M.dark, -0.07, 0.035, 0.085);
    box(H, 0.022, 0.022, 0.02, M.dark, 0.07, 0.035, 0.085);

    /* 黄色安全帽 */
    var hat = new THREE.Group(); hat.position.set(0, 0.03, 0); H.add(hat);
    hat.add(new THREE.Mesh(new THREE.SphereGeometry(0.125, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), M.hat));
    var brim = cyl(hat, 0.15, 0.15, 0.016, 12, M.hat, 0, 0.004, 0.012); brim.scale.set(1, 1, 1.12);
    box(hat, 0.03, 0.026, 0.12, M.hat, 0, 0.105, 0);

    [-1, 1].forEach(function (sd) {
      var s = sd < 0 ? 'L' : 'R';
      box(J['arm' + s], 0.035, 0.3, 0.22, M.wing, 0, -0.14, -0.02);
      box(J['arm' + s], 0.028, 0.14, 0.16, M.wing, 0, -0.34, -0.03);
      seg(J['leg' + s], 0.026, 0.022, 0.15, M.foot, 6);
      seg(J['knee' + s], 0.022, 0.02, 0.13, M.foot, 6);
      box(J['foot' + s], 0.16, 0.02, 0.22, M.foot, 0, -0.01, 0.05);
    });

    var parts = joints(J);
    parts.hat = hat; parts.beak = jawG; parts.neck = neck; parts.wingL = J.armL; parts.wingR = J.armR;

    var cfg = {
      thigh: 0.15, shin: 0.13,
      walk: { ref: 1.0, amp: 0.45, knee: 0.4, bob: 0.012, lean: 0.05, twist: 0.1, swing: 0.1, elbow: 0 },
      run: { ref: 2.6, amp: 0.6, knee: 0.6, bob: 0.02, lean: 0.16, twist: 0.16, swing: 0.2, elbow: 0 }
    };
    var base = { armLz: -0.1, armRz: 0.1 };
    var pose = humanPose(cfg, {
      special: function (name, p, s, ph, t) {
        if (name !== 'eat') return false;
        var pk = Math.max(0, Math.sin(t * 7));                  /* 连续低头啄 */
        p.headX += 0.3 + pk * 0.45; p.lean += 0.22 + pk * 0.08;
        p.jaw = pk * 0.6;
        return true;
      },
      idle: function (p, s, t) {
        /* 偶尔低头啄一下：一个周期里最后 1.1 秒啄两次 */
        var cyc = (t + 1.3) % 5.5;
        var peck = cyc > 4.4 ? Math.max(0, Math.sin((cyc - 4.4) / 1.1 * Math.PI * 2)) : 0;
        p.headX += peck * 1.05; p.lean += peck * 0.22; p.jaw = peck * 0.5;
        p.tilt += Math.sin(t * 0.9) * 0.03;
      },
      chase: function (p) { p.armLz = -1.25; p.armRz = 1.25; p.headX += 0.3; },
      talk: function (p, s, t) { p.headX += 0.05; }
    });

    return model(J, {
      height: 1.1, radius: 0.3, keys: HKEYS, base: base, parts: parts, pose: pose,
      apply: function (p, s) {
        var look = clamp(s.look || 0, -0.8, 0.8);
        J.body.position.y = p.bodyY;
        J.body.rotation.set(p.lean, p.twist, p.tilt);
        J.legL.rotation.x = p.legL; J.legR.rotation.x = p.legR;
        J.kneeL.rotation.x = p.kneeL; J.kneeR.rotation.x = p.kneeR;
        J.footL.rotation.x = p.footL; J.footR.rotation.x = p.footR;
        J.armL.rotation.set(p.armL, 0, p.armLz); J.armR.rotation.set(p.armR, 0, p.armRz);
        neck.rotation.x = p.headX * 0.7;                          /* 脖子带着头一起低 */
        H.rotation.set(p.headX * 0.3, p.headY + look * 0.7, p.headZ);
        jawG.rotation.x = clamp(p.jaw, 0, 1) * 0.5;
      }
    });
  }

  /* ==================== 灭霸：紫皮肤、宽厚体型、下巴沟纹、无限手套 ==================== */
  function buildThanos() {
    var M = {
      skin: mat({ color: 0x6b4a86, map: grainTex(51) }),
      skinD: mat({ color: 0x553a6b, map: grainTex(51) }),
      cloth: mat({ color: 0x23262e, map: grainTex(52) }),
      strap: mat({ color: 0x17191e, map: grainTex(52) }),
      boot: mat({ color: 0x0d0d0f }),
      gold: mat({ color: 0xa3852c }),
      dark: mat({ color: 0x0c0b0e }),
      bowl: mat({ color: 0xcfccc4, side: THREE.DoubleSide }),
      noodle: mat({ color: 0xbfa65c }),
      chop: mat({ color: 0x4a3626 })
    };
    var GEM = [0x7a3bd0, 0x2a6fd6, 0xc22a2a, 0xd9772a, 0x2fae4a, 0xd8c22a];
    var J = skeleton({ hipY: 0.94, hipW: 0.14, thigh: 0.45, shin: 0.43, shoulderW: 0.38, shoulderY: 0.72, upper: 0.34, fore: 0.3, headY: 0.895 });
    var T = J.torso, H = J.head;

    box(T, 0.46, 0.2, 0.3, M.cloth, 0, 0.08, 0);
    var belly = sph(T, 0.26, M.cloth, 0, 0.3, 0.05, 12, 8); belly.scale.set(1.12, 0.95, 1.0);
    box(T, 0.62, 0.34, 0.34, M.skin, 0, 0.52, 0);
    box(T, 0.3, 0.26, 0.03, M.cloth, 0, 0.42, 0.165);             /* 背带装的前襟 */
    box(T, 0.5, 0.3, 0.03, M.cloth, 0, 0.4, -0.165);              /* 后背 */
    box(T, 0.8, 0.12, 0.3, M.skin, 0, 0.72, 0);
    box(T, 0.07, 0.14, 0.34, M.strap, -0.2, 0.73, 0);            /* 背带 */
    box(T, 0.07, 0.14, 0.34, M.strap, 0.2, 0.73, 0);
    box(T, 0.05, 0.24, 0.03, M.strap, -0.2, 0.6, 0.175);
    box(T, 0.05, 0.24, 0.03, M.strap, 0.2, 0.6, 0.175);
    box(T, 0.05, 0.05, 0.02, M.gold, -0.2, 0.56, 0.185);          /* 背带扣 */
    box(T, 0.05, 0.05, 0.02, M.gold, 0.2, 0.56, 0.185);
    box(T, 0.48, 0.05, 0.32, M.strap, 0, 0.19, 0);
    cyl(T, 0.09, 0.11, 0.1, 8, M.skin, 0, 0.8, 0);

    /* 头：宽下巴 + 沟纹 */
    var skull = sph(H, 0.165, M.skin, 0, 0, 0, 12, 9); skull.scale.set(1.08, 1.0, 1.0);
    box(H, 0.25, 0.11, 0.19, M.skin, 0, -0.115, 0.02);            /* 宽下巴 */
    for (var g = -1; g <= 1; g++) box(H, 0.018, 0.085, 0.016, M.skinD, g * 0.05, -0.12, 0.118);   /* 下巴沟纹 */
    box(H, 0.26, 0.035, 0.07, M.skinD, 0, 0.075, 0.13);           /* 眉骨 */
    box(H, 0.05, 0.06, 0.05, M.skin, 0, 0.0, 0.158);              /* 鼻 */
    box(H, 0.04, 0.026, 0.02, M.dark, -0.065, 0.04, 0.152);
    box(H, 0.04, 0.026, 0.02, M.dark, 0.065, 0.04, 0.152);
    var mouth = box(H, 0.11, 0.018, 0.02, M.dark, 0, -0.065, 0.152);

    [-1, 1].forEach(function (sd) {
      var s = sd < 0 ? 'L' : 'R';
      seg(J['leg' + s], 0.105, 0.085, 0.45, M.cloth, 8);
      seg(J['knee' + s], 0.085, 0.065, 0.43, M.cloth, 8);
      box(J['foot' + s], 0.14, 0.06, 0.3, M.boot, 0, -0.03, 0.05);
      seg(J['arm' + s], 0.095, 0.075, 0.34, M.skin, 8);
      sph(J['arm' + s], 0.1, M.skin, 0, 0, 0, 8, 6);
      seg(J['elbow' + s], 0.075, 0.06, 0.3, M.skin, 8);
      box(J['hand' + s], 0.1, 0.11, 0.07, M.skin, 0, -0.055, 0);
    });

    /* 无限手套：左手 */
    var glove = new THREE.Group(); J.handL.add(glove);
    cyl(J.elbowL, 0.088, 0.075, 0.2, 8, M.gold, 0, -0.2, 0);
    box(glove, 0.14, 0.15, 0.1, M.gold, 0, -0.06, 0);
    for (var f = 0; f < 4; f++) box(glove, 0.028, 0.07, 0.03, M.gold, -0.05 + f * 0.033, -0.165, 0.01);
    box(glove, 0.03, 0.06, 0.03, M.gold, 0.085, -0.08, 0.03);
    var gems = [], gemPos = [[-0.078, -0.115, -0.045], [-0.078, -0.115, -0.015], [-0.078, -0.115, 0.015],
      [-0.078, -0.115, 0.045], [-0.078, -0.04, 0], [-0.095, -0.2, 0]];
    gemPos.forEach(function (q, i) {
      var gm = mat({ color: GEM[i], emissive: GEM[i], emissiveIntensity: 0.55 });
      var m = sph(i === 4 ? glove : (i === 5 ? J.elbowL : glove), i === 4 ? 0.022 : 0.016, gm, q[0], q[1], q[2], 6, 5);
      gems.push(m);
    });
    var flash = new THREE.Group(); flash.position.set(0, -0.08, 0); flash.visible = false; glove.add(flash);
    var flashMat = new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    sph(flash, 0.16, flashMat, 0, 0, 0, 10, 8);              /* 外圈淡光 */
    sph(flash, 0.09, flashMat, 0, 0, 0, 8, 6);               /* 内圈亮核 */

    /* 吃面用的碗：只在 eat 时出现 */
    var bowl = noodleBowl(M); bowl.position.set(0, -0.09, 0.06); bowl.visible = false; J.handR.add(bowl);

    var parts = joints(J);
    parts.glove = glove; parts.gems = gems; parts.bowl = bowl; parts.mouth = mouth;

    var cfg = {
      thigh: 0.45, shin: 0.43,
      walk: { ref: 1.3, amp: 0.34, knee: 0.6, bob: 0.03, lean: 0.04, twist: 0.07, swing: 0.3, elbow: 0.2 },
      run: { ref: 3.0, amp: 0.5, knee: 1.0, bob: 0.05, lean: 0.16, twist: 0.12, swing: 0.5, elbow: 0.5 }
    };
    var pose = humanPose(cfg, {
      special: function (name, p, s, ph, t, pt) {
        if (name === 'snap') {
          /* 举起手套，打响指：宝石闪一下 */
          var cyc = pt % 2.4;
          p.armL = -2.35; p.armLz = -0.25; p.elbowL = -0.55;
          p.handL = cyc > 0.9 && cyc < 1.05 ? -0.5 : 0.1;
          p.armR = -0.15; p.elbowR = -0.35;
          p.lean = -0.05; p.headX = -0.12; p.headY = 0.25;
          p.snap = Math.max(0, 1 - Math.abs(cyc - 0.95) / 0.4);
          return true;
        }
        if (name === 'eat') {
          /* 大口吃面 */
          var ch = Math.sin(t * 6.5);
          p.armR = -0.95; p.elbowR = -1.3; p.armRz = -0.2;      /* 碗端到嘴边 */
          p.armL = -0.2; p.elbowL = -0.5;
          p.lean = 0.16 + ch * 0.03; p.headX = 0.3 + ch * 0.1; p.headY = -0.12;
          p.jaw = 0.45 + ch * 0.45;
          return true;
        }
        return false;
      },
      idle: function (p, s, t) { p.elbowL += -0.25; }
    });

    return model(J, {
      height: 2.0, radius: 0.45, keys: HKEYS.concat(['snap']), parts: parts, pose: pose,
      apply: function (p, s) {
        applyHuman(J, p, s);
        var eating = (s.pose || 'idle') === 'eat';
        bowl.visible = eating;
        bowl.rotation.x = -(p.armR + p.elbowR + p.handR);          /* 碗始终端平 */
        mouth.scale.y = 1 + clamp(p.jaw, 0, 1) * 2.2;
        var fl = clamp(p.snap, 0, 1);
        for (var i = 0; i < gems.length; i++) {
          gems[i].material.emissiveIntensity = 0.55 + fl * 3.2;
          gems[i].scale.setScalar(1 + fl * 0.7);
        }
        flashMat.opacity = fl * 0.42;
        flash.visible = fl > 0.01;
      }
    });
  }

  /* ==================== 钢铁侠：红金装甲、方舟反应堆、贾维斯光球 ==================== */
  function buildIronman() {
    var M = {
      red: mat({ color: 0x7c1a12, map: grainTex(61) }),
      gold: mat({ color: 0x9c7a26, map: grainTex(61) }),
      dark: mat({ color: 0x1a1c20 }),
      glow: mat({ color: 0x0a1418, emissive: 0x9fd8ff, emissiveIntensity: 1.0 }),
      eye: mat({ color: 0x0a1418, emissive: 0xcfeaff, emissiveIntensity: 0.9 }),
      orb: mat({ color: 0x08161c, emissive: 0x7fc8ff, emissiveIntensity: 1.0 }),
      bowl: mat({ color: 0xcfccc4, side: THREE.DoubleSide }),
      noodle: mat({ color: 0xbfa65c }),
      chop: mat({ color: 0x4a3626 })
    };
    var J = skeleton({ hipY: 0.94, hipW: 0.1, thigh: 0.45, shin: 0.43, shoulderW: 0.28, shoulderY: 0.55, upper: 0.29, fore: 0.26, headY: 0.73 });
    var T = J.torso, H = J.head;

    box(T, 0.32, 0.18, 0.2, M.red, 0, 0.06, 0);
    box(T, 0.3, 0.14, 0.19, M.gold, 0, 0.21, 0);
    box(T, 0.42, 0.26, 0.25, M.red, 0, 0.4, 0.005);
    box(T, 0.54, 0.1, 0.22, M.red, 0, 0.54, 0);
    box(T, 0.34, 0.05, 0.215, M.dark, 0, 0.15, 0);
    cyl(T, 0.055, 0.07, 0.08, 8, M.dark, 0, 0.63, 0);

    /* 胸口的方舟反应堆 */
    var reactor = new THREE.Group(); reactor.position.set(0, 0.43, 0.135); T.add(reactor);
    var core = cyl(reactor, 0.05, 0.05, 0.02, 12, M.glow, 0, 0, 0); core.rotation.x = Math.PI / 2;
    var ring = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.012, 6, 12), M.dark); reactor.add(ring);

    /* 头盔：金色面甲 + 眼缝 */
    var skull = sph(H, 0.125, M.red, 0, 0, 0, 12, 9); skull.scale.set(0.95, 1.04, 1.0);
    box(H, 0.16, 0.15, 0.06, M.gold, 0, -0.03, 0.095);
    box(H, 0.05, 0.014, 0.02, M.eye, -0.04, 0.025, 0.128);
    box(H, 0.05, 0.014, 0.02, M.eye, 0.04, 0.025, 0.128);
    box(H, 0.09, 0.02, 0.02, M.dark, 0, -0.075, 0.128);
    box(H, 0.03, 0.05, 0.04, M.gold, -0.125, 0, 0);
    box(H, 0.03, 0.05, 0.04, M.gold, 0.125, 0, 0);

    [-1, 1].forEach(function (sd) {
      var s = sd < 0 ? 'L' : 'R';
      seg(J['leg' + s], 0.08, 0.062, 0.45, M.gold, 8);
      seg(J['knee' + s], 0.062, 0.048, 0.43, M.red, 8);
      box(J['knee' + s], 0.09, 0.08, 0.05, M.gold, 0, -0.02, 0.05);
      box(J['foot' + s], 0.11, 0.06, 0.26, M.red, 0, -0.03, 0.05);
      sph(J['arm' + s], 0.075, M.red, 0, 0, 0, 8, 6);
      seg(J['arm' + s], 0.06, 0.05, 0.29, M.red, 8);
      seg(J['elbow' + s], 0.055, 0.045, 0.26, M.gold, 8);
      box(J['hand' + s], 0.07, 0.09, 0.05, M.red, 0, -0.045, 0);
    });

    /* 右手掌心的光：只在 repair 时亮 */
    var palm = new THREE.Group(); palm.position.set(0, -0.1, 0); palm.visible = false; J.handR.add(palm);
    sph(palm, 0.05, M.glow, 0, 0, 0, 8, 6);
    sph(palm, 0.1, new THREE.MeshBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }), 0, 0, 0, 8, 6);

    /* 贾维斯：飘在肩旁的小光球 */
    var jarvis = new THREE.Group(); jarvis.position.set(0.46, 1.46, 0.14); J.group.add(jarvis);
    sph(jarvis, 0.045, M.orb, 0, 0, 0, 10, 8);
    var halo = sph(jarvis, 0.075, new THREE.MeshBasicMaterial({ color: 0x7fc8ff, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }), 0, 0, 0, 10, 8);

    var parts = joints(J);
    parts.reactor = reactor; parts.jarvis = jarvis; parts.palm = palm; parts.helmet = H;

    var cfg = {
      thigh: 0.45, shin: 0.43,
      walk: { ref: 1.4, amp: 0.4, knee: 0.7, bob: 0.02, lean: 0.04, twist: 0.08, swing: 0.38, elbow: 0.2 },
      run: { ref: 3.4, amp: 0.6, knee: 1.15, bob: 0.04, lean: 0.2, twist: 0.14, swing: 0.65, elbow: 0.55 }
    };
    var pose = humanPose(cfg, {
      special: function (name, p, s, ph, t) {
        if (name !== 'repair') return false;
        /* 右臂前伸、手掌发光 */
        p.armR = -1.45 + Math.sin(t * 2.4) * 0.04; p.armRz = 0.06; p.elbowR = -0.12; p.handR = -0.15;
        p.armL = -0.2; p.elbowL = -0.7; p.armLz = -0.15;
        p.lean = 0.1; p.headX = 0.06; p.headY = -0.25;
        return true;
      }
    });

    return model(J, {
      height: 1.8, radius: 0.36, parts: parts, pose: pose,
      apply: function (p, s, dt, t) {
        applyHuman(J, p, s);
        var fixing = (s.pose || 'idle') === 'repair';
        palm.visible = fixing;
        palm.scale.setScalar(fixing ? 1 + Math.sin(t * 9) * 0.18 : 1);
        jarvis.position.y = 1.46 + Math.sin(t * 1.3) * 0.06;      /* 光球缓慢上下浮动 */
        jarvis.position.x = 0.46 + Math.sin(t * 0.7) * 0.03;
        halo.material.opacity = 0.18 + Math.sin(t * 2.6) * 0.06;
      }
    });
  }

  /* ==================== 奇异博士：蓝袍、高领红披风、传送门 ==================== */
  function buildStrange() {
    var M = {
      tunic: mat({ color: 0x1e2c4c, map: grainTex(71) }),
      tunicD: mat({ color: 0x16213a, map: grainTex(71) }),
      cape: mat({ color: 0x6e1a16, map: grainTex(72), side: THREE.DoubleSide }),
      skin: mat({ color: 0xc09a80 }),
      hair: mat({ color: 0x1b1a1c }),
      grey: mat({ color: 0x8d8d90 }),
      belt: mat({ color: 0x4a3320 }),
      boot: mat({ color: 0x15120f }),
      dark: mat({ color: 0x0b0b0c }),
      ring: mat({ color: 0x2a1206, emissive: 0xff8a1e, emissiveIntensity: 1.2 }),
      disc: mat({ color: 0x1a0a02, emissive: 0xffffff, emissiveMap: portalTex(), emissiveIntensity: 1.0, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })
    };
    var J = skeleton({ hipY: 0.94, hipW: 0.1, thigh: 0.45, shin: 0.43, shoulderW: 0.27, shoulderY: 0.55, upper: 0.29, fore: 0.26, headY: 0.73 });
    var T = J.torso, H = J.head;

    box(T, 0.32, 0.18, 0.2, M.tunicD, 0, 0.06, 0);
    box(T, 0.3, 0.16, 0.19, M.tunic, 0, 0.22, 0);
    box(T, 0.4, 0.26, 0.23, M.tunic, 0, 0.41, 0);
    box(T, 0.52, 0.09, 0.21, M.tunic, 0, 0.54, 0);
    box(T, 0.33, 0.05, 0.215, M.belt, 0, 0.14, 0);
    /* 长袍下摆：盖到大腿 */
    var skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.27, 0.42, 10, 1, true), M.tunic);
    skirt.material.side = THREE.DoubleSide;
    skirt.position.set(0, -0.12, 0); skirt.scale.set(1, 1, 0.72); T.add(skirt);
    cyl(T, 0.05, 0.065, 0.08, 8, M.skin, 0, 0.63, 0);

    /* 头：山羊胡、两鬓灰白 */
    var skull = sph(H, 0.118, M.skin, 0, 0, 0, 12, 9); skull.scale.set(0.95, 1.05, 1.0);
    box(H, 0.245, 0.09, 0.24, M.hair, 0, 0.095, -0.02);
    box(H, 0.03, 0.12, 0.08, M.grey, -0.115, 0.03, 0.03);
    box(H, 0.03, 0.12, 0.08, M.grey, 0.115, 0.03, 0.03);
    box(H, 0.05, 0.06, 0.03, M.hair, 0, -0.125, 0.095);           /* 山羊胡 */
    box(H, 0.11, 0.016, 0.02, M.hair, 0, -0.075, 0.108);
    box(H, 0.032, 0.02, 0.02, M.dark, -0.045, 0.025, 0.108);
    box(H, 0.032, 0.02, 0.02, M.dark, 0.045, 0.025, 0.108);

    [-1, 1].forEach(function (sd) {
      var s = sd < 0 ? 'L' : 'R';
      seg(J['leg' + s], 0.07, 0.055, 0.45, M.tunicD, 8);
      seg(J['knee' + s], 0.055, 0.045, 0.43, M.boot, 8);
      box(J['foot' + s], 0.1, 0.06, 0.25, M.boot, 0, -0.03, 0.05);
      seg(J['arm' + s], 0.058, 0.048, 0.29, M.tunic, 8);
      seg(J['elbow' + s], 0.05, 0.042, 0.26, M.tunic, 8);
      box(J['hand' + s], 0.07, 0.09, 0.045, M.skin, 0, -0.045, 0);
    });

    /* 高领红披风 */
    var cape = new THREE.Group(); cape.position.set(0, 0.56, -0.12); T.add(cape);
    var back = new THREE.Mesh(capeGeo(0.6, 1.12, 6, 4, false, 0.05, 0), M.cape); cape.add(back);
    var collar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.22, 10, 1, true, Math.PI - 1.35, 2.7), M.cape);
    collar.position.set(0, 0.09, 0.06); cape.add(collar);
    box(T, 0.16, 0.05, 0.05, M.gold || M.belt, 0, 0.585, 0.11);  /* 披风扣 */

    /* 传送门：橙色发光的圆环盘，默认隐藏 */
    var portal = new THREE.Group(); portal.position.set(0, 0.4, 0.78); portal.visible = false; T.add(portal);
    portal.add(new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.022, 6, 24), M.ring));
    var disc = new THREE.Mesh(new THREE.CircleGeometry(0.33, 24), M.disc); portal.add(disc);

    var parts = joints(J);
    parts.cape = cape; parts.portal = portal;

    var cfg = {
      thigh: 0.45, shin: 0.43,
      walk: { ref: 1.4, amp: 0.4, knee: 0.7, bob: 0.02, lean: 0.04, twist: 0.08, swing: 0.38, elbow: 0.2 },
      run: { ref: 3.2, amp: 0.58, knee: 1.1, bob: 0.04, lean: 0.18, twist: 0.14, swing: 0.6, elbow: 0.5 }
    };
    var pose = humanPose(cfg, {
      special: function (name, p, s, ph, t) {
        if (name !== 'portal') return false;
        /* 双手在身前打开传送门 */
        var w = Math.sin(t * 2.2) * 0.05;
        p.armL = -1.35; p.armR = -1.35; p.armLz = -0.55 - w; p.armRz = 0.55 + w;
        p.elbowL = -0.45; p.elbowR = -0.45;
        p.lean = 0.08; p.headX = 0.05;
        return true;
      },
      loco: function (p) { p.capeFlare = 0.3; },
      chase: function (p) { p.capeFlare = 0.6; }
    });

    return model(J, {
      height: 1.8, radius: 0.36, keys: HKEYS.concat(['capeFlare']), parts: parts, pose: pose,
      apply: function (p, s, dt) {
        applyHuman(J, p, s);
        back.rotation.x = -0.05 - p.capeFlare * 0.3;
        var open = (s.pose || 'idle') === 'portal';
        portal.visible = open;
        if (open) portal.rotation.z += dt * 1.6;                 /* 传送门旋转 */
      }
    });
  }

  /* ==================== 小丑：绿发紫衣、白脸黑眼圈红鼻红唇、肥胖、车载大喇叭 ==================== */
  // 围裙贴合肚子的曲面，下缘垂在腿前。把织纹、商标、口袋和工牌画进一张贴图。
  function managerApron(torso) {
    var c=mk(512,768),g=c.getContext('2d'),r=rng(6701);
    g.fillStyle='#164646';g.fillRect(0,0,512,768);
    g.fillStyle='rgba(231,243,226,.11)';
    for(var x=16;x<512;x+=16)g.fillRect(x,0,1.5,768);
    g.fillStyle='#edbf74';g.fillRect(0,0,512,17);g.fillRect(0,720,512,7);
    g.fillRect(0,730,512,17);
    g.fillStyle='#e7b566';g.fillRect(17,0,3,768);g.fillRect(492,0,3,768);
    g.strokeStyle='#d2c39a';g.lineWidth=2;g.setLineDash([6,5]);g.strokeRect(27,27,458,681);
    g.save();g.translate(322,95);g.rotate(-.08);
    g.fillStyle='#fcf0c8';g.fillRect(-111,-48,222,96);
    g.fillStyle='#b43823';g.fillRect(-111,-48,58,96);
    g.textAlign='center';g.font='bold 32px Arial';g.fillStyle='#fff6ce';g.fillText('67',-82,11);
    g.fillStyle='#192528';g.font='900 46px "Microsoft YaHei",sans-serif';g.fillText('店 长',27,9);
    g.font='bold 17px monospace';g.fillText('NO. 0001',27,32);g.restore();
    g.fillStyle='#b73627';g.beginPath();g.ellipse(256,287,148,107,-.095,0,6.283);g.fill();
    g.save();g.translate(255,287);g.rotate(-.09);g.textAlign='center';
    g.font='italic 900 130px Arial';g.fillStyle='#fff0be';g.fillText('67',0,17);
    g.font='900 36px "Microsoft YaHei",sans-serif';g.fillText('生 鲜 超 市',0,68);g.restore();
    g.fillStyle='#123939';g.fillRect(74,488,364,177);
    g.strokeRect(82,495,348,160);g.fillStyle='#f2b761';g.fillRect(76,483,360,8);
    g.save();g.translate(158,475);g.rotate(-.11);
    g.fillStyle='#e7ddbe';g.fillRect(-44,-58,88,92);g.fillStyle='#624d31';
    for(var i=0;i<5;i++)g.fillRect(-34,-44+i*11,28+r()*42,3);
    for(i=0;i<25;i++)g.fillRect(-36+3*i,14,r()*2.8,11);g.restore();
    for(i=0;i<4500;i++){g.fillStyle=r()<.5?'rgba(5,10,8,.17)':'rgba(232,187,115,.08)';g.fillRect(r()*512,r()*768,1,3+r()*5);}
    var pos=[],uv=[],indices=[],cols=16,rows=20;
    for(var j=0;j<=rows;j++)for(i=0;i<=cols;i++){
      var u=i/cols,v=j/rows,y=.51-v*.65;
      x=(2*u-1)*(.142+.13*smooth(Math.min(1,v*2.6)));
      var q=1-(x/.336)**2-((Math.max(y,.084)-.19)/.285)**2;
      var z=Math.max(y>.33?.171:.102,.05+.30*Math.sqrt(Math.max(q,0)))+.014;
      pos.push(x,y,z+.005*Math.cos(u*28)*v);
      uv.push(u,1-v);
      var a=j*(cols+1)+i;
      if(j&&i)indices.push(a-cols-2,a-1,a,a,a-cols-1,a-cols-2);
    }
    var geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    geo.setIndex(indices);geo.computeVertexNormals();
    torso.add(new THREE.Mesh(geo,mat({map:new THREE.CanvasTexture(c),side:THREE.DoubleSide})));
    var brass=mat({color:0xd6a443}),strap=mat({color:0x184849});
    [-1,1].forEach(function(side){
      box(torso,.033,.107,.024,strap,.125*side,.549,.148).rotation.x=-.39;
      sph(torso,.009,brass,.119*side,.494,.19,7,5);
    });
    var keys=new THREE.Group();keys.position.set(.172,.107,.322);torso.add(keys);
    var loop=new THREE.Mesh(new THREE.TorusGeometry(.033,.004,5,13),brass);
    loop.position.y=-.024;keys.add(loop);
    [-1,1].forEach(function(side){
      var key=new THREE.Group();keys.add(key);key.position.set(.01*side,-.053,.003*side);
      key.rotation.z=.22*side;
      box(key,.012,.086,.009,brass,0,-.037,0);
      box(key,.024,.014,.009,brass,.008*side,-.073,0);
      box(key,.021,.009,.009,brass,.006*side,-.054,0);
    });
    return keys;
  }

  function buildClown() {
    var M = {
      suit: mat({ color: 0x4a2a5c, map: grainTex(81) }),
      suitD: mat({ color: 0x2c1c38, map: grainTex(81) }),
      shirt: mat({ color: 0xcfccc2 }),
      face: mat({ color: 0xd5d1c8 }),
      hair: mat({ color: 0x2e5a2b, map: grainTex(82) }),
      dark: mat({ color: 0x0b0b0c }),
      red: mat({ color: 0x9a1a14 }),
      shoe: mat({ color: 0x2a1c14 }),
      horn: mat({ color: 0xb9b6ae, side: THREE.DoubleSide }),
      hornD: mat({ color: 0x2a2a2c }),
      bowl: mat({ color: 0xcfccc4, side: THREE.DoubleSide }),
      noodle: mat({ color: 0xbfa65c }),
      chop: mat({ color: 0x4a3626 })
    };
    var J = skeleton({ hipY: 0.86, hipW: 0.13, thigh: 0.4, shin: 0.4, shoulderW: 0.3, shoulderY: 0.5, upper: 0.28, fore: 0.25, headY: 0.69 });
    var T = J.torso, H = J.head;
    H.scale.setScalar(1.1);

    box(T, 0.42, 0.18, 0.28, M.suitD, 0, 0.05, 0);
    var belly = sph(T, 0.3, M.suit, 0, 0.19, 0.05, 12, 9); belly.scale.set(1.12, 0.95, 1.0);   /* 明显的肚子 */
    box(T, 0.5, 0.26, 0.3, M.suit, 0, 0.42, 0);
    box(T, 0.6, 0.1, 0.26, M.suit, 0, 0.53, 0);
    box(T, 0.15, 0.2, 0.02, M.shirt, 0, 0.43, 0.155);
    var keyRing = managerApron(T);
    var brass = mat({color:0xddaa57}), rouge = mat({color:0xc2503b});
    [-1,1].forEach(function(side) {
      var tie=sph(T,.045,M.red,.044*side,.546,.172,8,6);
      tie.scale.set(1.04,.68,.55);tie.rotation.z=side*.28;
    });
    sph(T,.021,brass,0,.546,.195,8,6);
    cyl(T, 0.07, 0.085, 0.08, 8, M.face, 0, 0.6, 0);

    /* 头：白脸、黑眼圈、红鼻、红唇、绿发 */
    var skull = sph(H, 0.13, M.face, 0, 0, 0, 12, 9); skull.scale.set(1.0, 1.02, 1.0);
    sph(H,.125,M.hair,0,.084,-.044,12,7).scale.set(1.25,.68,1.03);
    sph(H,.042,M.hair,.02,.118,.05,8,6).scale.set(1.48,1.02,.91);
    var brows=[];
    sph(H, 0.075, M.hair, -0.135, 0.02, -0.01, 8, 6);
    sph(H, 0.075, M.hair, 0.135, 0.02, -0.01, 8, 6);
    sph(H, 0.07, M.hair, -0.09, 0.11, -0.03, 8, 6);
    sph(H, 0.07, M.hair, 0.09, 0.11, -0.03, 8, 6);
    [-1, 1].forEach(function (sd) {
      var ring = sph(H, 0.038, M.dark, sd * 0.05, 0.03, 0.105, 8, 6); ring.scale.set(1, 1.25, 0.35);
      sph(H,.012,M.face,sd*.046,.028,.119,8,6).scale.set(.93,1.32,.68);
      sph(H,.005,M.dark,sd*.045,.028,.127,7,5);
      var brow=sph(H,.028,M.dark,.053*sd,.074,.096,7,5);
      brow.scale.set(1.17,.35,.39);brows.push(brow);
      sph(H,.021,rouge,sd*.088,-.035,.086,9,7).scale.set(1.05,.95,.42);
    });
    sph(H, 0.032, M.red, 0, -0.012, 0.135, 8, 6);
    var mouth=sph(H,.064,M.red,0,-.068,.111,12,8);mouth.scale.set(1.08,.3,.24);
    var lips=sph(H,.057,M.dark,0,-.068,.122,12,8);lips.scale.set(1,.16,.12);
    box(H, 0.03, 0.03, 0.02, M.red, -0.065, -0.06, 0.105).rotation.z = 0.5;
    box(H, 0.03, 0.03, 0.02, M.red, 0.065, -0.06, 0.105).rotation.z = -0.5;

    [-1, 1].forEach(function (sd) {
      var s = sd < 0 ? 'L' : 'R';
      seg(J['leg' + s], 0.105, 0.085, 0.4, M.suitD, 8);
      seg(J['knee' + s], 0.085, 0.07, 0.4, M.suitD, 8);
      sph(J['foot'+s],.094,M.red,0,-.006,.116,9,6).scale.set(1.01,.62,1.24);
      box(J['foot' + s], .161,.038,.338,M.shoe,0,-.041,.063);
      cyl(J['knee'+s],.078,.08,.032,9,brass,0,-.328,0);
      sph(J['arm' + s], 0.085, M.suit, 0, 0, 0, 8, 6);
      seg(J['arm' + s], 0.075, 0.065, 0.28, M.suit, 8);
      seg(J['elbow' + s], 0.065, 0.055, 0.25, M.suit, 8);
      cyl(J['elbow'+s],.065,.063,.035,9,brass,0,-.21,0);
      sph(J['hand'+s],.059,M.face,0,-.045,0,8,6).scale.set(.91,1.17,.84);
      sph(J['hand'+s],.025,M.face,-.03*sd,-.032,.034,8,5);
    });

    /* 车载大喇叭：左手握着，喇叭口朝前 */
    var horn = new THREE.Group(); horn.position.set(0, -0.05, 0.02); J.handL.add(horn);
    var cone = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.115, 0.26, 12, 1, true), M.horn);
    cone.position.set(0, -0.16, 0); horn.add(cone);
    cyl(horn, 0.03, 0.03, 0.03, 10, M.hornD, 0, -0.02, 0);
    var lip = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.012, 6, 12), M.hornD);
    lip.rotation.x=Math.PI/2;lip.position.set(0, -0.29, 0); horn.add(lip);
    cyl(horn,.056,.043,.113,12,M.hornD,0,-.168,0);
    cyl(horn,.045,.044,.014,12,M.red,0,-.223,0);
    box(horn, 0.03, 0.1, 0.03, M.hornD, 0, -0.08, 0.045);         /* 握把 */

    var bowl = noodleBowl(M); bowl.position.set(0, -0.09, 0.06); bowl.visible = false; J.handR.add(bowl);

    var parts = joints(J);
    parts.horn = horn; parts.bowl = bowl; parts.belly = belly; parts.mouth = mouth;

    var cfg = {
      thigh: 0.4, shin: 0.4,
      walk: { ref: 1.2, amp: 0.36, knee: 0.6, bob: 0.03, lean: 0.05, twist: 0.12, swing: 0.3, elbow: 0.25 },
      run: { ref: 2.8, amp: 0.5, knee: 0.95, bob: 0.05, lean: 0.16, twist: 0.18, swing: 0.45, elbow: 0.5 }
    };
    var base = { armL: -0.5, elbowL: -1.7 };                       /* 左手举着大喇叭 */
    var pose = humanPose(cfg, {
      special: function (name, p, s, ph, t) {
        if(name==='brace') {
          crouch(p,.34,cfg.thigh,cfg.shin);
          p.lean+=.35;p.headX=-.32;p.twist=-.28;
          p.armL=-1.18;p.elbowL=-.36;p.armR=.83;p.elbowR=-.94;
          p.headZ=Math.sin(t*15)*.02;p.jaw=.23;
          return true;
        }
        if (name === 'eat') {
          var ch = Math.sin(t * 6.5);
          p.armR = -0.95; p.elbowR = -1.3; p.armRz = -0.15;
          p.armL += 0.2; p.elbowL += 0.3;
          p.lean += 0.14 + ch * 0.02; p.headX += 0.28 + ch * 0.08; p.headY = -0.1;
          p.jaw = 0.4 + ch * 0.4;
          return true;
        }
        if (name === 'shockwave') {
          p.armL=-.82;p.elbowL=-.89;p.armLz=.18;p.armR=-2.31;p.elbowR=-.53;
          p.tilt=.08*Math.sin(8*t);
          p.lean = -0.12; p.headX = -0.25; p.jaw = 0.9;
          return true;
        }
        if (name === 'slip') {
          /* 糊满白奶滑倒跪地求饶 */
          p.bodyY = -0.52; p.lean = 0.95; p.legL = -1.4; p.legR = -1.4; p.kneeL = 1.8; p.kneeR = 1.8;
          p.armL = -1.1; p.armR = -1.1; p.elbowL = -0.8; p.elbowR = -0.8;
          p.headX = -0.4; p.headZ = Math.sin(t * 9) * 0.14; p.jaw = 0.6;
          return true;
        }
        return false;
      },
      talk: function (p, s, t) { p.armL += -0.25; p.elbowL += -0.1; }
    });

    return model(J, {
      height: 1.75, radius: 0.46, keys: HKEYS, base: base, parts: parts, pose: pose,
      apply: function (p, s) {
        applyHuman(J, p, s);
        var eating = (s.pose || 'idle') === 'eat';
        bowl.visible = eating;
        bowl.rotation.x = -(p.armR + p.elbowR + p.handR);
        mouth.scale.y=.31+clamp(p.jaw,0,1)*.34;
        lips.scale.y=.11+clamp(p.jaw,0,1)*.32;
        keyRing.rotation.z=clamp(-p.tilt+p.twist*1.7,-.42,.42);
        keyRing.rotation.x=-.16-p.lean*.82;
        brows[0].rotation.z=s.alert?-.39:.27;
        brows[1].rotation.z=s.alert?.39:.13;
      }
    });
  }

  /* ==================== 蚁人：0.28m 的红黑紧身衣 + 带触角的头盔 ==================== */
  function buildAntman() {
    var M = {
      red: mat({ color: 0x7a1c16, map: grainTex(91) }),
      black: mat({ color: 0x14151a, map: grainTex(92) }),
      visor: mat({ color: 0x0a0c10, emissive: 0x3a1410, emissiveIntensity: 0.6 }),
      metal: mat({ color: 0x55585e })
    };
    var J = skeleton({ hipY: 0.92, hipW: 0.09, thigh: 0.44, shin: 0.42, shoulderW: 0.25, shoulderY: 0.55, upper: 0.28, fore: 0.25, headY: 0.73 });
    var T = J.torso, H = J.head;

    box(T, 0.3, 0.17, 0.19, M.black, 0, 0.05, 0);
    box(T, 0.28, 0.15, 0.18, M.red, 0, 0.2, 0);
    box(T, 0.38, 0.25, 0.22, M.red, 0, 0.4, 0);
    box(T, 0.1, 0.25, 0.02, M.black, 0, 0.4, 0.115);
    box(T, 0.48, 0.09, 0.2, M.black, 0, 0.53, 0);
    cyl(T, 0.05, 0.065, 0.08, 8, M.black, 0, 0.62, 0);

    /* 头盔：护目镜 + 两根触角 */
    var skull = sph(H, 0.125, M.red, 0, 0, 0, 12, 9); skull.scale.set(0.95, 1.04, 1.0);
    box(H, 0.17, 0.07, 0.05, M.visor, 0, 0.02, 0.1);
    box(H, 0.14, 0.06, 0.05, M.black, 0, -0.07, 0.095);
    var antenna = [];
    [-1, 1].forEach(function (sd) {
      cyl(H, 0.03, 0.03, 0.03, 8, M.metal, sd * 0.125, 0, 0);
      var an = cyl(H, 0.006, 0.009, 0.16, 5, M.black, sd * 0.075, 0.19, -0.01);
      an.rotation.z = -sd * 0.25; an.rotation.x = -0.2;
      antenna.push(an);
    });

    [-1, 1].forEach(function (sd) {
      var s = sd < 0 ? 'L' : 'R';
      seg(J['leg' + s], 0.07, 0.055, 0.44, M.red, 8);
      seg(J['knee' + s], 0.055, 0.042, 0.42, M.black, 8);
      box(J['foot' + s], 0.1, 0.06, 0.24, M.black, 0, -0.03, 0.045);
      sph(J['arm' + s], 0.07, M.black, 0, 0, 0, 8, 6);
      seg(J['arm' + s], 0.055, 0.045, 0.28, M.red, 8);
      seg(J['elbow' + s], 0.048, 0.04, 0.25, M.black, 8);
      box(J['hand' + s], 0.065, 0.085, 0.045, M.red, 0, -0.042, 0);
    });

    var parts = joints(J);
    parts.helmet = H; parts.antenna = antenna;

    var cfg = {
      thigh: 0.44, shin: 0.42,
      walk: { ref: 1.2, amp: 0.45, knee: 0.8, bob: 0.02, lean: 0.05, twist: 0.1, swing: 0.45, elbow: 0.25 },
      run: { ref: 2.8, amp: 0.65, knee: 1.25, bob: 0.04, lean: 0.22, twist: 0.16, swing: 0.7, elbow: 0.6 }
    };
    var pose = humanPose(cfg, {
      special: function (name, p, s, ph, t) {
        if (name !== 'hide') return false;
        crouch(p, 0.9, cfg.thigh, cfg.shin);
        p.lean += 0.5; p.headX += 0.25;
        p.armL = -1.6; p.armR = -1.6; p.elbowL = -1.5; p.elbowR = -1.5; p.armLz = 0.25; p.armRz = -0.25;
        return true;
      }
    });

    return model(J, {
      height: 0.28, radius: 0.08, blob: 0.3, scale: 0.146, parts: parts, pose: pose,
      apply: function (p, s, dt, t) {
        applyHuman(J, p, s);
        antenna[0].rotation.x = -0.2 + Math.sin(t * 3.1) * 0.12;
        antenna[1].rotation.x = -0.2 + Math.sin(t * 3.1 + 1.3) * 0.12;
      }
    });
  }

  /* ==================== 达里奥：灰色半透明人形剪影（原梗未核实，不编造任何外形特征） ==================== */
  // 日常顾客沿用同一套关节、步态与受击反馈。布袋挂右手，抬臂时提到收银台上。
  function shopper(courier) {
    var J = skeleton({hipY:0.89,hipW:0.09,thigh:0.43,shin:0.41,shoulderW:0.206,shoulderY:0.5,upper:0.284,fore:0.25,headY:0.69});
    var T=J.torso,H=J.head,skin=mat({color:courier?0xb67956:0xd6a17d}), jacket=mat({color:courier?0xe59f27:0x356762});
    var hair=mat({color:0x281e21}), jeans=mat({color:courier?0x273244:0x49424e}), trim=mat({color:0xe7dcbc});
    var seam=mat({color:0x131c29}), bag=mat({color:courier?0x494035:0xc84937});
    cyl(T,0.232,0.201,0.46,12,jacket,0,0.30,0).scale.z=0.64;
    cyl(T,0.196,0.214,0.113,12,jeans,0,0.043,0).scale.z=0.63;
    cyl(T,0.081,0.072,0.141,10,skin,0,0.573,0);
    cyl(T,0.14,0.2,0.082,12,jacket,0,0.545,0).scale.z=0.71;
    box(T,0.014,0.418,0.009,trim,0,0.317,0.143);
    box(T,0.07,0.07,0.016,trim,0.105,0.41,0.126).rotation.y=0.46;
    sph(H,0.122,skin,0,0,0,12,10).scale.set(0.9,1.22,0.95);
    sph(H,0.128,hair,0,0.057,-0.025,12,9).scale.set(0.95,0.87,1.01);
    sph(H,0.021,skin,0,-0.021,0.106).scale.set(0.7,1.3,0.95);
    box(H,0.042,0.005,0.007,bag,0,-0.063,0.104);
    if(courier){
      cyl(H,0.101,0.135,0.064,12,jacket,0,0.111,0);
      box(H,0.197,0.013,0.101,jacket,0,0.079,0.13);
    }else{
      sph(H,0.08,hair,0,0.083,-0.139);
      cyl(T,0.114,0.127,0.066,12,bag,0,0.56,0);
      box(T,0.063,0.211,0.044,bag,-0.052,0.476,0.134).rotation.z=0.15;
    }
    [-1,1].forEach(function(sd){
      var s=sd<0?'L':'R';
      sph(H,0.017,skin,sd*0.108,-0.011,0).scale.y=1.55;
      sph(H,0.01,hair,sd*0.046,0.013,0.102).scale.y=0.79;
      box(H,0.044,0.009,0.012,hair,sd*0.045,0.039,0.101).rotation.y=sd*0.4;
      seg(J['leg'+s],0.095,0.068,0.439,jeans,10);
      seg(J['knee'+s],0.068,0.053,0.392,jeans,10);
      sph(J['foot'+s],0.07,seam,0,0.005,0.045).scale.set(0.89,0.73,1.91);
      box(J['foot'+s],0.112,0.018,0.217,trim,0,-0.044,0.045);
      sph(J['arm'+s],0.084,jacket,0,-0.018,0);
      seg(J['arm'+s],0.084,0.067,0.298,jacket,10);
      seg(J['elbow'+s],0.067,0.05,0.242,jacket,10);
      cyl(J['elbow'+s],0.052,0.05,0.038,10,trim,0,-0.217,0);
      sph(J['hand'+s],0.05,skin,0,-0.044,0).scale.set(0.72,1.24,0.89);
      box(J.handR,0.013,0.172,0.015,bag,0.02,-0.142,sd*0.083);
    });
    box(J.handR,0.145,0.236,0.266,bag,0.031,-0.34,0);
    box(J.handR,0.148,0.041,0.269,trim,0.031,-0.283,0);
    var pose=humanPose({thigh:0.43,shin:0.41,
      walk:{ref:1.4,amp:0.39,knee:0.65,bob:0.019,lean:0.03,twist:0.06,swing:0.32,elbow:0.18},
      run:{ref:3.2,amp:0.55,knee:1.05,bob:0.035,lean:0.15,twist:0.1,swing:0.55,elbow:0.5}}, {});
    return model(J,{height:1.73,radius:0.32,blob:0.33,parts:joints(J),pose:pose,
      apply:function(p,s){p.armR*=0.34; p.elbowR*=0.6;applyHuman(J,p,s);}});
  }


  function buildDario() {
    var M = mat({ color: 0x8c8d90, transparent: true, opacity: 0.45, depthWrite: false });
    var J = skeleton({ hipY: 0.9, hipW: 0.09, thigh: 0.43, shin: 0.41, shoulderW: 0.25, shoulderY: 0.54, upper: 0.29, fore: 0.26, headY: 0.72 });
    var T = J.torso, H = J.head;

    box(T, 0.32, 0.18, 0.2, M, 0, 0.06, 0);
    box(T, 0.3, 0.16, 0.19, M, 0, 0.22, 0);
    box(T, 0.38, 0.26, 0.22, M, 0, 0.41, 0);
    box(T, 0.48, 0.09, 0.2, M, 0, 0.54, 0);
    box(T, 0.08, 0.1, 0.08, M, 0, 0.63, 0);
    var skull = sph(H, 0.12, M, 0, 0, 0, 16, 12); skull.scale.set(0.95, 1.08, 1.0);
    [-1, 1].forEach(function (sd) {
      var s = sd < 0 ? 'L' : 'R';
      seg(J['leg' + s], 0.07, 0.055, 0.43, M, 12);
      seg(J['knee' + s], 0.055, 0.045, 0.41, M, 12);
      box(J['foot' + s], 0.1, 0.06, 0.24, M, 0, -0.03, 0.045);
      seg(J['arm' + s], 0.055, 0.045, 0.29, M, 12);
      seg(J['elbow' + s], 0.045, 0.04, 0.26, M, 12);
      box(J['hand' + s], 0.065, 0.085, 0.045, M, 0, -0.042, 0);
    });

    var cfg = {
      thigh: 0.43, shin: 0.41,
      walk: { ref: 1.4, amp: 0.38, knee: 0.65, bob: 0.02, lean: 0.03, twist: 0.06, swing: 0.32, elbow: 0.2 },
      run: { ref: 3.2, amp: 0.55, knee: 1.05, bob: 0.035, lean: 0.15, twist: 0.1, swing: 0.55, elbow: 0.5 }
    };
    var pose = humanPose(cfg, {});

    return model(J, {
      height: 1.8, radius: 0.36, placeholder: true, blob: 0.34, parts: joints(J), pose: pose,
      apply: function (p, s) { applyHuman(J, p, s); }
    });
  }

  /* ==================== MJ 蜘蛛侠（玩家联机外观：不同配色头套 + 67超市围裙 + 可持枪） ==================== */
  var PLAYER_SKINS = {
    classic:        { name: '经典红蓝 MJ',       suit: 0xb8241e, accent: 0x1a3d7a, apron: 0xf4c430, eye: 0xf4f6f8 },
    mj_classic:     { name: '爱慕杰 MJ',         suit: 0xc82328, accent: 0x1d4ea0, apron: 0xf4c430, eye: 0xf4f6f8 },
    stealth:        { name: '暗夜黑金 MJ',       suit: 0x171a21, accent: 0xd4a438, apron: 0x2a2f38, eye: 0xffe48f },
    mj_dark:        { name: '黑化共生体 MJ',     suit: 0x16181e, accent: 0xf1f3f5, apron: 0xd93829, eye: 0xffffff },
    intern_67:      { name: '67超市金牌实习生',  suit: 0x2b6ec7, accent: 0x1f252e, apron: 0xc8eb38, eye: 0x111111 },
    milk_ranger:    { name: '奶娃冲锋手',        suit: 0xf4f0e4, accent: 0x2d323a, apron: 0x1e6fd9, eye: 0x1b2b3a },
    warehouse_king: { name: '后仓搬砖战神',      suit: 0x45583a, accent: 0x272a24, apron: 0xe8a317, eye: 0x151515 },
    goblin:         { name: '狂暴绿紫 MJ',       suit: 0x2e6f3a, accent: 0x5d2e7a, apron: 0x723494, eye: 0xb9ff7a },
    meme:           { name: '粉红草莓 MJ',       suit: 0xd45b8c, accent: 0xf2e9ee, apron: 0xe688ad, eye: 0xffffff }
  };
  function buildPlayer(skinId) {
    var sk = PLAYER_SKINS[skinId] || PLAYER_SKINS.classic;
    var M = {
      suit: mat({ color: sk.suit, map: grainTex(101) }),
      accent: mat({ color: sk.accent, map: grainTex(102) }),
      apron: mat({ color: sk.apron, map: grainTex(103) }),
      eye: new THREE.MeshBasicMaterial({ color: sk.eye }),
      dark: mat({ color: 0x111317 }),
      gunMetal: mat({ color: 0x262a30 }),
      gunWood: mat({ color: 0x6f4322 })
    };
    var J = skeleton({ hipY: 0.9, hipW: 0.095, thigh: 0.44, shin: 0.42, shoulderW: 0.27, shoulderY: 0.54, upper: 0.29, fore: 0.26, headY: 0.72 });
    var T = J.torso, H = J.head;
    box(T, 0.34, 0.18, 0.2, M.accent, 0, 0.06, 0);
    box(T, 0.38, 0.24, 0.22, M.suit, 0, 0.25, 0);
    box(T, 0.44, 0.24, 0.24, M.suit, 0, 0.42, 0);
    box(T, 0.52, 0.09, 0.21, M.accent, 0, 0.53, 0);
    // 67 超市围裙（正面护胸 + 挂带）
    var apronM = box(T, 0.33, 0.52, 0.025, M.apron, 0, 0.21, 0.128);
    apronM.userData.isApron = true;
    box(T, 0.14, 0.12, 0.032, mat({ color: 0xf4f1e6 }), 0, 0.33, 0.13);
    cyl(T, 0.055, 0.07, 0.08, 8, M.suit, 0, 0.62, 0);

    // 蜘蛛侠头套 + 经典白眼罩
    var skull = sph(H, 0.122, M.suit, 0, 0, 0, 12, 9); skull.scale.set(0.95, 1.08, 1.0);
    [-1, 1].forEach(function (sd) {
      var eyeRim = box(H, 0.058, 0.042, 0.02, M.dark, sd * 0.048, 0.028, 0.112);
      eyeRim.rotation.z = sd * 0.24;
      var eyeWhite = box(H, 0.044, 0.028, 0.024, M.eye, sd * 0.048, 0.028, 0.116);
      eyeWhite.rotation.z = sd * 0.24;
    });

    [-1, 1].forEach(function (sd) {
      var s = sd < 0 ? 'L' : 'R';
      seg(J['leg' + s], 0.075, 0.058, 0.44, M.accent, 8);
      seg(J['knee' + s], 0.058, 0.044, 0.42, M.suit, 8);
      box(J['foot' + s], 0.1, 0.06, 0.24, M.suit, 0, -0.03, 0.045);
      sph(J['arm' + s], 0.072, M.suit, 0, 0, 0, 8, 6);
      seg(J['arm' + s], 0.056, 0.046, 0.29, M.suit, 8);
      seg(J['elbow' + s], 0.048, 0.04, 0.26, M.accent, 8);
      box(J['hand' + s], 0.068, 0.085, 0.048, M.suit, 0, -0.042, 0);
    });

    // 第三人称可见霰弹枪模型（挂右手）
    var gun = new THREE.Group(); gun.position.set(0, -0.04, 0.04); gun.visible = false;
    var gb = box(gun, 0.045, 0.065, 0.56, M.gunMetal, 0, 0, 0.22); gb.rotation.x = Math.PI / 2;
    box(gun, 0.04, 0.045, 0.24, M.gunWood, 0, -0.02, 0.06);
    box(gun, 0.045, 0.045, 0.18, M.gunWood, 0, -0.02, 0.28);
    J.handR.add(gun);

    var parts = joints(J); parts.gun = gun;
    var cfg = {
      thigh: 0.44, shin: 0.42,
      walk: { ref: 1.8, amp: 0.45, knee: 0.75, bob: 0.025, lean: 0.05, twist: 0.09, swing: 0.45, elbow: 0.25 },
      run: { ref: 3.4, amp: 0.65, knee: 1.15, bob: 0.045, lean: 0.18, twist: 0.14, swing: 0.7, elbow: 0.55 }
    };
    var pose = humanPose(cfg, {
      special: function (name, p, s, ph, t) {
        if (name === 'downed') {
          p.bodyY = -0.62; p.lean = 1.25; p.legL = -1.2; p.legR = -1.3; p.kneeL = 1.6; p.kneeR = 1.6;
          p.armL = -0.8; p.armR = -1.6 + Math.sin(t * 7) * 0.25; p.headX = -0.5;
          return true;
        }
        if (name === 'ride') {
          p.legL = -1.3; p.legR = -1.3; p.kneeL = 1.4; p.kneeR = 1.4;
          p.armL = -1.0; p.armR = -1.1; p.elbowL = -0.4; p.elbowR = -0.4;
          return true;
        }
        if (name === 'shoot') {
          if ((s.speed || 0) > 0.15) gait(p, s, ph, (s.speed || 0) > 2.6 ? cfg.run : cfg.walk);
          p.armR = -1.45; p.elbowR = -0.15; p.armL = -1.15; p.elbowL = -0.65;
          return true;
        }
        return false;
      }
    });
    var mdl = model(J, {
      height: 1.75, radius: 0.32, parts: parts, pose: pose,
      apply: function (p, s) {
        applyHuman(J, p, s);
        gun.visible = !!s.hasGun;
      }
    });
    mdl.setWeapon = function (has) { gun.visible = !!has; };
    return mdl;
  }

  /* ==================== 对外接口 ==================== */
  NS.npcModels = {
    guard: function () { return buildGuard(); },
    lecturer: function () { return buildLecturer(); },
    poodle: function () { return buildPoodle(); },
    duck: function () { return buildDuck(); },
    thanos: function () { return buildThanos(); },
    ironman: function () { return buildIronman(); },
    strange: function () { return buildStrange(); },
    clown: function () { return buildClown(); },
    antman: function () { return buildAntman(); },
    neighbor: function () { return shopper(false); },
    courier: function () { return shopper(true); },
    dario: function () { return buildDario(); },
    player: function (skin) { return buildPlayer(skin); },
    skins: PLAYER_SKINS
  };
})();
