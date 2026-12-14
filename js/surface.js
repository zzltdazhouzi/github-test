/* 夜班 · 程序化表面：贴图、材质、带 UV 的静态批处理
   所有贴图都在运行时用 canvas 画出来，不依赖任何外部图片。
   思路：墙面/地面/货架这些大表面以前只有纯色方块，这里给每一类表面
   配一张可平铺的贴图（污渍、砖缝、划痕、水渍），再按世界坐标铺 UV，
   所以不管方块多大，纹理密度都是一致的。 */
(function () {
  'use strict';
  var NS = (window.NS = window.NS || {});
  var THREE = window.THREE;
  var FONT = '"Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif';

  /* r128 的 Lambert 是逐顶点光照，大平面会严重失真；
     统一改用逐像素的 Phong（关掉高光），效果等同漫反射 */
  // These models own their geometry and materials. Texture caches retain their maps.
  NS.disposeModel = function (root) {
    root.userData.disposed = true;
    if (root.parent) root.parent.remove(root);
    var geometries = new Set(), materials = new Set();
    root.traverse(function (obj) {
      if (obj.geometry && obj.isMesh) geometries.add(obj.geometry);
      if (obj.material) [].concat(obj.material).forEach(function (mat) { materials.add(mat); });
    });
    geometries.forEach(function (geo) { geo.dispose(); });
    materials.forEach(function (mat) { mat.dispose(); });
  };

  NS.lam = function (p) {
    p = p || {};
    p.specular = 0x000000; p.shininess = 0;
    return new THREE.MeshPhongMaterial(p);
  };

  /* ---------- 可复现的随机数：同一个种子，每次进店墙面都一样 ---------- */
  function RNG(seed) {
    var s = seed >>> 0;
    return function () { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  }
  NS.RNG = RNG;

  function mk(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function T(c, o) {
    o = o || {};
    var t = new THREE.CanvasTexture(c);
    if (o.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (o.noMip) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
    t.anisotropy = o.aniso || 4;
    return t;
  }

  /* ---------- 可平铺的值噪声：返回 size×size 的 0..1 数组 ---------- */
  function valueNoise(size, cells, rnd) {
    var grid = new Float32Array(cells * cells), i;
    for (i = 0; i < grid.length; i++) grid[i] = rnd();
    var out = new Float32Array(size * size);
    for (var y = 0; y < size; y++) {
      var fy = y / size * cells, y0 = Math.floor(fy), ty = fy - y0;
      ty = ty * ty * (3 - 2 * ty);
      var ya = (y0 % cells) * cells, yb = ((y0 + 1) % cells) * cells;
      for (var x = 0; x < size; x++) {
        var fx = x / size * cells, x0 = Math.floor(fx), tx = fx - x0;
        tx = tx * tx * (3 - 2 * tx);
        var xa = x0 % cells, xb = (x0 + 1) % cells;
        var a = grid[ya + xa] + (grid[ya + xb] - grid[ya + xa]) * tx;
        var b = grid[yb + xa] + (grid[yb + xb] - grid[yb + xa]) * tx;
        out[y * size + x] = a + (b - a) * ty;
      }
    }
    return out;
  }
  function fbm(size, base, oct, rnd) {
    var out = new Float32Array(size * size), amp = 1, tot = 0, cells = base;
    for (var o = 0; o < oct; o++) {
      var n = valueNoise(size, cells, rnd);
      for (var i = 0; i < out.length; i++) out[i] += n[i] * amp;
      tot += amp; amp *= 0.5; cells *= 2;
    }
    for (var j = 0; j < out.length; j++) out[j] /= tot;
    return out;
  }
  /* 把一张噪声场当作半透明色层铺上去（先画小图再放大，边缘自然柔和） */
  function blotch(g, w, h, field, n, rgb, lo, hi, alpha) {
    var c = mk(n, n), cg = c.getContext('2d'), id = cg.createImageData(n, n), d = id.data;
    for (var i = 0; i < n * n; i++) {
      var v = (field[i] - lo) / (hi - lo);
      v = v < 0 ? 0 : v > 1 ? 1 : v;
      d[i * 4] = rgb[0]; d[i * 4 + 1] = rgb[1]; d[i * 4 + 2] = rgb[2]; d[i * 4 + 3] = v * alpha * 255;
    }
    cg.putImageData(id, 0, 0);
    g.save(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    g.drawImage(c, 0, 0, w, h); g.restore();
  }
  function speckle(g, w, h, n, alpha, light, rnd) {
    for (var i = 0; i < n; i++) {
      var v = rnd();
      g.fillStyle = light ? 'rgba(255,255,255,' + (alpha * v) + ')' : 'rgba(0,0,0,' + (alpha * v) + ')';
      g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2);
    }
  }
  /* 一条带分叉的细裂纹（depth 限制分叉层数，不然会无限递归） */
  function crack(g, x, y, len, ang, rnd, alpha, depth) {
    if (depth === undefined) depth = 2;
    g.strokeStyle = 'rgba(30,28,24,' + alpha + ')'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x, y);
    var n = 6 + ((rnd() * 6) | 0);
    for (var i = 0; i < n; i++) {
      ang += (rnd() - 0.5) * 0.9;
      x += Math.cos(ang) * len / n; y += Math.sin(ang) * len / n;
      g.lineTo(x, y);
      if (depth > 0 && rnd() < 0.12) {
        g.stroke();
        crack(g, x, y, len * 0.35, ang + (rnd() - 0.5) * 1.6, rnd, alpha * 0.7, depth - 1);
        g.beginPath(); g.moveTo(x, y);
      }
    }
    g.stroke();
  }
  /* 往下淌的水渍 */
  function drip(g, w, x, y, len, ww, rgb, a) {
    var gr = g.createLinearGradient(0, y, 0, y + len);
    gr.addColorStop(0, 'rgba(' + rgb + ',' + a + ')'); gr.addColorStop(1, 'rgba(' + rgb + ',0)');
    g.fillStyle = gr; g.fillRect(x, y, ww, len);
    if (x + ww > w) g.fillRect(x - w, y, ww, len);
  }

  /* ================================================================== */
  /*  贴图                                                              */
  /* ================================================================== */
  var TEX = {};

  /* 店内乳胶漆墙面：8m 宽 × 3.2m 高，竖向只铺一次，
     所以墙脚的黑、墙顶的熏黄都落在该在的位置 */
  TEX.wall = function () {
    var w = 1024, h = 512, c = mk(w, h), g = c.getContext('2d'), r = RNG(11), i;
    g.fillStyle = '#cbc9c0'; g.fillRect(0, 0, w, h);
    blotch(g, w, h, fbm(256, 4, 4, r), 256, [104, 98, 86], 0.42, 0.8, 0.24);    // 大片色差
    blotch(g, w, h, fbm(256, 16, 3, r), 256, [70, 66, 58], 0.5, 0.85, 0.13);    // 细碎的脏
    speckle(g, w, h, 2600, 0.05, false, r); speckle(g, w, h, 1400, 0.05, true, r);
    g.globalAlpha = 0.035;                                                    // 滚筒刷痕
    for (i = 0; i < 260; i++) { g.fillStyle = r() < 0.5 ? '#000' : '#fff'; g.fillRect(r() * w, 0, 1, h); }
    g.globalAlpha = 1;
    for (i = 0; i < 3; i++) {                                                 // 补过的腻子
      var px = r() * w, py = 90 + r() * 240, pw = 40 + r() * 70, ph = 30 + r() * 50;
      g.fillStyle = 'rgba(236,234,226,0.5)'; g.fillRect(px, py, pw, ph);
      g.strokeStyle = 'rgba(90,86,78,0.22)'; g.lineWidth = 1; g.strokeRect(px + 0.5, py + 0.5, pw, ph);
    }
    for (i = 0; i < 18; i++) drip(g, w, r() * w, 0, 40 + r() * 190, 3 + r() * 18, '104,84,50', 0.14 + r() * 0.18);
    var y0 = h * (1 - 1.15 / 3.2), y1 = h * (1 - 0.5 / 3.2);                  // 手推车蹭出的横痕
    for (i = 0; i < 80; i++) {
      var yy = y0 + r() * (y1 - y0), xx = r() * w, ll = 18 + r() * 130;
      g.strokeStyle = 'rgba(42,40,36,' + (0.06 + r() * 0.18) + ')'; g.lineWidth = 1 + r() * 2;
      g.beginPath(); g.moveTo(xx, yy); g.lineTo(xx + ll, yy + (r() - 0.5) * 5); g.stroke();
    }
    for (i = 0; i < 5; i++) crack(g, r() * w, 40 + r() * 300, 50 + r() * 90, Math.PI / 2 + (r() - 0.5), r, 0.3);
    for (i = 0; i < 14; i++) {                                                // 钉子眼 + 锈水
      var nx = r() * w, ny = 60 + r() * 300;
      g.fillStyle = 'rgba(30,26,22,0.7)'; g.fillRect(nx, ny, 2, 2);
      drip(g, w, nx, ny, 16 + r() * 40, 2, '120,70,30', 0.3);
    }
    var gb = g.createLinearGradient(0, h - 76, 0, h);                          // 墙脚：拖把水和灰
    gb.addColorStop(0, 'rgba(38,34,28,0)'); gb.addColorStop(1, 'rgba(38,34,28,0.55)');
    g.fillStyle = gb; g.fillRect(0, h - 76, w, 76);
    blotch(g, w, 76, fbm(256, 12, 3, r), 256, [20, 18, 14], 0.45, 0.8, 0.5);
    var gt = g.createLinearGradient(0, 0, 0, 50);                              // 墙顶：灯熏出来的黄
    gt.addColorStop(0, 'rgba(86,70,40,0.34)'); gt.addColorStop(1, 'rgba(86,70,40,0)');
    g.fillStyle = gt; g.fillRect(0, 0, w, 50);
    return T(c, { repeat: true, aniso: 8 });
  };

  /* 抛光地砖：2.4m × 2.4m，四乘四块 600 的砖 */
  TEX.floor = function () {
    var w = 512, h = 512, c = mk(w, h), g = c.getContext('2d'), r = RNG(23), n = 4, s = w / n, i, j;
    for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
      var v = 176 + Math.floor(r() * 16);
      g.fillStyle = 'rgb(' + (v + 4) + ',' + (v + 2) + ',' + (v - 6) + ')';
      g.fillRect(i * s, j * s, s, s);
    }
    blotch(g, w, h, fbm(256, 6, 4, r), 256, [126, 120, 108], 0.4, 0.8, 0.24);   // 石纹
    blotch(g, w, h, fbm(256, 24, 2, r), 256, [250, 248, 240], 0.55, 0.9, 0.12);
    speckle(g, w, h, 1800, 0.05, false, r);
    for (i = 0; i < 46; i++) {                                                 // 鞋底蹭出来的弧形黑印
      var x = r() * w, y = r() * h, a = r() * 6.28, ll = 8 + r() * 34;
      g.strokeStyle = 'rgba(30,28,26,' + (0.08 + r() * 0.16) + ')'; g.lineWidth = 1 + r() * 3;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * ll * 0.5, y + Math.sin(a) * ll * 0.5, x + Math.cos(a) * ll, y + Math.sin(a) * ll); g.stroke();
    }
    g.strokeStyle = '#8b8982'; g.lineWidth = 3;                                // 砖缝
    for (i = 0; i <= n; i++) {
      g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, h); g.stroke();
      g.beginPath(); g.moveTo(0, i * s); g.lineTo(w, i * s); g.stroke();
    }
    g.strokeStyle = 'rgba(40,36,30,0.35)'; g.lineWidth = 1;
    for (i = 0; i <= n; i++) {
      g.beginPath(); g.moveTo(i * s + 2.5, 0); g.lineTo(i * s + 2.5, h); g.stroke();
      g.beginPath(); g.moveTo(0, i * s + 2.5); g.lineTo(w, i * s + 2.5); g.stroke();
    }
    blotch(g, w, h, fbm(256, 10, 3, r), 256, [40, 36, 30], 0.52, 0.82, 0.22);   // 缝里的脏
    for (i = 0; i < 6; i++) {                                                  // 崩掉的角
      var cx = ((r() * n) | 0) * s, cy = ((r() * n) | 0) * s;
      g.fillStyle = '#6f6c64'; g.beginPath();
      g.moveTo(cx, cy); g.lineTo(cx + 5 + r() * 9, cy); g.lineTo(cx, cy + 5 + r() * 9); g.closePath(); g.fill();
    }
    return T(c, { repeat: true, aniso: 8 });
  };
  /* 矿棉板吊顶：2.4m × 2.4m，600 的板 + T 型龙骨 */
  TEX.ceil = function () {
    var w = 512, h = 512, c = mk(w, h), g = c.getContext('2d'), r = RNG(31), n = 4, s = w / n, i, j;
    for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
      var v = 178 + Math.floor(r() * 14);
      g.fillStyle = 'rgb(' + v + ',' + (v + 1) + ',' + v + ')';
      g.fillRect(i * s, j * s, s, s);
    }
    blotch(g, w, h, fbm(256, 5, 3, r), 256, [120, 116, 104], 0.45, 0.85, 0.2);
    g.fillStyle = 'rgba(40,40,38,0.5)';                                       // 矿棉板的小孔
    for (i = 0; i < 5200; i++) g.fillRect(r() * w, r() * h, 1 + r(), 1 + r());
    for (i = 0; i < 3; i++) {                                                  // 漏水留下的一圈黄渍
      var x = r() * w, y = r() * h, rad = 26 + r() * 40;
      var gr = g.createRadialGradient(x, y, rad * 0.2, x, y, rad);
      gr.addColorStop(0, 'rgba(120,90,40,0.05)'); gr.addColorStop(0.7, 'rgba(120,90,40,0.34)'); gr.addColorStop(1, 'rgba(120,90,40,0)');
      g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    g.strokeStyle = '#9a9c9c'; g.lineWidth = 6;                                // 龙骨
    for (i = 0; i <= n; i++) {
      g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, h); g.stroke();
      g.beginPath(); g.moveTo(0, i * s); g.lineTo(w, i * s); g.stroke();
    }
    g.strokeStyle = '#eef0f0'; g.lineWidth = 3;
    for (i = 0; i <= n; i++) {
      g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, h); g.stroke();
      g.beginPath(); g.moveTo(0, i * s); g.lineTo(w, i * s); g.stroke();
    }
    return T(c, { repeat: true, aniso: 4 });
  };

  /* 后仓水泥墙：4m × 3.2m，模板接缝、对拉螺栓孔、返碱、墙脚发霉 */
  TEX.conc = function () {
    var w = 1024, h = 512, c = mk(w, h), g = c.getContext('2d'), r = RNG(43), i;
    g.fillStyle = '#74756f'; g.fillRect(0, 0, w, h);
    blotch(g, w, h, fbm(256, 4, 4, r), 256, [40, 42, 40], 0.4, 0.8, 0.34);
    blotch(g, w, h, fbm(256, 20, 3, r), 256, [150, 150, 144], 0.5, 0.85, 0.16);
    speckle(g, w, h, 4200, 0.1, false, r); speckle(g, w, h, 1600, 0.07, true, r);
    [1.2, 2.4].forEach(function (m) {                                          // 模板接缝
      var y = h * (1 - m / 3.2);
      g.fillStyle = 'rgba(26,26,24,0.6)'; g.fillRect(0, y - 1, w, 2);
      g.fillStyle = 'rgba(255,255,255,0.07)'; g.fillRect(0, y + 1, w, 2);
    });
    for (i = 0; i < 8; i++) {                                                  // 对拉螺栓孔
      var bx = (i + 0.5) * w / 8;
      [0.6, 1.8, 3.0].forEach(function (m) {
        var y = h * (1 - m / 3.2);
        g.fillStyle = 'rgba(18,18,16,0.8)'; g.beginPath(); g.arc(bx, y, 4, 0, 7); g.fill();
        drip(g, w, bx - 2, y, 30 + r() * 50, 4, '20,22,20', 0.3);
      });
    }
    for (i = 0; i < 22; i++) drip(g, w, r() * w, h * (1 - 2.4 / 3.2), 30 + r() * 120, 4 + r() * 20, '210,210,200', 0.1 + r() * 0.12);   // 返碱
    for (i = 0; i < 4; i++) crack(g, r() * w, 60 + r() * 260, 60 + r() * 110, Math.PI / 2 + (r() - 0.5), r, 0.45);
    var gb = g.createLinearGradient(0, h - 120, 0, h);                         // 墙脚返潮发霉
    gb.addColorStop(0, 'rgba(22,26,20,0)'); gb.addColorStop(1, 'rgba(22,26,20,0.7)');
    g.fillStyle = gb; g.fillRect(0, h - 120, w, 120);
    blotch(g, w, 120, fbm(256, 14, 3, r), 256, [16, 26, 14], 0.4, 0.75, 0.6);
    return T(c, { repeat: true, aniso: 4 });
  };

  /* 水泥地坪：3m × 3m，伸缩缝、油渍、灰 */
  TEX.concFloor = function () {
    var w = 512, h = 512, c = mk(w, h), g = c.getContext('2d'), r = RNG(47), i;
    g.fillStyle = '#6a6b66'; g.fillRect(0, 0, w, h);
    blotch(g, w, h, fbm(256, 4, 4, r), 256, [34, 36, 34], 0.4, 0.8, 0.36);
    blotch(g, w, h, fbm(256, 18, 3, r), 256, [160, 160, 152], 0.52, 0.86, 0.16);
    speckle(g, w, h, 5200, 0.12, false, r); speckle(g, w, h, 1800, 0.08, true, r);
    for (i = 0; i < 7; i++) {                                                  // 油渍
      var x = r() * w, y = r() * h, rad = 16 + r() * 46;
      var gr = g.createRadialGradient(x, y, 2, x, y, rad);
      gr.addColorStop(0, 'rgba(14,14,12,0.55)'); gr.addColorStop(1, 'rgba(14,14,12,0)');
      g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    for (i = 0; i < 5; i++) crack(g, r() * w, r() * h, 60 + r() * 120, r() * 6.28, r, 0.4);
    g.fillStyle = 'rgba(20,20,18,0.7)'; g.fillRect(0, 0, w, 3); g.fillRect(0, h / 2, w, 3); g.fillRect(0, 0, 3, h); g.fillRect(w / 2, 0, 3, h);
    return T(c, { repeat: true, aniso: 4 });
  };

  /* 卫生间墙砖：1.2m × 1.2m，300 的白砖 */
  TEX.tile = function () {
    var w = 512, h = 512, c = mk(w, h), g = c.getContext('2d'), r = RNG(53), n = 4, s = w / n, i, j;
    for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
      var v = 196 + Math.floor(r() * 22);
      g.fillStyle = 'rgb(' + v + ',' + (v + 4) + ',' + (v + 2) + ')';
      g.fillRect(i * s, j * s, s, s);
    }
    blotch(g, w, h, fbm(256, 6, 3, r), 256, [120, 130, 124], 0.48, 0.85, 0.18);
    speckle(g, w, h, 900, 0.05, false, r);
    for (i = 0; i < 9; i++) drip(g, w, r() * w, r() * h * 0.6, 40 + r() * 120, 3 + r() * 10, '110,74,40', 0.12 + r() * 0.16);   // 锈水
    for (i = 0; i < 3; i++) crack(g, r() * w, r() * h, 30 + r() * 50, r() * 6.28, r, 0.4);
    g.strokeStyle = '#5c6460'; g.lineWidth = 4;
    for (i = 0; i <= n; i++) {
      g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, h); g.stroke();
      g.beginPath(); g.moveTo(0, i * s); g.lineTo(w, i * s); g.stroke();
    }
    blotch(g, w, h, fbm(256, 12, 3, r), 256, [24, 30, 24], 0.5, 0.82, 0.3);     // 缝里的霉
    return T(c, { repeat: true, aniso: 4 });
  };
  /* 卫生间地砖：1.2m × 1.2m，150 的小砖，脏得厉害 */
  TEX.bathFloor = function () {
    var w = 512, h = 512, c = mk(w, h), g = c.getContext('2d'), r = RNG(59), n = 8, s = w / n, i, j;
    for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
      var v = 120 + Math.floor(r() * 26);
      g.fillStyle = 'rgb(' + (v - 4) + ',' + v + ',' + (v - 2) + ')';
      g.fillRect(i * s, j * s, s, s);
    }
    blotch(g, w, h, fbm(256, 6, 4, r), 256, [20, 24, 20], 0.42, 0.8, 0.4);
    speckle(g, w, h, 2600, 0.1, false, r);
    for (i = 0; i < 60; i++) {                                                 // 头发丝
      var x = r() * w, y = r() * h, a = r() * 6.28, ll = 8 + r() * 26;
      g.strokeStyle = 'rgba(10,10,8,0.5)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * ll * 0.6, y + Math.sin(a) * ll * 0.6, x + Math.cos(a + 0.5) * ll, y + Math.sin(a + 0.5) * ll); g.stroke();
    }
    g.strokeStyle = '#2e3430'; g.lineWidth = 3;
    for (i = 0; i <= n; i++) {
      g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, h); g.stroke();
      g.beginPath(); g.moveTo(0, i * s); g.lineTo(w, i * s); g.stroke();
    }
    return T(c, { repeat: true, aniso: 4 });
  };

  /* 拉丝金属：1m × 1m，颜色由顶点色决定 */
  TEX.metal = function () {
    var w = 256, h = 256, c = mk(w, h), g = c.getContext('2d'), r = RNG(61), i;
    g.fillStyle = '#e4e4e2'; g.fillRect(0, 0, w, h);
    for (i = 0; i < 520; i++) {
      g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,' + (0.03 + r() * 0.06) + ')' : 'rgba(255,255,255,' + (0.04 + r() * 0.08) + ')';
      g.fillRect(r() * w, 0, 1, h);
    }
    blotch(g, w, h, fbm(128, 5, 3, r), 128, [60, 58, 54], 0.5, 0.86, 0.2);       // 灰
    for (i = 0; i < 16; i++) {                                                 // 划痕
      var x = r() * w, y = r() * h, a = r() * 6.28, ll = 10 + r() * 40;
      g.strokeStyle = 'rgba(255,255,255,0.28)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * ll, y + Math.sin(a) * ll); g.stroke();
    }
    return T(c, { repeat: true, aniso: 4 });
  };
  /* 深色喷塑/塑料：近白的中性噪声，靠顶点色染成深灰 */
  TEX.dark = function () {
    var w = 128, h = 128, c = mk(w, h), g = c.getContext('2d'), r = RNG(67);
    g.fillStyle = '#f0f0ee'; g.fillRect(0, 0, w, h);
    blotch(g, w, h, fbm(128, 6, 3, r), 128, [40, 40, 40], 0.45, 0.85, 0.22);
    speckle(g, w, h, 500, 0.07, false, r); speckle(g, w, h, 300, 0.06, true, r);
    return T(c, { repeat: true });
  };
  /* 木纹/防火板：1m × 1m */
  TEX.lam = function () {
    var w = 256, h = 256, c = mk(w, h), g = c.getContext('2d'), r = RNG(71), i;
    g.fillStyle = '#e2dccf'; g.fillRect(0, 0, w, h);
    for (i = 0; i < 150; i++) {
      var y = r() * h;
      g.strokeStyle = 'rgba(90,64,36,' + (0.05 + r() * 0.12) + ')'; g.lineWidth = 1 + r() * 1.5;
      g.beginPath(); g.moveTo(0, y);
      g.bezierCurveTo(w * 0.3, y + (r() - 0.5) * 8, w * 0.6, y + (r() - 0.5) * 8, w, y);
      g.stroke();
    }
    blotch(g, w, h, fbm(128, 4, 3, r), 128, [70, 50, 30], 0.5, 0.88, 0.2);
    return T(c, { repeat: true, aniso: 4 });
  };

  /* 商品包装图集：4×4 共 16 种包装，共享单例贴图，实拍接管后卖场与独立掉落盒同步生效 */
  var sharedProdTex = null;
  TEX.prod = function () {
    if (sharedProdTex) return sharedProdTex;
    var w = 512, h = 512, c = mk(w, h), g = c.getContext('2d'), r = RNG(77), n = 4, s = w / n, i, k;
    var P = [
      ['#d9412f', '#f2e9d0', '#7a1f16'], ['#f2b01e', '#7a1f16', '#ffffff'], ['#2e8b57', '#f4f1de', '#1c4a30'], ['#e87a1e', '#2b2d42', '#fff3d6'],
      ['#7a3fa0', '#ffd166', '#ffffff'], ['#f0e6d2', '#c62f4a', '#2b2d42'], ['#c62f4a', '#ffffff', '#ffd166'], ['#1971c2', '#f1f3f5', '#ffd166'],
      ['#e03131', '#ffffff', '#2b2d42'], ['#f08c00', '#2b2d42', '#ffffff'], ['#0c8599', '#f1f3f5', '#ffd166'], ['#5c940d', '#f4f1de', '#2b2d42'],
      ['#f4f4f4', '#1971c2', '#e03131'], ['#2b2d42', '#f08c00', '#f1f3f5'], ['#9ec5e8', '#ffffff', '#1971c2'], ['#f7b2c4', '#7a1f16', '#ffffff']
    ];
    for (i = 0; i < 16; i++) {
      var x = (i % n) * s, y = Math.floor(i / n) * s, p = P[i], kind = i % 4;
      g.fillStyle = p[0]; g.fillRect(x, y, s, s);
      if (kind === 0) { g.fillStyle = p[1]; g.fillRect(x, y + s * 0.6, s, s * 0.22); }
      else if (kind === 1) { g.fillStyle = p[1]; g.fillRect(x, y, s, s * 0.24); g.fillRect(x, y + s * 0.82, s, s * 0.18); }
      else if (kind === 2) { g.fillStyle = p[1]; g.beginPath(); g.ellipse(x + s / 2, y + s * 0.44, s * 0.38, s * 0.26, 0, 0, 7); g.fill(); }
      else { g.fillStyle = p[1]; g.fillRect(x + s * 0.08, y + s * 0.1, s * 0.84, s * 0.36); }
      g.fillStyle = p[2];                                                       // 标签上的假字
      for (k = 0; k < 3; k++) g.fillRect(x + s * 0.16, y + s * (0.16 + k * 0.08), s * (0.28 + r() * 0.3), s * 0.035);
      g.beginPath(); g.arc(x + s * 0.76, y + s * 0.76, s * 0.1, 0, 7); g.fill();  // 圆形商标
      g.fillStyle = 'rgba(0,0,0,0.55)';                                         // 条码
      for (k = 0; k < 10; k++) g.fillRect(x + s * (0.1 + k * 0.028), y + s * 0.88, 1 + (k % 3), s * 0.08);
      var gr = g.createLinearGradient(x, y, x + s, y + s);                      // 塑料膜反光
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.18)'); gr.addColorStop(0.55, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(x, y, s, s);
    }
    sharedProdTex = T(c, { aniso: 4 });
    return sharedProdTex;
  };
  function cellRect(i) {
    var n = 4, s = 1 / n, cx = (i % n) * s, cy = Math.floor(i / n) * s, e = 2 / 512;
    return [cx + e, 1 - cy - s + e, cx + s - e, 1 - cy - e];
  }

  /* 瓦楞纸箱：每个面铺满整张 */
  TEX.card = function () {
    var w = 256, h = 256, c = mk(w, h), g = c.getContext('2d'), r = RNG(41), k;
    g.fillStyle = '#b8905e'; g.fillRect(0, 0, w, h);
    g.globalAlpha = 0.08; for (k = 0; k < h; k += 4) { g.fillStyle = '#000'; g.fillRect(0, k, w, 1); } g.globalAlpha = 1;
    blotch(g, w, h, fbm(128, 4, 3, r), 128, [70, 48, 24], 0.45, 0.85, 0.26);
    g.fillStyle = 'rgba(218,200,156,0.8)'; g.fillRect(0, h * 0.43, w, h * 0.13);   // 封箱胶带
    g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(0, h * 0.43, w, 3);
    g.fillStyle = 'rgba(58,38,20,0.85)'; g.font = '700 28px ' + FONT; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText('67超市', 16, 46);
    g.font = '18px ' + FONT; g.fillText('配送 · 易碎 · 向上', 16, 82);
    g.beginPath(); g.moveTo(214, 86); g.lineTo(214, 40); g.lineTo(202, 54); g.moveTo(214, 40); g.lineTo(226, 54); g.strokeStyle = 'rgba(58,38,20,0.85)'; g.lineWidth = 4; g.stroke();
    g.fillStyle = '#ece7da'; g.fillRect(w * 0.54, h * 0.64, w * 0.4, h * 0.28);    // 面单
    g.fillStyle = '#2a2a2a';
    for (k = 0; k < 12; k++) g.fillRect(w * 0.57 + k * 7, h * 0.67, 2 + (k % 3), h * 0.09);
    for (k = 0; k < 3; k++) g.fillRect(w * 0.57, h * (0.79 + k * 0.04), w * (0.16 + r() * 0.16), 3);
    return T(c, { aniso: 2 });
  };

  /* 货架价签条：横向平铺，一小段 24cm */
  TEX.tag = function () {
    var w = 256, h = 32, c = mk(w, h), g = c.getContext('2d'), r = RNG(5);
    g.fillStyle = '#e9e7df'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#bdbab0'; g.fillRect(0, 0, w, 3); g.fillRect(0, h - 3, w, 3);
    for (var x = 4; x < w - 34; x += 42) {
      var promo = r() < 0.24;
      g.fillStyle = promo ? '#ffd43b' : '#ffffff'; g.fillRect(x, 5, 36, 22);
      g.fillStyle = '#2b2b2b'; g.fillRect(x + 3, 8, 14 + r() * 10, 3); g.fillRect(x + 3, 13, 8 + r() * 12, 2);
      g.fillStyle = promo ? '#c92a2a' : '#1a1a1a'; g.font = '700 11px Consolas,monospace'; g.textAlign = 'right'; g.textBaseline = 'alphabetic';
      g.fillText((3 + r() * 40).toFixed(1), x + 34, 25);
    }
    return T(c, { repeat: true, aniso: 4 });
  };

  /* 店外沥青：4m × 4m */
  TEX.asphalt = function () {
    var w = 512, h = 512, c = mk(w, h), g = c.getContext('2d'), r = RNG(83), i;
    g.fillStyle = '#26282c'; g.fillRect(0, 0, w, h);
    blotch(g, w, h, fbm(256, 5, 4, r), 256, [8, 9, 10], 0.4, 0.8, 0.4);
    speckle(g, w, h, 9000, 0.3, false, r); speckle(g, w, h, 3600, 0.12, true, r);
    for (i = 0; i < 8; i++) {                                                  // 油渍
      var x = r() * w, y = r() * h, rad = 20 + r() * 50;
      var gr = g.createRadialGradient(x, y, 2, x, y, rad);
      gr.addColorStop(0, 'rgba(4,4,5,0.6)'); gr.addColorStop(1, 'rgba(4,4,5,0)');
      g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    for (i = 0; i < 6; i++) crack(g, r() * w, r() * h, 80 + r() * 140, r() * 6.28, r, 0.6);
    return T(c, { repeat: true, aniso: 8 });
  };

  /* 门口地垫 */
  TEX.mat = function () {
    var w = 256, h = 128, c = mk(w, h), g = c.getContext('2d'), r = RNG(89);
    g.fillStyle = '#2b2d30'; g.fillRect(0, 0, w, h);
    for (var y = 0; y < h; y += 4) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, y, w, 1); }
    speckle(g, w, h, 1400, 0.2, false, r);
    g.fillStyle = 'rgba(226,222,208,0.9)'; g.font = '700 44px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('欢迎光临', w / 2, h / 2 + 2);
    g.strokeStyle = '#17181a'; g.lineWidth = 10; g.strokeRect(0, 0, w, h);
    return T(c, { aniso: 4 });
  };

  /* 天花板出风口：白框 + 灰百叶（不能太黑，不然远看像个黑洞） */
  TEX.vent = function () {
    var w = 128, h = 128, c = mk(w, h), g = c.getContext('2d');
    g.fillStyle = '#e2e4e4'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#4a4e52'; g.fillRect(16, 16, w - 32, h - 32);
    for (var y = 20; y < h - 20; y += 10) { g.fillStyle = '#c2c6c8'; g.fillRect(20, y, w - 40, 5); }
    g.strokeStyle = '#8f9396'; g.lineWidth = 2; g.strokeRect(16, 16, w - 32, h - 32);
    return T(c, { aniso: 4 });
  };

  /* 安全出口指示灯 */
  TEX.exit = function (red) {
    var w = 256, h = 96, c = mk(w, h), g = c.getContext('2d');
    g.fillStyle = red ? '#a10c0c' : '#0a7a3c'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#eafff2'; g.font = '700 44px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('安全出口', w / 2 + 26, h / 2 + 2);
    g.fillRect(22, 26, 22, 14); g.beginPath(); g.arc(33, 18, 8, 0, 7); g.fill();   // 跑动的小人
    g.fillRect(30, 40, 8, 26); g.fillRect(24, 62, 8, 18); g.fillRect(36, 60, 8, 20);
    g.beginPath(); g.moveTo(70, 48); g.lineTo(88, 30); g.lineTo(88, 66); g.closePath(); g.fill();
    return T(c, { aniso: 4 });
  };

  /* 灭火器箱上的字 */
  TEX.fire = function () {
    var w = 128, h = 64, c = mk(w, h), g = c.getContext('2d');
    g.fillStyle = '#b02a2a'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff'; g.font = '700 34px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('灭火器', w / 2, h / 2 + 2);
    return T(c, { aniso: 4 });
  };

  /* 后仓门上的寄存单 */
  TEX.slip = function () {
    var w = 256, h = 340, c = mk(w, h), g = c.getContext('2d'), r = RNG(97);
    g.fillStyle = '#ece5d0'; g.fillRect(0, 0, w, h);
    speckle(g, w, h, 500, 0.06, false, r);
    g.fillStyle = 'rgba(120,90,40,0.12)'; g.beginPath(); g.arc(200, 280, 60, 0, 7); g.fill();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#7a1f16'; g.font = '700 34px "KaiTi","STKaiti","Microsoft YaHei",serif'; g.fillText('寄 存 单', w / 2, 44);
    g.fillStyle = '#6b6252'; g.font = '17px "KaiTi","STKaiti","Microsoft YaHei",serif'; g.fillText('67超市 · 仓库', w / 2, 78);
    g.fillRect(24, 96, w - 48, 1.5);
    g.textAlign = 'left'; g.fillStyle = '#2a2620'; g.font = '21px "KaiTi","STKaiti","Microsoft YaHei",serif';
    g.fillText('物品：服装店展示模特', 26, 128);
    g.font = '700 30px "KaiTi","STKaiti","Microsoft YaHei",serif'; g.fillStyle = '#7a1f16'; g.fillText('　　　× 4 具', 26, 164);
    g.font = '21px "KaiTi","STKaiti","Microsoft YaHei",serif'; g.fillStyle = '#2a2620';
    g.fillText('暂放至：本月底', 26, 206);
    g.fillText('备注：请勿移动', 26, 240);
    g.fillRect(24, 262, w - 48, 1.5);
    g.textAlign = 'right'; g.fillStyle = '#5b5244'; g.fillText('—— 小丑', w - 26, 296);
    g.fillStyle = 'rgba(200,190,160,0.9)'; g.fillRect(w / 2 - 26, 0, 52, 16);    // 胶带
    return T(c, { aniso: 4 });
  };

  /* ---------- 仓库用贴图 ---------- */
  /* 刷白的混凝土砌块墙：2.4m × 2.4m，6 块 × 12 皮，错缝砌法 */
  TEX.block = function () {
    var w = 512, h = 512, c = mk(w, h), g = c.getContext('2d'), r = RNG(101), bw = w / 6, bh = h / 12, i, j;
    g.fillStyle = '#8d8c84'; g.fillRect(0, 0, w, h);                       // 灰缝
    for (j = 0; j < 12; j++) {
      var off = j % 2 ? bw / 2 : 0;
      for (i = -1; i < 6; i++) {
        var v = 178 + Math.floor(r() * 16);
        g.fillStyle = 'rgb(' + (v + 3) + ',' + (v + 2) + ',' + (v - 3) + ')';
        g.fillRect(i * bw + off + 1.5, j * bh + 1.5, bw - 3, bh - 3);
      }
    }
    blotch(g, w, h, fbm(256, 4, 4, r), 256, [120, 114, 100], 0.42, 0.82, 0.22);   // 水渍
    blotch(g, w, h, fbm(256, 7, 4, r), 256, [96, 94, 88], 0.58, 0.82, 0.5);        // 掉漆露出来的水泥色
    blotch(g, w, h, fbm(256, 24, 2, r), 256, [60, 58, 52], 0.5, 0.85, 0.1);      // 刷得不匀
    speckle(g, w, h, 3600, 0.09, false, r);                                       // 砌块的小孔
    for (i = 0; i < 26; i++) {                                                     // 叉车蹭出来的刮痕
      var x = r() * w, y = 60 + r() * 300, ll = 20 + r() * 120;
      g.strokeStyle = 'rgba(40,38,34,' + (0.1 + r() * 0.22) + ')'; g.lineWidth = 1 + r() * 2.5;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + ll, y + (r() - 0.5) * 8); g.stroke();
    }
    for (i = 0; i < 16; i++) drip(g, w, r() * w, r() * 280, 50 + r() * 160, 3 + r() * 14, '118,68,32', 0.22 + r() * 0.25);   // 锈水
    for (i = 0; i < 3; i++) crack(g, r() * w, 40 + r() * 380, 50 + r() * 90, Math.PI / 2 + (r() - 0.5), r, 0.35);
    return T(c, { repeat: true, aniso: 4 });
  };
  /* 波纹铁皮：1.2m × 2.4m，竖向波纹，自攻螺丝一圈一圈往外锈 */
  TEX.corr = function () {
    var w = 256, h = 512, c = mk(w, h), g = c.getContext('2d'), r = RNG(103), x, i;
    g.fillStyle = '#b4bcc2'; g.fillRect(0, 0, w, h);
    for (x = 0; x < w; x++) {                                                   // 6 道波纹
      var s = Math.sin(x / w * 6 * Math.PI * 2);
      g.fillStyle = s > 0 ? 'rgba(255,255,255,' + (0.13 * s) + ')' : 'rgba(0,0,0,' + (-0.2 * s) + ')';
      g.fillRect(x, 0, 1, h);
    }
    blotch(g, w, h, fbm(128, 4, 3, r), 128, [96, 100, 98], 0.45, 0.85, 0.22);
    blotch(g, w, h, fbm(128, 6, 4, r), 128, [132, 70, 30], 0.56, 0.8, 0.55);            // 一片一片的浮锈
    for (i = 0; i < 12; i++) drip(g, w, r() * w, r() * 380, 50 + r() * 120, 2 + r() * 9, '130,70,30', 0.25 + r() * 0.3);
    [70, 330].forEach(function (y) {                                             // 两排螺丝，每颗下面都拖着锈水
      for (var k = 0; k < 6; k++) {
        var sx = (k + 0.5) * w / 6;
        g.fillStyle = 'rgba(140,74,32,0.4)'; g.beginPath(); g.arc(sx, y + 2, 6, 0, 7); g.fill();
        drip(g, w, sx - 3, y + 2, 40 + r() * 90, 5 + r() * 5, '126,64,26', 0.45 + r() * 0.3);
        g.fillStyle = 'rgba(60,62,64,0.9)'; g.fillRect(sx - 2, y - 2, 4, 4);
      }
    });
    speckle(g, w, h, 900, 0.12, false, r);
    return T(c, { repeat: true, aniso: 4 });
  };
  /* 货架立柱：蓝色喷塑 + 叉车刮痕 + 锈点锈水（0.5m × 2.4m） */
  TEX.rackB = function () {
    var w = 128, h = 512, c = mk(w, h), g = c.getContext('2d'), r = RNG(107), i;
    g.fillStyle = '#2c4f8e'; g.fillRect(0, 0, w, h);
    for (i = 0; i < 40; i++) { g.fillStyle = 'rgba(255,255,255,' + (0.02 + r() * 0.05) + ')'; g.fillRect(r() * w, 0, 1 + r() * 2, h); }
    blotch(g, w, h, fbm(128, 4, 3, r), 128, [20, 30, 60], 0.45, 0.85, 0.25);
    for (i = 0; i < 22; i++) {                                                   // 刮到露铁的地方
      var y = r() * h, ll = 6 + r() * 40;
      g.strokeStyle = r() < 0.5 ? 'rgba(190,196,200,0.5)' : 'rgba(120,64,30,0.6)'; g.lineWidth = 1 + r() * 2;
      g.beginPath(); g.moveTo(r() * w, y); g.lineTo(r() * w + ll, y + (r() - 0.5) * 6); g.stroke();
    }
    for (i = 0; i < 26; i++) {                                                   // 锈点 + 往下淌的锈水
      var x = r() * w, yy = r() * (h - 60);
      g.fillStyle = 'rgba(116,58,26,0.75)'; g.fillRect(x, yy, 2 + r() * 4, 2 + r() * 5);
      drip(g, w, x, yy, 14 + r() * 40, 2 + r() * 3, '116,58,26', 0.35);
    }
    return T(c, { repeat: true, aniso: 2 });
  };
  /* 货架横梁：橙色喷塑 + 刮痕 + 锈 */
  TEX.rackO = function () {
    var w = 128, h = 512, c = mk(w, h), g = c.getContext('2d'), r = RNG(109), i;
    g.fillStyle = '#c9581a'; g.fillRect(0, 0, w, h);
    blotch(g, w, h, fbm(128, 4, 3, r), 128, [90, 36, 10], 0.45, 0.85, 0.28);
    for (i = 0; i < 18; i++) {
      var y = r() * h, ll = 8 + r() * 50;
      g.strokeStyle = 'rgba(210,214,216,0.4)'; g.lineWidth = 1 + r() * 2;
      g.beginPath(); g.moveTo(r() * w, y); g.lineTo(r() * w + ll, y + (r() - 0.5) * 4); g.stroke();
    }
    for (i = 0; i < 20; i++) {
      var x = r() * w, yy = r() * (h - 50);
      g.fillStyle = 'rgba(110,54,24,0.7)'; g.fillRect(x, yy, 2 + r() * 5, 2 + r() * 4);
    }
    return T(c, { repeat: true, aniso: 2 });
  };
  /* 锈透了的钢件：柱脚、底板、旧油桶（0.6m × 0.6m） */
  TEX.rust = function () {
    var w = 256, h = 256, c = mk(w, h), g = c.getContext('2d'), r = RNG(113), i;
    g.fillStyle = '#5a3a26'; g.fillRect(0, 0, w, h);
    blotch(g, w, h, fbm(128, 4, 4, r), 128, [150, 78, 30], 0.35, 0.8, 0.75);       // 橙色的浮锈
    blotch(g, w, h, fbm(128, 10, 3, r), 128, [30, 20, 14], 0.4, 0.8, 0.7);        // 黑褐色的锈坑
    blotch(g, w, h, fbm(128, 20, 2, r), 128, [186, 110, 50], 0.55, 0.9, 0.5);
    speckle(g, w, h, 2600, 0.25, false, r); speckle(g, w, h, 900, 0.16, true, r);
    for (i = 0; i < 14; i++) {                                                   // 残留的漆皮
      g.fillStyle = 'rgba(40,70,120,0.5)'; g.fillRect(r() * w, r() * h, 6 + r() * 22, 4 + r() * 14);
    }
    return T(c, { repeat: true, aniso: 2 });
  };
  /* 钢件（屋架、围笼立柱、门框）：拉丝 + 浅锈，用顶点色染深浅 */
  TEX.steel = function () {
    var w = 256, h = 256, c = mk(w, h), g = c.getContext('2d'), r = RNG(127), i;
    g.fillStyle = '#c9ced2'; g.fillRect(0, 0, w, h);
    for (i = 0; i < 300; i++) {
      g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,' + (0.03 + r() * 0.06) + ')' : 'rgba(255,255,255,' + (0.04 + r() * 0.08) + ')';
      g.fillRect(r() * w, 0, 1, h);
    }
    blotch(g, w, h, fbm(128, 5, 3, r), 128, [70, 72, 74], 0.5, 0.86, 0.25);
    for (i = 0; i < 18; i++) {
      var x = r() * w, y = r() * h;
      g.fillStyle = 'rgba(120,62,28,0.55)'; g.fillRect(x, y, 2 + r() * 5, 2 + r() * 5);
    }
    return T(c, { repeat: true, aniso: 2 });
  };
  /* 卷帘门：横向帘片，镀锌板 + 往下淌的锈（1.2m × 1.2m，16 片） */
  TEX.shutter = function () {
    var w = 256, h = 512, c = mk(w, h), g = c.getContext('2d'), r = RNG(131), n = 16, s = h / n, i;
    for (i = 0; i < n; i++) {
      var gr = g.createLinearGradient(0, i * s, 0, (i + 1) * s);
      gr.addColorStop(0, '#c2c8cc'); gr.addColorStop(0.55, '#9da3a8'); gr.addColorStop(0.9, '#5c6166'); gr.addColorStop(1, '#2c3034');
      g.fillStyle = gr; g.fillRect(0, i * s, w, s);
    }
    blotch(g, w, h, fbm(128, 4, 3, r), 128, [80, 84, 84], 0.45, 0.85, 0.25);
    for (i = 0; i < 14; i++) drip(g, w, r() * w, r() * 250, 60 + r() * 200, 3 + r() * 14, '126,66,28', 0.22 + r() * 0.3);
    for (i = 0; i < 60; i++) { g.fillStyle = 'rgba(120,62,28,' + (0.15 + r() * 0.3) + ')'; g.fillRect(r() * w, r() * h, 2 + r() * 8, 1 + r() * 3); }
    return T(c, { repeat: true, aniso: 4 });
  };
  /* 木托盘：1.2m × 1.2m，板条 + 钉眼 */
  TEX.pallet = function () {
    var w = 256, h = 256, c = mk(w, h), g = c.getContext('2d'), r = RNG(137), n = 7, s = w / n, i, k;
    g.fillStyle = '#3a2c1e'; g.fillRect(0, 0, w, h);                              // 板缝
    for (i = 0; i < n; i++) {
      var v = 150 + Math.floor(r() * 40);
      g.fillStyle = 'rgb(' + (v + 26) + ',' + (v - 4) + ',' + (v - 52) + ')';
      g.fillRect(i * s + 2, 0, s - 4, h);
      for (k = 0; k < 14; k++) {                                                  // 木纹
        var yy = r() * h;
        g.strokeStyle = 'rgba(80,52,24,' + (0.08 + r() * 0.16) + ')'; g.lineWidth = 1;
        g.beginPath(); g.moveTo(i * s + 2, yy); g.lineTo(i * s + s - 2, yy + (r() - 0.5) * 10); g.stroke();
      }
      [20, 128, 236].forEach(function (y) { g.fillStyle = 'rgba(40,36,32,0.8)'; g.fillRect(i * s + s / 2 - 1.5, y - 1.5, 3, 3); });
    }
    blotch(g, w, h, fbm(128, 5, 3, r), 128, [60, 40, 20], 0.45, 0.85, 0.3);
    return T(c, { repeat: true, aniso: 2 });
  };
  /* 整托缠膜：里面透出纸箱，外面是缠绕膜的褶皱（1.2m × 1.2m） */
  TEX.wrap = function () {
    var w = 256, h = 256, c = mk(w, h), g = c.getContext('2d'), r = RNG(163), i, j;
    for (j = 0; j < 3; j++) for (i = 0; i < 3; i++) {
      var v = 150 + Math.floor(r() * 50);
      g.fillStyle = 'rgb(' + (v + 26) + ',' + (v + 2) + ',' + (v - 40) + ')';
      g.fillRect(i * w / 3 + 2, j * h / 3 + 2, w / 3 - 4, h / 3 - 4);
      g.fillStyle = 'rgba(70,46,22,0.5)'; g.fillRect(i * w / 3 + 10, j * h / 3 + 14, 40 + r() * 30, 5);
    }
    g.fillStyle = 'rgba(206,220,232,0.55)'; g.fillRect(0, 0, w, h);                 // 膜
    for (i = 0; i < 60; i++) {                                                    // 缠绕的褶皱
      var y = r() * h;
      g.strokeStyle = r() < 0.5 ? 'rgba(255,255,255,' + (0.1 + r() * 0.25) + ')' : 'rgba(120,140,160,' + (0.08 + r() * 0.16) + ')';
      g.lineWidth = 1 + r() * 2;
      g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + (r() - 0.5) * 14, w * 0.6, y + (r() - 0.5) * 14, w, y); g.stroke();
    }
    return T(c, { repeat: true, aniso: 2 });
  };
  /* 地面黄线：磨损的黄色地坪漆，沿 v 方向平铺 */
  TEX.line = function () {
    var w = 32, h = 256, c = mk(w, h), g = c.getContext('2d'), r = RNG(139);
    g.fillStyle = '#c9a227'; g.fillRect(0, 0, w, h);
    blotch(g, w, h, fbm(64, 4, 3, r), 64, [96, 98, 94], 0.5, 0.8, 0.75);          // 磨掉的地方露出水泥
    speckle(g, w, h, 500, 0.3, false, r);
    return T(c, { repeat: true, aniso: 4 });
  };
  /* 黄黑警示条（防撞柱、禁放区），两个方向都能平铺 */
  TEX.hazard = function () {
    var w = 256, h = 256, c = mk(w, h), g = c.getContext('2d'), r = RNG(149), k;
    g.fillStyle = '#d4a81e'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#16181a';
    for (k = -4; k < 8; k++) {
      var x = k * 128;
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 64, 0); g.lineTo(x + 64 - 256, 256); g.lineTo(x - 256, 256); g.closePath(); g.fill();
    }
    blotch(g, w, h, fbm(128, 5, 3, r), 128, [90, 92, 88], 0.5, 0.82, 0.6);
    speckle(g, w, h, 1400, 0.25, false, r);
    return T(c, { repeat: true, aniso: 4 });
  };
  /* 钢丝网（贵重品围笼），带透明通道，用 alphaTest 镂空 */
  TEX.mesh = function () {
    var w = 256, h = 256, c = mk(w, h), g = c.getContext('2d'), n = 6, s = w / n, i;
    g.clearRect(0, 0, w, h);
    g.lineCap = 'round';
    for (i = -n; i <= n * 2; i++) {
      g.strokeStyle = '#555b61'; g.lineWidth = 7;
      g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s + h, h); g.stroke();
      g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s - h, h); g.stroke();
      g.strokeStyle = '#a9b0b6'; g.lineWidth = 3.5;
      g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s + h, h); g.stroke();
      g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s - h, h); g.stroke();
    }
    return T(c, { repeat: true, aniso: 4, noMip: true });
  };
  /* PVC 软门帘：一条一条挂着的透明帘子 */
  TEX.strip = function () {
    var w = 64, h = 512, c = mk(w, h), g = c.getContext('2d'), r = RNG(151), i;
    var gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, 'rgba(214,226,220,0.55)'); gr.addColorStop(0.6, 'rgba(206,220,212,0.42)'); gr.addColorStop(1, 'rgba(150,150,132,0.7)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(0, 0, 3, h); g.fillRect(w - 3, 0, 3, h);     // 边缘的加强筋
    for (i = 0; i < 40; i++) {                                                    // 竖向划痕
      var x = r() * w, y = r() * h;
      g.strokeStyle = 'rgba(255,255,255,' + (0.05 + r() * 0.12) + ')'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 6, y + 20 + r() * 60); g.stroke();
    }
    for (i = 0; i < 26; i++) { g.fillStyle = 'rgba(90,84,70,' + (0.1 + r() * 0.2) + ')'; g.fillRect(r() * w, h - 20 - r() * 120, 2 + r() * 6, 2 + r() * 10); }
    return T(c, { aniso: 2 });
  };
  /* 油桶侧面：一圈包一圈，带卷边、锈斑和标签 */
  TEX.drum = function () {
    var w = 512, h = 256, c = mk(w, h), g = c.getContext('2d'), r = RNG(157), i;
    g.fillStyle = '#2b4d7c'; g.fillRect(0, 0, w, h);
    blotch(g, w, h, fbm(128, 4, 3, r), 128, [18, 30, 56], 0.45, 0.85, 0.3);
    for (i = 0; i < 34; i++) {                                                   // 锈斑
      var x = r() * w, y = r() * h, rad = 4 + r() * 16;
      var rg = g.createRadialGradient(x, y, 1, x, y, rad);
      rg.addColorStop(0, 'rgba(128,66,28,0.85)'); rg.addColorStop(1, 'rgba(128,66,28,0)');
      g.fillStyle = rg; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    [0, h * 0.33, h * 0.66].forEach(function (y) {                               // 卷边
      g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, y - 3, w, 6);
      g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(0, y - 5, w, 2);
    });
    g.fillStyle = '#d8d2c0'; g.fillRect(w * 0.3, h * 0.42, w * 0.4, h * 0.16);     // 标签
    g.fillStyle = '#2a2a2a'; g.font = '700 26px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('液压油 46#', w * 0.5, h * 0.5);
    return T(c, { repeat: true, aniso: 2 });
  };

  /* 贴在墙上的接触阴影：四边柔化的黑色渐变 */
  var SHADOW = null;
  function shadowTex() {
    if (SHADOW) return SHADOW;
    var n = 64, c = mk(n, n), g = c.getContext('2d'), id = g.createImageData(n, n), d = id.data;
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) {
      var u = Math.abs(x / (n - 1) * 2 - 1), v = Math.abs(y / (n - 1) * 2 - 1);
      var a = Math.max(0, 1 - Math.pow(u, 3)) * Math.max(0, 1 - Math.pow(v, 3));
      var i = (y * n + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = 0; d[i + 3] = a * 255;
    }
    g.putImageData(id, 0, 0);
    SHADOW = new THREE.CanvasTexture(c);
    return SHADOW;
  }

  /* ================================================================== */
  /*  材质                                                              */
  /* ================================================================== */
  var MATS = {}, ENV = [], WHM = [];
  var BUMP = { floor: 0.015, bathFloor: 0.015, tile: 0.015, block: 0.022, conc: 0.018, concFloor: 0.018 };
  function phong(p, env) {
    var m = new THREE.MeshPhongMaterial(p);
    if (env) { m.userData.env = env; ENV.push(m); }
    return m;
  }
  /* 仓库用的材质：带一点自发光当"墙面和水泥地互相反射的补光"，
     否则背光的那些面会死黑。停电时由 updateLights 把它压到 0。 */
  function wh(p) {
    var m = phong(p);
    m.emissive.setHex(0x15171a); WHM.push(m);
    return m;
  }
  /* solo=true：给单个 Mesh 用（几何体没有顶点色），否则给批处理网格用 */
  function mat(tag, solo) {
    var key = tag + (solo ? ':solo' : '');
    if (MATS[key]) return MATS[key];
    var t = TEX[tag === 'wcFloor' ? 'bathFloor' : tag], m;
    switch (tag) {
      case 'wall': m = phong({ map: t(), vertexColors: true, specular: 0x181818, shininess: 14 }); break;
      case 'floor': m = phong({ map: t(), vertexColors: true, specular: 0x5a5a5a, shininess: 70 }, 0.2); break;
      case 'ceil': m = phong({ map: t(), vertexColors: true }); break;
      case 'conc': m = phong({ map: t(), vertexColors: true }); break;
      case 'concFloor': m = phong({ map: t(), vertexColors: true, specular: 0x101010, shininess: 10 }); break;
      case 'tile': m = phong({ map: t(), vertexColors: true, specular: 0x4a4a4a, shininess: 50 }, 0.08); break;
      case 'wcFloor': case 'bathFloor': m = phong({ map: t(), vertexColors: true, specular: 0x3a3a3a, shininess: 40 }, 0.12); break;
      case 'metal': m = phong({ map: t(), vertexColors: true, specular: 0x6a6a6a, shininess: 46 }, 0.1); break;
      case 'paintMetal': m = phong({ map: TEX.metal(), vertexColors: true, specular: 0x24282e, shininess: 22 }); break;
      case 'dark': m = phong({ map: t(), vertexColors: true, specular: 0x222222, shininess: 22 }); break;
      case 'lam': m = phong({ map: t(), vertexColors: true, specular: 0x1c1c1c, shininess: 18 }); break;
      case 'prod': m = phong({ map: t(), vertexColors: true, specular: 0x303030, shininess: 30 }, 0.06); break;
      case 'card': case 'card1': case 'card2': case 'card3':
        m = phong({ map: TEX.card(), vertexColors: true }); break;
      case 'tag': m = phong({ map: t(), vertexColors: true }); break;
      case 'asphalt': m = phong({ map: t(), vertexColors: true, specular: 0x0c0c0c, shininess: 8 }); break;
      case 'mat': m = phong({ map: t(), vertexColors: true }); break;
      case 'vent': case 'exit': case 'fire': case 'slip': m = phong({ map: t(), vertexColors: true }); break;
      /* 仓库 */
      case 'block': m = wh({ map: t(), vertexColors: true }); break;
      case 'corr': m = wh({ map: t(), vertexColors: true, specular: 0x2c2c2c, shininess: 22 }); break;
      case 'rackB': case 'rackO': case 'rust': case 'steel': case 'shutter': case 'drum':
        m = wh({ map: t(), vertexColors: true, specular: 0x262626, shininess: 20 }); break;
      case 'pallet': case 'wrap': case 'line': case 'hazard': m = wh({ map: t(), vertexColors: true }); break;
      case 'mesh': m = wh({ map: t(), vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide }); break;
      case 'gloss': m = phong({ vertexColors: true, specular: 0x8a8a8a, shininess: 90 }, 0.3); break;
      default: m = NS.lam({ vertexColors: true });
    }
    if (BUMP[tag]) { m.bumpMap = m.map; m.bumpScale = BUMP[tag]; }
    var isWh = WHM.indexOf(m) >= 0;
    if (solo && m.vertexColors) { m = m.clone(); m.vertexColors = false; if (m.userData.env) ENV.push(m); if (isWh) WHM.push(m); }
    if (NS.applyPhoto) NS.applyPhoto(tag, m);
    if (tag === 'prod' && !solo && NS.patchRealProds) NS.patchRealProds(m.map);
    MATS[key] = m;
    return m;
  }
  NS.surf = {
    tex: TEX, mat: mat, cellRect: cellRect, envTex: null, whMats: WHM,
    setEnvStrength: function (k) {
      ENV.forEach(function (m) { m.reflectivity = m.userData.env * k; });
    },
    /* 场景搭好之后，用场景本身渲染一张立方体环境图，给地砖/陶瓷这些光滑表面做反射 */
    _envRT: null,
    bakeEnv: function (renderer, scene, x, y, z) {
      if (!renderer) return null;
      try {
        var prevRT = NS.surf._envRT;
        var rt = new THREE.WebGLCubeRenderTarget(128);
        var cc = new THREE.CubeCamera(0.1, 60, rt);
        cc.position.set(x, y, z);
        scene.add(cc);
        cc.update(renderer, scene);
        scene.remove(cc);
        NS.surf._envRT = rt;
        NS.surf.envTex = rt.texture;
        ENV.forEach(function (m) {
          m.envMap = rt.texture; m.combine = THREE.MixOperation;
          m.reflectivity = m.userData.env; m.needsUpdate = true;
        });
        if (prevRT) prevRT.dispose();
        return rt.texture;
      } catch (e) { return null; }
    },
    shadow: function (scene, x, z, w, d, alpha, y) {
      var m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
        map: shadowTex(), transparent: true, opacity: alpha === undefined ? 0.5 : alpha, depthWrite: false
      }));
      m.rotation.x = -Math.PI / 2; m.scale.set(w, d, 1); m.position.set(x, y || 0.006, z);
      scene.add(m);
      return m;
    }
  };

  /* ================================================================== */
  /*  静态批处理：按材质分组，UV 取世界坐标                             */
  /* ================================================================== */
  /* 每种材质的世界 UV 密度：[u, v] = 每米多少个贴图周期 */
  var UVS = {
    wall: [1 / 8, 1 / 3.2], conc: [1 / 4, 1 / 3.2], floor: [1 / 2.4, 1 / 2.4], ceil: [1 / 2.4, 1 / 2.4],
    concFloor: [1 / 3, 1 / 3], tile: [1 / 1.2, 1 / 1.2], bathFloor: [1 / 1.2, 1 / 1.2], wcFloor: [1 / 1.2, 1 / 1.2], asphalt: [1 / 4, 1 / 4],
    metal: [1, 1], dark: [1, 1], lam: [1, 1], plain: [1, 1], gloss: [1, 1],
    block: [1 / 1.5, 1 / 1.5], corr: [1 / 1.2, 1 / 2.4], rackB: [1 / 0.5, 1 / 2.4], rackO: [1 / 0.5, 1 / 2.4],
    rust: [1 / 0.6, 1 / 0.6], steel: [1, 1], shutter: [1 / 1.2, 1 / 1.2], pallet: [1 / 1.2, 1 / 1.2], wrap: [1 / 1.2, 1 / 1.2],
    hazard: [1 / 0.4, 1 / 0.4], mesh: [1 / 0.5, 1 / 0.5], drum: [1, 1],
    card1: [1, 1], card2: [1, 1], card3: [1, 1]
  };
  var FACE = [
    [[1, 0, 0], [1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]],
    [[-1, 0, 0], [-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]],
    [[0, 1, 0], [-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]],
    [[0, -1, 0], [-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]],
    [[0, 0, 1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]],
    [[0, 0, -1], [1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]
  ];

  function Batch() { this.g = {}; this.order = []; this.rnd = RNG(2024); }
  Batch.prototype.grp = function (tag) {
    var g = this.g[tag];
    if (!g) { g = this.g[tag] = { p: [], n: [], c: [], uv: [], i: [], count: 0 }; this.order.push(tag); }
    return g;
  };
  /* uv：不传 = 世界坐标平铺；'fit' = 每个面铺满整张；[u0,v0,u1,v1] = 铺到图集的某一格 */
  Batch.prototype.box = function (cx, cy, cz, w, h, d, color, tag, uv) {
    tag = tag || 'plain';
    var G = this.grp(tag), col = color.isColor ? color : new THREE.Color(color);
    var hx = w / 2, hy = h / 2, hz = d / 2, sc = UVS[tag] || UVS.plain, rect = null;
    if (tag === 'prod' && !uv) rect = cellRect((this.rnd() * 16) | 0);
    else if (tag === 'card' && !uv) {
      tag = 'card' + (1 + ((this.rnd() * 3) | 0));
      G = this.grp(tag); sc = UVS[tag] || UVS.plain; rect = [0, 0, 1, 1];
    }
    else if (uv === 'fit') rect = [0, 0, 1, 1];
    else if (uv && uv.length === 4) rect = uv;
    for (var f = 0; f < 6; f++) {
      var n = FACE[f][0], base = G.count;
      for (var k = 1; k < 5; k++) {
        var v = FACE[f][k], x = cx + v[0] * hx, y = cy + v[1] * hy, z = cz + v[2] * hz;
        G.p.push(x, y, z);
        G.n.push(n[0], n[1], n[2]);
        G.c.push(col.r, col.g, col.b);
        if (rect) G.uv.push(k === 1 || k === 4 ? rect[0] : rect[2], k <= 2 ? rect[1] : rect[3]);
        else if (n[0] !== 0) G.uv.push(z * sc[0], y * sc[1]);
        else if (n[1] !== 0) G.uv.push(x * sc[0], z * sc[1]);
        else G.uv.push(x * sc[0], y * sc[1]);
      }
      G.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
      G.count += 4;
    }
    return this;
  };
  /* 单面贴片：dir = 'x+' 'x-' 'y+' 'y-' 'z+' 'z-'，w/h 沿该面可见的两个方向
     uv 不传且该材质有世界 UV 密度（地面、吊顶、水泥地）时按世界坐标平铺，否则铺满整张 */
  Batch.prototype.quad = function (cx, cy, cz, w, h, dir, color, tag, uv) {
    tag = tag || 'plain';
    var G = this.grp(tag), col = color.isColor ? color : new THREE.Color(color);
    var rect = uv || [0, 0, 1, 1], hw = w / 2, hh = h / 2, base = G.count, P, n;
    var sc = !uv && UVS[tag] ? UVS[tag] : null;
    switch (dir) {
      case 'x+': P = [[0, -hh, hw], [0, -hh, -hw], [0, hh, -hw], [0, hh, hw]]; n = [1, 0, 0]; break;
      case 'x-': P = [[0, -hh, -hw], [0, -hh, hw], [0, hh, hw], [0, hh, -hw]]; n = [-1, 0, 0]; break;
      case 'y+': P = [[-hw, 0, hh], [hw, 0, hh], [hw, 0, -hh], [-hw, 0, -hh]]; n = [0, 1, 0]; break;
      case 'y-': P = [[-hw, 0, -hh], [hw, 0, -hh], [hw, 0, hh], [-hw, 0, hh]]; n = [0, -1, 0]; break;
      case 'z+': P = [[-hw, -hh, 0], [hw, -hh, 0], [hw, hh, 0], [-hw, hh, 0]]; n = [0, 0, 1]; break;
      default: P = [[hw, -hh, 0], [-hw, -hh, 0], [-hw, hh, 0], [hw, hh, 0]]; n = [0, 0, -1];
    }
    var U = [[rect[0], rect[1]], [rect[2], rect[1]], [rect[2], rect[3]], [rect[0], rect[3]]];
    for (var k = 0; k < 4; k++) {
      var px = cx + P[k][0], py = cy + P[k][1], pz = cz + P[k][2];
      G.p.push(px, py, pz);
      G.n.push(n[0], n[1], n[2]);
      G.c.push(col.r, col.g, col.b);
      if (sc) {
        if (n[0] !== 0) G.uv.push(pz * sc[0], py * sc[1]);
        else if (n[1] !== 0) G.uv.push(px * sc[0], pz * sc[1]);
        else G.uv.push(px * sc[0], py * sc[1]);
      } else G.uv.push(U[k][0], U[k][1]);
    }
    G.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
    G.count += 4;
    return this;
  };
  /* 任意方向的方管/方钢：从 p0 到 p1，截面 w × h。
     屋架的斜撑、货架的斜撑、水管这类不沿坐标轴的构件用它。
     up：截面的"上"方向参考（默认世界 Y；构件竖直时自动改用 X） */
  Batch.prototype.beam = function (p0, p1, w, h, color, tag) {
    tag = tag || 'plain';
    var G = this.grp(tag), col = color.isColor ? color : new THREE.Color(color);
    var ax = new THREE.Vector3(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]), len = ax.length();
    if (len < 1e-6) return this;
    ax.divideScalar(len);
    var up = Math.abs(ax.y) > 0.92 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    var sd = new THREE.Vector3().crossVectors(ax, up).normalize();      // 截面的"右"
    var upv = new THREE.Vector3().crossVectors(sd, ax).normalize();     // 截面的"上"
    var sc = UVS[tag] || UVS.plain, hw = w / 2, hh = h / 2, i, k;
    /* 六个面：[法线, 面内 u 方向, u 半长, 面内 v 方向, v 半长, 沿法线偏移量] */
    var upn = new THREE.Vector3().copy(upv).negate(), axn = new THREE.Vector3().copy(ax).negate();
    var sdn = sd.clone().negate();
    var F = [
      [upv, ax, len / 2, sd, hw, hh],
      [upn, ax, len / 2, sd, hw, hh],
      [sd, ax, len / 2, upv, hh, hw],
      [sdn, ax, len / 2, upv, hh, hw],
      [ax, sd, hw, upv, hh, len / 2],
      [axn, sd, hw, upv, hh, len / 2]
    ];
    var q = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    var c = new THREE.Vector3((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2);
    for (i = 0; i < F.length; i++) {
      var n = F[i][0], U = F[i][1], hu = F[i][2], V = F[i][3], hv = F[i][4], off = F[i][5], base = G.count;
      for (k = 0; k < 4; k++) {
        G.p.push(
          c.x + n.x * off + U.x * q[k][0] * hu + V.x * q[k][1] * hv,
          c.y + n.y * off + U.y * q[k][0] * hu + V.y * q[k][1] * hv,
          c.z + n.z * off + U.z * q[k][0] * hu + V.z * q[k][1] * hv
        );
        G.n.push(n.x, n.y, n.z);
        G.c.push(col.r, col.g, col.b);
        G.uv.push((q[k][0] + 1) * hu * sc[0], (q[k][1] + 1) * hv * sc[1]);
      }
      /* 顶点顺序按法线方向校正，保证正面朝外 */
      if (new THREE.Vector3().crossVectors(U, V).dot(n) > 0) G.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
      else G.i.push(base, base + 2, base + 1, base, base + 3, base + 2);
      G.count += 4;
    }
    return this;
  };
  /* 每种材质出一个网格，合并成一个 Group */
  Batch.prototype.build = function () {
    var grp = new THREE.Group();
    for (var i = 0; i < this.order.length; i++) {
      var tag = this.order[i], G = this.g[tag];
      if (!G.count) continue;
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(G.p, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(G.n, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(G.c, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(G.uv, 2));
      geo.setIndex(G.i);
      var m = new THREE.Mesh(geo, mat(tag));
      m.name = 'batch:' + tag;
      grp.add(m);
    }
    return grp;
  };
  NS.Batch = Batch;
})();
