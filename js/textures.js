/* 夜班 · 实拍贴图接管层（支持 HTTP 加载与单文件内联 Data URL，缺图/跨域自动静默降级） */
(function () {
  'use strict';
  var NS = (window.NS = window.NS || {});
  var THREE = window.THREE;
  var BASE = 'assets/tex/';

  /* 世界 UV 平铺材质配置：
     spec: 'bright' = 亮部抛光反光（瓷砖/金属/卷帘门）
           'wet'    = 暗部湿斑/油渍反光（沥青/水泥地/湿风衣/脏地垫）
           'none'   = 纯哑光（白墙/吊顶/砌块/水泥墙/纸箱/木托盘） */
  var PHOTO_CFG = {
    wall:       { file: 'wall.jpg',      norm: 0.40, spec: 'none' },
    floor:      { file: 'floor.jpg',     norm: 0.45, spec: 'bright' },
    ceil:       { file: 'ceil.jpg',      norm: 0.45, spec: 'none' },
    conc:       { file: 'conc.jpg',      norm: 0.78, spec: 'none' },
    concFloor:  { file: 'concFloor.jpg', norm: 0.72, spec: 'wet', shininess: 32, specColor: 0x3b3e42 },
    tile:       { file: 'tile.jpg',      norm: 0.55, spec: 'bright' },
    wcFloor:    { file: 'bathFloor.jpg', norm: 0.45, spec: 'none' },
    bathFloor:  { file: 'bathFloor.jpg', norm: 0.65, spec: 'bright' },
    block:      { file: 'block.jpg',     norm: 0.85, spec: 'none' },
    corr:       { file: 'corr.jpg',      norm: 0.85, spec: 'bright' },
    shutter:    { file: 'shutter.jpg',   norm: 0.85, spec: 'bright' },
    pallet:     { file: 'pallet.jpg',    norm: 0.80, spec: 'none' },
    metal:      { file: 'metal.jpg',     norm: 0.45, spec: 'bright' },
    paintMetal: { file: 'metal.jpg',     norm: 0.35, spec: 'none' },
    asphalt:    { file: 'asphalt.jpg',   norm: 0.85, spec: 'wet', shininess: 46, specColor: 0x5c646e },
    mat:        { file: 'mat.jpg',       norm: 0.65, spec: 'wet', shininess: 22, specColor: 0x2a2e33, color: 0xdcdcdc },
    wrap:       { file: 'wrap.jpg',      norm: 0.65, spec: 'bright', shininess: 52, specColor: 0x585c62 },
    card:       { file: 'card_1.jpg',    norm: 0.65, spec: 'none' },
    card1:      { file: 'card_1.jpg',    norm: 0.65, spec: 'none' },
    card2:      { file: 'card_2.jpg',    norm: 0.65, spec: 'none' },
    card3:      { file: 'card_3.jpg',    norm: 0.65, spec: 'none' }
  };

  var CORE_STORE = { floor: 1, wall: 1, ceil: 1, metal: 1 };
  var coreLoaded = 0, coreDone = false, onStoreReadyCbs = [];

  var CACHE = {};      // file -> { tex, normal, specBright, specWet }
  var LOADING = {};    // file -> [cb, ...]
  var MATS = {};       // tag -> [material, ...]
  var loader = new THREE.TextureLoader();

  function resolveUrl(relPath) {
    var inline = window.NS_INLINE_ASSETS;
    if (inline && inline[relPath]) return inline[relPath];
    return relPath;
  }

  /* 从已加载的 Image 推算无缝切线空间法线图（降采样到 maxSide<=512 保证毫秒级加载） */
  function makeNormal(img, strength) {
    var maxSide = 512;
    var scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    var w = Math.max(64, Math.round(img.width * scale));
    var h = Math.max(64, Math.round(img.height * scale));
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h);
    var src = g.getImageData(0, 0, w, h).data;
    var out = g.createImageData(w, h), d = out.data;
    var L = new Float32Array(w * h), i, p;
    for (i = 0, p = 0; i < w * h; i++, p += 4) {
      L[i] = (src[p] * 0.299 + src[p + 1] * 0.587 + src[p + 2] * 0.114) / 255;
    }
    var st = strength || 1.1;
    for (var y = 0; y < h; y++) {
      var y0 = ((y - 1 + h) % h) * w, y1 = y * w, y2 = ((y + 1) % h) * w;
      for (var x = 0; x < w; x++) {
        var xl = (x - 1 + w) % w, xr = (x + 1) % w;
        var dx = (L[y0 + xr] + 2 * L[y1 + xr] + L[y2 + xr]) - (L[y0 + xl] + 2 * L[y1 + xl] + L[y2 + xl]);
        var dy = (L[y2 + xl] + 2 * L[y2 + x] + L[y2 + xr]) - (L[y0 + xl] + 2 * L[y0 + x] + L[y0 + xr]);
        var nx = -dx * st, ny = -dy * st, nz = 1;
        var len = Math.sqrt(nx * nx + ny * ny + nz * nz);
        var q = (y * w + x) * 4;
        d[q] = (nx / len * 0.5 + 0.5) * 255;
        d[q + 1] = (ny / len * 0.5 + 0.5) * 255;
        d[q + 2] = (nz / len * 0.5 + 0.5) * 255;
        d[q + 3] = 255;
      }
    }
    g.putImageData(out, 0, 0);
    var t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  }

  /* 高光贴图：invert=false 亮部反光（瓷砖/金属）；invert=true 暗部湿斑反光（湿沥青/油渍/湿风衣） */
  function makeSpec(img, invert) {
    var w = Math.min(512, img.width), h = Math.min(512, img.height);
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h);
    var id = g.getImageData(0, 0, w, h), d = id.data;
    for (var i = 0; i < d.length; i += 4) {
      var luma = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
      var v = invert
        ? Math.max(0, Math.min(1, (0.52 - luma) * 2.4))
        : Math.max(0, Math.min(1, (luma - 0.30) * 1.8));
      d[i] = d[i + 1] = d[i + 2] = v * 255;
    }
    g.putImageData(id, 0, 0);
    var t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }

  function loadFile(file, opts, cb) {
    opts = opts || {};
    var key = file;
    if (CACHE[key]) { if (cb) cb(CACHE[key]); return; }
    if (LOADING[key]) { if (cb) LOADING[key].push(cb); return; }
    LOADING[key] = cb ? [cb] : [];
    var url = resolveUrl(BASE + file);
    loader.load(url, function (tex) {
      if (opts.repeat !== false) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      else tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.anisotropy = 8;
      tex.needsUpdate = true;
      var rec = { tex: tex, img: tex.image, normal: null, specBright: null, specWet: null };
      if (!opts.noMaps && tex.image) {
        try {
          rec.normal = makeNormal(tex.image, opts.normStrength || 1.1);
          if (opts.needBright) rec.specBright = makeSpec(tex.image, false);
          if (opts.needWet) rec.specWet = makeSpec(tex.image, true);
        } catch (e) { /* file:// 跨域污染 canvas 时静默只上颜色图 */ }
      }
      CACHE[key] = rec;
      var q = LOADING[key]; delete LOADING[key];
      for (var i = 0; i < q.length; i++) q[i](rec);
    }, undefined, function () {
      delete LOADING[key];
    });
  }

  /* GLB 配套地砖。旧照片和程序纹理仍独立工作，缺一张贴图不会清空材质。
     r128 采用 Phong，粗糙度只换算为高光强度，保留原始 ARM 方便后续接 PBR。 */
  var FINISH = {
    floor: ['materials/floor_tiles_08/beige_ceramic_', 'basecolor_512.jpg', 'normal_gl_512.png', 'arm_512.png', 2.4 / 1.5, 1],
    wcFloor: ['materials/wc_nonslip67/', 'base_color.png', 'normal_gl.png', 'roughness.png', 1, 0]
  };
  function finishTile(tag, m) {
    var f = FINISH[tag];
    if (!f || !NS.models || NS.models.proxy) return;
    loadFile(f[0]+f[1], {noMaps:true}, function(base) {
      m.map = base.tex;
      m.map.repeat.set(f[4],f[4]);
      m.userData.finish = tag;
      m.bumpMap = m.normalMap = m.specularMap = null;
      m.shininess = tag === 'floor' ? 39 : 15;
      m.needsUpdate = true;
      loadFile(f[0]+f[2], {noMaps:true}, function(rec) {
        m.normalMap = rec.tex;
        m.normalScale.set(0.42,0.42);
        m.needsUpdate = true;
      });
      loadFile(f[0]+f[3], {noMaps:true}, function(rec) {
        if (!rec.spec67) {
          var img=rec.img, c=document.createElement('canvas');
          c.width=img.width; c.height=img.height;
          var g=c.getContext('2d'); g.drawImage(img,0,0);
          var px=g.getImageData(0,0,c.width,c.height), d=px.data;
          for (var i=0;i<d.length;i+=4) {
            var v=255-d[i+f[5]];
            d[i]=d[i+1]=d[i+2]=v;
          }
          g.putImageData(px,0,0);
          rec.spec67=new THREE.CanvasTexture(c);
          rec.spec67.wrapS=rec.spec67.wrapT=THREE.RepeatWrapping;
        }
        m.specularMap=rec.spec67; m.needsUpdate=true;
      });
    });
  }
  function bindMaterial(tag, m, rec) {
    var cfg = PHOTO_CFG[tag];
    if (!cfg || !rec) return;
    m.map = rec.tex;
    if (rec.normal && cfg.norm) {
      m.normalMap = rec.normal;
      if (m.normalScale) m.normalScale.set(cfg.norm, cfg.norm);
    }
    if (cfg.spec === 'bright') {
      if (!rec.specBright && rec.img) { try { rec.specBright = makeSpec(rec.img, false); } catch (e) {} }
      if (rec.specBright) m.specularMap = rec.specBright;
    } else if (cfg.spec === 'wet') {
      if (!rec.specWet && rec.img) { try { rec.specWet = makeSpec(rec.img, true); } catch (e) {} }
      if (rec.specWet) m.specularMap = rec.specWet;
    }
    if (cfg.shininess !== undefined) m.shininess = cfg.shininess;
    if (cfg.specColor !== undefined && m.specular) m.specular.setHex(cfg.specColor);
    if (cfg.color !== undefined && m.color) m.color.setHex(cfg.color);
    m.bumpMap = null; m.bumpScale = 0;
    finishTile(tag, m);
    m.needsUpdate = true;
  }

  /* surface.js 的 mat() 调用此钩子登记材质实例 */
  NS.applyPhoto = function (tag, m) {
    var cfg = PHOTO_CFG[tag];
    if (!cfg) return;
    (MATS[tag] || (MATS[tag] = [])).push(m);
    if (CACHE[cfg.file]) {
      bindMaterial(tag, m, CACHE[cfg.file]);
      return;
    }
    loadFile(cfg.file, {
      repeat: tag !== 'mat' && tag.indexOf('card') !== 0,
      needBright: cfg.spec === 'bright',
      needWet: cfg.spec === 'wet'
    }, function (rec) {
      var list = MATS[tag] || [];
      for (var i = 0; i < list.length; i++) bindMaterial(tag, list[i], rec);
      if (CORE_STORE[tag] && !coreDone) {
        CORE_STORE[tag] = 2;
        coreLoaded++;
        if (coreLoaded >= 4) {
          coreDone = true;
          onStoreReadyCbs.forEach(function (fn) { try { fn(); } catch (e) {} });
          onStoreReadyCbs.length = 0;
        }
      }
    });
  };

  /* 真实商品包装图（assets/tex/real_prod/01.jpg ~ 16.jpg）自动合入 2048x2048 货架图集 */
  NS.patchRealProds = function (tex) {
    if (!tex || !tex.image) return;
    var c = null, g = null, flushTimer = null;
    function flush() {
      flushTimer = null;
      if (!c) return;
      tex.image = c;
      tex.anisotropy = 8;
      tex.needsUpdate = true;
    }
    function applyOne(i, im) {
      if (!c) {
        c = document.createElement('canvas'); c.width = c.height = 2048;
        g = c.getContext('2d');
        g.drawImage(tex.image, 0, 0, 2048, 2048);
      }
      g.drawImage(im, (i % 4) * 512, ((i / 4) | 0) * 512, 512, 512);
      if (!flushTimer) flushTimer = setTimeout(flush, 50);
    }
    var inline = window.NS_INLINE_ASSETS;
    for (var i = 0; i < 16; i++) (function (idx) {
      var num = (idx + 1 < 10 ? '0' : '') + (idx + 1);
      var rel = BASE + 'real_prod/' + num + '.jpg';
      if (inline && !inline[rel]) return;
      var im = new Image();
      im.onload = function () { applyOne(idx, im); };
      im.onerror = function () {};
      im.src = resolveUrl(rel);
    })(i);
  };

  /* 通用单面英雄贴图接口（储物柜门、防火门、关东煮、湿风衣、玻璃雨痕、旧纸底纹） */
  NS.tex = {
    resolve: resolveUrl,
    onStoreReady: function (fn) {
      if (coreDone) fn();
      else onStoreReadyCbs.push(fn);
    },
    loadHero: function (file, opts, cb) {
      loadFile(file, opts || { repeat: false, noMaps: true }, cb);
    },
    loadImage: function (file, cb) {
      var im = new Image();
      im.onload = function () { if (cb) cb(im); };
      im.onerror = function () {};
      im.src = resolveUrl(BASE + file);
    }
  };
})();
