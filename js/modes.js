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
      action: 'idle', mark: null, until: 0,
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

  var bossFight = null;
  var scooterObstacles = [];
  var riderMesh = null;
  var initialState = JSON.stringify(st);

  function isGuest() { return NS.net && NS.net.isGuestMatch(); }

  function panelOpen() {
    return st.finished || !!(st.night && st.night.closed) || (st.active && !isGuest() && st.mode === 'endless' &&
      !st.scooterOn && (st.endless.phase === 'shop' || st.endless.phase === 'extract'));
  }

  function $(id) { return document.getElementById(id); }

  // 单人、房主与房主维护的同伴共用防护和扣血判定。返回值区分免伤、挡下和实际受伤。
  function impact(target,amount) {
    if (!st.active || panelOpen() || !host || isGuest() || target.downed || target.hp<=0) return 0;
    var t=host.now();
    if (t<(target.invulnUntil||0) || (target===st && host.G.noCatch)) return 0;
    var armor=target===st?st.buffs:target;
    if(armor.armor>0) {
      armor.armor--;
      target.invulnUntil=t+1;
      return -1;
    }
    target.invulnUntil=t+0.9;
    var before=target.hp,level=host.difficulty?host.difficulty():'normal';
    var raw=Number.isFinite(amount)&&amount>0?amount:20;
    var damage=Math.max(1,Math.round(raw*(level==='easy' ? .65:level==='hard'?1.22:1)));
    target.hp=Math.max(0,target.hp-damage);
    var dealt=before-target.hp,n=st.night;
    if(n&&NS.time.state.day===7&&st.run.unlock.icePack&&!n.usedIce&&target.hp>0&&target.hp<=60){
      n.usedIce=true;
      target.hp=Math.min(100,target.hp+20);
      var msg='昨晚的冰袋派上用场了 · 心态 +20';
      if(target===st)host.toast(msg);else NS.net.nightReply(target.id,msg);
      host.emit('night:ice',{to:target.id||'mj'});
    }
    return dealt;
  }
  function damagePlayer(amount, by, doSplash) {
    if (NS.net && NS.net.isDowned())return false;
    var applied=impact(st,amount);
    if(applied<0&&host.toast)host.toast('围裙挡住了一次撞击');
    if(applied<=0)return false;
    amount=applied;
    if (host.G) host.G.shake = Math.max(host.G.shake || 0, 0.28);
    if (doSplash && NS.slimeFX) NS.slimeFX.splashScreen(0.55, 2.0);
    /* 打击感：红色边缘 + 方向楔形 + 血条脉冲 + 闷响。攻击者位置能拿到就朝它转。 */
    if (host.hurt) {
      var src = by && NS.npc && NS.npc.get ? NS.npc.get(by) : null;
      host.hurt(amount,src&&src.x,src&&src.z,by);
    }
    syncHud();
    if (st.hp <= 0) {
      if (host.caught) host.caught(by || 'clown');
      return true;
    }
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
          bt.textContent = '胖小丑　' + Math.ceil(st.boss.hp) + ' / ' + st.boss.maxHp + '　' + bossFight.label();
          bh.dataset.action=st.boss.action;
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
    delTask('act_cage');
    bossFight.begin(scale);
  }

  function finishBoss() {
    if (st.boss.surrendered) return;
    st.boss.surrendered = true;
    st.boss.on = false;
    st.boss.shield = false;
    bossFight.clean();
    host.emit('boss:defeated', { cycles:st.boss.cycles, seconds:host.now()-st.boss.started });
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
    if (id === 'clown' && st.boss.on && !st.boss.surrendered) return bossFight.hit(a,hit);
    NS.npc.hitAgent(a, hit);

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
    if (!st.active) return true;
    if (st.boss.surrendered || st.act === 5) { a.pose = 'slip'; a.speed = 0; return false; }
    if (st.boss.on) return bossFight.tick(a, w, dt, moveTo, N);
    var target=N.seesPlayer(a,w) && N.targets().find(function(p){return p.id===a.targetId;});
    if (target) {
      a.d.last={x:target.x,z:target.z,t:w.time};
      if (N.dist(a,target.x,target.z)<1.35) {
        a.pose='talk'; a.speed=0;
        if(!a.d.warn){a.d.warn=w.time+0.75; host.A.beep();}
        else if(w.time>a.d.warn) {
          host.damageTarget(target.id,'clown',17,2*(target.x-a.x),2*(target.z-a.z),false);
          a.d.warn=w.time+2.2;
        }
        return false;
      }
    }
    a.d.warn=0;
    var last=a.d.last, p=st.hasGun?NS.marketData.spots.cashier:NS.marketData.stations.stock.stand;
    var search=last && w.time-last.t<5?last:{x:p[0],z:p[1]};
    a.alert=!!target;
    if(N.dist(a,search.x,search.z)>0.5){moveTo(a,search.x,search.z,target?2.85:1.8,dt);a.pose='chase';}
    else {a.speed=0;a.yaw+=dt*1.4;a.pose='idle';}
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
      if (NS.audio.bgm && st.mode !== 'endless' && !st.boss.on) NS.audio.bgm('armed');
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
    if (st.scooterOn || st.finished || host.G.caughtBy || host.G.over) return;
    if (!st.hasKey) {
      if (host && host.toast) host.toast('先取得撤离资格，再启动小电驴！');
      return;
    }
    if (!st.doorKicked) kickDoor();
    if(NS.net&&NS.net.boardTogether&&!isGuest()) NS.net.boardTogether();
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
    if ((!isGuest() && st.hp<=0) || host.G.over || host.G.caughtBy) return;
    if (st.night) nights.complete();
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
    var ending=st.run && st.run.ending, heading=el.querySelector('h2');
    heading.textContent = ending ? ending.title : st.mode==='endless' ? '小队成功撤离' : '夜班结束，全员撤离';
    $('awards-replay').textContent=st.night?'新开七夜':'再来一班';
    var daybook=$('daybook'),lines=daybook.querySelector('ol');
    daybook.hidden=!ending;daybook.open=false;lines.replaceChildren();
    $('departure-ticket').textContent='67　离店回执　/　'+(ending?'06:00　　批次 '+st.run.seed:st.mode==='endless'?'无尽　第 '+st.endless.wave+' 波':'快速班');
    if (ending) {
      st.run.history.forEach(function(h,i){
        var item=document.createElement('li');
        ['0'+(i+1),NS.nightBook.titles[i+1],h.choice||'按时交班',Math.floor(h.seconds/60)+':'+String(h.seconds%60).padStart(2,'0')].forEach(function(value){
          var field=document.createElement('span');field.textContent=value;item.appendChild(field);
        });
        lines.appendChild(item);
      });
      var r=st.run, total=r.history.reduce(function(sum,h){return sum+h.seconds;},0);
      var allies={guard:'王警卫守住了收银区',tech:'维修员接管了照明',duck:'卸货工松开了碗座'};
      list=[
        { title:'打卡记录',name:'七夜 · '+Math.floor(total/60)+' 分 '+total%60+' 秒',val:r.history.map(function(h){return Math.floor(h.seconds/60)+':'+String(h.seconds%60).padStart(2,'0');}).join('　') },
        { title:'带出超市',name:r.proof.length+' 份凭据',val:r.proof.join('、') || '空手离开' },
        { title:'前来接应',name:allies[st.boss.support]||'等到了天亮',val:(r.unlock.antman?'还发现了一位小小的同事。':'')+'经历 '+st.boss.cycles+' 轮攻势 · 心态 '+Math.ceil(st.hp) }
      ];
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
      sub.textContent = ending ? ending.text : st.mode === 'endless'
        ? ('无尽模式第 ' + st.endless.wave + ' 波全员成功撤离！总分 ' + st.endless.score)
        : '67超市今夜彻底放飞！全员骑着小电驴圆满跑路！';
    }
    el.classList.add('show');
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /* ================= 无尽模式：波次、词条与 20s 火箭黑市 ================= */
  function rollAffix() {
    var list = (Story.affixes || []).filter(function(f){
      return st.endless.wave%3!==0||!['ducks','wax_floor','poodle_ambush'].includes(f.id);
    });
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
    if (!st.hasGun) { openCage(); pickupGun(); }
    var modifier=rollAffix();
    var isBossWave = (w % 3) === 0;
    if (isBossWave) {
      startBoss(1 + (w / 3 - 1) * 0.45);
    } else {
      if (NS.audio && NS.audio.bgm) NS.audio.bgm('chase');
      var tkW = [];
      ensureEnemyReady('lecturer', { taken: tkW });
      var dog=ensureEnemyReady('poodle', { taken: tkW });
      ensureEnemyReady('clown', { taken: tkW });
      if(modifier && modifier.id==='ducks'){
        var duck=ensureEnemyReady('duck',{taken:tkW});
        if(duck)duck.anger=45;
      }
      if(dog&&modifier&&modifier.id==='poodle_ambush'){
        dog.st.ambushing=1;dog.st.spotT=host.now();
      }
    }
    syncHud();
    host.checkpoint();
  }

  function openEndlessShop() {
    st.endless.phase = 'shop';
    st.endless.affix = null;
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

  function stocked(id) {
    var gear={super:'super_milk',sausage:'sausage_cannon',mop:'mop_melee'};
    if(id==='shoes')return st.buffs.speedMul>=1.6;
    if(id==='ammo')return !NS.weapons.needsSupply();
    return !!gear[id]&&NS.weapons.state().owned.includes(gear[id]);
  }
  function renderShop() {
    var box = $('shop-items');
    if (!box) return;
    var snacks = NS.market.wallet();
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
      var full=stocked(it.id);
      btn.disabled = full||snacks < it.cost;
      btn.textContent = full?'已备齐':snacks<it.cost?'差 '+(it.cost-snacks)+' 包':it.cost+' 包兑换';
      btn.addEventListener('click', function () { buyShopItem(it.id); });
      details.append(name, desc);
      row.append(details, btn);
      box.appendChild(row);
    });
  }

  function buyShopItem(itemId) {
    if(isGuest()||!st.active||st.mode!=='endless'||st.endless.phase!=='shop'||stocked(itemId))return;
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
    }
    else if (itemId === 'shoes') st.buffs.speedMul = Math.min(1.6, st.buffs.speedMul + 0.16);
    else if (itemId === 'heal') {
      st.buffs.armor += 1;
      NS.net.protectCrew(1);
      NS.net.treatCrew();
      if (host && host.healSelf) host.healSelf();
    }
    if(NS.net&&NS.net.inMatch())NS.net.publishState();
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
    if (bossFight) bossFight.clean();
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
    if (bossFight) bossFight.draw();
    if (isGuest()) {
      if (st.scooterOn) updateScooter(dt);
      return;
    }
    st.actT += storyDt === undefined ? dt : storyDt;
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
        $('extract-time').textContent='67　后门　/　'+Math.max(0,Math.ceil(st.endless.left))+' 秒后继续';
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
      bossFight = NS.attachBoss(st,host,{task:setTask,spawn:ensureEnemyReady,finish:finishBoss,hud:syncHud});
      if (NS.attachNightMode) {
        nights = NS.attachNightMode(st,host,{setAct:setAct,bossGoal:bossFight.goal});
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
    pace:function(){var d=host.difficulty();return d==='easy' ? .82 : d==='hard'?1.14:1;},
    reportReady:function(){return isGuest()?guestCanReport:reportReady();},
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
    onDomainBroken: function () { if(!isGuest()) bossFight.broken(); },
    bossGoal: function () { return bossFight.goal(); },
    onLecturerBite: function (a, target) {
      if (target && target.id !== 'mj') { host.damageTarget(target.id, 'lecturer', 18); return; }
      damagePlayer(18, 'lecturer', false);
      if (NS.npcApi && NS.npcApi.slowPlayer) NS.npcApi.slowPlayer(0.55, 1.2);
    },
    damagePlayer: damagePlayer, impact:impact,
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
    waveAffix: function () {
      return st.active&&st.mode==='endless'&&st.endless.phase==='combat'&&st.endless.affix?st.endless.affix.id:'';
    },
    speedMul: function () {
      var m = st.buffs.speedMul;
      if (st.endless.affix && st.endless.affix.id === 'nitro') m *= 1.18;
      if(st.night&&nights.delivery.carried().length)m*=nights.delivery.trolley()?0.92:0.82;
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
      if(st.night){nights.delivery.restore();nights.refresh(true);}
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
        NS.audio.bgm(st.night ? nights.music() : st.scooterOn || (st.mode !== 'endless' && st.act === 5) ? 'escape' :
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
        walkSpeed:st.buffs.speedMul, boss: Object.assign({},st.boss),
        endless: { wave: st.endless.wave, phase: st.endless.phase, left: Math.round(st.endless.left), affix: st.endless.affix, score: st.endless.score }
      };
    },
    applySnapshot: function (snap) {
      if (!snap) return;
      var prevAct = st.act, prevBoss = st.boss.on, prevScooter = st.scooterOn;
      var prevWave=st.mode==='endless'&&st.endless.affix ? st.endless.wave : 0;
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
      if(Number.isFinite(snap.walkSpeed))st.buffs.speedMul=snap.walkSpeed;
      if (snap.boss) {
        Object.assign(st.boss,snap.boss);
      }
      if (snap.endless) {
        st.endless.wave = snap.endless.wave || 1;
        st.endless.phase = snap.endless.phase || 'combat';
        st.endless.left = snap.endless.left || 0;
        st.endless.affix = snap.endless.affix || null;
        st.endless.score = snap.endless.score || 0;
        if(st.mode==='endless'&&st.endless.affix&&prevWave!==st.endless.wave){
          var affix=st.endless.affix, gear=NS.weapons.state();
          host.toast('本波词条 · '+affix.name+'　'+affix.desc);
          if(affix.id==='thanos'&&gear.mag>2){gear.mag-=2;NS.weapons.syncHud();}
        }
      }
      if (st.night){nights.refresh(false);NS.audio.bgm(nights.music());}
      if ((st.mode === 'story' || (st.night && st.act > 1)) && (st.act !== prevAct || !host.pending('net_act'))) {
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
