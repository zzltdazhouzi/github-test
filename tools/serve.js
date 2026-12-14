'use strict';
var http = require('http');
var fs = require('fs');
var os = require('os');
var path = require('path');
var crypto = require('crypto');

var ROOT = path.resolve(__dirname, '..');
var PORT = Number(process.argv[2]) || 8000;
var MIME = {
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.html': 'text/html; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png':  'image/png',
  '.webp': 'image/webp',
  '.svg':  'image/svg+xml',
  '.mp3':  'audio/mpeg',
  '.ogg':  'audio/ogg',
  '.wav':  'audio/wav',
  '.json': 'application/json; charset=utf-8'
};

var MAX_MESSAGE = 64 * 1024;
var peers = new Map();
var roomHost = null;
var lanServer = null;
var lanAddress = '';
var roomOpening = null;
var roomGeneration = 0;
var hostOnly = new Set(['start_match', 'state', 'hurt', 'rescued', 'hit_credit', 'milkface']);
var guestOnly = new Set(['cstate', 'interact', 'rescue', 'melee']);
var shared = new Set(['fire', 'meme']);
var seq = 0;

function detectLanIPs() {
  var ifs = os.networkInterfaces(), ips = [];
  Object.keys(ifs).forEach(function (k) {
    (ifs[k] || []).forEach(function (a) {
      if (a && a.family === 'IPv4' && !a.internal && a.address.indexOf('169.254.') !== 0) {
        if (ips.indexOf(a.address) < 0) ips.push(a.address);
      }
    });
  });
  function prio(ip) {
    if (ip.indexOf('26.') === 0) return 0;      // Radmin VPN 优先
    if (ip.indexOf('192.168.') === 0) return 1;
    if (ip.indexOf('10.') === 0) return 2;
    return 3;
  }
  ips.sort(function (a, b) {
    var d = prio(a) - prio(b);
    return d !== 0 ? d : a.localeCompare(b);
  });
  return { ips: ips, preferred: ips[0] || '127.0.0.1' };
}

function writeJSON(res, code, obj) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(obj));
}

function sendWS(socket, str) {
  if (!socket || socket.destroyed) return;
  var payload = Buffer.from(str, 'utf8');
  var len = payload.length, hdr;
  if (len < 126) {
    hdr = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    hdr = Buffer.alloc(4);
    hdr[0] = 0x81; hdr[1] = 126; hdr.writeUInt16BE(len, 2);
  } else {
    hdr = Buffer.alloc(10);
    hdr[0] = 0x81; hdr[1] = 127; hdr.writeBigUInt64BE(BigInt(len), 2);
  }
  writeSocket(socket, Buffer.concat([hdr, payload]));
}

function sendControl(socket, op, buf) {
  if (!socket || socket.destroyed) return;
  var b = buf ? buf.slice(0, 125) : Buffer.alloc(0);
  var hdr = Buffer.from([0x80 | (op & 0x0f), b.length]);
  writeSocket(socket, Buffer.concat([hdr, b]));
}

function writeSocket(socket, data) {
  if (socket.destroyed) return;
  if (socket.writableLength + data.length > MAX_MESSAGE * 4) {
    socket.destroy();
    return;
  }
  socket.write(data);
}

function loopback(address) {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

function openRoom() {
  if (lanServer) return Promise.resolve(lanAddress);
  if (roomOpening) return roomOpening;
  var generation = roomGeneration;
  roomOpening = (async function () {
    for (var ip of detectLanIPs().ips) {
      var candidate = makeServer();
      var port = await new Promise(function (resolve) {
        candidate.once('error', function () { resolve(0); });
        candidate.listen(0, ip, function () { resolve(candidate.address().port); });
      });
      if (!port) continue;
      if (generation !== roomGeneration) { candidate.close(); return ''; }
      lanServer = candidate;
      lanAddress = ip + ':' + port;
      return lanAddress;
    }
    return '';
  })().finally(function () { roomOpening = null; });
  return roomOpening;
}

function closeRoom() {
  roomGeneration++;
  if (lanServer) lanServer.close();
  lanServer = null;
  lanAddress = '';
  roomHost = null;
  var connected = Array.from(peers.values());
  peers.clear();
  connected.forEach(function (peer) { peer.socket.destroy(); });
}

function request(req, res) {
  var reqPath;
  try {
    reqPath = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname);
  } catch (e) {
    return writeJSON(res, 400, { ok: false, error: '无效请求路径' });
  }
  if (reqPath === '/api/netinfo') {
    var net = detectLanIPs();
    return writeJSON(res, 200, { ok: true, ips: net.ips, hosting: !!lanServer, addr: lanAddress || '127.0.0.1:' + PORT });
  }
  if (reqPath === '/api/room/open' || reqPath === '/api/room/close') {
    if (req.method !== 'POST') return writeJSON(res, 405, { ok: false });
    if (!loopback(req.socket.remoteAddress) || (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host)) {
      return writeJSON(res, 403, { ok: false, error: '请在本机游戏页面管理房间' });
    }
    if (reqPath.endsWith('/close')) {
      closeRoom();
      return writeJSON(res, 200, { ok: true, hosting: false });
    }
    if (roomHost) return writeJSON(res, 409, { ok: false, error: '已经有房主在游戏中' });
    openRoom().then(function (addr) {
      if (!addr) return writeJSON(res, 503, { ok: false, error: '没有可用于联机的局域网地址' });
      writeJSON(res, 200, { ok: true, hosting: true, addr: addr });
    });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
  if (reqPath === '/favicon.ico') { res.writeHead(204); res.end(); return; }
  if (reqPath === '/') reqPath = '/index.html';
  var ext = path.extname(reqPath).toLowerCase();
  var cleanSegments = reqPath.split('/').every(function (part) { return part !== '..' && part !== '.'; });
  var allowed = cleanSegments && (reqPath === '/index.html' || reqPath === '/assets/ui/shift.css' || reqPath === '/three.min.js' ||
    /^\/js\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.js$/.test(reqPath) ||
    /^\/assets\/models\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:glb|gltf|bin|png|jpe?g|webp)$/i.test(reqPath) ||
    ((/^\/assets\/(?:tex|audio|voice)\/[a-z0-9_./-]+$/i.test(reqPath) ||
      (loopback(req.socket.remoteAddress) && /^\/assets\/voice_dev\/[a-z0-9_./-]+$/i.test(reqPath))) &&
      MIME[ext]));
  if (!allowed) { res.writeHead(404); res.end(); return; }
  fs.readFile(path.join(ROOT, reqPath), function (err, data) {
    if (err) { res.writeHead(404); res.end('Not Found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[ext], 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}

function route(peer, payload) {
  var msg;
  try { msg = JSON.parse(payload.toString('utf8')); } catch (e) { return; }
  if (!msg || Array.isArray(msg) || typeof msg !== 'object') return;
  var fromHost = peer === roomHost;
  if (!shared.has(msg.t) && !(fromHost ? hostOnly : guestOnly).has(msg.t)) return;
  msg.from = peer.id;
  var out = JSON.stringify(msg);
  if (Object.hasOwn(msg, 'to')) {
    var target = peers.get(msg.to);
    if (target) sendWS(target.socket, out);
    return;
  }
  peers.forEach(function (target) { if (target !== peer) sendWS(target.socket, out); });
}

function receiveFrames(peer, head) {
  var socket = peer.socket, buf = Buffer.alloc(0), message = [], size = 0;
  function receive(chunk) {
    if (socket.destroyed) return;
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      var b0 = buf[0], b1 = buf[1];
      var fin = !!(b0 & 0x80), op = b0 & 0x0f;
      var len = b1 & 0x7f, off = 2;
      if ((b0 & 0x70) || !(b1 & 0x80)) { socket.destroy(); return; }
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2); off = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2)); off = 10;
      }
      var control = op >= 8;
      if (len > MAX_MESSAGE || (control && (!fin || len > 125)) ||
          (!control && size + len > MAX_MESSAGE)) { socket.destroy(); return; }
      if (buf.length < off + 4 + len) return;
      var payload = Buffer.allocUnsafe(len);
      for (var i = 0; i < len; i++) payload[i] = buf[off + 4 + i] ^ buf[off + (i & 3)];
      buf = buf.subarray(off + 4 + len);
      if (op === 8) { sendControl(socket, 8, payload); socket.end(); return; }
      if (op === 9) { sendControl(socket, 10, payload); continue; }
      if (op === 10) continue;
      if (op !== (message.length ? 0 : 1)) { socket.destroy(); return; }
      message.push(payload); size += payload.length;
      if (fin) {
        route(peer, Buffer.concat(message, size));
        message = []; size = 0;
      }
    }
  }
  socket.on('data', receive);
  if (head.length) receive(head);
}

function upgrade(req, socket, head) {
  var u;
  try { u = new URL(req.url || '/', 'http://localhost'); } catch (e) { socket.destroy(); return; }
  var key = String(req.headers['sec-websocket-key'] || '').trim();
  if (u.pathname !== '/ws' || req.method !== 'GET' ||
      String(req.headers.upgrade).toLowerCase() !== 'websocket' ||
      !String(req.headers.connection).toLowerCase().split(/,\s*/).includes('upgrade') ||
      req.headers['sec-websocket-version'] !== '13' || !/^[A-Za-z0-9+/]{22}==$/.test(key)) {
    socket.destroy();
    return;
  }

  var wantHost = u.searchParams.get('role') === 'host';
  var canJoin = lanServer && (wantHost ? !roomHost && loopback(socket.remoteAddress) : roomHost);
  var accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  socket.on('error', function () { socket.destroy(); });
  if (!canJoin || peers.size >= 4) {
    var reason = peers.size >= 4 ? '房间已满' : (wantHost ? '房主已存在或房间未开启' : '房间未开启或房主尚未连接');
    var status = Buffer.from([0x03, 0xf0]);
    sendControl(socket, 8, Buffer.concat([status, Buffer.from(reason)]));
    socket.end();
    return;
  }
  var info = {
    id: 'p' + (++seq), name: (u.searchParams.get('name') || 'MJ').slice(0, 12),
    skin: (u.searchParams.get('skin') || 'classic').slice(0, 32), role: wantHost ? 'host' : 'client'
  };
  var client = { id: info.id, info: info, socket: socket };
  if (wantHost) roomHost = client;
  var existing = Array.from(peers.values(), function (p) { return p.info; });
  peers.set(client.id, client);
  sendWS(socket, JSON.stringify({ t: 'welcome', id: client.id, hostId: roomHost.id, peers: existing }));
  peers.forEach(function (p) {
    if (p !== client) sendWS(p.socket, JSON.stringify({ t: 'peer_join', peer: info }));
  });
  socket.on('close', function () {
    if (!peers.delete(client.id)) return;
    if (client === roomHost) { closeRoom(); return; }
    peers.forEach(function (p) { sendWS(p.socket, JSON.stringify({ t: 'peer_leave', id: client.id })); });
  });
  receiveFrames(client, head);
}

function makeServer() {
  var server = http.createServer(request);
  server.on('upgrade', upgrade);
  return server;
}

makeServer().listen(PORT, '127.0.0.1', function () {
  console.log('夜班 · 67超市 已启动：http://127.0.0.1:' + PORT + '/');
  console.log('在游戏大厅开启房间后，才会显示可分享的局域网地址。');
});
