/* 夜班 · 67超市：写实 3D 第一人称霰弹枪 & 白色粘液弹道战斗系统
   - M870 经典泵动式霰弹枪建模（挂在 camera 上）：双管（枪管+下挂管状弹仓）、散热孔护罩、木纹护木拉柄、机械准星照门、抛壳窗、握把枪托
   - 扩展整活武器：双管超级奶喷（super_milk）、高压红肠发射器（sausage_cannon）、超市拖把近战（mop_melee）
   - 手感反馈：枪口火焰 + 屏幕微震 + 上跳 + 自动泵动拉栓 + 弹出白色空弹壳 + 逐发底部装弹动画
   - 弹道与命中：7~9 颗带重力抛物线的白色高光粘液弹丸 + 墙面/地面奶白泼溅贴花 + 击退/打滑/轮椅打转/友伤糊脸 */
(function () {
  'use strict';
  var NS = (window.NS = window.NS || {});
  var THREE = window.THREE;

  var host = null;
  var root = null;          // 挂在 camera 上的第一人称武器根节点
  var viewModels = {};      // shotgun / super_milk / sausage_cannon / mop_melee
  var pumpNode = null;      // M870 护木拉柄节点
  var boltShell = null;     // 抛壳窗露出的白色弹壳
  var loadShell = null;     // 底部装弹手托的白色弹壳
  var muzzleFlash = null;   // 枪口焰
  var muzzleLight = null;   // 枪口瞬时照明
  var armMatL = null, armMatR = null, gloveMatL = null, gloveMatR = null;
  var slimeBlobs = [];
  var slimeCanvas = null, slimeCtx = null;

  var WEAPONS = {
    shotgun: {
      id: 'shotgun', name: 'M870 白色粘液霰弹枪',
      magMax: 6, reserveMax: 30, pellets: 8, spread: 0.085, speed: 30, grav: 8.5,
      damage: 24, slime: 0.22, knock: 2.8, fireCd: 0.72, recoil: 0.11, reloadPerShell: 0.42
    },
    super_milk: {
      id: 'super_milk', name: '双管超级奶喷',
      magMax: 8, reserveMax: 48, pellets: 14, spread: 0.13, speed: 32, grav: 7.5,
      damage: 38, slime: 0.36, knock: 4.5, fireCd: 0.85, recoil: 0.18, reloadPerShell: 0.36
    },
    sausage_cannon: {
      id: 'sausage_cannon', name: '高压红肠发射器',
      magMax: 4, reserveMax: 24, pellets: 1, spread: 0.02, speed: 22, grav: 11.0,
      damage: 45, slime: 0.40, knock: 5.0, fireCd: 0.78, recoil: 0.14, reloadPerShell: 0.50, sausage: true
    },
    mop_melee: {
      id: 'mop_melee', name: '超市拖把（近战击退）',
      magMax: 0, reserveMax: 0, pellets: 0, spread: 0, speed: 0, grav: 0,
      damage: 26, slime: 0.15, knock: 5.8, fireCd: 0.55, recoil: 0.06, melee: true
    }
  };

  var st = {
    unlocked: false,        // 是否已从围笼/模式拿到武器
    owned: ['shotgun'],
    cur: 'shotgun',
    mag: 6,
    reserve: 18,
    magBonus: 0,
    reloadSpeedMul: 1,
    infiniteAmmo: false,
    recoilMul: 1,
    friendlyFire: true,
    fireT: 0,
    pumpT: 0,               // 0~1 自动泵动拉栓动画
    reloading: false,
    reloadT: 0,
    kickPos: 0,
    kickPitch: 0,
    camKick: 0,             // 镜头后坐：开火瞬间上抬，随后自己回正（玩家不用压枪，也不会被顶飞）
    camKickYaw: 0,
    flashT: 0,
    swayT: 0,
    meleeT: 0,
    ads: 0,
    adsWant: false,
    overclockUntil: 0,
    mopCdUntil: 0,
    hitMarkT: 0,
    milkFaceT: 0,           // 本地被队友/怪糊脸倒计时
    trapsLeft: 0,
    stats: { shots: 0, hits: 0, enemySlime: 0, ffHits: 0 }
  };

  var initialState = JSON.stringify(st);
  var ammoByWeapon = {};

  /* 对象池：飞行弹丸 / 飞出空弹壳 / 奶白泼溅贴花 / 地面奶渍陷阱 */
  var bullets = [], casings = [], decals = [], traps = [];
  var MAX_DECALS = 56;
  var splatterTex = null;

  function makeSplatterTex() {
    if (splatterTex) return splatterTex;
    var c = document.createElement('canvas'); c.width = 128; c.height = 128;
    var g = c.getContext('2d');
    g.clearRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(250,247,238,0.95)';
    g.beginPath(); g.arc(64, 64, 28, 0, Math.PI * 2); g.fill();
    for (var i = 0; i < 18; i++) {
      var a = (i / 18) * Math.PI * 2 + Math.random() * 0.3;
      var d = 22 + Math.random() * 34;
      var r = 4 + Math.random() * 11;
      g.beginPath();
      g.ellipse(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, r * 1.3, r * 0.85, a, 0, Math.PI * 2);
      g.fill();
    }
    var gr = g.createRadialGradient(64, 64, 8, 64, 64, 48);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)');
    gr.addColorStop(0.65, 'rgba(246,242,232,0.75)');
    gr.addColorStop(1, 'rgba(246,242,232,0)');
    g.fillStyle = gr;
    g.beginPath(); g.arc(64, 64, 48, 0, Math.PI * 2); g.fill();
    splatterTex = new THREE.CanvasTexture(c);
    return splatterTex;
  }

  function mat(col, shine, spec) {
    return new THREE.MeshPhongMaterial({ color: col, shininess: shine || 28, specular: spec || 0x3a3e44 });
  }
  function box(p, w, h, d, m, x, y, z) {
    var o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    o.position.set(x || 0, y || 0, z || 0); p.add(o); return o;
  }
  function cyl(p, rt, rb, len, m, x, y, z, segs) {
    var o = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, len, segs || 12), m);
    o.rotation.x = Math.PI / 2;
    o.position.set(x || 0, y || 0, z || 0); p.add(o); return o;
  }

  /* ---------- 构建写实 3D M870 霰弹枪第一人称模型 ---------- */
  function buildM870() {
    var g = new THREE.Group();
    var mSteel = mat(0x1f2328, 70, 0x6b727a);
    var mDark = mat(0x141619, 40, 0x3b4046);
    var mWood = mat(0x6e3f1f, 22, 0x26150a);
    var mBrass = mat(0xc79e43, 85, 0xffe49e);
    var mMilk = new THREE.MeshPhongMaterial({ color: 0xfbf8ef, shininess: 90, specular: 0xffffff });

    // 机匣
    box(g, 0.046, 0.068, 0.24, mSteel, 0, 0, 0);
    // 抛壳窗凹槽 + 内部白色粘液弹壳
    box(g, 0.008, 0.022, 0.078, mDark, 0.022, 0.014, -0.02);
    boltShell = cyl(g, 0.009, 0.009, 0.058, mMilk, 0.018, 0.014, -0.02, 10);
    boltShell.visible = false;

    // 枪管 + 下挂管状弹仓
    cyl(g, 0.014, 0.015, 0.56, mSteel, 0, 0.02, -0.39, 14);
    cyl(g, 0.013, 0.013, 0.46, mDark, 0, -0.011, -0.34, 12);
    // 弹仓前端盖与固定箍
    cyl(g, 0.0155, 0.0155, 0.028, mSteel, 0, -0.011, -0.57, 12);
    box(g, 0.022, 0.042, 0.02, mSteel, 0, 0.005, -0.52);

    // 散热孔护罩（枪管上方金属多孔导热套）
    box(g, 0.032, 0.012, 0.34, mDark, 0, 0.036, -0.30);
    for (var i = 0; i < 7; i++) {
      box(g, 0.035, 0.005, 0.022, mBrass, 0, 0.038, -0.17 - i * 0.044);
    }

    // 机械照门 + 准星（方便精确瞄准！）
    box(g, 0.024, 0.014, 0.014, mDark, 0, 0.042, 0.08);
    box(g, 0.005, 0.014, 0.01, new THREE.MeshBasicMaterial({ color: 0x39ff88 }), -0.009, 0.044, 0.08);
    box(g, 0.005, 0.014, 0.01, new THREE.MeshBasicMaterial({ color: 0x39ff88 }), 0.009, 0.044, 0.08);
    box(g, 0.006, 0.018, 0.018, mSteel, 0, 0.041, -0.64);
    box(g, 0.004, 0.008, 0.008, new THREE.MeshBasicMaterial({ color: 0xff5a3d }), 0, 0.05, -0.64);

    // 泵动木纹护木拉柄（pumpNode：开枪后拉再前推）
    pumpNode = new THREE.Group();
    pumpNode.position.set(0, -0.013, -0.31);
    cyl(pumpNode, 0.023, 0.024, 0.19, mWood, 0, 0, 0, 10);
    for (var r = -3; r <= 3; r++) {
      box(pumpNode, 0.049, 0.006, 0.01, mDark, 0, -0.012, r * 0.022);
    }
    // 两侧双导轨连杆
    box(pumpNode, 0.004, 0.008, 0.22, mSteel, -0.018, 0.006, 0.11);
    box(pumpNode, 0.004, 0.008, 0.22, mSteel, 0.018, 0.006, 0.11);
    g.add(pumpNode);

    // 握把与枪托
    var grip = box(g, 0.036, 0.11, 0.055, mWood, 0, -0.055, 0.14);
    grip.rotation.x = 0.38;
    var stock = box(g, 0.038, 0.095, 0.24, mWood, 0, -0.06, 0.26);
    stock.rotation.x = 0.14;
    box(g, 0.034, 0.032, 0.012, mDark, 0, -0.042, 0.06); // 扳机护圈

    // 左侧托护木手掌 + 右侧握把手指与袖口（配色随 SET.skin 动态切换）
    var sk = NS.playerSkins && NS.playerSkins.current ? NS.playerSkins.current() : { sleeve: 0xc82328, glove: 0x1e4ea0 };
    armMatL = mat(sk.sleeve, 18); armMatR = armMatL;
    gloveMatL = mat(sk.glove, 24); gloveMatR = gloveMatL;
    box(pumpNode, 0.056, 0.044, 0.078, gloveMatL, -0.008, -0.024, 0);
    box(pumpNode, 0.052, 0.048, 0.16, armMatL, -0.055, -0.068, 0.11).rotation.y = 0.24;
    var rHand = box(g, 0.052, 0.058, 0.068, gloveMatR, 0.01, -0.06, 0.13);
    rHand.rotation.x = 0.35;
    box(g, 0.056, 0.056, 0.18, armMatR, 0.042, -0.10, 0.25).rotation.set(0.28, -0.18, 0);

    // 装弹动画用的手托白色粘液弹壳
    loadShell = new THREE.Group();
    cyl(loadShell, 0.01, 0.01, 0.062, mMilk, 0, 0, 0, 10);
    cyl(loadShell, 0.0105, 0.0105, 0.016, mBrass, 0, 0, 0.026, 10);
    loadShell.position.set(0, -0.08, -0.04);
    loadShell.visible = false;
    g.add(loadShell);

    return g;
  }

  function buildSuperMilk() {
    var g = new THREE.Group();
    var mSteel = mat(0x272d36, 75, 0x8fa3c4);
    var mBlue = mat(0x1e6fd9, 45, 0x7fb4ff);
    var mWood = mat(0x5b361c, 22, 0x26150a);
    box(g, 0.068, 0.068, 0.22, mSteel, 0, 0, 0);
    cyl(g, 0.018, 0.018, 0.50, mSteel, -0.019, 0.022, -0.35, 14);
    cyl(g, 0.018, 0.018, 0.50, mSteel, 0.019, 0.022, -0.35, 14);
    cyl(g, 0.022, 0.022, 0.26, mBlue, 0, -0.02, -0.24, 12); // 外挂奶罐
    box(g, 0.056, 0.04, 0.16, mWood, 0, -0.015, -0.26);
    box(g, 0.04, 0.1, 0.22, mWood, 0, -0.055, 0.20).rotation.x = 0.2;
    return g;
  }

  function buildSausageCannon() {
    var g = new THREE.Group();
    var mRed = mat(0xb1241c, 50, 0xff8a7a);
    var mSteel = mat(0x3a3f47, 60, 0x9aa0a6);
    var mWhite = mat(0xf4f1e6, 30, 0xffffff);
    box(g, 0.072, 0.076, 0.26, mRed, 0, 0, 0);
    cyl(g, 0.028, 0.028, 0.44, mSteel, 0, 0.02, -0.32, 16);
    cyl(g, 0.033, 0.033, 0.05, mRed, 0, 0.02, -0.54, 16);
    cyl(g, 0.036, 0.036, 0.18, mWhite, 0, -0.04, -0.14, 14); // 压力罐
    box(g, 0.038, 0.1, 0.05, mSteel, 0, -0.06, 0.08).rotation.x = 0.25;
    return g;
  }

  function buildMopWeapon() {
    var g = new THREE.Group();
    var stick = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.85, 10), mat(0x8a6a3c));
    stick.rotation.x = Math.PI / 2.6;
    stick.position.set(0.04, -0.08, -0.24);
    g.add(stick);
    var head = box(g, 0.32, 0.05, 0.12, mat(0xd8d6ce), 0.04, 0.06, -0.58);
    head.rotation.x = 0.35;
    box(g, 0.36, 0.03, 0.16, mat(0x6f7f86), 0.04, 0.05, -0.60).rotation.x = 0.35;
    return g;
  }

  function initViewModel() {
    if (root) return;
    root = new THREE.Group();
    root.position.set(0.24, -0.23, -0.44);
    root.visible = false;
    viewModels.shotgun = buildM870();
    viewModels.super_milk = buildSuperMilk();
    viewModels.sausage_cannon = buildSausageCannon();
    viewModels.mop_melee = buildMopWeapon();
    Object.keys(viewModels).forEach(function (k) {
      viewModels[k].visible = false;
      root.add(viewModels[k]);
    });

    muzzleFlash = new THREE.Mesh(
      new THREE.SphereGeometry(0.065, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xfff5d6, transparent: true, opacity: 0.9 })
    );
    muzzleFlash.scale.set(1, 1, 2.2);
    muzzleFlash.position.set(0, 0.025, -0.70);
    muzzleFlash.visible = false;
    root.add(muzzleFlash);

    muzzleLight = host.W.lighting.source(root, 0xffdf9e, 0, 8, 1.5, 'burst');
    muzzleLight.position.set(0, 0.05, -0.75);

    host.camera.add(root);
    syncActiveMesh();
  }

  function syncActiveMesh() {
    if (!root) return;
    root.visible = st.unlocked && !host.playerHidden() && !host.G.cctvOpen && !host.G.over && !(host.G.hunt && host.G.hunt.exec);
    Object.keys(viewModels).forEach(function (k) {
      viewModels[k].visible = k === st.cur;
    });
  }

  function curDef() { return WEAPONS[st.cur] || WEAPONS.shotgun; }
  function curMagMax() { return curDef().magMax + (curDef().melee ? 0 : st.magBonus); }

  /* ---------- 弹丸 / 空弹壳 / 泼溅贴花 ---------- */
  var _pelletGeo = null, _pelletMat = null, _sausageGeo = null, _sausageMat = null;
  function getPelletGeo() { return _pelletGeo || (_pelletGeo = new THREE.SphereGeometry(0.036, 7, 5)); }
  function getPelletMat() {
    return _pelletMat || (_pelletMat = new THREE.MeshBasicMaterial({ color: 0xfcfaf2 }));
  }
  function getSausageMesh() {
    if (!_sausageGeo) _sausageGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.16, 10);
    if (!_sausageMat) _sausageMat = new THREE.MeshPhongMaterial({ color: 0xb1241c, shininess: 40 });
    var m = new THREE.Mesh(_sausageGeo, _sausageMat);
    m.rotation.x = Math.PI / 2;
    return m;
  }

  function spawnCasing() {
    if (!host || !host.scene) return;
    var m = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.011, 0.058, 8),
      new THREE.MeshPhongMaterial({ color: 0xfbf8ef, shininess: 60 })
    );
    var p = new THREE.Vector3(0.28, -0.20, -0.42).applyMatrix4(host.camera.matrixWorld);
    var right = new THREE.Vector3(1, 0.65, 0.15).transformDirection(host.camera.matrixWorld);
    m.position.copy(p);
    host.scene.add(m);
    casings.push({
      mesh: m,
      vx: right.x * (2.2 + Math.random() * 1.1),
      vy: right.y * (1.8 + Math.random() * 0.8),
      vz: right.z * (2.2 + Math.random() * 1.1),
      vr: 10 + Math.random() * 12,
      life: 1.6
    });
  }

  function spawnDecal(x, y, z, nx, ny, nz, scale) {
    if (!host || !host.scene) return;
    if (decals.length >= MAX_DECALS) {
      var old = decals.shift();
      NS.disposeModel(old.mesh);
    }
    var sz = (0.34 + Math.random() * 0.28) * (scale || 1);
    var mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(sz, sz),
      new THREE.MeshBasicMaterial({
        map: makeSplatterTex(), transparent: true, opacity: 0.9,
        depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide
      })
    );
    mesh.position.set(x + nx * 0.015, Math.max(0.016, y + ny * 0.015), z + nz * 0.015);
    var look = new THREE.Vector3(mesh.position.x + nx, mesh.position.y + ny, mesh.position.z + nz);
    mesh.lookAt(look);
    mesh.rotateZ(Math.random() * 6.28);
    host.scene.add(mesh);
    decals.push({ mesh: mesh, age: 0, maxAge: 28 });
  }

  function spawnPellet(ox, oy, oz, dx, dy, dz, def, isRemote, remotePlayer) {
    var mesh = def.sausage ? getSausageMesh() : new THREE.Mesh(getPelletGeo(), getPelletMat());
    mesh.position.set(ox, oy, oz);
    host.scene.add(mesh);
    bullets.push({
      mesh: mesh, x: ox, y: oy, z: oz,
      vx: dx * def.speed, vy: dy * def.speed, vz: dz * def.speed,
      grav: def.grav, damage: def.damage, slime: def.slime, knock: def.knock,
      sausage: !!def.sausage, bounce: 0, life: 1.8, remote: !!isRemote, remotePlayer: remotePlayer
    });
  }

  /* ---------- 对外开火 / 远程复现 ---------- */
  function fire(isRemoteInput) {
    if ((NS.modes && NS.modes.panelOpen()) || (NS.net && NS.net.isDowned())) return false;
    if (!st.unlocked || host.G.over || host.G.paused || host.G.cctvOpen || host.playerHidden()) return false;
    if (host.G.hunt && host.G.hunt.exec) return false;
    if (st.fireT > 0) return false;
    var def = curDef();
    if (def.melee) {
      if (NS.modes) NS.modes.onShotFired();
      st.fireT = def.fireCd;
      st.meleeT = 1;
      if (host.A && host.A.door) host.A.door();
      doMeleeHit(def);
      return true;
    }
    if (!st.infiniteAmmo && st.mag <= 0) {
      if (st.reserve > 0) startReload();
      else {
        if (host.A && host.A.dryFire) host.A.dryFire();
        host.sub((NS.story && NS.story.hint.ammoEmpty) || '没奶弹了！去冷柜/后仓补给！', false, 2000);
      }
      return false;
    }
    // 打断换弹
    if (st.reloading) { st.reloading = false; updateWeaponHud(); }
    if (loadShell) loadShell.visible = false;
    if (!st.infiniteAmmo) st.mag--;
    st.fireT = def.fireCd;
    st.pumpT = def.sausage ? 0 : 0.001;
    st.kickPos = def.recoil * st.recoilMul;
    st.kickPitch = def.recoil * 0.42 * st.recoilMul;
    st.camKick = 0.055 * st.recoilMul * (1 - st.ads * 0.45);
    st.camKickYaw = (Math.random() - 0.5) * 0.022 * st.recoilMul;
    st.flashT = 0.07;
    st.stats.shots++;
    if (NS.modes) NS.modes.onShotFired();

    if (host.G) host.G.shake = Math.max(host.G.shake || 0, 0.16 * st.recoilMul);
    if (host.A) {
      if (def.sausage && host.A.sausageLaunch) host.A.sausageLaunch();
      else if (host.A.shotgunFire) host.A.shotgunFire(def.id === 'super_milk');
    }

    // 计算发射原点与方向（从相机准星发出）
    var cam = host.camera;
    var origin = new THREE.Vector3();
    cam.getWorldPosition(origin);
    var dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion).normalize();
    var right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    var up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);

    var isOverclock = host.now && host.now() < st.overclockUntil;
    var pellets = isOverclock ? Math.max(def.pellets, 14) : def.pellets;
    var cdScale = isOverclock ? 0.55 : 1.0;
    st.fireT = def.fireCd * cdScale;
    var spread = def.spread * (st.ads > 0.5 ? 0.65 : 1.0);

    var rays = [];
    for (var i = 0; i < pellets; i++) {
      var a = Math.random() * Math.PI * 2;
      var rad = Math.sqrt(Math.random()) * spread;
      var rx = Math.cos(a) * rad, ry = Math.sin(a) * rad;
      var d = dir.clone().addScaledVector(right, rx).addScaledVector(up, ry).normalize();
      var sx = origin.x + dir.x * 0.45 + right.x * (0.14 * (1 - st.ads * 0.85));
      var sy = origin.y + dir.y * 0.45 - 0.07 * (1 - st.ads * 0.5);
      var sz = origin.z + dir.z * 0.45 + right.z * (0.14 * (1 - st.ads * 0.85));
      spawnPellet(sx, sy, sz, d.x, d.y, d.z, def, NS.net && NS.net.isGuestMatch());
      rays.push([Math.round(sx * 100) / 100, Math.round(sy * 100) / 100, Math.round(sz * 100) / 100,
        Math.round(d.x * 1000) / 1000, Math.round(d.y * 1000) / 1000, Math.round(d.z * 1000) / 1000]);
    }
    host.emit('weapon:fire', { weapon: def.id, x: host.P.x, z: host.P.z });
    if (host.noise) host.noise(host.P.x, host.P.z, 15, 7, 'gunshot');
    if (NS.net && NS.net.sendEvent) NS.net.sendEvent('weapon:fire', { weapon: def.id, rays: rays });
    updateWeaponHud();
    return true;
  }

  function playRemoteFire(weaponId, ox, oz, rays, remotePlayer) {
    var def = WEAPONS[weaponId];
    if (host.A && host.A.shotgunFire) host.A.shotgunFire(weaponId === 'super_milk', host.panOf ? host.panOf(ox, oz) : 0, 0.55);
    (rays || []).forEach(function (r) {
      spawnPellet(r[0], r[1], r[2], r[3], r[4], r[5], def, !remotePlayer, remotePlayer);
    });
  }

  function doMeleeHit(def) {
    var cam = host.camera;
    var fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    if (NS.net && NS.net.isGuestMatch()) {
      NS.net.sendMelee(fwd.x, fwd.z);
    } else {
      hitMelee(def, host.P.x, host.P.z, fwd.x, fwd.z);
    }
  }

  function hitMelee(def, x, z, dx, dz, peer) {
    if (host.onWeaponHit) {
      var hit = host.onWeaponHit({
        remotePlayer:peer, x: x + dx * 1.35, y: 1.0, z: z + dz * 1.35,
        vx: dx * 10, vz: dz * 10, fromX: x, fromZ: z,
        damage: def.damage, slime: def.slime, knock: def.knock, radius: 1.75, melee: true
      });
      if (peer && hit && hit.type!=='duplicate') NS.net.creditHit(peer,hit,false);
    }
  }

  function startReload() {
    var def = curDef();
    if (!st.unlocked || def.melee || st.reloading || st.infiniteAmmo) return false;
    var cap = curMagMax();
    if (st.mag >= cap || st.reserve <= 0) return false;
    st.reloading = true;
    st.reloadT = 0;
    if (loadShell) loadShell.visible = true;
    if (host.A && host.A.reloadStart) host.A.reloadStart();
    updateWeaponHud();
    return true;
  }

  function supplyAmmo(fromLabel) {
    if (!st.unlocked) return false;
    var def = curDef();
    if (def.melee) return false;
    var cap = curMagMax();
    if (st.mag >= cap && st.reserve >= def.reserveMax) {
      host.sub((NS.story && NS.story.hint.ammoFull) || '弹药已是满的！', false, 1800);
      return false;
    }
    st.mag = cap;
    st.reserve = def.reserveMax;
    if (host.A && host.A.shotgunLoad) host.A.shotgunLoad();
    host.sub(fromLabel || (NS.story && NS.story.hint.milkSupply) || '补满白色粘液弹！', false, 2400);
    updateWeaponHud();
    return true;
  }

  function unlockWeapon(id) {
    var def = WEAPONS[id];
    if (!def) return;
    var first = !st.unlocked;
    st.unlocked = true;
    if (st.owned.indexOf(id) < 0) st.owned.push(id);
    switchWeapon(id);
    if (first) {
      st.mag = curMagMax();
      st.reserve = def.reserveMax;
    }
    syncActiveMesh();
    updateWeaponHud();
  }

  function switchWeapon(id) {
    if (id && st.owned.indexOf(id) < 0) return false;
    if (!id) {
      var idx = (st.owned.indexOf(st.cur) + 1) % st.owned.length;
      id = st.owned[idx];
    }
    if (id === st.cur && st.unlocked) return false;
    ammoByWeapon[st.cur] = { mag: st.mag, reserve: st.reserve };
    st.cur = id;
    st.reloading = false;
    if (loadShell) loadShell.visible = false;
    var ammo = ammoByWeapon[id];
    st.mag = ammo ? Math.min(curMagMax(), ammo.mag) : curMagMax();
    st.reserve = ammo ? ammo.reserve : curDef().reserveMax;
    syncActiveMesh();
    updateWeaponHud();
    return true;
  }

  function placeTrap(peer) {
    if (st.trapsLeft <= 0 || !host || !host.scene) return false;
    if (NS.net && NS.net.isGuestMatch()) return NS.net.useFixture('trap',false);
    if (!peer && (host.playerHidden() || host.G.cctvOpen || NS.net.isDowned()))return false;
    st.trapsLeft--;
    var pos=peer||host.P;
    spawnTrap(pos.x, pos.z, host.now() + 35, 0.75, 0.92);
    if (host.A && host.A.milkSplat) host.A.milkSplat(0, 0.7);
    host.sub('布置了强力奶渍陷阱！', false, 1800);
    updateWeaponHud();
    return true;
  }

  function spawnTrap(x, z, until, radius, opacity) {
    var mesh = new THREE.Mesh(
      new THREE.CircleGeometry(radius, 16),
      new THREE.MeshBasicMaterial({ map: makeSplatterTex(), transparent: true, opacity: opacity, depthWrite: false })
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.018, z);
    host.scene.add(mesh);
    traps.push({ mesh: mesh, x: x, z: z, until: until, radius: radius, opacity: opacity, used: false });
  }

  function triggerMilkFace(sec, intensity) {
    var dur = sec || 2.2;
    var inten = intensity || 0.9;
    st.milkFaceT = Math.max(st.milkFaceT, dur);
    if (host && host.A && host.A.milkSplat) host.A.milkSplat(0, 0.9);
    if (host && host.A && host.A.slipFall) host.A.slipFall();
    var el = document.getElementById('milkface');
    if (el) el.classList.add('on');
    spawnSlimeBlobs(inten, dur);
  }
  function spawnSlimeBlobs(intensity, dur) {
    if (!slimeCanvas) slimeCanvas = document.getElementById('slime-canvas');
    if (!slimeCanvas) return;
    slimeCtx = slimeCtx || slimeCanvas.getContext('2d');
    slimeCanvas.width = window.innerWidth;
    slimeCanvas.height = window.innerHeight;
    var cnt = Math.max(8, Math.round(18 * (intensity || 0.8)));
    for (var i = 0; i < cnt; i++) {
      slimeBlobs.push({
        x: Math.random() * slimeCanvas.width,
        y: Math.random() * slimeCanvas.height * 0.72,
        r: 22 + Math.random() * 58 * (0.6 + (intensity || 0.8) * 0.5),
        vy: 18 + Math.random() * 44,
        life: dur,
        maxLife: dur
      });
    }
  }
  function updateSlimeCanvas(dt) {
    if (!slimeCanvas || !slimeCtx) return;
    if (slimeBlobs.length === 0) {
      slimeCtx.clearRect(0, 0, slimeCanvas.width, slimeCanvas.height);
      return;
    }
    slimeCtx.clearRect(0, 0, slimeCanvas.width, slimeCanvas.height);
    for (var i = slimeBlobs.length - 1; i >= 0; i--) {
      var b = slimeBlobs[i];
      b.life -= dt;
      b.y += b.vy * dt;
      if (b.life <= 0) { slimeBlobs.splice(i, 1); continue; }
      var a = Math.min(0.92, (b.life / b.maxLife) * 1.3);
      var gr = slimeCtx.createRadialGradient(b.x, b.y, b.r * 0.15, b.x, b.y, b.r);
      gr.addColorStop(0, 'rgba(255,254,248,' + a + ')');
      gr.addColorStop(0.75, 'rgba(248,243,228,' + (a * 0.82) + ')');
      gr.addColorStop(1, 'rgba(248,243,228,0)');
      slimeCtx.fillStyle = gr;
      slimeCtx.beginPath();
      slimeCtx.ellipse(b.x, b.y, b.r * 0.85, b.r * 1.18, 0, 0, Math.PI * 2);
      slimeCtx.fill();
    }
  }
  function showHitmarker(tag) {
    st.hitMarkT = 0.22;
    var hm = document.getElementById('hitmarker');
    if (hm) {
      hm.classList.add('on');
      if (tag) {
        var pop = document.getElementById('hitpop');
        if (pop) {
          pop.textContent = tag;
          pop.classList.add('on');
          setTimeout(function () { pop.classList.remove('on'); }, 520);
        }
      }
    }
  }

  /* ---------- 每帧更新 ---------- */
  function checkWorldHit(x, y, z) {
    if (y <= 0.04) return { nx: 0, ny: 1, nz: 0 };
    if (y >= host.W.getCeilingAt(x, z) - 0.04) return { nx: 0, ny: -1, nz: 0 };
    if (!host.inWorld(x, z)) return { nx: 0, ny: 1, nz: 0 };
    var c = y < 2.65 ? host.projectileCollider(x, z) : null;
    if (!c) return null;
    var left = x - c[0], right = c[2] - x, near = z - c[1], far = c[3] - z;
    var nearest = Math.min(left, right, near, far);
    if (nearest === left) return { nx: -1, ny: 0, nz: 0 };
    if (nearest === right) return { nx: 1, ny: 0, nz: 0 };
    if (nearest === near) return { nx: 0, ny: 0, nz: -1 };
    return { nx: 0, ny: 0, nz: 1 };
  }

  function update(dt) {
    if (!host) return;
    syncActiveMesh();

    if (st.fireT > 0) st.fireT = Math.max(0, st.fireT - dt);
    if (st.flashT > 0) {
      st.flashT = Math.max(0, st.flashT - dt);
      if (muzzleFlash) muzzleFlash.visible = st.flashT > 0;
      if (muzzleLight) muzzleLight.intensity = st.flashT > 0 ? 3.5 : 0;
    }

    // 糊脸层 + Hitmarker + 准星 ADS FOV 更新
    if (st.milkFaceT > 0) {
      st.milkFaceT = Math.max(0, st.milkFaceT - dt);
      var mf = document.getElementById('milkface');
      if (mf) {
        mf.style.opacity = st.milkFaceT > 0 ? Math.min(0.65, st.milkFaceT * 0.55) : 0;
        if (st.milkFaceT <= 0) mf.classList.remove('on');
      }
    }
    updateSlimeCanvas(dt);
    if (st.hitMarkT > 0) {
      st.hitMarkT = Math.max(0, st.hitMarkT - dt);
      if (st.hitMarkT <= 0) {
        var hmEl = document.getElementById('hitmarker');
        if (hmEl) hmEl.classList.remove('on');
      }
    }
    var msScooter = NS.modes && NS.modes.state ? NS.modes.state().scooterOn : false;
    var targetAds = (!st.reloading && st.unlocked && st.adsWant && !curDef().melee && !msScooter) ? 1 : 0;
    st.ads += (targetAds - st.ads) * Math.min(1, dt * 14);
    if (host.camera && !msScooter) {
      var targetFov = 72 - st.ads * 12;
      if (Math.abs(host.camera.fov - targetFov) > 0.08) {
        host.camera.fov += (targetFov - host.camera.fov) * Math.min(1, dt * 14);
        host.camera.updateProjectionMatrix();
      }
    }
    var crEl = document.getElementById('cross');
    if (crEl && st.unlocked) {
      var spreadScale = 1 + (host.G && host.G.running ? 0.45 : 0) + st.kickPos * 3 - st.ads * 0.4;
      crEl.style.transform = 'translate(-50%,-50%) scale(' + Math.max(0.55, spreadScale).toFixed(2) + ')';
    }

    // 镜头后坐：开火时上抬一下再回正。game.js 每帧都会把相机重置成玩家朝向，所以这里直接叠加就行。
    if (st.camKick > 0 || st.camKickYaw !== 0) {
      st.camKick = Math.max(0, st.camKick - dt * 0.3);
      st.camKickYaw *= Math.exp(-dt * 11);
      if (Math.abs(st.camKickYaw) < 2e-3) st.camKickYaw = 0;      // 小于 0.1° 直接归零，免得永远留着一点偏航
      if (host.camera && !msScooter) {
        host.camera.rotation.x += st.camKick;
        host.camera.rotation.y += st.camKickYaw;
      }
    }

    // 第一人称武器动画：呼吸晃动 + 后坐力 + 泵动拉栓 + 逐发换弹 + 拖把横扫
    if (root && root.visible) {
      st.swayT += dt * (host.G.running ? 9 : 3.2);
      var bobX = Math.cos(st.swayT * 0.5) * (host.G.running ? 0.015 : 0.004);
      var bobY = Math.sin(st.swayT) * (host.G.running ? 0.014 : 0.003);
      st.kickPos = Math.max(0, st.kickPos - dt * 0.65);
      st.kickPitch = Math.max(0, st.kickPitch - dt * 0.35);

      var rRotX = st.kickPitch, rRotY = 0, rRotZ = 0, rPosZ = -0.44 + st.kickPos, rPosY = -0.23;

      if (st.pumpT > 0) {
        var prevPump = st.pumpT;
        st.pumpT += dt * 2.1;
        if (prevPump < 0.45 && st.pumpT >= 0.45) {
          spawnCasing();
          if (host.A && host.A.shotgunPump) host.A.shotgunPump();
        }
        var pPhase = Math.sin(Math.min(1, st.pumpT) * Math.PI);
        if (pumpNode) pumpNode.position.z = -0.31 + pPhase * 0.11;
        if (boltShell) boltShell.visible = st.pumpT < 0.52;
        rRotZ = -pPhase * 0.14;
        if (st.pumpT >= 1) {
          st.pumpT = 0;
          if (pumpNode) pumpNode.position.z = -0.31;
          if (boltShell) boltShell.visible = false;
        }
      }

      if (st.reloading) {
        var def = curDef();
        var per = def.reloadPerShell / st.reloadSpeedMul;
        st.reloadT += dt;
        var k = Math.min(1, st.reloadT / per);
        rRotZ = 0.38; rRotX = -0.18; rPosY = -0.26;
        if (loadShell) {
          loadShell.visible = true;
          loadShell.position.set(0, -0.09 + Math.sin(k * Math.PI) * 0.08, -0.04);
        }
        if (st.reloadT >= per) {
          st.reloadT = 0;
          if (st.reserve > 0 && st.mag < curMagMax()) {
            st.mag++; st.reserve--;
            if (host.A && host.A.shotgunLoad) host.A.shotgunLoad();
            updateWeaponHud();
          }
          if (st.mag >= curMagMax() || st.reserve <= 0) {
            st.reloading = false;
            if (loadShell) loadShell.visible = false;
            updateWeaponHud();
          }
        }
      }

      if (st.meleeT > 0) {
        st.meleeT = Math.max(0, st.meleeT - dt * 3.4);
        var sw = Math.sin((1 - st.meleeT) * Math.PI);
        rRotY = sw * 1.1 - 0.3;
        rPosZ = -0.44 - sw * 0.25;
      }

      var posX = 0.24 * (1 - st.ads * 0.99);
      root.position.set(posX + bobX * (1 - st.ads * 0.7), rPosY + bobY * (1 - st.ads * 0.7) + st.ads * 0.045, rPosZ);
      root.rotation.set(rRotX, rRotY, rRotZ);
    }

    // 弹丸飞行与命中判定
    for (var i = bullets.length - 1; i >= 0; i--) {
      var b = bullets[i];
      b.life -= dt;
      b.vy -= b.grav * dt;
      var nx = b.x + b.vx * dt, ny = b.y + b.vy * dt, nz = b.z + b.vz * dt;

      var hitInfo = null, wh = null;
      var steps = Math.max(1, Math.ceil(Math.hypot(nx - b.x, ny - b.y, nz - b.z) / 0.25));
      for (var si = 1; si <= steps; si++) {
        var px = b.x + (nx - b.x) * si / steps;
        var py = b.y + (ny - b.y) * si / steps;
        var pz = b.z + (nz - b.z) * si / steps;
        wh = checkWorldHit(px, py, pz);
        if (!wh && !b.remote && host.onWeaponHit && py <= 2.2) {
          hitInfo = host.onWeaponHit({
            x: px, y: py, z: pz, vx: b.vx, vz: b.vz, fromX: b.x, fromZ: b.z,
            damage: b.damage, slime: b.slime, knock: b.knock, radius: b.sausage ? 0.9 : 0.65,
            sausage: b.sausage, remotePlayer: b.remotePlayer
          });
        }
        if (wh || hitInfo) { nx = px; ny = py; nz = pz; break; }
      }

      if (hitInfo) {
        if (hitInfo.type === 'duplicate') { host.scene.remove(b.mesh); bullets.splice(i, 1); continue; }
        if (b.remotePlayer) NS.net.creditHit(b.remotePlayer, hitInfo, b.sausage);
        else if (hitInfo.type === 'teammate') { st.stats.hits++; st.stats.ffHits++; showHitmarker('友伤糊脸！'); }
        else { st.stats.hits++; st.stats.enemySlime++; showHitmarker(hitInfo.label || '糊脸！'); }
        if (host.A && host.A.milkSplat) host.A.milkSplat(host.panOf ? host.panOf(nx, nz) : 0, 0.55);
        // 击中角色后只在脚下留痕，不能把水平白片贴在视线高度。
        spawnDecal(nx, 0.012, nz, 0, 1, 0, b.sausage ? 0.95 : 0.55);
        host.scene.remove(b.mesh);
        bullets.splice(i, 1);
        continue;
      }

      if (wh) {
        if (wh.ny > 0.7 && traps.length < 18 && !b.remote) {
          spawnTrap(nx, nz, host.now() + 8, 1.15, 0.75);
        }
        if (b.sausage && b.bounce < 2) {
          b.bounce++;
          if (wh.ny !== 0) b.vy = Math.abs(b.vy) * 0.55;
          if (wh.nx !== 0) b.vx = -b.vx * 0.6;
          if (wh.nz !== 0) b.vz = -b.vz * 0.6;
          if (host.A && host.A.milkSplat) host.A.milkSplat(host.panOf ? host.panOf(nx, nz) : 0, 0.4);
          spawnDecal(nx, ny, nz, wh.nx, wh.ny, wh.nz, 1.3);
        } else {
          spawnDecal(nx, ny, nz, wh.nx, wh.ny, wh.nz, b.sausage ? 1.4 : 0.75);
          if (!b.remote && Math.random() < 0.25 && host.A && host.A.milkSplat) {
            host.A.milkSplat(host.panOf ? host.panOf(nx, nz) : 0, 0.3);
          }
          host.scene.remove(b.mesh);
          bullets.splice(i, 1);
          continue;
        }
      } else {
        b.x = nx; b.y = ny; b.z = nz;
        b.mesh.position.set(nx, ny, nz);
        if (b.sausage) b.mesh.rotation.z += dt * 12;
      }

      if (b.life <= 0) {
        host.scene.remove(b.mesh);
        bullets.splice(i, 1);
      }
    }

    // 抛出的空弹壳
    for (var ci = casings.length - 1; ci >= 0; ci--) {
      var c = casings[ci];
      c.life -= dt;
      c.vy -= 9.8 * dt;
      c.mesh.position.x += c.vx * dt;
      c.mesh.position.y += c.vy * dt;
      c.mesh.position.z += c.vz * dt;
      c.mesh.rotation.x += c.vr * dt;
      c.mesh.rotation.z += c.vr * 0.7 * dt;
      if (c.mesh.position.y < 0.02) { c.mesh.position.y = 0.02; c.vy = Math.abs(c.vy) * 0.35; c.vx *= 0.6; c.vz *= 0.6; }
      if (c.life <= 0) { NS.disposeModel(c.mesh); casings.splice(ci, 1); }
    }

    // 贴花老化淡出
    for (var di = decals.length - 1; di >= 0; di--) {
      var d = decals[di];
      d.age += dt;
      if (d.age > d.maxAge - 4) d.mesh.material.opacity = Math.max(0, (d.maxAge - d.age) / 4 * 0.9);
      if (d.age >= d.maxAge) { NS.disposeModel(d.mesh); decals.splice(di, 1); }
    }

    // 奶渍陷阱过期
    var tNow = host.now();
    for (var ti = traps.length - 1; ti >= 0; ti--) {
      if (traps[ti].used || tNow > traps[ti].until) {
        NS.disposeModel(traps[ti].mesh);
        traps.splice(ti, 1);
      }
    }
  }

  function checkTraps(x, z) {
    for (var i = 0; i < traps.length; i++) {
      var tp = traps[i];
      if (!tp.used && tp.until >= host.now() && Math.hypot(x - tp.x, z - tp.z) < tp.radius + 0.2) {
        tp.used = true;
        return true;
      }
    }
    return false;
  }

  // Equipment is shared. Each worker carries their own milk, while floor spills are simulated once on the host.
  function gearSnapshot(){
    return {owned:st.owned,magBonus:st.magBonus,reloadSpeedMul:st.reloadSpeedMul,infiniteAmmo:st.infiniteAmmo,recoilMul:st.recoilMul,
      trapsLeft:st.trapsLeft,patches:traps.filter(function(t){return !t.used;}).map(function(t){
        return [t.x,t.z,t.until,t.radius,t.opacity];})};
  }
  function applyGear(d){
    var dirty=st.trapsLeft!==d.trapsLeft||st.magBonus!==d.magBonus||st.infiniteAmmo!==d.infiniteAmmo;
    if(st.unlocked && d.magBonus>st.magBonus && !curDef().melee)st.mag+=d.magBonus-st.magBonus;
    st.trapsLeft=d.trapsLeft;st.magBonus=d.magBonus;st.reloadSpeedMul=d.reloadSpeedMul;st.infiniteAmmo=d.infiniteAmmo;st.recoilMul=d.recoilMul||1;
    st.owned=d.owned.slice();
    if(dirty)updateWeaponHud();
    var matches=function(t,item){return t.x===item[0]&&t.z===item[1]&&t.until===item[2];};
    traps=traps.filter(function(t){
      if(d.patches.some(function(item){return matches(t,item);}))return true;
      NS.disposeModel(t.mesh);return false;
    });
    d.patches.forEach(function(item){
      if(item[2]>=host.now()&&!traps.some(function(t){return matches(t,item);}))spawnTrap.apply(null,item);
    });
  }

  /* 弹药面板：只改现有元素的内容，不整块重写——否则 index.html 里那几行静态样式和
     「V 切换 · R 换弹 · U 牛奶陷阱」提示会在第一次刷新时被 innerHTML 冲掉。 */
  function updateWeaponHud() {
    var el = document.getElementById('ammo-hud');
    if (!el) return;
    if (!st.unlocked) { el.style.display = 'none'; return; }
    el.style.display = 'block';
    var def = curDef();
    var nameEl = document.getElementById('ammo-name'), cntEl = document.getElementById('ammo-cnt'), resEl = document.getElementById('ammo-res');
    if (nameEl) nameEl.textContent = def.name;
    if (cntEl) cntEl.textContent = def.melee ? '∞' : (st.infiniteAmmo ? '∞ / ∞' : st.mag + ' / ' + st.reserve);
    if (resEl) {
      var notes = [];
      if (st.reloading) notes.push('换弹中…');
      if (st.trapsLeft > 0) notes.push('陷阱 ×' + st.trapsLeft + ' [U]');
      resEl.textContent = notes.join('  ·  ');
    }
    var gunKeys = document.getElementById('keys-gun');
    if (gunKeys) gunKeys.style.display = st.unlocked ? '' : 'none';      // 没枪的时候不教开枪
  }

  function clearAll() {
    bullets.forEach(function (b) { host.scene.remove(b.mesh); }); bullets = [];
    casings.forEach(function (c) { NS.disposeModel(c.mesh); }); casings = [];
    decals.forEach(function (d) { NS.disposeModel(d.mesh); }); decals = [];
    traps.forEach(function (t) { NS.disposeModel(t.mesh); }); traps = [];
    st.reloading = false; st.pumpT = 0; st.fireT = 0; st.milkFaceT = 0; st.flashT = 0;
    st.camKick = 0; st.camKickYaw = 0;
    if (muzzleFlash) muzzleFlash.visible = false;
    if (muzzleLight) muzzleLight.intensity = 0;
    var mf = document.getElementById('milkface'); if (mf) { mf.classList.remove('on'); mf.style.opacity = 0; }
    updateWeaponHud();
  }

  NS.weapons = {
    init: function (h) { host = h; initViewModel(); updateWeaponHud(); },
    update: update,
    fire: fire,
    playRemoteFire: playRemoteFire,
    reload: startReload,
    needsSupply:function(){
      var def=curDef();
      return st.unlocked&&!def.melee&&(st.mag<curMagMax()||st.reserve<def.reserveMax);
    },
    supply: supplyAmmo,
    unlock: unlockWeapon,
    switchWeapon: switchWeapon,
    placeTrap: placeTrap,
    gearSnapshot:gearSnapshot, applyGear:applyGear,
    checkTraps: checkTraps,
    triggerMilkFace: triggerMilkFace,
    setADS: function (on) { st.adsWant = !!on; },
    overclock: function (sec) { st.overclockUntil = (host ? host.now() : 0) + (sec || 30); if (host) host.sub('霰弹枪超频强化 30 秒：射速与弹丸翻倍！', false, 3000); },
    placeMopTrap: function () {
      if (!host) return false;
      if (host.now() < st.mopCdUntil) return false;
      st.mopCdUntil = host.now() + 12;
      st.trapsLeft++;
      placeTrap();
      return true;
    },
    syncSkin: function (sk) {
      if (!sk || !armMatL || !gloveMatL) return;
      armMatL.color.setHex(sk.sleeve || 0xc82328);
      gloveMatL.color.setHex(sk.glove || 0x1e4ea0);
    },
    decalsCount: function () { return decals.length; },
    clearAll: clearAll,
    confirmHit: showHitmarker,
    remoteMelee: function (x, z, dx, dz, peer) { hitMelee(WEAPONS.mop_melee, x, z, dx, dz, peer); },
    save: function () {
      var active = traps.filter(function (trap) { return !trap.used; }).map(function (trap) {
        return { x: trap.x, z: trap.z, until: trap.until, radius: trap.radius, opacity: trap.opacity };
      });
      return JSON.parse(JSON.stringify({ state: st, ammo: ammoByWeapon, traps: active }));
    },
    restore: function (saved) {
      if (!saved || !saved.state) return;
      Object.assign(st, saved.state, { adsWant: false, milkFaceT: 0, flashT: 0, camKick: 0, camKickYaw: 0 });
      ammoByWeapon = saved.ammo || {};
      (saved.traps || []).forEach(function (trap) {
        if (trap.until >= host.now()) spawnTrap(trap.x, trap.z, trap.until, trap.radius, trap.opacity);
      });
      syncActiveMesh(); updateWeaponHud();
    },
    reset: function () {
      clearAll();
      Object.assign(st, JSON.parse(initialState));
      ammoByWeapon = {};
      slimeBlobs = [];
      syncActiveMesh(); updateWeaponHud();
    },
    state: function () { return st; },
    defs: WEAPONS,
    syncHud: updateWeaponHud
  };
  NS.slimeFX = {
    splashScreen: function (intensity, duration) { triggerMilkFace(duration || 2.2, intensity || 0.85); }
  };
})();
