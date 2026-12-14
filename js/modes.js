/* 夜班 · 67超市：双模式玩法、胖小丑三阶段Boss、无尽波次/词条/火箭黑市与电驴撤离系统 */
(function () {
  'use strict';
  var NS = (window.NS = window.NS || {});
  var Story = NS.story || {};
  var host = null, nights;
  var reportDesk, register, guestCanReport = false;
  var REPORT_RANGE = 3.2, CHALLENGE_RANGE = 3.2;

  var st = {
    active: false,
    mode: 'story',       // nights 七夜 / story 快速班 / endless 无尽
    run: null, night: null,
    act: 1,              // 故事模式 1..5
    actT: 0,
    cageOpen: false,
    hasGun: false,
    hasKey: false,
    doorKicked: false,
    scooterOn: false,
    scooterDist: 0,
    scooterSpeed: 0,
    scooterSteer: 0,
    scooterEngineT: 0,
    scooterCam: 'chase', // 'chase' | 'fp' (按 V 切换)
    finished: false,

    // 玩家心态 / 生命值（默认 100 HP）
    hp: 100,
    maxHp: 100,
    invulnUntil: 0,

    // Boss 状态
    boss: {
      on: false,
      phase: 1,
      hp: 420,
      maxHp: 420,
      slime: 0,
      shield: false,
      shockCd: 4.5,
      throwCd: 5.0,
      stunUntil: 0,
      weakUntil: 0,
      surrendered: false,
      spawnedKey: false
    },

    // 无尽模式状态
    endless: {
      wave: 1,
      phase: 'combat',   // 'combat' | 'shop' | 'extract'
      left: 90,
      affix: null,
      score: 0,
      kills: 0
    },

    // 统计（用于颁奖台）
    stats: {
      shots: 0,
      hits: 0,
      sausageHits: 0,
      milkFaceCount: 0,
      rescues: 0,
      downedCount: 0,
      snacksEarned: 0
    },

    // 被动增益（黑市购买）
    buffs: {
      speedMul: 1.0,
      armor: 0           // 免伤次数 / 护盾
    }
  };

  var shockRings = [];
  var bossProjectiles = [];
  var scooterObstacles = [];
  var riderMesh = null;
  var initialState = JSON.stringify(st);

  function isGuest() { return NS.net && NS.net.isGuestMatch(); }

  function panelOpen() {
    return st.finished || !!(st.night && st.night.closed) || (st.active && !isGuest() && st.mode === 'endless' &&
      !st.scooterOn && (st.endless.phase === 'shop' || st.endless.phase === 'extract'));
  }

  function $(id) { return document.getElementById(id); }

  function damagePlayer(amount, by, doSplash) {
    if (!st.active || panelOpen() || !host || (NS.net && NS.net.isDowned())) return false;
    var nowT = host.now ? host.now() : 0;
    if (nowT < st.invulnUntil) return false;
    if (st.buffs.armor > 0) {
      st.buffs.armor--;
      st.invulnUntil = nowT + 1.0;
      if (host.toast) host.toast('防弹围裙抵挡了一次重击！');
      return false;
    }
    if (host.G && host.G.noCatch) return false;
    st.invulnUntil = nowT + 0.9;
    st.hp = Math.max(0, st.hp - (amount || 20));
    if (host.G) host.G.shake = Math.max(host.G.shake || 0, 0.28);
    if (doSplash && NS.slimeFX) NS.slimeFX.splashScreen(0.55, 2.0);
    /* 打击感：红色边缘 + 方向楔形 + 血条脉冲 + 闷响。攻击者位置能拿到就朝它转。 */
    if (host.hurt) {
      var src = by && NS.npc && NS.npc.get ? NS.npc.get(by) : null;
      host.hurt(amount || 20, src ? src.x : undefined, src ? src.z : undefined);
    }
    syncHud();
    if (st.hp <= 0) {
      if (host.caught) host.caught(by || 'clown');
      return true;
    }
    if (host.toast) host.toast('受到攻击 -' + Math.round(amount) + ' HP（剩余 ' + Math.ceil(st.hp) + '）');
    return true;
  }

  function healPlayer(amount) {
    st.hp = Math.min(st.maxHp, st.hp + (amount || 50));
    syncHud();
  }

  function setTask(id, text, urgent) {
    if (!host) return;
    if (host.setTaskText) host.setTaskText(id, text);
    if (host.addTask) host.addTask(id, text, urgent);
  }
  function delTask(id) { if (host && host.removeTask) host.removeTask(id); }

  /* ================= HUD 同步 ================= */
  function syncHud() {
    var bh = $('boss-hud');
    if (bh) {
      bh.classList.toggle('show', st.active && st.boss.on && !st.boss.surrendered);
      if (st.boss.on) {
        var hpPct = Math.max(0, Math.min(100, (st.boss.hp / st.boss.maxHp) * 100));
        var slPct = Math.max(0, Math.min(100, st.boss.slime * 100));
        var bf = $('boss-hp-fill'); if (bf) bf.style.width = hpPct + '%';
        var sf = $('boss-slime-fill'); if (sf) sf.style.width = slPct + '%';
        var bt = $('boss-phase-txt');
        if (bt) {
          var pLabel = st.boss.phase === 1 ? 'P1 · 巡逻召唤讲师' : (st.boss.phase === 2 ? 'P2 · 67餐厅领域(减伤盾)' : 'P3 · 红温狂暴');
          if (st.boss.shield) pLabel += ' [掀翻拌面破防!]';
          bt.textContent = '胖小丑老板 ' + Math.ceil(st.boss.hp) + '/' + st.boss.maxHp + ' · ' + pLabel;
        }
      }
    }
    var wh = $('wave-hud');
    if (wh) {
      wh.classList.toggle('show', st.active && st.mode === 'endless');
      if (st.mode === 'endless') {
        var wt = $('wave-txt');
        if (wt) {
          var af = st.endless.affix ? ' · 【' + st.endless.affix.name + '】' : '';
          var ph = st.endless.phase === 'shop' ? '火箭黑市休整' : (st.endless.phase === 'extract' ? '抉择撤离' : '坚守超市');
          wt.textContent = '第 ' + st.endless.wave + ' 波 · ' + ph + ' (' + Math.ceil(st.endless.left) + 's)' + af;
        }
      }
    }
    var sh = $('scooter-hud');
    if (sh) {
      sh.classList.toggle('show', st.active && st.scooterOn);
      if (st.scooterOn) {
        var bar = $('scooter-fill');
        if (bar) bar.style.width = Math.min(100, (st.scooterDist / 32) * 100) + '%';
      }
    }
    var hph = $('hp-hud');
    if (hph) {
      hph.classList.toggle('show', st.active && !st.finished);
      var hpf = $('hp-fill'); if (hpf) hpf.style.width = Math.max(0, Math.min(100, (st.hp / st.maxHp) * 100)) + '%';
      var hpt = $('hp-txt'); if (hpt) hpt.textContent = '心态 / HP ' + Math.ceil(st.hp) + '/' + st.maxHp;
    }
    var kn = $('key-nav');
    if (kn) {
      var showNav = st.active && !st.finished && st.hasKey && !st.scooterOn && host && host.P;
      kn.classList.toggle('show', !!showNav);
      if (showNav) {
        var target = st.doorKicked ? NS.marketData.poi.scooter : NS.marketData.poi.frontdoor;
        var tgtX = target[0], tgtZ = target[2];
        var distM = Math.round(Math.hypot(tgtX - host.P.x, tgtZ - host.P.z));
        var fx = -Math.sin(host.P.yaw), fz = -Math.cos(host.P.yaw), dx = tgtX - host.P.x, dz = tgtZ - host.P.z;
        var deg = Math.round(Math.atan2(fx * dz - fz * dx, fx * dx + fz * dz) * 180 / Math.PI);     // 目标相对视线的方位角，屏幕顺时针为正
        var html = '<span style="display:inline-block;transform:rotate(' + deg + 'deg)">↑</span> ' +
          (st.doorKicked ? '🛵 冲向门外小电驴（距 ' : '🔑 钥匙到手！冲向正门踹开（距 ') + distM + 'm）';
        if (kn._h !== html) { kn._h = html; kn.innerHTML = html; }
      }
    }
  }

  /* ================= 冲击波视觉特效 ================= */
  function spawnShockwave(x, z) {
    if (!host || !host.THREE || !host.scene) return;
    var THREE = host.THREE;
    var geo = new THREE.RingGeometry(0.45, 0.85, 32);
    geo.rotateX(-Math.PI / 2);
    var mat = new THREE.MeshBasicMaterial({ color: 0xff5a2a, transparent: true, opacity: 0.9, side: THREE.DoubleSide });
    var mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, 0.08, z);
    host.scene.add(mesh);
    shockRings.push({ mesh: mesh, r: 0.8, life: 1.0, ox: x, oz: z });
    if (NS.audio && NS.audio.bossShockwave) NS.audio.bossShockwave();
  }
  function updateShockwaves(dt) {
    for (var i = shockRings.length - 1; i >= 0; i--) {
      var sr = shockRings[i];
      sr.life -= dt * 1.15;
      sr.r += dt * 11.5;
      sr.mesh.scale.set(sr.r, 1, sr.r);
      sr.mesh.material.opacity = Math.max(0, sr.life * 0.85);
      if (sr.life <= 0) {
        NS.disposeModel(sr.mesh);
        shockRings.splice(i, 1);
      }
    }
  }

  /* ================= 故事模式五幕切换 ================= */
  function setAct(n) {
    st.act = n; st.actT = 0;
    delTask('act_work'); delTask('act_cage'); delTask('act_boss'); delTask('act_escape');
    var info = Story.acts && Story.acts[n];
    var title = info ? info.name : ('第' + n + '幕');
    if (host && host.toast && !st.night) host.toast(title);

    if (st.night && n > 1) {
      delTask('shift_job'); nights.refresh(true);
    }
    if (n === 1) {
      if (NS.audio && NS.audio.bgm) NS.audio.bgm('shift');
      setTask('act_work', '第一幕：完成两项工作后，到老板办公室汇报', false);
      if (host && host.sub) host.sub(Story.acts[1].tip, false, 4500);
    } else if (n === 2) {
      if (NS.audio && NS.audio.bgm) NS.audio.bgm('chase');
      setTask('act_cage', '第二幕：躲开暴怒小丑与飘移讲师，冲向后仓铁笼拿武器！', true);
      if (host && host.sub) host.sub(Story.acts[2].tip, false, 5000);
      if (NS.voice) NS.voice.say('clown_chase_1', { prio: 3, force: true });
      var tk2 = [];
      ensureEnemyReady('clown', { taken: tk2 });
      ensureEnemyReady('lecturer', { taken: tk2 });
      if (host && host.flickerLights) host.flickerLights(5);
    } else if (n === 3) {
      if (NS.audio && NS.audio.bgm) NS.audio.bgm(st.hasGun ? 'armed' : 'chase');
      setTask('act_cage', '第三幕：拾取 M870 散弹枪，回收银区找老板对质', true);
      if (NS.voice) NS.voice.say('rk_cage_hint', { prio: 3, force: true });
      if (host && host.sub) host.sub(Story.acts[3].tip, false, 5000);
    } else if (n === 4) {
      startBoss(1);
    } else if (n === 5) {
      if (NS.audio && NS.audio.bgm) NS.audio.bgm('escape');
      st.hasKey = true;
        setTask('act_escape', '第五幕：到正门按 E 一脚踹开并骑上小电驴跑路！', true);
      if (NS.voice) NS.voice.say('rk_escape', { prio: 3, force: true });
      if (host && host.sub) host.sub(Story.acts[5].tip, false, 6000);
    }
    syncHud();
  }

  /* 敌人刷新点：区域表与刷新池都读同一份地图数据（NS.marketData.zones / .spawns），这里不写死任何坐标。
     opts.zone 指定从哪个区域的刷新池里挑（不指定就按玩家此刻所在的区域），
     opts.taken 是这一批已经占用的点，保证同一批敌人不会叠在一起。 */
  function pickSpawn(opts) {
    var M = NS.marketData || {}, S = M.spawns || {};
    var h = host; if (!h || !h.P) return null;
    var px = h.P.x, pz = h.P.z, taken = (opts && opts.taken) || [];
    var zid = (opts && opts.zone) || (M.zoneAt ? (M.zoneAt(px, pz) || {}).id : null);
    var cands = (S[zid] || []).concat(S.store || []);
    var best = null, bs = 1e9, far = null, fd = -1;
    cands.forEach(function (c) {
      var d = Math.hypot(c[0] - px, c[1] - pz);
      if (d > fd) { fd = d; far = c; }
      for (var i = 0; i < taken.length; i++) if (Math.hypot(c[0] - taken[i][0], c[1] - taken[i][1]) < 3) return;
      var score = d < 6 ? 100 + (6 - d) : Math.abs(d - 11);          // 贴脸的罚分，优先 6~16m
      if (score < bs) { bs = score; best = c; }
    });
    return best || far;
  }
  function ensureEnemyReady(id, opts) {
    if (!NS.npc) return null;
    var a = NS.npc.get(id);
    if (a) NS.npc.despawn(id);
    var sp = pickSpawn(opts);
    if (!sp) return null;
    if (opts && opts.taken) opts.taken.push(sp);
    a = NS.npc.spawn(id, { x: sp[0], z: sp[1], yaw: 0 });
    if (a) a.modeOwned = true;
    return a;
  }

  /* ================= Boss 战核心 ================= */
  function startBoss(scale) {
    var s = scale || 1;
    st.boss.on = true;
    st.boss.phase = 1;
    st.boss.maxHp = Math.round(420 * s);
    st.boss.hp = st.boss.maxHp;
    st.boss.slime = 0;
    st.boss.shield = false;
    st.boss.shockCd = 5.0;
    st.boss.throwCd = 5.0;
    st.boss.stunUntil = 0;
    st.boss.weakUntil = 0;
    st.boss.surrendered = false;
    st.boss.spawnedKey = false;
    delTask('act_cage');
    setTask('act_boss', '第四幕：击败胖小丑老板！（P1/3）', true);
    if (NS.audio && NS.audio.bgm) NS.audio.bgm('boss');
    var tkB = [];
    ensureEnemyReady('clown', { zone: 'promo', taken: tkB });       // Boss 站在卖场中央促销广场（bossArena）
    ensureEnemyReady('lecturer', { zone: 'promo', taken: tkB });
    if (NS.voice) NS.voice.say('clown_boss_p1', { prio: 4, force: true });
    if (host && host.sub) host.sub('Boss 战开始！小丑摇来了轮椅讲师！注意走位喷他一脸过期牛奶！', false, 5000);
    syncHud();
  }

  function enterBossPhase(p) {
    if (st.boss.phase === p) return;
    st.boss.phase = p;
    if (p === 2) {
      st.boss.shield = true;
      st.boss.shockCd = 3.0;
      setTask('act_boss', 'Boss P2：掀翻67大碗面破除减伤领域！', true);
      if (NS.market && NS.market.startDomain) NS.market.startDomain(true);
      if (NS.voice) NS.voice.say('clown_boss_p2', { prio: 4, force: true });
      if (host && host.sub) host.sub('67餐厅领域展开！躲开大喇叭冲击波，去按 E 掀翻大碗面破盾！', false, 5500);
    } else if (p === 3) {
      st.boss.shield = false;
      if (NS.market && NS.market.domainOn()) NS.market.applyDomain(null);
      setTask('act_boss', 'Boss P3：红温狂暴！补上最后一击让他交钥匙！', true);
      if (NS.voice) NS.voice.say('clown_boss_p3', { prio: 4, force: true });
      if (host && host.sub) host.sub('小丑老板彻底红温！讲师与保安一起压上，趁机连喷！', false, 5000);
      if (host && host.startGuardAssist) host.startGuardAssist();
    }
    syncHud();
  }

  function finishBoss() {
    if (st.boss.surrendered) return;
    st.boss.surrendered = true;
    st.boss.on = false;
    st.boss.shield = false;
    bossProjectiles.forEach(function (bp) { NS.disposeModel(bp.mesh); });
    bossProjectiles = [];
    if (host && host.endHunt) host.endHunt();
    if (NS.market && NS.market.domainOn()) NS.market.applyDomain(null);
    if (host && host.setSpeed && !(NS.net && NS.net.inMatch())) {
      host.setSpeed(0.32);
      host.after(0.48, function () { host.setSpeed(1); });
    }
    var c = NS.npc && NS.npc.get('clown');
    if (c) {
      c.pose = 'slip';
      c.stunUntil = (host ? host.now() : 0) + 999;
    }
    var l = NS.npc && NS.npc.get('lecturer');
    if (l) { l.slipUntil = (host ? host.now() : 0) + 15; }
    if (NS.voice) NS.voice.say('clown_surrender', { prio: 5, force: true });
    if (NS.Rocket && NS.Rocket.giveSnacks) NS.Rocket.giveSnacks(5, 'Boss胜利');
    st.stats.snacksEarned += 5;

    if (st.mode === 'endless') {
      st.endless.kills++;
      st.endless.score += 500;
      if (host && host.toast) host.toast('击败波次 Boss！+5 包棍母辣条！');
      openEndlessShop();
    } else {
      setAct(5);
    }
    syncHud();
  }

  /* ================= 武器命中分发 ================= */
  function onWeaponHitEnemy(id, hit) {
    if (!NS.npc) return null;
    var a = NS.npc.get(id);
    if (!a) return null;
    if (!hit.remotePlayer) {
      st.stats.hits++;
      if (hit.sausage) st.stats.sausageHits++;
    }
    NS.npc.hitAgent(a, hit);

    if (id === 'clown' && st.boss.on && !st.boss.surrendered) {
      var nowT = host ? host.now() : 0;
      var mul = st.boss.shield ? 0.45 : (nowT < st.boss.weakUntil ? 2.0 : 1.0);
      var dmg = (hit.damage || 12) * mul;
      st.boss.hp = Math.max(0, st.boss.hp - dmg);
      st.boss.slime = Math.min(1, st.boss.slime + (hit.slime || 0.08));
      if (st.boss.slime >= 1.0) {
        st.boss.slime = 0;
        st.boss.hp = Math.max(0, st.boss.hp - 25);
        st.boss.stunUntil = (host ? host.now() : 0) + 2.5;
        if (host && host.toast) host.toast('Boss 粘液打滑摔倒！僵直 2.5 秒！');
      }
      var ratio = st.boss.hp / st.boss.maxHp;
      if (ratio <= 0) { finishBoss(); }
      else if (ratio <= 0.34 && st.boss.phase < 3) { enterBossPhase(3); }
      else if (ratio <= 0.67 && st.boss.phase < 2) { enterBossPhase(2); }
      syncHud();
      return { type: 'boss', label: nowT < st.boss.weakUntil ? '破防暴击!' : '粘液轰Boss!' };
    }

    if (st.mode === 'endless' && (id === 'lecturer' || id === 'poodle')) {
      a.hp = (a.hp || 60) - (hit.damage || 15);
      if (a.hp <= 0) {
        a.hp = 60;
        a.stunUntil = (host ? host.now() : 0) + 5;
        st.endless.kills++;
        st.endless.score += 100;
        if (NS.Rocket && NS.Rocket.giveSnacks) NS.Rocket.giveSnacks(1, '击倒追兵');
        st.stats.snacksEarned += 1;
      }
    }
    return { type: 'enemy' };
  }

  function tickClown(a, w, dt, moveTo, N) {
    if (!st.active) return false;
    var nowT = w.time;
    if (nowT < st.boss.stunUntil || st.boss.surrendered) {
      a.pose = 'slip'; a.speed = 0;
      return false;
    }
    var target = N.targetNear ? N.targetNear(a.x, a.z) : { id: 'mj', x: w.P.x, z: w.P.z };
    if (!target) { a.pose = 'idle'; return false; }

    var spd = 2.4;
    if (st.boss.on) {
      spd = st.boss.phase === 3 ? 3.55 : (st.boss.phase === 2 ? 2.75 : 2.95);
      if (st.endless.affix && st.endless.affix.id === 'nitro') spd *= 1.12;
    } else if (st.act === 2 || st.act === 3) {
      spd = 2.85;
    }

    moveTo(a, target.x, target.z, spd, dt);
    a.pose = 'chase'; a.alert = true;

    // 阶段 1/2/3 大喇叭音波攻击 + 阶段 3 抛掷巨型奶罐红肠弹
    if (st.boss.on) {
      st.boss.shockCd -= dt;
      if (st.boss.shockCd <= 0) {
        st.boss.shockCd = st.boss.phase === 3 ? 5.5 : (st.boss.phase === 2 ? 7.0 : 9.0);
        spawnShockwave(a.x, a.z);
        host.playersList().forEach(function (p) {
          var dp = Math.hypot(p.x - a.x, p.z - a.z);
          if (p.downed || dp >= 7.5) return;
          var scale = 6.5 / Math.max(0.5, dp);
          host.damageTarget(p.id, 'clown', 15, (p.x - a.x) * scale, (p.z - a.z) * scale, false);
        });
      }
      if (st.boss.phase >= 3 && host && host.THREE && host.scene) {
        st.boss.throwCd -= dt;
        if (st.boss.throwCd <= 0) {
          st.boss.throwCd = 5.0;
          var pm = new host.THREE.Mesh(new host.THREE.SphereGeometry(0.18, 10, 8), new host.THREE.MeshBasicMaterial({ color: 0xfff8e6 }));
          pm.position.set(a.x, 1.3, a.z);
          host.scene.add(pm);
          var dxP = target.x - a.x, dzP = target.z - a.z, lenP = Math.max(1, Math.hypot(dxP, dzP));
          bossProjectiles.push({ mesh: pm, vx: dxP / lenP * 11, vy: 4.5, vz: dzP / lenP * 11, life: 2.4 });
        }
      }
    }

    var grabD = Math.hypot(target.x - a.x, target.z - a.z);
    if (grabD < 1.25 && !target.hidden && !target.downed) {
      var scale = 5 / Math.max(0.3, grabD);
      host.damageTarget(target.id, 'clown', 25, (target.x - a.x) * scale, (target.z - a.z) * scale, true);
    }
    return false;
  }

  /* ================= 铁笼解锁、拾取 M870、冷柜补给 ================= */
  function openCage() {
    if (st.cageOpen) return;
    st.cageOpen = true;
    var W = host && host.W;
    if (W && W.cageDoor) {
      W.cageDoor.open = true;
      if (W.cageDoor.lock) W.cageDoor.lock.visible = false;
    }
    if (NS.audio && NS.audio.doorKick) NS.audio.doorKick();
    if (host && host.toast) host.toast('铁笼门撬开了！快拾取里面的 M870 散弹枪！');
    if (!isGuest() && st.mode !== 'endless' && st.act < 3) setAct(3);
  }

  function pickupGun() {
    if (st.hasGun) return;
    st.hasGun = true;
    var W = host && host.W;
    if (W && W.gunPickup) W.gunPickup.visible = false;
    if (NS.weapons) NS.weapons.unlock('shotgun');
    if (NS.audio) {
      if (NS.audio.shotgunPump) NS.audio.shotgunPump();
      /* 拿到枪的那一刻把「被追」的压抑整个换掉：音乐换成推进感，心跳和低频压迫退场 */
      if (NS.audio.bgm && !isGuest() && st.mode !== 'endless' && !st.boss.on) NS.audio.bgm('armed');
      if (NS.audio.setHeart) NS.audio.setHeart(0);
      if (NS.audio.setDread) NS.audio.setDread(0);
    }
    if (host && host.toast) host.toast('获得 M870 过期牛奶喷！左键开火 · R换弹 · B表情');
    if (!isGuest()) {
      if (st.mode !== 'endless' && st.act < 3) setAct(3);
      if (st.night) host.saveNight();
      if (st.mode === 'story') host.checkpoint();
    }
  }

  function canOpenCage() {
    return !st.cageOpen && (st.mode === 'endless' || st.act === 2 || st.act === 3);
  }

  function evaluateStoryTransitions(ctx) {
    if (ctx.mode === 'nights') return ctx.day === 7 && ctx.active && ctx.act === 3 && ctx.playerZone === 'cashier' &&
      ctx.hasGun && !ctx.bossOrDomainActive && ctx.storyFlags.challenged ? 4 : 0;
    if (ctx.mode !== 'story' || !ctx.active || ctx.day !== 1 || !ctx.tutorialDone) return 0;
    /* 汇报只看「两件活干完没有」——目标栏写的就是这一句，不该再藏一条「必须干满 12 分钟」的时间门槛，
       否则玩家会站在办公室里不知道该干什么。 */
    var canReport = ctx.requiredTasksCompleted || ctx.bossMood >= 24 || ctx.shiftMin >= 360;
    if (ctx.act === 1 && ctx.playerZone === 'office' && canReport && !ctx.activeThreat && ctx.storyFlags.reported) return 2;
    if (ctx.act === 3 && ctx.playerZone === 'cashier' && ctx.hasGun && !ctx.bossOrDomainActive && ctx.storyFlags.challenged) return 4;
    return 0;
  }

  function storyContext(zone, action) {
    var G = host.G, market = NS.market;
    var bossOrDomainActive = st.boss.on || market.domainOn();
    var storyFlags = {};
    storyFlags[action] = true;
    return {
      mode: st.mode, act: st.act, active: st.active && !st.finished && !G.over && !(G.hunt && G.hunt.exec),
      day: NS.time.state.day, shiftMin: G.min, tutorialDone: G.flags.tutorialDone !== false,
      requiredTasksCompleted: market.workDone() >= 2, bossMood: market.bossMood(), playerZone: zone,
      activeThreat: !!(G.hunt || G.invHunt || bossOrDomainActive), bossOrDomainActive: bossOrDomainActive,
      hasGun: st.hasGun, storyFlags: storyFlags
    };
  }

  function reportReady() {
    return st.act === 1 && evaluateStoryTransitions(storyContext('office', 'reported')) === 2;
  }

  function canReportStory(pos) {
    pos = pos || host.P;
    return st.act === 1 && (isGuest() ? guestCanReport : reportReady()) &&
      Math.hypot(pos.x - reportDesk.x, pos.z - reportDesk.z) <= REPORT_RANGE &&
      NS.nav.isInZone(pos.x, pos.z, 'office');
  }

  function tryReportStory(pos) {
    if (isGuest() || !canReportStory(pos)) return false;
    host.G.flags.reported = true;
    setAct(2);
    return true;
  }

  function canChallengeBoss(pos) {
    pos = pos || host.P;
    return st.act === 3 && Math.hypot(pos.x - register.x, pos.z - register.z) <= CHALLENGE_RANGE &&
      evaluateStoryTransitions(storyContext('cashier', 'challenged')) === 4;
  }

  function tryChallengeBoss(pos) {
    if (isGuest() || !canChallengeBoss(pos)) return false;
    host.G.flags.challenged = true;
    host.endStoryHunts();
    setAct(4);
    return true;
  }

  function bindStoryInteraction(pos, range, label, kind, ready, attempt) {
    host.addInt({
      pos: pos, range: range, angle: 0.85, prio: 5,
      enabled: ready, label: function () { return label; },
      act: function () {
        if (isGuest()) { if (ready()) NS.net.sendInteract(kind); }
        else attempt();
      }
    });
  }

  /* ================= 正门踢开 & 电驴跑路 ================= */
  function kickDoor() {
    if (st.doorKicked) return;
    st.doorKicked = true;
    var W = host && host.W;
    if (W && W.frontDoor) {
      W.frontDoor.locked = false;
      W.frontDoor.open = true;
    }
    if (NS.audio && NS.audio.doorKick) NS.audio.doorKick();
    if (host && host.toast) host.toast('一脚踹飞67超市正门！门外小电驴已通电！');
  }

  function mountScooter() {
    if (st.scooterOn || st.finished) return;
    if (!st.hasKey) {
      if (host && host.toast) host.toast('先取得撤离资格，再启动小电驴！');
      return;
    }
    if (!st.doorKicked) kickDoor();
    st.scooterOn = true;
    st.scooterDist = 0;
    st.scooterSpeed = 5.5;
    st.scooterSteer = 0;
    showScooter();
    if (!isGuest() && host.lock) host.lock();
  }

  function showScooter() {
    var W = host && host.W;
    var isMp = NS.net && NS.net.isActive && NS.net.isActive() && NS.net.peerCount() > 0;
    if (W && W.scooter && W.scooter.cart) {
      W.scooter.cart.visible = isMp;
      if (W.scooter.headLight) W.scooter.headLight.intensity = 2.2;
      if (W.scooter.lamp && W.scooter.lamp.color) W.scooter.lamp.color.setHex(0xfff6cf);
      // 生成 3D 玩家骑手模型跨坐在电瓶车上（随自选皮肤动态呈现！）
      if (!riderMesh && NS.playerSkins && NS.playerSkins.buildModel) {
        riderMesh = NS.playerSkins.buildModel();
        if (riderMesh && riderMesh.group) {
          riderMesh.group.position.set(-0.22, 0.25, 0);
          riderMesh.group.rotation.y = Math.PI / 2;
          W.scooter.group.add(riderMesh.group);
        }
      }
      if (riderMesh && riderMesh.group) riderMesh.group.visible = true;
      // 刷新公路障碍物纸箱
      scooterObstacles.forEach(function (o) { NS.disposeModel(o.mesh); });
      scooterObstacles = [];
      if (host && host.THREE && host.scene) {
        [14, 21, 28, 33].forEach(function (oz, idx) {
          var ox = (idx % 2 === 0 ? -2.9 : -1.6);
          var om = new host.THREE.Mesh(new host.THREE.BoxGeometry(0.65, 0.55, 0.65), NS.lam({ color: 0xc29356 }));
          om.position.set(ox, 0.28, oz);
          host.scene.add(om);
          scooterObstacles.push({ mesh: om, x: ox, z: oz, hit: false });
        });
      }
    }
    if (isGuest()) host.P.yaw = 0;
    if (NS.audio && NS.audio.bgm) NS.audio.bgm('escape');
    if (NS.audio && NS.audio.scooterHorn) NS.audio.scooterHorn();
    if (host && host.sub) {
      host.sub(isMp ? '全员发车！A/D转向 · 空格狂按喇叭！购物车队友朝后喷奶掩护！' : '小电驴狂飙冲刺！W加速 · A/D避障 · V切第三人称追尾 · 空格按喇叭！', false, 6500);
    }
    syncHud();
  }

  function updateScooter(dt) {
    if (!st.scooterOn || st.finished || !host) return;
    var keys = host.getKeys();
    var steerInput = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    var guest = isGuest();
    var boost = keys.KeyW ? 1.4 : (keys.KeyS ? 0.6 : 1.0);
    if (!guest) {
      var steerBlend = 1 - Math.exp(-4.5 * dt);
      st.scooterSteer += (steerInput * 0.9 - st.scooterSteer) * steerBlend;
      st.scooterSpeed = 6.2 * boost;
      st.scooterDist = Math.min(32, st.scooterDist + st.scooterSpeed * dt);
    }

    var W = host.W;
    if (W && W.scooter) {
      var sc = W.scooter;
      var zPos = sc.home.z + st.scooterDist;
      var xPos = sc.home.x + st.scooterSteer * 2.1;
      sc.group.position.set(xPos, sc.home.y, zPos);
      sc.group.rotation.y = -Math.PI / 2 - st.scooterSteer * 0.22; // 车头朝 +Z 狂飙
      if (sc.wheelF) sc.wheelF.rotation.x += st.scooterSpeed * dt * 2.5;
      if (sc.wheelR) sc.wheelR.rotation.x += st.scooterSpeed * dt * 2.5;
      if (sc.handle) sc.handle.rotation.y = -st.scooterSteer * 0.45;
      if (riderMesh && riderMesh.animate) riderMesh.animate(dt, { pose: 'ride', speed: 0 });
      if (!guest) {
        host.P.x = xPos;
        host.P.z = zPos;
        host.P.yaw = Math.PI - st.scooterSteer * 0.22;
      } else {
        host.P.x = xPos;
        host.P.z = zPos - 1.55;
      }
      // 障碍箱碰撞微颠簸
      for (var oi = 0; oi < scooterObstacles.length; oi++) {
        var ob = scooterObstacles[oi];
        if (!ob.hit && Math.hypot(ob.x - xPos, ob.z - zPos) < 0.95) {
          ob.hit = true;
          ob.mesh.position.y += 0.9;
          if (host.G) host.G.shake = 0.25;
          if (NS.audio && NS.audio.doorKick) NS.audio.doorKick();
        }
      }
      // 追尾动感视角 vs 车把第一人称（按 V 切换）
      if (host.camera) {
        var tgtFov = st.scooterSpeed > 7 ? 84 : 74;
        if (Math.abs(host.camera.fov - tgtFov) > 0.2) {
          host.camera.fov += (tgtFov - host.camera.fov) * Math.min(1, dt * 8);
          host.camera.updateProjectionMatrix();
        }
        if (guest) {
          host.camera.position.set(host.P.x, 1.38, host.P.z);
          host.camera.rotation.set(host.P.pitch, host.P.yaw, 0);
        } else if (st.scooterCam === 'chase') {
          if (riderMesh && riderMesh.group) riderMesh.group.visible = true;
          host.camera.position.set(xPos - st.scooterSteer * 0.6, 2.05, zPos - 3.8);
          host.camera.lookAt(xPos, 1.05, zPos + 5.0);
        } else {
          if (riderMesh && riderMesh.group) riderMesh.group.visible = false;
          host.camera.position.set(xPos, 1.38, zPos + 0.15);
          host.camera.rotation.set(host.P.pitch || -0.05, host.P.yaw, 0);
        }
        host.camera.updateMatrixWorld();
      }
      // 背后彩蛋演出：小丑和讲师从正门追出踩奶滑倒叠罗汉！
      var c = NS.npc && NS.npc.get('clown');
      var l = NS.npc && NS.npc.get('lecturer');
      if (!guest && c && st.scooterDist > 2 && st.scooterDist < 26) {
        c.x = xPos - 0.55; c.z = Math.max(8.2, zPos - 5.2); c.pose = 'slip';
      }
      if (!guest && l && st.scooterDist > 2 && st.scooterDist < 26) {
        l.x = xPos + 0.65; l.z = Math.max(8.6, zPos - 4.5); l.yaw += dt * 11; l.pose = 'drift';
      }
    }

    st.scooterEngineT -= dt;
    if (st.scooterEngineT <= 0) {
      st.scooterEngineT = 0.14;
      if (NS.audio && NS.audio.scooterEngine) NS.audio.scooterEngine(boost - 0.3);
    }
    syncHud();

    if (!guest && st.scooterDist >= 32) {
      finishEscape();
    }
  }

  function finishEscape() {
    if (st.finished) return;
    st.finished = true;
    st.scooterOn = false;
    if (NS.net) NS.net.publishState();
    syncHud();
    showAwards();
  }

  function showAwards() {
    var el = $('awards');
    if (!el) return;
    var list = [
      { title: '粘液大师', name: (NS.net && NS.net.localName ? NS.net.localName() : 'MJ'), val: '命中 ' + st.stats.hits + ' 次 · 出手 ' + st.stats.shots + ' 次' },
      { title: '狂飙车神', name: '小电驴驾驶员', val: '安全甩开Boss与讲师' },
      { title: '全场最佳整活', name: st.stats.milkFaceCount > 0 ? '友军痛击王' : (st.stats.sausageHits > 0 ? '红肠重炮手' : '超级摸鱼侠'), val: '赚得 ' + st.stats.snacksEarned + ' 包辣条' }
    ];
    if (NS.net && NS.net.isActive && NS.net.isActive() && NS.net.players) {
      var ps = NS.net.players();
      if (ps.length > 1) {
        list[1] = { title: '铁血拉人侠', name: ps[1].name || '蜘蛛侠队友', val: '救起次数 ' + st.stats.rescues };
      }
    }
    var box = $('awards-list');
    if (box) {
      box.replaceChildren();
      list.forEach(function (it, idx) {
        var card = document.createElement('div');
        card.className = 'award-card';
        ['rank', 'name', 'val'].forEach(function (part, i) {
          var row = document.createElement('div');
          row.className = 'award-' + part;
          row.textContent = ['NO.' + (idx + 1) + ' · ' + it.title, it.name, it.val][i];
          card.appendChild(row);
        });
        box.appendChild(card);
      });
    }
    if (st.mode === 'endless') {
      try {
        var bestW = Math.max(Number(localStorage.getItem('nightshift.bestWave') || 0), st.endless.wave);
        var bestS = Math.max(Number(localStorage.getItem('nightshift.bestScore') || 0), st.endless.score);
        localStorage.setItem('nightshift.bestWave', String(bestW));
        localStorage.setItem('nightshift.bestScore', String(bestS));
      } catch (e) {}
    }
    var sub = $('awards-sub');
    if (sub) {
      sub.textContent = st.mode === 'endless'
        ? ('无尽模式第 ' + st.endless.wave + ' 波全员成功撤离！总分 ' + st.endless.score)
        : '67超市今夜彻底放飞！全员骑着小电驴圆满跑路！';
    }
    el.classList.add('show');
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /* ================= 无尽模式：波次、词条与 20s 火箭黑市 ================= */
  function rollAffix() {
    var list = Story.affixes || [];
    if (!list.length) return null;
    var pick = list[(Math.random() * list.length) | 0];
    st.endless.affix = pick;
    var card = $('affix-card');
    if (card) {
      var an = $('affix-name'), ad = $('affix-desc');
      if (an) an.textContent = '本波词条：' + pick.name;
      if (ad) ad.textContent = pick.desc;
      card.classList.add('show');
      setTimeout(function () { card.classList.remove('show'); }, 4500);
    }
    if (host && host.toast) host.toast('词条生效：' + pick.name);
    if (NS.Rocket && NS.Rocket.giveSnacks && pick.id === 'sale') {
      NS.Rocket.giveSnacks(4, '67大促销');
      st.stats.snacksEarned += 4;
    }
    if (NS.weapons && NS.weapons.state) {
      var ws = NS.weapons.state();
      if (pick.id === 'infinite') {
        ws.infiniteAmmo = true;
        ws.recoilMul = 2.0;
        NS.weapons.supply('奶弹管够');
      } else {
        ws.infiniteAmmo = false;
        ws.recoilMul = 1.0;
      }
      if (ws && pick.id === 'thanos' && ws.mag > 2) {
        ws.mag = Math.max(1, ws.mag - 2);
        NS.weapons.syncHud();
      }
    }
    return pick;
  }

  function startEndlessWave(w) {
    if (NS.npc) NS.npc.list().forEach(function (a) { if (a.modeOwned) NS.npc.despawn(a.id); });
    st.boss.surrendered = false;
    st.boss.stunUntil = 0;
    st.endless.wave = w;
    st.endless.phase = 'combat';
    st.endless.left = 75;
    rollAffix();
    if (!st.hasGun) { openCage(); pickupGun(); }
    var isBossWave = (w % 3) === 0;
    if (isBossWave) {
      startBoss(1 + (w / 3 - 1) * 0.45);
    } else {
      if (NS.audio && NS.audio.bgm) NS.audio.bgm('chase');
      var tkW = [];
      ensureEnemyReady('lecturer', { taken: tkW });
      ensureEnemyReady('poodle', { taken: tkW });
      ensureEnemyReady('clown', { taken: tkW });
    }
    syncHud();
    host.checkpoint();
  }

  function openEndlessShop() {
    st.endless.phase = 'shop';
    if (NS.npc) NS.npc.list().forEach(function (a) { if (a.modeOwned) { a.active = false; a.visible = false; if (a.model) a.model.group.visible = false; } });
    st.endless.left = 20;
    if (NS.audio && NS.audio.bgm) NS.audio.bgm('shift');
    if (NS.voice) NS.voice.say('rk_market_open', { prio: 3, force: true });
    renderShop();
    var el = $('shop');
    if (el) el.classList.add('show');
    if (document.pointerLockElement) document.exitPointerLock();
    syncHud();
  }

  function renderShop() {
    var box = $('shop-items');
    if (!box) return;
    var snacks = NS.Rocket && NS.Rocket.state ? (NS.Rocket.state().snacks || 0) : 0;
    var bal = $('shop-snacks');
    if (bal) bal.textContent = '当前棍母辣条：' + snacks + ' 包';
    var items = Story.shopItems || [];
    box.replaceChildren();
    items.forEach(function (it) {
      var row = document.createElement('div'), details = document.createElement('div');
      var name = document.createElement('b'), desc = document.createElement('div');
      var btn = document.createElement('button');
      row.className = 'shop-item';
      name.textContent = it.name;
      desc.className = 'shop-desc';
      desc.textContent = it.desc;
      btn.className = 'btn shop-buy';
      btn.dataset.id = it.id;
      btn.disabled = snacks < it.cost;
      btn.textContent = it.cost + ' 包兑换';
      btn.addEventListener('click', function () { buyShopItem(it.id); });
      details.append(name, desc);
      row.append(details, btn);
      box.appendChild(row);
    });
  }

  function buyShopItem(itemId) {
    var items = Story.shopItems || [], item = null;
    for (var i = 0; i < items.length; i++) if (items[i].id === itemId) item = items[i];
    if (!item) return;
    if (!NS.market || !NS.market.spend(item.cost, 'shop:' + itemId)) {
      if (host && host.toast) host.toast('棍母辣条不够！');
      return;
    }
    if (NS.audio && NS.audio.shotgunLoad) NS.audio.shotgunLoad();
    if (itemId === 'ammo' && NS.weapons) NS.weapons.supply('黑市');
    else if (itemId === 'upgrade' && NS.weapons) {
      var ws = NS.weapons.state();
      if (ws) { ws.magBonus = (ws.magBonus || 0) + 2; ws.mag = ws.mag + 2; ws.reloadSpeedMul = (ws.reloadSpeedMul || 1) + 0.3; NS.weapons.syncHud(); }
    }
    else if (itemId === 'super' && NS.weapons) NS.weapons.unlock('super_milk');
    else if (itemId === 'sausage' && NS.weapons) NS.weapons.unlock('sausage_cannon');
    else if (itemId === 'mop' && NS.weapons) NS.weapons.unlock('mop_melee');
    else if (itemId === 'trap' && NS.weapons) {
      var wtp = NS.weapons.state();
      if (wtp) { wtp.trapsLeft = (wtp.trapsLeft || 0) + 2; NS.weapons.syncHud(); }
      NS.weapons.placeTrap();
    }
    else if (itemId === 'shoes') st.buffs.speedMul = Math.min(1.6, st.buffs.speedMul + 0.16);
    else if (itemId === 'heal') {
      st.buffs.armor += 1;
      if (host && host.healSelf) host.healSelf();
    }
    if (host && host.toast) host.toast('黑市成交：' + item.name);
    renderShop();
  }

  function closeShopToExtract() {
    if (st.endless.phase !== 'shop') return;
    var el = $('shop'); if (el) el.classList.remove('show');
    st.endless.phase = 'extract';
    st.endless.left = 15;
    var ex = $('extract'); if (ex) ex.classList.add('show');
    syncHud();
  }

  function chooseExtract(stay) {
    if (st.endless.phase !== 'extract' || st.scooterOn) return;
    var ex = $('extract'); if (ex) ex.classList.remove('show');
    if (stay) {
      startEndlessWave(st.endless.wave + 1);
      if (host && host.lock) host.lock();
    } else {
      st.hasKey = true;
      kickDoor();
      mountScooter();
    }
  }

  /* ================= 公共生命周期 ================= */
  function start(modeName, run) {
    reset();
    st.active = true;
    st.mode = modeName === 'nights' ? 'nights' : modeName === 'endless' ? 'endless' : 'story';
    if (st.mode === 'nights') {
      if (!run) NS.market.earn(2, '入职补贴', 'v6:sign');
      nights.begin(run); syncHud(); return;
    }
    if (NS.Rocket && NS.Rocket.giveSnacks) {
      var cur = NS.Rocket.state ? NS.Rocket.state().snacks : 0;
      if (cur < 4) NS.Rocket.giveSnacks(4 - cur, '开局启动资金');
    }
    if (st.mode === 'endless') {
      startEndlessWave(1);
    } else {
      setAct(1);
    }
    syncHud();
  }

  function reset() {
    if (nights) nights.reset();
    Object.assign(st, JSON.parse(initialState));
    guestCanReport = false;
    if (host && host.setSpeed) host.setSpeed(1);
    if (NS.npc) NS.npc.list().forEach(function (a) { if (a.modeOwned) NS.npc.despawn(a.id); });
    shockRings.forEach(function (sr) { NS.disposeModel(sr.mesh); });
    shockRings = [];
    bossProjectiles.forEach(function (bp) { NS.disposeModel(bp.mesh); });
    bossProjectiles = [];
    scooterObstacles.forEach(function (ob) { NS.disposeModel(ob.mesh); });
    scooterObstacles = [];
    if (riderMesh && riderMesh.group) NS.disposeModel(riderMesh.group);
    riderMesh = null;
    var W = host && host.W;
    if (W && W.frontDoor) { W.frontDoor.open = false; W.frontDoor.a = 0; W.frontDoor.locked = true; }
    if (W && W.cageDoor) { W.cageDoor.open = false; W.cageDoor.a = 0; if (W.cageDoor.lock) W.cageDoor.lock.visible = true; }
    if (W && W.gunPickup) W.gunPickup.visible = true;
    if (W && W.scooter) {
      W.scooter.group.position.set(W.scooter.home.x, W.scooter.home.y, W.scooter.home.z);
      W.scooter.group.rotation.y = W.scooter.home.yaw;
      if (W.scooter.headLight) W.scooter.headLight.intensity = 0;
      if (W.scooter.cart) W.scooter.cart.visible = false;
    }
    ['boss-hud', 'wave-hud', 'scooter-hud', 'hp-hud', 'key-nav', 'shop', 'extract', 'awards', 'affix-card'].forEach(function (id) {
      var el = $(id); if (el) el.classList.remove('show');
    });
    if (NS.weapons) NS.weapons.reset();
    if (NS.audio && NS.audio.bgm) NS.audio.bgm('off');
  }

  function update(dt, storyDt) {
    if (!st.active || st.finished) return;
    if (st.night) nights.tick();
    if (isGuest()) {
      if (st.scooterOn) updateScooter(dt);
      return;
    }
    st.actT += storyDt === undefined ? dt : storyDt;
    updateShockwaves(dt);
    // Boss 第 3 阶段抛掷奶罐弹轨迹与命中判定
    for (var pi = bossProjectiles.length - 1; pi >= 0; pi--) {
      var bp = bossProjectiles[pi];
      bp.life -= dt; bp.vy -= 9.8 * dt;
      bp.mesh.position.x += bp.vx * dt;
      bp.mesh.position.y += bp.vy * dt;
      bp.mesh.position.z += bp.vz * dt;
      var impact = bp.mesh.position.y < 1.9 && host.playersList().find(function (p) {
        return !p.downed && Math.hypot(bp.mesh.position.x - p.x, bp.mesh.position.z - p.z) < 1.1;
      });
      if (impact) host.damageTarget(impact.id, 'clown', 20, 0, 0, true);
      if (impact || bp.life <= 0 || bp.mesh.position.y <= 0.1) {
        NS.disposeModel(bp.mesh); bossProjectiles.splice(pi, 1);
      }
    }
    // 躲藏时缓慢回喘回血（最高回至 60 HP）
    if (host && host.playerHidden && host.playerHidden() && st.hp > 0 && st.hp < 60) {
      st.hp = Math.min(60, st.hp + dt * 4);
    }
    if (st.scooterOn) { updateScooter(dt); return; }

    if (st.mode === 'endless') {
      if (st.endless.phase === 'combat') {
        st.endless.left -= dt;
        if (st.endless.left <= 0 && !st.boss.on) {
          openEndlessShop();
        }
      } else if (st.endless.phase === 'shop') {
        st.endless.left -= dt;
        var stt = $('shop-timer');
        if (stt) stt.textContent = Math.max(0, Math.ceil(st.endless.left)) + 's 后关闭黑市';
        if (st.endless.left <= 0) closeShopToExtract();
      } else if (st.endless.phase === 'extract') {
        st.endless.left -= dt;
        if (st.endless.left <= 0) chooseExtract(true);
      }
    }
    syncHud();
  }

  function bindShopButtons() {
    var skipBtn = $('shop-skip');
    if (skipBtn) skipBtn.onclick = closeShopToExtract;
    var exStay = $('extract-stay'), exGo = $('extract-go');
    if (exStay) exStay.onclick = function () { chooseExtract(true); };
    if (exGo) exGo.onclick = function () { chooseExtract(false); };
  }

  NS.modes = {
    init: function (h) {
      host = h; bindShopButtons();
      if (NS.attachNightMode) {
        nights = NS.attachNightMode(st,host,{setAct:setAct});
        NS.modes.nights = nights;
      }
      reportDesk = new host.THREE.Vector3().fromArray(NS.marketData.poi.bossDesk);
      register = host.W.poi.register;
      bindStoryInteraction(reportDesk, REPORT_RANGE, '<b>E</b> 向老板汇报夜班工作', 'report', canReportStory, tryReportStory);
      bindStoryInteraction(register, CHALLENGE_RANGE, '<b>E</b> 和胖小丑当面对质', 'challenge', canChallengeBoss, tryChallengeBoss);
    },
    start: start,
    reset: reset,
    update: update,
    setAct: setAct,
    evaluateStoryTransitions: evaluateStoryTransitions,
    canReportStory: canReportStory,
    tryReportStory: tryReportStory,
    canChallengeBoss: canChallengeBoss,
    tryChallengeBoss: tryChallengeBoss,
    openCage: function () { if (!isGuest()) openCage(); },
    canOpenCage: canOpenCage,
    tryOpenCage: function () { if (!isGuest() && canOpenCage()) openCage(); },
    pickupGun: function () { if (!isGuest() && st.cageOpen) pickupGun(); },
    kickDoor: function () { if (!isGuest()) kickDoor(); },
    mountScooter: function () { if (!isGuest()) mountScooter(); },
    finishEscape: finishEscape,
    showAwards: showAwards,
    onWeaponHitEnemy: onWeaponHitEnemy,
    tickClown: tickClown,
    buyShopItem: buyShopItem,
    chooseExtract: chooseExtract,
    closeShopToExtract: closeShopToExtract,
    startBoss: startBoss,
    finishBoss: finishBoss,
    onJobPaid: function (reward) { if (st.active && !isGuest()) st.stats.snacksEarned += reward; },
    onShotFired: function () { st.stats.shots++; },
    onMilkFaceHit: function () { st.stats.milkFaceCount++; },
    onRescueDone: function () { st.stats.rescues++; },
    onDomainBroken: function () {
      if (!st.boss.on || isGuest()) return;
      st.boss.shield = false;
      st.boss.slime = Math.min(1, st.boss.slime + 0.55);
      st.boss.hp = Math.max(0, st.boss.hp - 45);
      var tNow = host ? host.now() : 0;
      st.boss.stunUntil = tNow + 4.5;
      st.boss.weakUntil = tNow + 4.5; // 4.5s 双倍伤害破防期！
      if (st.boss.hp <= 0) finishBoss();
      else if (st.boss.hp / st.boss.maxHp <= 0.34) enterBossPhase(3);
      syncHud();
    },
    onDomainTimeout: function () {
      if (host && host.toast) host.toast('67餐厅惩罚！强行扣血并遭到糊脸！');
      damagePlayer(30, 'clown', true);
      enterBossPhase(3);
    },
    onLecturerBite: function (a, target) {
      if (target && target.id !== 'mj') { host.damageTarget(target.id, 'lecturer', 18); return; }
      damagePlayer(18, 'lecturer', false);
      if (NS.npcApi && NS.npcApi.slowPlayer) NS.npcApi.slowPlayer(0.55, 1.2);
    },
    damagePlayer: damagePlayer,
    healPlayer: healPlayer,
    toggleScooterCam: function () {
      st.scooterCam = st.scooterCam === 'chase' ? 'fp' : 'chase';
      if (host && host.toast) host.toast(st.scooterCam === 'chase' ? '电驴第三人称追尾视角' : '电驴车把第一人称视角');
    },
    damageBoss: function (n) {
      if (!st.boss.on) startBoss(1);
      return onWeaponHitEnemy('clown', { damage: n || 50, slime: 0.25, vx: 0, vz: 0 });
    },
    nextEndlessWave: function () {
      if (st.mode === 'endless') startEndlessWave(st.endless.wave + 1);
    },
    stunEnemies: function (dur) {
      var until = (host ? host.now() : 0) + (dur || 4);
      st.boss.stunUntil = Math.max(st.boss.stunUntil, until);
      if (host && host.toast) host.toast('强光震撼弹眩晕追兵 ' + Math.round(dur) + ' 秒！');
    },
    isActive: function () { return st.active; },
    clownControlled: function () { return st.active && (st.act >= 2 || st.boss.on || st.mode === 'endless'); },
    lecturerTurbo: function () {
      if (!st.active) return false;
      if (st.mode !== 'endless') return st.act === 2 || st.act === 4;
      return st.endless.phase === 'combat';
    },
    speedMul: function () {
      var m = st.buffs.speedMul;
      if (st.endless.affix && st.endless.affix.id === 'nitro') m *= 1.18;
      if (st.night && st.night.cargo.length) m *= st.run.flags.trolley ? 0.92 : 0.82;
      return m;
    },
    isBlackout: function () {
      return st.active && st.mode === 'endless' && st.endless.affix && st.endless.affix.id === 'blackout';
    },
    state: function () { return st; },
    panelOpen: panelOpen,
    save: function () { return JSON.parse(JSON.stringify(st)); },
    restore: function (saved) {
      Object.assign(st, saved);
      if (st.night) nights.refresh(true);
      var W = host.W;
      if (W.cageDoor) {
        W.cageDoor.open = st.cageOpen;
        if (W.cageDoor.lock) W.cageDoor.lock.visible = !st.cageOpen;
      }
      if (W.gunPickup) W.gunPickup.visible = !st.hasGun;
      if (W.frontDoor) W.frontDoor.locked = !st.doorKicked;
      if (st.scooterOn) showScooter();
      else if (st.mode === 'endless' && st.endless.phase !== 'combat') {
        var panel = $(st.endless.phase);
        if (panel) panel.classList.add('show');
        if (st.endless.phase === 'shop') renderShop();
      }
      if (NS.audio && NS.audio.bgm) {
        NS.audio.bgm(st.scooterOn || (st.mode !== 'endless' && st.act === 5) ? 'escape' :
          (st.boss.on ? 'boss' : (st.mode !== 'endless' ? (st.act === 1 ? 'shift' : st.hasGun ? 'armed' : 'chase') :
            (st.endless.phase === 'combat' ? 'chase' : 'shift'))));
      }
      syncHud();
    },
    snapshot: function () {
      return {
        active: st.active, mode: st.mode, run: st.run, night: st.night, act: st.act, cageOpen: st.cageOpen, hasGun: st.hasGun,
        canReport: isGuest() ? guestCanReport : reportReady(),
        hasKey: st.hasKey, doorKicked: st.doorKicked, scooterOn: st.scooterOn, scooterDist: st.scooterDist, scooterSteer: st.scooterSteer,
        scooterSpeed: st.scooterSpeed, finished: st.finished,
        boss: { on: st.boss.on, phase: st.boss.phase, hp: st.boss.hp, maxHp: st.boss.maxHp, slime: st.boss.slime, shield: st.boss.shield, surrendered: st.boss.surrendered },
        endless: { wave: st.endless.wave, phase: st.endless.phase, left: Math.round(st.endless.left), affix: st.endless.affix, score: st.endless.score }
      };
    },
    applySnapshot: function (snap) {
      if (!snap) return;
      var prevAct = st.act, prevBoss = st.boss.on, prevScooter = st.scooterOn;
      st.active = !!snap.active;
      st.mode = snap.mode || st.mode;
      st.run = snap.run || null;
      st.night = snap.night || null;
      st.act = snap.act || 1;
      guestCanReport = !!snap.canReport;
      if (snap.cageOpen && !st.cageOpen) openCage();
      if (snap.hasGun && !st.hasGun) pickupGun();
      st.hasKey = !!snap.hasKey;
      if (snap.doorKicked && !st.doorKicked) kickDoor();
      st.scooterOn = !!snap.scooterOn;
      st.scooterDist = snap.scooterDist || 0;
      st.scooterSteer = snap.scooterSteer || 0;
      st.scooterSpeed = snap.scooterSpeed || 0;
      if (snap.boss) {
        st.boss.on = !!snap.boss.on;
        st.boss.phase = snap.boss.phase || 1;
        st.boss.hp = snap.boss.hp;
        st.boss.maxHp = snap.boss.maxHp || 300;
        st.boss.slime = snap.boss.slime || 0;
        st.boss.shield = !!snap.boss.shield;
        st.boss.surrendered = !!snap.boss.surrendered;
      }
      if (snap.endless) {
        st.endless.wave = snap.endless.wave || 1;
        st.endless.phase = snap.endless.phase || 'combat';
        st.endless.left = snap.endless.left || 0;
        st.endless.affix = snap.endless.affix || null;
        st.endless.score = snap.endless.score || 0;
      }
      if (st.night) nights.refresh(false);
      if (st.mode === 'story' && (st.act !== prevAct || !host.pending('net_act'))) {
        var act = Story.acts[st.act];
        if (act) setTask('net_act', act.name + '：' + act.tip, st.act > 1);
      }
      if (st.scooterOn && !prevScooter) showScooter();
      else if (st.boss.on && !prevBoss && NS.audio && NS.audio.bgm) NS.audio.bgm('boss');
      if (snap.finished) finishEscape();
      syncHud();
    }
  };
})();
