/* =============================================================================
 * render.js — 表现层：DOM 精灵 + Canvas 粒子
 * 负责：鱼/水草/鱼粮的 DOM 增删与运动、污物、气泡、光斑、昼夜滤镜
 * 不负责：数值结算（那是 state.js 的活）
 * ========================================================================== */
(function (global) {
  'use strict';
  const AQ = global.AQ || (global.AQ = {});
  const C = () => AQ.CONFIG;
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const rnd = (a, b) => a + Math.random() * (b - a);

  const R = {
    state: null,
    tank: null, fx: null, ctx: null,
    W: 0, H: 0, dpr: 1,
    fishEls: new Map(),
    plantEls: new Map(),
    aspect: {},               // 鱼种 → 宽高比
    food: [],
    dirt: [],
    bubbles: [],
    specks: [],
    brush: null,
    lastNight: null
  };

  const SUBSTRATE = 0.9;      // 底砂高度（占缸高比例）

  /* ------------------------------------------------------------------ 初始化 */
  R.init = function (tankEl, fxEl) {
    R.tank = tankEl;
    R.fx = fxEl;
    R.ctx = fxEl.getContext('2d');
    R.resize();
    R.initBg();
    window.addEventListener('resize', () => R.resize());
    if (window.ResizeObserver) new ResizeObserver(() => R.resize()).observe(tankEl);
    // 气泡 & 悬浮杂质
    for (let i = 0; i < 26; i++) R.bubbles.push(newBubble());
    for (let i = 0; i < 70; i++) R.specks.push(newSpeck());
  };

  R.resize = function () {
    if (!R.tank) return;
    R.W = Math.max(1, R.tank.offsetWidth || R.tank.clientWidth || 1);
    R.H = Math.max(1, R.tank.offsetHeight || R.tank.clientHeight || 1);
    R.dpr = Math.min(window.matchMedia("(pointer: coarse)").matches ? 1.25 : 2, window.devicePixelRatio || 1);
    R.fx.width = Math.round(R.W * R.dpr);
    R.fx.height = Math.round(R.H * R.dpr);
    R.fx.style.width = R.W + 'px';
    R.fx.style.height = R.H + 'px';
    R.ctx.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
    R.k = clamp(Math.min(R.W / 1300, R.H / 620), 0.48, 1.05);
    R.resizeBg();
    R.bubbles.forEach(b => { if (b.y > R.H) b.y = rnd(0, R.H); });
    // 尺寸变了，鱼卵按新坐标重建
    if (R.eggEls) { R.eggEls.forEach(el => el.remove()); R.eggEls.clear(); }
    // 窗口尺寸变了，水草要重新贴到底砂上
    if (R.state) {
      R.state.plants.forEach(p => {
        const rec = R.plantEls.get(p.uid);
        if (rec) placePlant(p, rec.el, rec.img);
      });
    }
  };

  /* ------------------------------------------------------------------ 工具 */
  function newBubble() {
    const r = rnd(1, 3.4);
    return { x: rnd(0, R.W || 1200), y: rnd(0, R.H || 800), r, vy: rnd(14, 42), wob: rnd(0, 6.28), wamp: rnd(0.4, 1.4) };
  }
  function newSpeck() {
    return { x: rnd(0, R.W || 1200), y: rnd(0, R.H || 800), r: rnd(0.6, 1.8), vx: rnd(-6, 6), vy: rnd(-4, 4), a: rnd(0.12, 0.45) };
  }

  R.px = f => ({ x: f.x * R.W, y: f.y * R.H });
  R.fishWidth = function (f) {
    const sp = AQ.getSpecies(f.sp);
    if (!sp) return 60;
    const st = C().STAGES[f.stage] || C().STAGES[0];
    const geneSize = (f.genes && f.genes.size) ? f.genes.size : 1;
    return (C().SIZE_BASE + sp.cm * C().SIZE_K) * st.scale * geneSize * (R.k || 1);
  };
  function fishKey(f) { return f.sp + ':' + (f.morph || 0); }
  R.fishAspect = f => R.aspect[fishKey(f)] || 2.2;

  /* --------------------------------------------------------------- 鱼的同步 */
  function makeFishEl(f) {
    const sp = AQ.getSpecies(f.sp);
    const el = document.createElement('div');
    el.className = 'fish';
    el.dataset.uid = f.uid;
    el.dataset.sp = f.sp;

    const flip = document.createElement('div');
    flip.className = 'flip';

    const img = document.createElement('img');
    img.src = 'assets/species/' + AQ.morphFile(sp, f.morph || 0);
    img.alt = sp.name;
    img.draggable = false;
    img.decoding = 'async';
    img.addEventListener('load', () => {
      R.aspect[fishKey(f)] = img.naturalWidth / Math.max(1, img.naturalHeight);
      layoutFish(f, el, img);
    });

    flip.appendChild(img);
    el.appendChild(flip);
    R.tank.appendChild(el);
    layoutFish(f, el, img);
    return { el, img, flip };
  }

  function layoutFish(f, el, img) {
    const w = R.fishWidth(f);
    const h = w / R.fishAspect(f);
    img.style.width = w + 'px';
    img.style.height = h + 'px';
    el.style.width = w + 'px';
    el.style.height = h + 'px';
    f._w = w; f._h = h;
  }

  /* 基因表现：体色旋转、稀有光晕、老年褪色 */
  function applyLook(f, el, img) {
    const g = f.genes || { hue: 0, size: 1, trait: 'none' };
    const score = AQ.geneScore(g);
    const old = AQ.Sim && AQ.Sim.isOld ? AQ.Sim.isOld(R.state, f, Date.now()) : false;
    const key = g.hue + '|' + score + '|' + (old ? 1 : 0);
    if (f._look === key) return;
    f._look = key;

    let filt = '';
    if (g.hue) filt += 'hue-rotate(' + g.hue + 'deg) ';
    if (old) filt += 'grayscale(.62) brightness(.9) ';
    if (score >= 4) filt += 'drop-shadow(0 0 8px rgba(255,207,107,.9)) ';
    else if (score === 3) filt += 'drop-shadow(0 0 6px rgba(111,227,255,.75)) ';
    img.style.filter = filt.trim();
    el.classList.toggle('old', old);
    el.classList.toggle('shiny', score >= 3);
  }

  R.syncFish = function () {
    const s = R.state;
    const alive = new Set();
    s.fish.forEach(f => {
      alive.add(f.uid);
      let rec = R.fishEls.get(f.uid);
      if (!rec) {
        rec = makeFishEl(f);
        f._depth = clamp(0.82 + f.y * 0.34, 0.7, 1.25);
        f._vx = 0; f._vy = 0;
        R.fishEls.set(f.uid, rec);
      }
      // 成长阶段 / 基因体型变化 → 重算尺寸
      if (f._stage === undefined) f._stage = f.stage;
      if (f._stage !== f.stage) { f._stage = f.stage; layoutFish(f, rec.el, rec.img); }
      const gs = (f.genes && f.genes.size) ? f.genes.size : 1;
      if (f._gsize === undefined) f._gsize = gs;
      if (f._gsize !== gs) { f._gsize = gs; layoutFish(f, rec.el, rec.img); }
      applyLook(f, rec.el, rec.img);
      // 越靠下越"近"，z 越大（会被前景水草挡住）
      const lz = Math.round(6 + f.y * 18);
      if (rec.el.style.zIndex !== String(lz)) rec.el.style.zIndex = String(lz);
    });
    R.fishEls.forEach((rec, uid) => {
      if (!alive.has(uid)) { rec.el.remove(); R.fishEls.delete(uid); }
    });
  };

  /* -------------------------------------------------------------- 水草的同步 */
  function makePlantEl(p) {
    const def = AQ.getPlant(p.id);
    const el = document.createElement('div');
    el.className = 'plant';
    el.dataset.uid = p.uid;
    const img = document.createElement('img');
    img.src = 'assets/plants/' + def.file;
    img.alt = def.name;
    img.draggable = false;
    img.addEventListener('load', () => {
      R.aspect['plant:' + p.id] = img.naturalWidth / Math.max(1, img.naturalHeight);
      placePlant(p, el, img);
    });
    el.appendChild(img);
    el.style.animationDelay = (-rnd(0, 4)).toFixed(2) + 's';
    R.tank.appendChild(el);
    placePlant(p, el, img);
    return { el, img };
  }

  const plantLayerOf = p => AQ.PLANT_LAYERS[clamp(p.layer === undefined ? 1 : Math.round(p.layer), 0, 2)];

  function plantMetrics(p) {
    const L = plantLayerOf(p);
    const w = C().PLANT_BASE_W * L.scale * (p.scale || 1) * (R.k || 1);
    const ar = R.aspect['plant:' + p.id] || 1.6;
    return { L, w, h: w / ar, ar };
  }

  function placePlant(p, el, img) {
    const m = plantMetrics(p);
    img.style.width = m.w + 'px';
    img.style.height = m.h + 'px';
    el.style.width = m.w + 'px';
    el.style.height = m.h + 'px';
    el.style.left = (p.x * R.W) + 'px';
    el.style.top = (R.H * m.L.baseline) + 'px';
    el.style.zIndex = String(m.L.z);
    el.style.opacity = String(m.L.alpha);
    el.style.filter = 'drop-shadow(0 10px 16px rgba(0,0,0,.42))' +
      (m.L.blur ? ' blur(' + m.L.blur + 'px)' : '');
    el.dataset.layer = m.L.key;
  }

  R.syncPlants = function () {
    const alive = new Set();
    R.state.plants.forEach(p => {
      alive.add(p.uid);
      let rec = R.plantEls.get(p.uid);
      if (!rec) { rec = makePlantEl(p); R.plantEls.set(p.uid, rec); p._sig = null; }
      const sig = p.x.toFixed(4) + '|' + p.layer + '|' + (p.scale || 1).toFixed(3);
      if (p._sig !== sig) { p._sig = sig; placePlant(p, rec.el, rec.img); }
    });
    R.plantEls.forEach((rec, uid) => {
      if (!alive.has(uid)) { rec.el.remove(); R.plantEls.delete(uid); }
    });
  };

  /* ------------------------------------------------ 布置预览：幽灵草 / 深度带 */
  R.showGhost = function (plantId, xa, layer, scale) {
    const def = AQ.getPlant(plantId);
    if (!def || !R.tank) return;
    if (!R.ghost) {
      const el = document.createElement('div');
      el.className = 'ghost-plant';
      const im = document.createElement('img');
      im.alt = '';
      el.appendChild(im);
      R.tank.appendChild(el);
      R.ghost = el;
    }
    const img = R.ghost.firstChild;
    R._ghost = { plantId: plantId, xa: xa, layer: layer, scale: scale };

    const apply = function () {
      const g = R._ghost;
      if (!g || g.plantId !== plantId) return;
      const L2 = AQ.PLANT_LAYERS[clamp(g.layer, 0, 2)];
      const ar = R.aspect['plant:' + g.plantId] || 1.6;
      const w = C().PLANT_BASE_W * L2.scale * g.scale * (R.k || 1);
      img.style.width = w + 'px';
      img.style.height = (w / ar) + 'px';
      R.ghost.style.left = (clamp(g.xa, 0.02, 0.98) * R.W) + 'px';
      R.ghost.style.top = (R.H * L2.baseline) + 'px';
      R.ghost.style.zIndex = String(L2.z + 4);
    };

    img.onload = function () {
      R.aspect['plant:' + plantId] = img.naturalWidth / Math.max(1, img.naturalHeight);
      apply();
    };
    img.src = 'assets/plants/' + def.file;
    apply();
    R.ghost.classList.add('on');
    R.showBands();
    R.setBand(layer);
  };

  R.hideGhost = function () {
    if (R.ghost) R.ghost.classList.remove('on');
    R.hideBands();
  };

  R.showBands = function () {
    if (!R.bands) {
      const el = document.createElement('div');
      el.className = 'depth-bands';
      el.innerHTML = AQ.PLANT_LAYERS.map((L, i) =>
        '<div class="band" data-band="' + i + '" style="top:' + (L.baseline * 100).toFixed(1) + '%">' +
        '<span>' + L.name + '</span></div>').join('');
      R.tank.appendChild(el);
      R.bands = el;
    }
    R.bands.classList.add('on');
  };

  R.setBand = function (layer) {
    if (!R.bands) R.showBands();
    Array.prototype.forEach.call(R.bands.children, (b, i) => b.classList.toggle('on', i === layer));
  };

  R.hideBands = function () {
    if (R.bands) R.bands.classList.remove('on');
  };

  /* 点到某株水草了吗（右键菜单用） */
  R.hitPlant = function (px, py) {
    if (!R.state) return null;
    let best = null;
    R.plantEls.forEach((rec, uid) => {
      const el = rec.el;
      const w = el.offsetWidth, h = el.offsetHeight;
      const left = el.offsetLeft - w / 2;
      const top = el.offsetTop - h;
      if (px >= left && px <= left + w && py >= top && py <= top + h) {
        const z = Number(el.style.zIndex) || 0;
        if (!best || z > best.z) best = { z, uid };
      }
    });
    return best ? (R.state.plants.find(p => p.uid === best.uid) || null) : null;
  };

  /* ------------------------------------------------------------- 鱼卵 / 喂食器 */
  R.syncEggs = function () {
    if (!R.state) return;
    if (!R.eggEls) R.eggEls = new Map();
    const alive = new Set();
    R.state.eggs.forEach(e => {
      alive.add(e.uid);
      if (R.eggEls.has(e.uid)) return;
      const el = document.createElement('div');
      el.className = 'egg';
      el.style.left = (e.x * R.W) + 'px';
      el.style.bottom = (R.H * 0.075) + 'px';
      el.innerHTML = '<i></i><i></i><i></i>';
      R.tank.appendChild(el);
      R.eggEls.set(e.uid, el);
    });
    R.eggEls.forEach((el, uid) => {
      if (!alive.has(uid)) { el.remove(); R.eggEls.delete(uid); }
    });
  };

  R.setFeeder = function (level) {
    if (!R.tank) return;
    if (!R.feederEl) {
      const el = document.createElement('div');
      el.className = 'feeder';
      el.id = 'feeder';
      el.innerHTML = '<span class="hopp"></span><span class="box"><i></i><b></b></span>';
      R.tank.appendChild(el);
      R.feederEl = el;
    }
    R.feederEl.classList.toggle('on', level > 0);
    R.feederEl.dataset.level = String(level || 0);
  };

  R.feederDrop = function () {
    if (!R.feederEl || !R.feederEl.classList.contains('on')) return;
    const el = R.feederEl;
    el.classList.remove('drop');
    void el.offsetWidth;
    el.classList.add('drop');
    setTimeout(() => el.classList.remove('drop'), 700);
  };

  /* ------------------------------------------------------------------- 鱼粮 */
  R.spawnFood = function (tier, xf, yf) {
    const f = AQ.getFood(tier);
    const x = (xf === undefined ? rnd(0.1, 0.9) : xf) * R.W;
    const y = (yf === undefined ? 0.04 : yf) * R.H;
    const el = document.createElement('div');
    el.className = 'pellet';
    el.dataset.tier = tier;
    el.style.background = 'radial-gradient(circle at 35% 30%, ' + f.color + ', rgba(0,0,0,.55) 78%)';
    el.style.width = el.style.height = ((tier === 'special' ? 11 : tier === 'premium' ? 9 : 7) * Math.max(0.7, R.k || 1)) + 'px';
    el.style.transform = `translate3d(${x}px,${y}px,0)`;
    R.tank.appendChild(el);
    R.food.push({ uid: 'd' + Math.random().toString(36).slice(2), tier, x, y, vy: rnd(18, 34), vx: rnd(-8, 8), born: performance.now(), el });
  };

  R.clearFood = function () {
    R.food.forEach(d => d.el.remove());
    R.food.length = 0;
  };

  /* ------------------------------------------------------------------- 污物 */
  R.addDirt = function (x, y) {
    R.dirt.push({
      x: x === undefined ? rnd(0, R.W) : x,
      y: y === undefined ? rnd(0.94, 0.99) * R.H : y,
      r: rnd(3.5, 8.5),
      hue: rnd(24, 48),
      seed: rnd(0, 6.28)
    });
    if (R.dirt.length > 220) R.dirt.shift();
  };

  R.cleanAt = function (px, py) {
    const R2 = 72;
    let n = 0;
    for (let i = R.dirt.length - 1; i >= 0; i--) {
      const d = R.dirt[i];
      if ((d.x - px) ** 2 + (d.y - py) ** 2 < R2 * R2) { R.dirt.splice(i, 1); n++; }
    }
    R.brush = { x: px, y: py, t: performance.now() };
    return n;
  };

  /* ------------------------------------------------------------------- 命中 */
  R.hitFish = function (px, py) {
    let best = null, bestD = Infinity;
    R.state.fish.forEach(f => {
      const p = R.px(f);
      const w = (f._w || 60) * (f._depth || 1) * 0.55;
      const h = Math.max(24, (f._h || 30) * (f._depth || 1) * 0.75);
      if (Math.abs(px - p.x) < w && Math.abs(py - p.y) < h) {
        const d = (px - p.x) ** 2 + (py - p.y) ** 2;
        if (d < bestD) { bestD = d; best = f; }
      }
    });
    return best;
  };

  /* --------------------------------------------------------------- 运动更新 */
  R.updateFish = function (dt, now) {
    const s = R.state;
    const foods = R.food;

    s.fish.forEach(f => {
      const sp = AQ.getSpecies(f.sp);
      if (!sp) return;
      const st = C().STAGES[f.stage] || C().STAGES[0];
      const p = R.px(f);

      // 深度（越靠下看起来越大），做平滑避免尺寸跳变
      const targetDepth = clamp(0.82 + f.y * 0.34, 0.7, 1.25) * (f.stage === 0 ? 1 : 1);
      f._depth += (targetDepth - f._depth) * Math.min(1, dt * 1.6);

      // 找最近的食物
      let tgt = null, tgtD = Infinity;
      for (let i = 0; i < foods.length; i++) {
        const d = foods[i];
        const dd = (d.x - p.x) ** 2 + (d.y - p.y) ** 2;
        if (dd < 300 * 300 && dd < tgtD) { tgtD = dd; tgt = d; }
      }

      const scale = Math.min(1.6, Math.max(0.85, R.W / 1200));   // 大屏鱼游得快一点，观感才不肉
      const moodFactor = 0.35 + 0.65 * (f.mood / 100);
      const boost = (f.boostUntil && f.boostUntil > now) ? C().POTION_SPEED : 1;
      const baseSpeed = sp.speed * scale * (0.75 + 0.45 * f._depth) * (f.stage === 0 ? 1.12 : f.stage === 2 ? 0.9 : 1)
        * moodFactor * boost
        * (f.hunger < 25 ? 0.55 : 1) * (s.water < 35 ? 0.7 : 1);

      let dx, dy, speed, wanderMode = false;
      const sinking = f.mood <= 1 || f.hunger <= 0;
      if (sinking) {
        dx = 0; dy = R.H * 0.9 - p.y; speed = 48;
      } else if (tgt) {
        dx = tgt.x - p.x; dy = tgt.y - p.y;
        speed = baseSpeed * (1 + (1 - clamp(f.hunger / 100, 0, 1)) * 0.9);
      } else {
        if (!f._wander || now > f._wanderUntil) {
          // 优先游向离当前更远的那一半，保证全缸都能去
          const ty = f.y > 0.5 ? rnd(0.06, 0.40) : rnd(0.60, 0.94);
          f._wander = { x: rnd(0.05, 0.95) * R.W, y: ty * R.H };
          f._wanderUntil = now + 30000;
        }
        dx = f._wander.x - p.x; dy = f._wander.y - p.y;
        speed = baseSpeed * 0.82;
        wanderMode = true;
        if (Math.hypot(dx, dy) < 30) {
          f._wander = null;
          f._wanderUntil = now + rnd(600, 2600);
        }
      }

      const len = Math.hypot(dx, dy) || 1;
      const desVx = (dx / len) * speed;
      const desVy = sinking
        ? speed * 1.1
        : (wanderMode ? Math.sign(dy) * Math.min(speed * 0.85, Math.abs(dy) * 2.6) : (dy / len) * speed * 0.55);   // 垂直方向慢一点，像鱼
      const lerp = Math.min(1, dt * 2.6);
      f._vx += (desVx - f._vx) * lerp;
      f._vy += (desVy - f._vy) * lerp;

      f.x = clamp(f.x + (f._vx * dt) / R.W, 0.035, 0.965);
      f.y = clamp(f.y + (f._vy * dt) / R.H, 0.04, 0.94);

      // 撞边反弹 + 转向
      if (f.x <= 0.04) f._vx = Math.abs(f._vx) * 0.5;
      if (f.x >= 0.96) f._vx = -Math.abs(f._vx) * 0.5;
      if (f.y <= 0.08) f._vy = Math.abs(f._vy) * 0.4;
      if (f.y >= 0.89) f._vy = -Math.abs(f._vy) * 0.4;

      if (Math.abs(f._vx) > 2) f.dir = f._vx > 0 ? 1 : -1;

      // 写回 DOM
      const rec = R.fishEls.get(f.uid);
      if (rec) {
        const w = f._w || 60, h = f._h || 30, k = f._depth;
        const px = f.x * R.W, py = f.y * R.H;
        rec.el.style.transform =
          `translate3d(${(px - (w * k) / 2).toFixed(1)}px,${(py - (h * k) / 2).toFixed(1)}px,0) scale(${k.toFixed(3)})`;
        const pitch = clamp((f._vy / Math.max(1, baseSpeed)) * 5, -7, 7);
        // 素材原图一律「头朝左」，所以向右游（dir=1）时要水平翻转
        rec.flip.style.transform = `scaleX(${f.dir >= 0 ? -1 : 1}) rotate(${pitch.toFixed(1)}deg)`;
        rec.el.style.zIndex = 20 + Math.round(f.y * 40);
      }
    });
  };

  /* ----------------------------------------------------------------- 吃食物 */
  R.updateFood = function (dt, now) {
    const s = R.state;
    const bottom = R.H * 0.92;
    for (let i = R.food.length - 1; i >= 0; i--) {
      const d = R.food[i];
      if (d.y < bottom) {
        d.vy = Math.min(d.vy + 42 * dt, 120);
        d.y += d.vy * dt;
        d.x += d.vx * dt;
        d.x = clamp(d.x, 6, R.W - 6);
      } else {
        d.settled = d.settled || now;
        if (now - d.settled > C().ROT_MS) {
          // 腐败：变成污物，并轻微拉低水质
          R.addDirt(d.x, d.y);
          AQ.Sim.absorbWater(s, -0.6);
          d.el.remove();
          R.food.splice(i, 1);
          continue;
        }
      }
      d.el.style.transform = `translate3d(${d.x.toFixed(1)}px,${d.y.toFixed(1)}px,0)`;

      // 被鱼吃掉
      for (let k = 0; k < s.fish.length; k++) {
        const f = s.fish[k];
        const p = R.px(f);
        const mouth = p.x + (f.dir >= 0 ? 1 : -1) * (f._w || 60) * 0.32 * (f._depth || 1);
        const ex = (d.x - mouth) / 44, ey = (d.y - p.y) / 38;   // 椭圆判定：贴底的食物也够得到
        if (ex * ex + ey * ey < 1) {
          AQ.Sim.feedFish(s, f, d.tier);
          if (AQ.onEat) AQ.onEat(f, d.tier);
          d.el.remove();
          R.food.splice(i, 1);
          break;
        }
      }
    }
  };

  /* -------------------------------------------------------------- Canvas 层 */
  R.draw = function (dt, now, night) {
    const ctx = R.ctx;
    if (!ctx) return;
    ctx.clearRect(0, 0, R.W, R.H);

    // 悬浮杂质
    R.specks.forEach(p => {
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.x < -10) p.x = R.W + 10; if (p.x > R.W + 10) p.x = -10;
      if (p.y < -10) p.y = R.H + 10; if (p.y > R.H + 10) p.y = -10;
      ctx.beginPath();
      ctx.fillStyle = 'rgba(210,240,255,' + p.a + ')';
      ctx.arc(p.x, p.y, p.r, 0, 6.283);
      ctx.fill();
    });

    // 底砂上的污物
    R.dirt.forEach(d => {
      const a = 0.5 + 0.18 * Math.sin(now / 900 + d.seed);
      ctx.beginPath();
      ctx.fillStyle = 'hsla(' + d.hue + ',42%,32%,' + a + ')';
      ctx.ellipse(d.x, d.y, d.r, d.r * 0.62, 0, 0, 6.283);
      ctx.fill();
    });

    // 气泡
    R.bubbles.forEach(b => {
      b.y -= b.vy * dt;
      b.wob += dt * 2.2;
      if (b.y < -10) { const nb = newBubble(); b.x = nb.x; b.y = R.H + 10; b.r = nb.r; b.vy = nb.vy; }
      const x = b.x + Math.sin(b.wob) * b.wamp * 4;
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(190,235,255,.34)';
      ctx.lineWidth = 1;
      ctx.arc(x, b.y, b.r, 0, 6.283);
      ctx.stroke();
      ctx.beginPath();
      ctx.fillStyle = 'rgba(220,250,255,.10)';
      ctx.arc(x - b.r * 0.3, b.y - b.r * 0.35, b.r * 0.45, 0, 6.283);
      ctx.fill();
    });

    // 清洁刷
    if (R.brush && now - R.brush.t < 220) {
      const k = 1 - (now - R.brush.t) / 220;
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(140,230,255,' + (0.5 * k) + ')';
      ctx.lineWidth = 2;
      ctx.arc(R.brush.x, R.brush.y, 60 + 26 * (1 - k), 0, 6.283);
      ctx.stroke();
    }
  };

  /* ---------------------------------------------------------- 程序化水体背景 */
  const BG = { canvas: null, ctx: null, w: 1, h: 1, theme: 0, last: 0, ok: false };

  function hexA(hex, a) {
    const n = parseInt(String(hex).slice(1), 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  R.initBg = function () {
    const c = document.getElementById('bg');
    if (!c || !c.getContext) return;
    BG.canvas = c;
    BG.ctx = c.getContext('2d');
    BG.ok = true;
    R.resizeBg();
  };

  R.resizeBg = function () {
    if (!BG.ok || !BG.canvas) return;
    let seed = 20261210;
    const rnd = function () {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    BG.pebbles = [];
    for (let i = 0; i < 46; i++) {
      BG.pebbles.push({
        x: rnd(), y: rnd() * rnd(),
        r: 0.002 + rnd() * 0.005,
        a: 0.08 + rnd() * 0.18,
        rot: rnd() * 3.14,
        warm: rnd() > 0.45
      });
    }
    const k = 0.55;                       // 低分辨率渲染再放大，自带柔化
    const w = Math.max(2, Math.round(R.W * k));
    const h = Math.max(2, Math.round(R.H * k));
    if (BG.w !== w || BG.h !== h) {
      BG.w = w; BG.h = h;
      BG.canvas.width = w;
      BG.canvas.height = h;
    }
    R.paintBackground(performance.now());
  };

  R.setBackground = function (idx) {
    BG.theme = clamp(idx, 0, AQ.BACKGROUNDS.length - 1);
    if (BG.canvas) BG.canvas.dataset.theme = String(BG.theme);
    if (BG.ok) R.paintBackground(performance.now());
  };

  R.paintBackground = function (now) {
    if (!BG.ok) return;
    const ctx = BG.ctx;
    const W = R.W, H = R.H;
    if (!ctx || W < 2 || H < 2) return;
    const t = (now || 0) / 1000;
    const pal = AQ.BACKGROUNDS[BG.theme || 0].palette;

    ctx.setTransform(BG.w / W, 0, 0, BG.h / H, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // 1) 渐变水体
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, pal.top);
    g.addColorStop(0.45, pal.mid);
    g.addColorStop(1, pal.bottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // 2) 顶部天光光晕
    const halo = ctx.createRadialGradient(W * 0.52, -H * 0.14, 0, W * 0.52, -H * 0.14, H * 1.0);
    halo.addColorStop(0, 'rgba(196,246,255,.30)');
    halo.addColorStop(0.42, 'rgba(140,225,255,.07)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, W, H);

    ctx.globalCompositeOperation = 'lighter';

    // 3) 体积光：几束从上方斜着打下来的光（先模糊，边缘才柔）
    ctx.save();
    for (let i = 0; i < 5; i++) {
      const seed = i * 1.73;
      const x0 = W * (0.10 + i * 0.20) + Math.sin(t * 0.11 + seed) * W * 0.02;
      const reach = H * (0.62 + ((i * 37) % 26) / 100);
      const topW = W * 0.010 + (i % 3) * 2.5;
      const botW = topW + reach * 0.30;
      const sway = Math.sin(t * 0.16 + seed) * W * 0.022;
      const a = pal.beam * (0.5 + 0.5 * Math.sin(t * 0.45 + i * 1.3));
      const lg = ctx.createLinearGradient(x0, -H * 0.05, x0 + sway, reach);
      lg.addColorStop(0, hexA(pal.ray, a));
      lg.addColorStop(0.5, hexA(pal.ray, a * 0.34));
      lg.addColorStop(1, hexA(pal.ray, 0));
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(x0 - topW, -H * 0.05);
      ctx.lineTo(x0 + topW, -H * 0.05);
      ctx.lineTo(x0 + botW + sway, reach);
      ctx.lineTo(x0 - botW + sway, reach);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 3.5) 水面洒下来的两团柔光
    for (let i = 0; i < 2; i++) {
      const cx = W * (0.3 + i * 0.36) + Math.sin(t * 0.09 + i * 2.1) * W * 0.03;
      const cy = H * (0.08 + i * 0.05);
      const rr = H * (0.34 + i * 0.08);
      const pool = ctx.createRadialGradient(cx, cy, 0, cx, cy, rr);
      pool.addColorStop(0, hexA(pal.ray, 0.10));
      pool.addColorStop(0.55, hexA(pal.ray, 0.03));
      pool.addColorStop(1, hexA(pal.ray, 0));
      ctx.fillStyle = pool;
      ctx.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
    }

    // 4) 焦散：上密下疏的细波纹
    ctx.lineWidth = 1.2;
    for (let l = 0; l < 3; l++) {
      const base = 0.22 + l * 0.18;
      for (let x = -50; x < W + 50; x += 46) {
        const ph = t * (0.45 + l * 0.2) + (x + t * 8) * 0.011 + l * 1.7;
        const amp = H * 0.048 * (1 + 0.35 * Math.sin(x * 0.007 + l));
        const yy = H * base + Math.sin(ph) * amp + Math.sin(x * 0.02 + t * 0.3) * 7;
        const fade = 1 - base * 0.75;
        ctx.strokeStyle = 'rgba(190,245,255,' + ((0.042 - l * 0.011) * fade).toFixed(3) + ')';
        ctx.beginPath();
        ctx.moveTo(x, yy);
        ctx.quadraticCurveTo(x + 20, yy - H * 0.042, x + 44, yy + H * 0.008);
        ctx.stroke();
      }
    }

    ctx.globalCompositeOperation = 'source-over';

    // 5) 水面高光带
    const surf = ctx.createLinearGradient(0, 0, 0, H * 0.075);
    surf.addColorStop(0, 'rgba(214,250,255,.22)');
    surf.addColorStop(1, 'rgba(214,250,255,0)');
    ctx.fillStyle = surf;
    ctx.fillRect(0, 0, W, H * 0.075);

    // 6) 底部压暗
    // 6) 程序化底砂：起伏沙面 + 碎石，替代 CSS 的褐色横带
    const sandTop = H * 0.878;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W + 4; x += Math.max(6, W / 140)) {
      const yy = sandTop
        + Math.sin(x * 0.0085 + 1.2) * H * 0.016
        + Math.sin(x * 0.021 + 4.1) * H * 0.006
        + Math.sin(x * 0.003 + 0.4) * H * 0.010;
      ctx.lineTo(x, yy);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    const sg = ctx.createLinearGradient(0, sandTop - H * 0.03, 0, H);
    sg.addColorStop(0, 'rgba(76,72,52,.55)');
    sg.addColorStop(0.18, 'rgba(44,44,32,.9)');
    sg.addColorStop(0.55, 'rgba(18,22,20,.96)');
    sg.addColorStop(1, 'rgba(6,10,10,1)');
    ctx.fillStyle = sg;
    ctx.fill();

    if (BG.pebbles) {
      for (let i = 0; i < BG.pebbles.length; i++) {
        const p = BG.pebbles[i];
        const px = p.x * W;
        const py = sandTop + p.y * H * 0.075;
        const rr = Math.max(1, p.r * H);
        ctx.fillStyle = 'rgba(' + (p.warm ? '132,118,86' : '96,104,96') + ',' + p.a.toFixed(3) + ')';
        ctx.beginPath();
        ctx.ellipse(px, py, rr * 1.6, rr, p.rot, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const haze = ctx.createLinearGradient(0, sandTop - H * 0.12, 0, sandTop + H * 0.04);
    haze.addColorStop(0, 'rgba(0,0,0,0)');
    haze.addColorStop(1, hexA(pal.bottom, 0.55));
    ctx.fillStyle = haze;
    ctx.fillRect(0, sandTop - H * 0.12, W, H * 0.16);

    const bot = ctx.createLinearGradient(0, H * 0.62, 0, H);
    bot.addColorStop(0, 'rgba(0,0,0,0)');
    bot.addColorStop(1, 'rgba(0,0,0,.45)');
    ctx.fillStyle = bot;
    ctx.fillRect(0, H * 0.62, W, H * 0.38);
  };

  /* ------------------------------------------------------------------- 主步 */
  R.frame = function (dt, now) {
    if (!R.state) return;
    R.syncFish();
    R.syncPlants();
    R.syncEggs();
    R.updateFish(dt, now);
    R.updateFood(dt, now);
    // 粒子/气泡 canvas 降到 30fps，但用累计 dt 保持速度正确
    R._drawAcc = (R._drawAcc || 0) + dt;
    if (!R._fxLast || now - R._fxLast >= 33) {
      R.draw(Math.min(0.06, R._drawAcc), now, now);
      R._drawAcc = 0;
      R._fxLast = now;
    }
    // 背景降到 10fps
    if (now - BG.last > 100) { BG.last = now; R.paintBackground(now); }
  };

  AQ.Render = R;
})(window);
