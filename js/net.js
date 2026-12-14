/* 夜班 · 67超市：局域网 / Radmin VPN 联机同步与 3D 蜘蛛侠队友系统 */
(function () {
  'use strict';
  var NS = (window.NS = window.NS || {});
  var host = null, crew=null, matchSequence = 0;
  var retired=new Set();

  var st = {
    active: false,
    connected: false,
    isHost: false,
    id: '',
    hostId: '',
    matchId: '',
    matchMode: '',
    failed: false,
    connectionAttempt: 0,
    room: '67',
    name: 'MJ',
    skin: 'classic',
    ffMilk: true,
    lanAddr: '',
    ws: null,
    syncAccum: 0,
    downed: false,
    downedLeft: 0,
    downedBy: '',
    peers: Object.create(null)          // id -> { id, name, skin, role, x, z, yaw, tx, tz, tyaw, crouch, downed, rescueLeft, hasGun, weapon, ride, model, label, bubble, bubbleUntil, shootUntil }
  };

  function $(id) { return document.getElementById(id); }

  function makeCanvasSprite(text, bg, fg, fontPx) {
    if (!host || !host.THREE) return null;
    var THREE = host.THREE;
    var c = document.createElement('canvas');
    c.width = 512; c.height = 112;
    var g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    g.font = 'bold ' + (fontPx || 36) + 'px "Microsoft YaHei", sans-serif';
    var tw = Math.min(460, Math.ceil(g.measureText(text).width) + 38);
    var x0 = (512 - tw) / 2;
    g.fillStyle = bg || 'rgba(18, 22, 30, 0.78)';
    g.strokeStyle = 'rgba(255,255,255,0.28)';
    g.lineWidth = 3;
    g.beginPath();
    if (g.roundRect) g.roundRect(x0, 14, tw, 78, 16);
    else g.rect(x0, 14, tw, 78);
    g.fill(); g.stroke();
    g.fillStyle = fg || '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 256, 54, 444);
    var tex = new THREE.CanvasTexture(c);
    var mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    var sp = new THREE.Sprite(mat);
    sp.scale.set(1.75, 0.38, 1);
    return { sprite: sp, tex: tex, canvas: c, ctx: g };
  }

  function updateSpriteText(entry, text, bg, fg, fontPx) {
    if (!entry || !entry.ctx) return;
    var g = entry.ctx;
    g.clearRect(0, 0, 512, 112);
    g.font = 'bold ' + (fontPx || 34) + 'px "Microsoft YaHei", sans-serif';
    var tw = Math.min(480, Math.ceil(g.measureText(text).width) + 40);
    var x0 = (512 - tw) / 2;
    g.fillStyle = bg || 'rgba(255,255,255,0.92)';
    g.strokeStyle = 'rgba(20,20,20,0.45)';
    g.lineWidth = 4;
    g.beginPath();
    if (g.roundRect) g.roundRect(x0, 12, tw, 82, 18);
    else g.rect(x0, 12, tw, 82);
    g.fill(); g.stroke();
    g.fillStyle = fg || '#111111';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 256, 54, 460);
    entry.tex.needsUpdate = true;
  }

  function ensurePeerVisual(p) {
    if (!host || !host.scene || p.model || !NS.npcModels || !NS.npcModels.player) return;
    p.model = NS.playerSkins.buildModel(p.skin);
    p.model.group.position.set(p.x || 0, 0, p.z || 4.8);
    p.model.group.rotation.y = p.yaw || 0;
    p.label = makeCanvasSprite((p.name || 'MJ') + (p.role === 'host' ? ' [房主]' : ''), 'rgba(18,22,30,0.8)', '#ffdf7a', 32);
    if (p.label) {
      p.label.sprite.position.set(0, 2.02, 0);
      p.model.group.add(p.label.sprite);
    }
    p.bubble = makeCanvasSprite('67牛逼!', 'rgba(255,248,230,0.94)', '#151515', 30);
    if (p.bubble) {
      p.bubble.sprite.position.set(0, 2.42, 0);
      p.bubble.sprite.visible = false;
      p.model.group.add(p.bubble.sprite);
    }
    host.scene.add(p.model.group);
  }

  function removePeerVisual(p) {
    if (p && p.model && host && host.scene) {
      if (p.label) p.label.tex.dispose();
      if (p.bubble) p.bubble.tex.dispose();
      NS.disposeModel(p.model.group);
      p.model = p.label = p.bubble = null;
    }
  }

  function addOrUpdatePeer(info) {
    if (!info || !info.id || info.id === st.id) return null;
    var p = st.peers[info.id];
    if (!p) {
      p = {
        id: info.id, name: String(info.name || 'MJ').slice(0, 12), skin: NS.playerSkins.get(info.skin).id, role: info.role || 'client',
        x: info.x !== undefined ? info.x : -0.6, z: info.z !== undefined ? info.z : 4.6, yaw: info.yaw || 0,
        tx: info.x !== undefined ? info.x : -0.6, tz: info.z !== undefined ? info.z : 4.6, tyaw: info.yaw || 0,
        crouch: false, downed: false, rescueLeft: 0, hasGun: false, weapon: 'm870', ride: false,
        shootUntil: 0, bubbleUntil: 0, model: null, hp: 100, invulnUntil: 0, rescueUntil: 0, fireAt: 0
      };
      if(st.isHost && st.matchId)p.armor=NS.modes.state().buffs.armor||0;
      st.peers[info.id] = p;
      ensurePeerVisual(p);
    } else {
      if (info.name) p.name = info.name;
      if (info.skin) p.skin = NS.playerSkins.get(info.skin).id;
      if (info.role) p.role = info.role;
    }
    renderLobbyPeers();
    return p;
  }

  function removePeer(id) {
    var p = st.peers[id];
    if (!p) return;
    removePeerVisual(p);
    delete st.peers[id];
    renderLobbyPeers();
  }

  function showBubble(id, text) {
    var p = st.peers[id];
    if (!p || !p.bubble) return;
    updateSpriteText(p.bubble, text, 'rgba(255,248,224,0.95)', '#111111', 30);
    p.bubble.sprite.visible = true;
    p.bubbleUntil = performance.now() + 3400;
  }

  /* ================= 局域网检测与房间 API ================= */
  function refreshNetInfo() {
    return fetch('/api/netinfo')
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d && d.addr) st.lanAddr = d.addr;
        var ipEl = $('lan-ip');
        if (ipEl) {
          ipEl.textContent = d.addr || (location.host || '127.0.0.1:8000');
          if (d.ips && d.ips.length > 1) ipEl.title = '可用地址: ' + d.ips.join(', ');
        }
        return d;
      })
      .catch(function () { return null; });
  }

  function buildWsUrl(baseHost, role) {
    var proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    var h = (baseHost || location.host).replace(/^https?:\/\//i, '').replace(/^wss?:\/\//i, '').replace(/\/.*$/, '');
    var q = '?room=' + encodeURIComponent(st.room) +
      '&role=' + encodeURIComponent(role) +
      '&name=' + encodeURIComponent(st.name || 'MJ') +
      '&skin=' + encodeURIComponent(st.skin || 'classic');
    return proto + '//' + h + '/ws' + q;
  }

  function connectWS(url, isHost) {
    closeWS();
    st.active = true;
    st.isHost = !!isHost;
    try {
      var ws = new WebSocket(url);
      st.ws = ws;
      setLobbyStatus(isHost ? '正在打开联机房间…' : '正在连接房主…');
      ws.onmessage = function (ev) {
        if (st.ws !== ws) return;
        var msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        handlePacket(msg);
      };
      ws.onclose = function (ev) {
        if (st.ws !== ws) return;
        var inGame = !!st.matchId;
        var message = ev.reason || '联机已断开，请重新加入房间。';
        closeWS();
        if (inGame && host) host.returnToLobby(message);
        setLobbyStatus(message);
      };
      ws.onerror = function () {
        if (st.ws === ws) setLobbyStatus('连接失败，请确认房间已开启以及 IP 和端口。');
      };
    } catch (e) {
      closeWS();
      setLobbyStatus('WebSocket 初始化失败: ' + e.message);
    }
  }

  function closeWS() {
    var ws = st.ws;
    st.ws = null; retired.clear();
    if (ws) ws.close();
    st.active = st.isHost = st.connected = false;
    st.id = st.hostId = st.matchId = st.matchMode = '';
    Object.keys(st.peers).forEach(removePeer);
    resetMatch();
    renderLobbyPeers();
  }

  function sendPacket(obj) {
    if (!st.ws || st.ws.readyState !== 1) return;
    if (st.matchId) obj.matchId = st.matchId;
    st.ws.send(JSON.stringify(obj));
  }

  function createRoom() {
    if (st.active || st.opening) return;
    st.opening = true;
    readLobbyInputs();
    var attempt = ++st.connectionAttempt;
    return fetch('/api/room/open', { method: 'POST' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (attempt !== st.connectionAttempt) {
          if (d.ok) fetch('/api/room/close', { method: 'POST' }).catch(function () {});
          return;
        }
        if (!d.ok) throw new Error(d.error || '房间开启失败');
        st.lanAddr = d.addr;
        var ipEl = $('lan-ip'); if (ipEl) ipEl.textContent = st.lanAddr;
        connectWS(buildWsUrl(location.host, 'host'), true);
      })
      .catch(function (err) {
        if (attempt === st.connectionAttempt) setLobbyStatus(err.message);
      }).finally(function () { st.opening = false; });
  }

  function joinRoom(addrInput) {
    if (st.isHost) leaveRoom();
    st.connectionAttempt++;
    readLobbyInputs();
    var target = (addrInput || ($('lan-join-ip') ? $('lan-join-ip').value : '') || location.host).trim();
    if (!target) target = location.host;
    if (target.indexOf(':') < 0 && location.port) target += ':' + location.port;
    connectWS(buildWsUrl(target, 'client'), false);
  }

  function leaveRoom() {
    st.connectionAttempt++;
    closeWS();
    setLobbyStatus('单人模式（未开启联机）');
  }

  function isGuestMatch() { return !!st.matchId && !st.isHost; }

  function beginGuestMatch(m) {
    if (st.matchId === m.matchId) return;
    if (st.matchId) retired.add(st.matchId);
    st.matchId = m.matchId;
    st.matchMode = m.mode === 'nights' ? 'nights' : m.mode === 'endless' ? 'endless' : 'story';
    st.ffMilk = m.ffMilk !== false;
    var ffChk = $('opt-ff-milk'); if (ffChk) ffChk.checked = st.ffMilk;
    resetMatch();
    host.startFromNet(st.matchMode, true);
  }

  /* ================= 数据包处理 ================= */
  function handlePacket(m) {
    if (!m || !m.t) return;
    if (m.t === 'welcome') {
      st.id = m.id;
      st.hostId = m.hostId || '';
      st.isHost = st.id === st.hostId;
      st.connected = true;
      setLobbyStatus(st.isHost ? '房间已开启！分享地址给好友：' + st.lanAddr : '已加入房间，等待房主开局。');
      (m.peers || []).forEach(addOrUpdatePeer);
      renderLobbyPeers();
      return;
    }
    if (m.t === 'peer_join') {
      addOrUpdatePeer(m.peer);
      if (st.isHost) publishState();
      if (host && host.toast) host.toast((m.peer.name || 'MJ') + ' 加入了夜班！');
      return;
    }
    if (m.t === 'peer_leave') {
      var left = st.peers[m.id];
      if (left && host && host.toast) host.toast(left.name + ' 退出了游戏');
      removePeer(m.id);
      return;
    }
    if (!st.connected) return;
    if (m.t === 'start_match' || m.t === 'state') {
      if (st.isHost || m.from !== st.hostId || !m.matchId) return;
      if (retired.has(m.matchId))return;
      beginGuestMatch(m);
      if (m.t === 'state') applyWorld(m);
      return;
    }
    if (!st.matchId || m.matchId !== st.matchId) return;
    var peer = st.peers[m.from];
    if (m.t === 'cstate' && st.isHost && peer) {
      if (![m.x, m.z, m.yaw].every(Number.isFinite)) return;
      if(!NS.modes.state().scooterOn && !host.inWorld(m.x,m.z))return;
      if(Math.abs(m.x)>24 || m.z < -19 || m.z > 68)return;
      peer.tx = m.x; peer.tz = m.z; peer.tyaw = m.yaw;
      peer.crouch = !!m.crouch; peer.hidden = !!m.hidden && NS.marketData.hideSpots.some(function(h){return Math.hypot(m.x-h.x,m.z-h.z)<0.27;});
      peer.weapon = NS.weapons.state().owned.includes(m.weapon)?m.weapon:'shotgun';
      crew.updatePeer(peer,m);
      return;
    }
    if (m.t === 'fire' && peer) receiveFire(m, peer);
    if (m.t === 'melee' && peer && st.isHost && canAttack(peer, 'mop_melee') &&
        Number.isFinite(m.dx) && Number.isFinite(m.dz) && Math.hypot(m.dx, m.dz) <= 1.01) {
      peer.fireAt = host.now() + NS.weapons.defs.mop_melee.fireCd;
      NS.weapons.remoteMelee(peer.tx, peer.tz, m.dx, m.dz,peer.id);
    }
    if (m.t === 'meme') {
      var who = st.peers[m.from];
      if (m.text) showBubble(m.from, m.text);
      if (host && host.toast) host.toast((who ? who.name : '队友') + ': ' + (m.text || ''));
      if (m.lineId && NS.voice) NS.voice.say(m.lineId, { prio: 2 });
      return;
    }
    if (m.t === 'milkface' && m.from === st.hostId && st.ffMilk && m.targetId === st.id) {
      if (NS.weapons && NS.weapons.triggerMilkFace) NS.weapons.triggerMilkFace(2.6);
      if (NS.voice) NS.voice.say('mj_milkface', { prio: 3, force: true });
      if (host && host.toast) host.toast('队友给你糊了一脸过期牛奶！');
      return;
    }
    if (m.t === 'hurt' && m.from === st.hostId && m.targetId === st.id) {
      if (m.kx || m.kz) host.applyKnockback(m.kx, m.kz);
      if (m.splash && NS.slimeFX) NS.slimeFX.splashScreen(0.55, 2);
      var source=m.by&&NS.npc.get(m.by);
      if (host.hurt) host.hurt(m.amount||20,source&&source.x,source&&source.z,m.by);          // 客机也要看得见自己挨打
    }
    if (m.t === 'hit_credit' && m.from === st.hostId && m.targetId === st.id) {
      if (m.hitType === 'enemy' || m.hitType === 'boss') {
        NS.modes.state().stats.hits++;
        if (m.sausage) NS.modes.state().stats.sausageHits++;
      }
      if (m.hitType === 'teammate') NS.modes.onMilkFaceHit();
      NS.weapons.confirmHit(m.label || '糊脸！');
    }
    if (m.t === 'rescued' && m.from === st.hostId && m.targetId === st.id) {
      NS.modes.onRescueDone();
      host.toast('已拉起队友！');
    }
    if (m.t === 'rescue' && st.isHost && peer) rescue(peer, m.targetId);
    if (m.t === 'interact' && st.isHost && peer && crew.available(peer)) {
      if (m.kind==='hold'||m.kind==='commit'){crew.handle(peer,m);return;}
      if (m.kind === 'report' || m.kind === 'challenge') {
        var actorPos = { x: peer.tx, z: peer.tz };
        if (m.kind === 'report') NS.modes.tryReportStory(actorPos);
        else NS.modes.tryChallengeBoss(actorPos);
        return;
      }
      if(m.kind==='bowl' && NS.market)NS.market.flipBowl({x:peer.tx,z:peer.tz});
    }
  }

  function applyWorld(m) {
    if(!m.clock||!host.applyNetClock(m.minute,m.clock))return;
    if (m.players) {
      Object.keys(st.peers).forEach(function (id) { if (!m.players[id]) removePeer(id); });
      Object.keys(m.players).forEach(function (id) {
        var d = m.players[id];
        if (id === st.id) {
          var wasDowned = st.downed;
          st.downed = !!d.downed; st.downedLeft = d.rescueLeft;
          setLocalHp(d.hp);
          crew.receive(d.notice);
          if (Number.isFinite(d.armor)) NS.modes.state().buffs.armor=d.armor;
          if (st.downed && !wasDowned) callForHelp();
          if (!st.downed && wasDowned) celebrateRevive();
          return;
        }
        var p = st.peers[id] || addOrUpdatePeer({ id: id, name: d.name, skin: d.skin, role: d.role });
        p.tx = d.x; p.tz = d.z; p.tyaw = d.yaw;
        p.hidden=!!d.hidden; p.hp=d.hp; p.crouch = !!d.crouch; p.downed = !!d.downed; p.rescueLeft = d.rescueLeft || 0;
        p.hasGun = !!d.hasGun; p.weapon = d.weapon; p.ride = !!d.ride;
      });
    }
    if (m.npcs && NS.npc) {
      var ids = new Set(m.npcs.map(function (npc) { return npc.id; }));
      NS.npc.list().forEach(function (a) { if (!ids.has(a.id)) NS.npc.despawn(a.id); });
      m.npcs.forEach(function (npc) {
        var a = NS.npc.get(npc.id) || NS.npc.spawn(npc.id, npc);
        if (!a) return;
        a.active = npc.active; a.visible = npc.visible;
        a.x = npc.x; a.z = npc.z; a.yaw = npc.yaw;
        NS.npc.syncActor(a,npc);
        a.pose = npc.pose || 'idle'; a.slime = npc.slime || 0;
        if (NS.npc.flinch) NS.npc.flinch(a.id, npc.hitN);
      });
    }
    if (NS.market) NS.market.applyDomain(m.domain);
    if(m.store)crew.applyStore(m.store);
    if (m.modes) NS.modes.applySnapshot(m.modes);
    if (m.failed && !st.failed) {
      st.failed = true;
      host.failNow(m.failed);
    }
    syncRescueHud();
  }

  function canAttack(peer, weapon) {
    var def = NS.weapons.defs[weapon];
    return def && NS.modes.state().hasGun && NS.weapons.state().owned.includes(weapon) &&
      crew.available(peer) && !peer.channel && (host.now()+0.055 >= peer.fireAt);
  }

  function receiveFire(m, peer) {
    if (!Object.hasOwn(NS.weapons.defs, m.weapon) || m.weapon === 'mop_melee' || !Array.isArray(m.rays)) return;
    var def = NS.weapons.defs[m.weapon];
    var boosted = (peer.boostUntil||0)>host.now();
    var limit=(!st.isHost || boosted)?Math.max(14,def.pellets):def.pellets;
    var rays = m.rays.slice(0, limit).filter(function (ray) {
      return Array.isArray(ray) && ray.length === 6 && ray.every(Number.isFinite) &&
        Math.abs(Math.hypot(ray[3], ray[4], ray[5])-1) < 0.01 &&
        ray[1] > 0 && ray[1] < 3 && Math.hypot(ray[0] - peer.tx, ray[2] - peer.tz) < 1.25;
    });
    if (!rays.length || (st.isHost && !canAttack(peer, m.weapon))) return;
    if(st.isHost){
      var gear=NS.weapons.state(),spent=peer.spent||(peer.spent={});
      if(!gear.infiniteAmmo){
        if((spent[m.weapon]||0)>=def.magMax+gear.magBonus+def.reserveMax)return;
        spent[m.weapon]=(spent[m.weapon]||0)+1;
      }
      peer.fireAt=Math.max(peer.fireAt,host.now())+def.fireCd*(boosted?0.55:1);
      if(host.noise)host.noise(peer.tx,peer.tz,15,7,'gunshot');
    }
    peer.shootUntil = performance.now() + 260;
    NS.weapons.playRemoteFire(m.weapon, peer.tx, peer.tz, rays, st.isHost ? peer.id : null);
  }

  /* ================= 倒地 20s 救援与全灭判定 ================= */
  function setLocalHp(hp) {
    if (Number.isFinite(hp)) NS.modes.state().hp = hp;
  }

  function callForHelp() {
    NS.modes.state().stats.downedCount++;
    if (NS.voice) NS.voice.say('mj_rescue_call', { prio: 4, force: true });
  }

  function triggerLocalDowned(by) {
    if (st.downed || !st.isHost) return false;
    st.downed = true;
    st.downedLeft = 20;
    st.rescueUntil = host.now() + 20;
    st.downedBy = by || 'clown';
    setLocalHp(0);
    callForHelp();
    publishState();
    return true;
  }

  function damagePeer(id, amount, kx, kz, splash, by) {
    var p = st.peers[id], now = host.now();
    if (!st.isHost || !st.matchId || !p || p.downed || p.invulnUntil > now) return false;
    var applied=NS.modes.impact(p,amount);
    if(applied<0)crew.reply(id,'围裙挡住了一次撞击');
    if(applied<=0)return false;
    if (!p.hp) {
      p.downed = true; p.rescueLeft = 20; p.rescueUntil = now + 20; p.holding=null;
    }
    sendPacket({ t: 'hurt', targetId: id, to: id, by:by, amount:applied, kx: kx || 0, kz: kz || 0, splash: !!splash });
    publishState();
    return true;
  }

  function celebrateRevive() {
    if (NS.voice) NS.voice.say('mj_rescue_ok', { prio: 3, force: true });
    if (host && host.toast) host.toast('被蜘蛛侠队友拉起来了！');
  }

  function rescue(rescuer, targetId) {
    var target = targetId === st.id ? st : st.peers[targetId];
    if (!target || !target.downed || rescuer.downed || host.now() >= target.rescueUntil) return false;
    var tx = target === st ? host.P.x : target.tx, tz = target === st ? host.P.z : target.tz;
    if (Math.hypot(tx - rescuer.tx, tz - rescuer.tz)>2.8||!host.clearWalk(rescuer.tx,rescuer.tz,tx,tz,0.02,false,0.3))return false;
    target.downed = false; target.rescueUntil = 0;
    if (target === st) {
      st.downedLeft = 0;
      setLocalHp(35);
      NS.modes.state().invulnUntil = host.now() + 2;
      celebrateRevive();
    } else {
      target.hp = 35; target.rescueLeft = 0; target.invulnUntil = host.now() + 2;
    }
    if (rescuer.id === st.id) NS.modes.onRescueDone();
    else sendPacket({ t: 'rescued', to: rescuer.id, targetId: rescuer.id });
    publishState();
    return true;
  }

  function releasePatient(target,boarding,clinic) {
    if(!target.downed)return;
    var local=target===st, value=boarding?35:20;
    var cost=boarding?0:Math.min(NS.market.wallet(),2);
    if(cost)NS.market.spend(cost,'代班救援');
    target.downed=false;target.rescueUntil=0;
    var tip=clinic?'值班医务包 · 同伴扶你起来了':boarding?'同伴把你拉上了车':'值班员把你扶起来了 · 扣除 '+cost+' 包班费';
    if(local){
      setLocalHp(value);st.downedLeft=0;
      NS.modes.state().invulnUntil=host.now()+3;host.toast(tip);
    }else{
      target.hp=value;target.rescueLeft=0;target.invulnUntil=host.now()+3;
      crew.reply(target.id,tip);
    }
  }
  function rescueNearest() {
    var p = nearestDownedPeer();
    if (!p) return false;
    if (!st.isHost) {sendClientState(); sendPacket({ t: 'rescue', targetId: p.id });}
    else rescue({ id: st.id, tx: host.P.x, tz: host.P.z, downed: st.downed }, p.id);
    return true;
  }

  function nearestDownedPeer() {
    if (!host || st.downed) return null;
    var best = null, bd = 2.6;
    Object.keys(st.peers).forEach(function (id) {
      var p = st.peers[id];
      if (!p.downed || p.rescueLeft <= 0) return;
      var d = Math.hypot(p.x - host.P.x, p.z - host.P.z);
      if (d < bd) { bd = d; best = p; }
    });
    return best;
  }

  function syncRescueHud() {
    var rh = $('rescue-hud');
    if (!rh) return;
    var show = st.downed;
    var txt = '';
    if (st.downed) {
      txt = st.downedLeft <= 0 ? '救援时间已过，等待队友完成撤离。' : '你已被击倒！等待队友救援：' + Math.ceil(st.downedLeft) + 's';
    } else {
      var downPeers = Object.keys(st.peers).filter(function (id) { return st.peers[id].downed && st.peers[id].rescueLeft > 0; });
      if (downPeers.length) {
        show = true;
        var p = st.peers[downPeers[0]];
        txt = '队友 ' + p.name + ' 倒地求救 (' + Math.max(0, Math.ceil(p.rescueLeft)) + 's)！靠近按 E 拉起！';
      }
    }
    rh.classList.toggle('show', show);
    var rt = $('rescue-txt');
    if (rt) rt.textContent = txt;
  }

  /* ================= 友军牛奶糊脸检测 ================= */
  function checkMilkHit(x, z, shooterId) {
    if (!st.active || !st.ffMilk) return null;
    if (shooterId && !st.downed && Math.hypot(host.P.x - x, host.P.z - z) < 0.55) {
      NS.weapons.triggerMilkFace(2.6);
      return { type: 'teammate', id: st.id };
    }
    var ids = Object.keys(st.peers);
    for (var i = 0; i < ids.length; i++) {
      var p = st.peers[ids[i]];
      if (p.downed || p.id === shooterId) continue;
      if (Math.hypot(p.tx - x, p.tz - z) < 0.55) {
        sendPacket({ t: 'milkface', targetId: p.id, to: p.id });
        if (!shooterId) NS.modes.onMilkFaceHit();
        return { type: 'teammate', id: p.id };
      }
    }
    return null;
  }

  /* ================= 每帧更新与 20Hz 状态同步 ================= */
  function update(dt) {
    if (!host) return;
    if (st.matchId && st.isHost && !st.failed && !NS.modes.state().finished) {
      crew.validate();
      var now = host.now();
      if (st.downed) st.downedLeft = Math.max(0, st.rescueUntil - now);
      var peers = Object.values(st.peers);
      peers.forEach(function (p) {
        if (p.downed) p.rescueLeft = Math.max(0, p.rescueUntil - now);
        else if(p.hidden && p.hp>0 && p.hp<60)p.hp=Math.min(60,p.hp+dt*4);
      });
      var everybodyDown = st.downed && peers.every(function (p) { return p.downed; });
      var expired = st.downedLeft <= 0 || peers.some(function (p) { return p.rescueLeft <= 0; });
      if (!everybodyDown && expired) {
        // 20 秒内可以原地拉起。错过窗口则由留守同事收走班费，低血量归队。
        if(st.downed && !st.downedLeft)releasePatient(st,false);
        peers.forEach(function(p){if(p.downed && !p.rescueLeft) releasePatient(p,false);});
      }
      if (everybodyDown && expired) {
        st.failed = st.downedBy || 'clown';
        publishState();
        host.failNow(st.failed);
      }
    }
    if (st.matchId) syncRescueHud();

    var nowMs = performance.now();
    var mState = NS.modes && NS.modes.state ? NS.modes.state() : null;
    var W = host.W;

    Object.keys(st.peers).forEach(function (id) {
      var p = st.peers[id];
      ensurePeerVisual(p);
      if (!p.model) return;
      p.model.group.visible = !!st.matchId;

      // 如果正在电驴撤离：队友自动坐进小电驴后面挂载的购物车朝后喷奶！
      if (p.role !== 'host' && mState && mState.scooterOn && W && W.scooter) {
        var idx = Object.keys(st.peers).indexOf(id);
        var scG = W.scooter.group;
        var sy = scG.rotation.y;
        // 车体本地 +X 为车头、-X 为车尾挂车方向（-1.55m）
        var rearLocalX = -1.55 - Math.floor(idx / 2) * 0.35;
        var sideLocalZ = (idx === 0 ? 0 : (idx % 2 === 1 ? -0.18 : 0.18));
        p.x = scG.position.x + Math.cos(sy) * rearLocalX + Math.sin(sy) * sideLocalZ;
        p.z = scG.position.z - Math.sin(sy) * rearLocalX + Math.cos(sy) * sideLocalZ;
        p.yaw = Math.PI; // 面向后方追兵架枪掩护！
      } else {
        var k = Math.min(1, dt * 14);
        var prevX = p.x, prevZ = p.z;
        p.x += (p.tx - p.x) * k;
        p.z += (p.tz - p.z) * k;
        var dy = p.tyaw - p.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        p.yaw += dy * k;
        p.spd = Math.hypot(p.x - prevX, p.z - prevZ) / Math.max(0.008, dt);
      }

      p.model.group.position.set(p.x, 0, p.z);
      p.model.group.rotation.y = p.yaw;
      if (p.model.setWeapon) p.model.setWeapon(!!p.hasGun || (mState && mState.hasGun));

      var pose = 'idle';
      if (p.downed) pose = 'downed';
      else if (mState && mState.scooterOn) pose = 'ride';
      else if (nowMs < p.shootUntil) pose = 'shoot';
      else if (p.spd > 2.8) pose = 'run';
      else if (p.spd > 0.12) pose = 'walk';
      if (p.model.animate) p.model.animate(dt, { pose: pose, speed: p.spd || 0 });

      if (p.bubble && p.bubble.sprite.visible && nowMs > p.bubbleUntil) {
        p.bubble.sprite.visible = false;
      }
    });

    if (!st.matchId || !st.connected) return;
    st.syncAccum += dt;
    if (st.syncAccum < 0.05) return;
    st.syncAccum = 0;
    if (st.isHost) publishState();
    else sendClientState();
  }

  function sendClientState() {
    sendPacket(Object.assign(crew.pose(),{
      t: 'cstate', x: host.P.x, z: host.P.z, yaw: host.P.yaw,
      crouch: !!host.G.crouch, hidden: host.playerHidden(), weapon: NS.weapons.state().cur
    }));
  }

  function publishState() {
    if (!st.isHost || !st.matchId || !st.connected) return;
    var mState = NS.modes.state(), players = {};
    players[st.id] = {
      name: st.name, skin: st.skin, role: 'host', x: host.P.x, z: host.P.z, yaw: host.P.yaw,
      crouch: !!host.G.crouch, hidden:host.playerHidden(), downed: st.downed, rescueLeft: st.downedLeft, hp: mState.hp,
      hasGun: mState.hasGun, weapon: NS.weapons.state().cur, ride: mState.scooterOn
    };
    Object.values(st.peers).forEach(function (p) {
      players[p.id] = {
        name: p.name, skin: p.skin, role: p.role,
        x: p.tx, z: p.tz, yaw: p.tyaw, crouch: p.crouch, hidden:p.hidden, downed: p.downed,
        rescueLeft: p.rescueLeft, hp: p.hp, armor:p.armor||0, notice:p.notice, hasGun: mState.hasGun, weapon: p.weapon, ride: mState.scooterOn
      };
    });
    var npcs = NS.npc.list().map(function (a) {
      return { id: a.id, x: a.x, z: a.z, yaw: a.yaw, pose:a.pose, status:NS.npc.status(a), stage:a.st.stage, found:!!a.st.found, speed:a.speed,
        talking:!!a.conv,payment:!!a.payInt,anger:a.anger,cd:a.cd, alert:!!a.alert, act:a.actId, active: a.active, visible: a.visible, slime: a.slime || 0, hitN: a.hitN || 0 };
    });
    sendPacket({
      t: 'state', mode: st.matchMode, ffMilk: st.ffMilk, minute: host.G.min, clock: NS.time.netSnapshot(),
      store:crew.store(), players: players, npcs: npcs, modes: NS.modes.snapshot(), domain: NS.market.domainSnapshot(), failed: st.failed
    });
  }

  function resetMatch() {
    st.downed = false; st.downedLeft = 0; st.downedBy = ''; st.rescueUntil = 0;
    st.failed = false; st.syncAccum = 0;
    if(crew)crew.reset();
    Object.values(st.peers).forEach(function (p) {
      p.boostUntil=0;p.spent={};p.channel=0;p.notice=null;p.holding=null;p.order=0;p.armor=NS.modes.state().buffs.armor||0;
      p.hp = 100; p.downed = false; p.hidden = false; p.invulnUntil = 0;
      p.rescueLeft = p.rescueUntil = p.fireAt = 0;
    });
    syncRescueHud();
  }

  /* ================= 联机大厅 UI 绑定 ================= */
  function readLobbyInputs() {
    var nm = $('lan-name'); if (nm && nm.value.trim()) st.name = nm.value.trim().slice(0, 12);
    var sk = $('lan-skin'); if (sk) st.skin = sk.value || 'classic';
    var ff = $('opt-ff-milk'); if (ff) st.ffMilk = !!ff.checked;
  }
  function setLobbyStatus(txt) {
    var el = $('lan-status');
    if (el) el.textContent = txt;
  }
  function renderLobbyPeers() {
    var box = $('lan-peers');
    if (!box) return;
    var list = [{ id: st.id || 'local', name: st.name + ' (我)', skin: st.skin, role: st.isHost ? 'host' : 'client' }];
    Object.keys(st.peers).forEach(function (id) { list.push(st.peers[id]); });
    box.replaceChildren();
    list.forEach(function (p) {
      var chip = document.createElement('span');
      chip.className = 'peer-chip';
      chip.textContent = (p.role === 'host' ? '👑 ' : '🕷️ ') + p.name + ' [' + p.skin + ']';
      box.appendChild(chip);
    });
  }

  function bindLobbyUI() {
    var btnCreate = $('btn-lan-create');
    var btnJoin = $('btn-lan-join');
    var btnCopy = $('btn-lan-copy');
    var btnLeave = $('btn-lan-leave');
    if (btnCreate) btnCreate.onclick = createRoom;
    if (btnJoin) btnJoin.onclick = function () { joinRoom(); };
    if (btnLeave) btnLeave.onclick = leaveRoom;
    if (btnCopy) {
      btnCopy.onclick = function () {
        var txt = ($('lan-ip') ? $('lan-ip').textContent : '') || st.lanAddr;
        if (navigator.clipboard && txt) navigator.clipboard.writeText(txt).catch(function () {});
        setLobbyStatus('已复制联机地址：' + txt + '（Radmin VPN 同组网直连）');
      };
    }
    var ff = $('opt-ff-milk');
    if (ff) ff.onchange = function () { st.ffMilk = !!ff.checked; };
    refreshNetInfo();
    renderLobbyPeers();
  }

  NS.net = {
    init: function (h) {
      host=h;
      crew=NS.attachCrew(st,h,{pose:sendClientState,send:sendPacket,publish:publishState});
      bindLobbyUI();
    },
    requestNight:function(id,seq,answer,channel){crew.finish(id,seq,answer,channel);},
    beginNightHold:function(id,seq,ch){crew.begin(id,seq,ch);},
    nightReply:function(id,text,kind,data){crew.reply(id,text,kind,data);},
    useFixture:function(id,hold){return crew.shared(id,hold);},
    // Canonical worker IDs are "mj" for the host and the relay ID for each guest, also on guest views.
    localId:function(){return isGuestMatch()?st.id:'mj';},
    worker:function(id){
      if(id===(isGuestMatch()?st.id:'mj'))return {id:id,name:st.name||'MJ',x:host.P.x,z:host.P.z,yaw:host.P.yaw,
        downed:st.downed,hidden:host.playerHidden(),hp:NS.modes.state().hp};
      var p=st.peers[id==='mj'?st.hostId:id];
      if(!p)return null;
      return {id:id,name:p.name||'队友',x:p.tx,z:p.tz,yaw:p.tyaw,downed:p.downed,hidden:p.hidden,hp:p.hp};
    },
    update: update,
    createRoom: createRoom,
    joinRoom: joinRoom,
    leaveRoom: leaveRoom,
    startMatch: function (gameMode) {
      readLobbyInputs();
      if (st.active && st.connected && st.isHost) {
        st.matchId = st.id + '-' + Date.now() + '-' + (++matchSequence);
        st.matchMode = gameMode;
        resetMatch();
        sendPacket({ t: 'start_match', mode: gameMode, ffMilk: st.ffMilk });
        publishState();
      }
    },
    sendMelee: function (dx, dz) {
      if (st.matchId) sendPacket({ t: 'melee', dx: dx, dz: dz });
    },
    sendEvent: function (ev, data) {
      if (isGuestMatch() && ev==='weapon:fire')sendClientState();
      if (st.matchId && ev === 'weapon:fire' && data) sendPacket({ t: 'fire', weapon: data.weapon, rays: data.rays });
    },
    sendMeme: function (lineId, text) {
      if (st.active && st.connected) sendPacket({ t: 'meme', lineId: lineId, text: text });
    },
    sendInteract: function (kind) {
      if (st.active && st.connected && !st.isHost) {
        if(st.matchId)sendClientState();
        sendPacket({ t: 'interact', kind: kind });
      }
    },
    checkMilkHit: checkMilkHit,
    triggerLocalDowned: triggerLocalDowned,
    creditHit: function (id, hit, sausage) {
      sendPacket({ t: 'hit_credit', to: id, targetId: id, hitType: hit.type, label: hit.label, sausage: sausage });
    },
    boardTogether:function(){
      if(!st.isHost||!st.matchId)return;
      releasePatient(st,true);
      Object.values(st.peers).forEach(function(p){releasePatient(p,true);});
    },
    treatCrew:function(){
      if(!st.isHost||!st.matchId)return;
      releasePatient(st,true,true);
      Object.values(st.peers).forEach(function(p){
        releasePatient(p,true,true);
        p.hp=100;
        crew.reply(p.id,'黑市医务包 · 心态恢复，领到一件围裙');
      });
    },
    protectCrew:function(n){
      if(st.isHost)Object.values(st.peers).forEach(function(p){p.armor=(p.armor||0)+n;});
    },
    damagePeer: damagePeer,
    healPeer:function(id,amount){
      var p=st.peers[id];
      if(st.isHost&&p&&!p.downed&&amount>0)p.hp=Math.min(100,p.hp+amount);
    },
    publishState: publishState,
    rescueNearest: rescueNearest,
    nearestDownedPeer: nearestDownedPeer,
    playersListForAI: function () {
      if (!host) return [];
      var arr = [{
        id: 'mj', x: host.P.x, z: host.P.z,
        hidden: host.playerHidden ? host.playerHidden() : false,
        crouch: !!(host.G && host.G.crouch),
        flashOn: !!(host.G && host.G.flashOn),
        downed: st.downed
      }];
      Object.keys(st.peers).forEach(function (id) {
        var p = st.peers[id];
        arr.push({ id: id, x: p.tx, z: p.tz, hidden: p.hidden, crouch: p.crouch, flashOn: !!p.flashOn, downed: p.downed });
      });
      return arr;
    },
    isActive: function () { return st.active && st.connected; },
    isHost: function () { return !st.active || st.isHost; },
    inMatch: function () { return !!st.matchId; },
    isGuestMatch: isGuestMatch,
    waitingForHost: function () {
      if (!st.opening && (!st.active || (st.isHost && st.connected))) return false;
      setLobbyStatus(st.opening || st.isHost ? '正在开启联机房间…' : '等待房主开局。');
      return true;
    },
    isDowned: function () { return st.downed; },
    peerCount: function () { return Object.keys(st.peers).length; },
    players: function () {
      var res = [{ id: st.id || 'local', name: st.name, skin: st.skin, downed: st.downed }];
      Object.keys(st.peers).forEach(function (id) { res.push(st.peers[id]); });
      return res;
    },
    localName: function () { return st.name || 'MJ'; },
    ffEnabled: function () { return st.ffMilk; },
    refreshNetInfo: refreshNetInfo,
    reset: resetMatch
  };
})();
