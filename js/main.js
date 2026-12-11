/* =============================================================================
 * main.js — 启动与接线：读档 / 存档 / 主循环 / 输入 / 昼夜 / 离线报告
 * ========================================================================== */
(function (global) {
  'use strict';
  const AQ = global.AQ;
  const C = () => AQ.CONFIG;
  const $ = s => document.querySelector(s);
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

  let state = null;
  let pendingPlantId = null;     // 已付钱、还没放下的水草
  let placingLayer = 1;          // 0 后景 / 1 中景 / 2 前景
  let placingScale = 1;          // 0.8 ~ 1.25
  let movingPlantUid = null;     // 正在挪动的已有水草

  /* ---- 手机端（安卓 / 触屏）---- */
  const COARSE_MQ = window.matchMedia('(pointer: coarse)');
  const FORCE_TOUCH = /[?&]touch=1/.test(location.search);
  let isCoarse = COARSE_MQ.matches || FORCE_TOUCH || ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0;
  let press = null;               // 长按中的手指
  let ringEl = null;              // 长按进度环
  let placePanel = null;          // 放置面板
  let lastPlaceX = 0.5;           // 最后一次放置的横向位置
  let placingDrag = false;        // 手机上正在拖动放置
  let saveWarned = false;
  let cleaning = false, cleaningAt = 0;
  let feeding = false, feedNextAt = 0;
  let pointer = { x: 0, y: 0, cx: 0, cy: 0, inside: false };
  let hoverUid = null, hoverRefresh = 0;
  let lastNight = null;
  let firstRun = false;
  let forceNight = false;
  let lastCoinFloat = 0;

  /* ------------------------------------------------------------------- 存档 */
  function load() {
    let raw = null;
    try { raw = localStorage.getItem(C().SAVE_KEY); } catch (e) { /* 隐私模式 */ }
    if (!raw) { firstRun = true; return AQ.Sim.createState(Date.now()); }
    const s = AQ.Sim.deserialize(raw);
    if (!s) { firstRun = true; return AQ.Sim.createState(Date.now()); }
    return s;
  }

  function save() {
    if (!state) return;
    try {
      localStorage.setItem(C().SAVE_KEY, AQ.Sim.serialize(state));
    } catch (e) {
      if (!saveWarned) {
        saveWarned = true;
        if (AQ.UI) AQ.UI.toast('存档写入失败：浏览器存储空间不足', 'warn');
      }
    }
  }

  /* ------------------------------------------------------------------- 工具 */
  function scenePoint(e) {
    const scene = $('#scene');
    const w = scene.offsetWidth || 1;
    const h = scene.offsetHeight || 1;
    if (document.documentElement.classList.contains('force-landscape')) {
      const vw = document.documentElement.clientWidth;
      const vh = document.documentElement.clientHeight;
      return { x: w / 2 + (e.clientY - vh / 2), y: h / 2 - (e.clientX - vw / 2) };
    }
    const r = scene.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function stagePoint(cx, cy) {
    const r = $('#stage').getBoundingClientRect();
    return { x: cx - r.left, y: cy - r.top };
  }

  /* 游戏内时钟：现实 1 分钟 = 游戏 1 小时（一整天 = 24 分钟） */
  function gameClock(now) {
    const elapsed = Math.max(0, now - state.startedAt);
    const mins = (C().GAME_START_HOUR * 60 + (elapsed / C().DAY_CYCLE_MS) * 1440) % 1440;
    return { minutes: mins, hour: mins / 60 };
  }

  function floatText(px, py, text, cls) {    const el = document.createElement('div');
    el.className = 'float-txt' + (cls ? ' ' + cls : '');
    el.textContent = text;
    el.style.transform = 'translate3d(' + px + 'px,' + py + 'px,0)';
    $('#scene').appendChild(el);
    setTimeout(() => el.remove(), 1100);
  }

  function warnNoFood() {
    AQ.Audio.play('error');
    AQ.UI.toast('这种鱼粮用完了，去 <b>商店 → 鱼粮</b> 补货', 'warn');
  }

  /* ------------------------------------------------------------------- 行为 */
  function feedAt(px, py) {
    if (!AQ.Sim.takeFoodUnit(state, AQ.UI.tier)) { warnNoFood(); return false; }
    AQ.Render.spawnFood(AQ.UI.tier, px / AQ.Render.W, py / AQ.Render.H);
    AQ.Audio.play('feed');
    giveXp(1);
    AQ.UI.render();
    return true;
  }

  function feedFishDirect(f) {
    if (!AQ.Sim.takeFoodUnit(state, AQ.UI.tier)) { warnNoFood(); return; }
    const fd = AQ.Sim.feedFish(state, f, AQ.UI.tier);
    const p = AQ.Render.px(f);
    floatText(p.x, p.y - 18, '+' + fd.hunger + ' 饱食', 'good');
    AQ.Audio.play('eat');
    AQ.UI.render();
  }

  function doClean(px, py) {
    const n = AQ.Render.cleanAt(px, py);
    if (n > 0) {
      state.dirtCount = Math.max(0, (state.dirtCount || 0) - n);
      giveXp(n);
      AQ.Sim.pushLog(state, '清理了 ' + n + ' 颗粪便', 'clean');
      const gain = n * C().DIRT_WATER;
      AQ.Sim.absorbWater(state, gain);
      state.stats.cleaned += n;
      floatText(px, py - 16, '水质 +' + gain.toFixed(1), 'good');
      AQ.Audio.play('clean');
      AQ.UI.render();
    }
  }

  function placingDef() {
    if (pendingPlantId) return pendingPlantId;
    if (movingPlantUid) {
      const p = state.plants.find(x => x.uid === movingPlantUid);
      return p ? p.id : null;
    }
    return null;
  }

  function layerAt(py) {
    const f = clamp(py / AQ.Render.H, 0, 1);
    let best = 0, bd = 9;
    AQ.PLANT_LAYERS.forEach((L, i) => {
      const d = Math.abs(f - L.baseline);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  function scaleFor(layer, v) {
    const L = AQ.PLANT_LAYERS[layer];
    return clamp(v, L.min, L.max);
  }

  function renderGhost(px, py) {
    const def = placingDef();
    if (!def) return;
    placingScale = scaleFor(placingLayer, placingScale);
    AQ.Render.showGhost(def, clamp(px / AQ.Render.W, 0.02, 0.98), placingLayer, placingScale);
    const L = AQ.PLANT_LAYERS[placingLayer];
    AQ.UI.setPlaceChip(
      '<b>' + L.name + '</b> · 大小 <em>' + Math.round(placingScale * 100) + '%</em>' +
      ' ｜ 滚轮缩放 · Q/E 换层 · 点击放下 · Esc 取消', true);
  }

  function stopPlacing() {
    AQ.Render.hideGhost();
    AQ.UI.setPlaceChip('', false);
    placingLayer = 1;
    placingScale = 1;
    movingPlantUid = null;
    showPlacePanel(false);
    AQ.UI.setTool('feed');
  }

  function placePlant(px, py) {
    const x = clamp(px / AQ.Render.W, 0.04, 0.96);

    if (movingPlantUid) {
      const p = state.plants.find(v => v.uid === movingPlantUid);
      if (p) {
        p.x = x; p.layer = placingLayer; p.scale = placingScale; p._sig = null;
        AQ.Render.syncPlants();
        AQ.Audio.play('plant');
        AQ.UI.toast('水草挪到了 <b>' + AQ.PLANT_LAYERS[placingLayer].name + '</b>', 'ok');
        AQ.UI.render();
        save();
      }
      stopPlacing();
      return;
    }

    if (!pendingPlantId) return;
    const id = pendingPlantId;
    pendingPlantId = null;
    AQ.Sim.addPlant(state, id, x, placingLayer, placingScale);
    AQ.Render.syncPlants();
    stopPlacing();
    AQ.Audio.play('plant');
    AQ.UI.toast('种下了 <b>' + AQ.getPlant(id).name + '</b> · ' + AQ.PLANT_LAYERS[placingLayer].name, 'ok');
    AQ.UI.render();
    save();
  }

  function cancelPlacement() {
    if (pendingPlantId) {
      const def = AQ.getPlant(pendingPlantId);
      state.coins += def.price;              // 没放下就退钱
      pendingPlantId = null;
      stopPlacing();
      AQ.UI.toast('已取消放置，返还 ' + def.price + ' 金币', 'warn');
      AQ.UI.render();
      return;
    }
    if (movingPlantUid) {
      stopPlacing();
      AQ.UI.toast('取消调整', 'warn');
    }
  }

  function openPlantMenu(p) {
    const def = AQ.getPlant(p.id);
    const L = AQ.PLANT_LAYERS[p.layer === undefined ? 1 : p.layer];
    AQ.UI.hideFishCard();
    AQ.UI.openModal('水草 · ' + def.name,
      '<p class="of-lead">现在在 <b>' + L.name + '</b>，大小 ' + Math.round((p.scale || 1) * 100) + '%。</p>' +
      '<p class="of-lead dim">移动时可以重新选层次和大小，不花钱；拔出会返还一半价格。</p>' +
      '<div class="modal-actions"><button class="btn" data-close>取消</button>' +
      '<button class="btn danger" data-uproot="' + p.uid + '">拔出</button>' +
      '<button class="btn primary" data-moveplant="' + p.uid + '">移动 / 调整</button></div>');
  }

  function openFishMenu(f) {
    const sp = AQ.getSpecies(f.sp);
    const st = C().STAGES[f.stage];
    const price = AQ.Sim.valueOf(state, f);
    AQ.UI.openModal('鱼 · ' + (f.name || sp.name),
      '<p class="of-lead">' + sp.name + ' · ' + st.name + ' · 现在能卖 <b>' + price + '</b> 金币（半价）。</p>' +
      '<div class="modal-actions">' +
      '<button class="btn" data-close>取消</button>' +
      '<button class="btn danger" data-sell="' + f.uid + '">放归</button>' +
      '<button class="btn" data-fish-breed="' + f.uid + '">繁殖</button>' +
      '<button class="btn primary" data-fish-rename="' + f.uid + '">起名</button>' +
      '</div>');
  }


  /* ------------------------------------------------------- 手机端：长按与面板 */
  function startPressRing(x, y) {
    removePressRing();
    const el = document.createElement('div');
    el.className = 'press-ring';
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    AQ.Render.tank.appendChild(el);
    ringEl = el;
  }
  function removePressRing() {
    if (ringEl) { ringEl.remove(); ringEl = null; }
  }

  function openFishSheet(f) {
    const sp = AQ.getSpecies(f.sp);
    const st = C().STAGES[f.stage];
    const now = Date.now();
    const rate = AQ.Sim.coinRateOf(state, f, now);
    const hunger = Math.round(f.hunger);
    const mood = Math.round(f.mood);
    const growth = f.stage >= C().STAGES.length - 1 ? 'MAX' : Math.round(f.growth);
    const gene = AQ.geneChips ? AQ.geneChips(f) : '';
    AQ.UI.openSheet((f.name || sp.name) + ' ' + (f.sex === 'f' ? '♀' : '♂'),
      '<div class="sheet-fish">' +
        '<img class="sheet-img" src="assets/species/' + AQ.morphFile(sp, f.morph || 0) + '" alt="">' +
        '<div class="sheet-info">' +
          '<div class="sheet-tags">' + gene + '<span class="chip">' + st.name + '</span></div>' +
          '<div class="sheet-bar"><span>饱食</span><i><u style="width:' + hunger + '%"></u></i><em>' + hunger + '</em></div>' +
          '<div class="sheet-bar"><span>心情</span><i><u style="width:' + mood + '%"></u></i><em>' + mood + '</em></div>' +
          '<div class="sheet-bar"><span>成长</span><i><u style="width:' + (growth === 'MAX' ? 100 : growth) + '%"></u></i><em>' + growth + '</em></div>' +
          '<div class="sheet-meta">产出 ' + rate.toFixed(2) + ' 金币/秒 · 年龄 ' +
            (f.adultAt ? '成年 ' + Math.round((now - f.adultAt) / 60000) + '/' + Math.round(AQ.oldAfterAdult(f) / 60000) + ' 分' : '未成年') + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="sheet-actions">' +
        '<button class="btn" data-close>关闭</button>' +
        '<button class="btn danger" data-sell="' + f.uid + '">放归</button>' +
        '<button class="btn" data-fish-tree="' + f.uid + '">家谱</button>' +
        (state.inventory.potion ? '<button class="btn" data-fish-potion="' + f.uid + '">加速药剂</button>' : '') +
        '<button class="btn" data-fish-breed="' + f.uid + '">繁殖</button>' +
        '<button class="btn primary" data-fish-rename="' + f.uid + '">起名</button>' +
      '</div>');
  }

  function openPlantSheet(p) {
    const def = AQ.getPlant(p.id);
    const L = AQ.PLANT_LAYERS[p.layer === undefined ? 1 : p.layer];
    AQ.UI.openSheet('水草 · ' + def.name,
      '<div class="sheet-plant">' +
        '<img class="sheet-img plant-img" src="assets/plants/' + def.file + '" alt="">' +
        '<div class="sheet-info">' +
          '<div class="sheet-meta">现在在 <b>' + L.name + '</b>，大小 ' + Math.round((p.scale || 1) * 100) + '%</div>' +
          '<div class="sheet-meta dim">移动时可以重新选层次和大小，不花钱；拔出返还一半价格。</div>' +
        '</div>' +
      '</div>' +
      '<div class="sheet-actions">' +
        '<button class="btn" data-close>关闭</button>' +
        '<button class="btn danger" data-uproot="' + p.uid + '">拔出</button>' +
        '<button class="btn primary" data-moveplant="' + p.uid + '">移动 / 调整</button>' +
      '</div>');
  }

  function ensurePlacePanel() {
    if (placePanel) return placePanel;
    const el = document.createElement('div');
    el.id = 'placePanel';
    el.className = 'place-panel';
    el.innerHTML =
      '<div class="pp-row pp-head"><b id="ppTitle">放置</b><b id="ppPct">100%</b>' +
        '<button class="pp-x" data-pp="cancel">✕</button></div>' +
      '<div class="pp-row pp-controls">' +
        '<div class="pp-layers">' +
          '<button data-pplayer="0">后景</button>' +
          '<button data-pplayer="1">中景</button>' +
          '<button data-pplayer="2">前景</button></div>' +
        '<input id="ppRange" type="range" min="0.8" max="2.4" step="0.05" value="1">' +
        '<button class="pp-place" data-pp="place">放下</button>' +
      '</div>';
    $('#stage').appendChild(el);
    placePanel = el;

    el.addEventListener('click', e => {
      const act = e.target.closest('[data-pp]');
      if (act) {
        if (act.dataset.pp === 'cancel') cancelPlacement();
        else placePlant(lastPlaceX * AQ.Render.W, 0);
        return;
      }
      const lb = e.target.closest('[data-pplayer]');
      if (lb) {
        placingLayer = Number(lb.dataset.pplayer);
        placingScale = scaleFor(placingLayer, placingScale);
        renderGhost(lastPlaceX * AQ.Render.W, 0);
        showPlacePanel(true);
      }
    });

    window.addEventListener('resize', () => {
      if (el.classList.contains('on')) document.body.style.setProperty('--pp-h', el.offsetHeight + 'px');
    });

    el.querySelector('#ppRange').addEventListener('input', e => {
      placingScale = scaleFor(placingLayer, Number(e.target.value));
      renderGhost(lastPlaceX * AQ.Render.W, 0);
      el.querySelector('#ppPct').textContent = Math.round(placingScale * 100) + '%';
    });
    return el;
  }

  function showPlacePanel(on) {
    if (!isCoarse) return;
    const el = ensurePlacePanel();
    el.classList.toggle('on', !!on);
    document.body.classList.toggle('placing', !!on);
    if (!on) return;
    const def = placingDef();
    const L = AQ.PLANT_LAYERS[placingLayer];
    el.querySelector('#ppTitle').textContent =
      (movingPlantUid ? '移动 ' : '放置 ') + (def ? AQ.getPlant(def).name : '');
    Array.prototype.forEach.call(el.querySelectorAll('[data-pplayer]'), b => {
      b.classList.toggle('on', Number(b.dataset.pplayer) === placingLayer);
    });
    const r = el.querySelector('#ppRange');
    r.min = String(L.min);
    r.max = String(L.max);
    r.step = String(C().PLANT_SCALE_STEP);
    r.value = String(placingScale);
    el.querySelector('#ppPct').textContent = Math.round(placingScale * 100) + '%';
    requestAnimationFrame(() => {
      document.body.style.setProperty('--pp-h', el.offsetHeight + 'px');
    });
  }

  /* ------------------------------------------------------------------- 输入 */
  function bindTank() {
    const tank = $('#tank');

    function endPress(e) {
      if (placingDrag) {
        placingDrag = false;
        if (pendingPlantId || movingPlantUid) placePlant(lastPlaceX * AQ.Render.W, 0);
      }
      if (press) {
        const pr = press;
        press = null;
        clearTimeout(pr.timer);
        removePressRing();
        if (!pr.fired && !pr.moved) {
          const p = scenePoint(e);
          const f = AQ.Render.hitFish(p.x, p.y);
          if (f) feedFishDirect(f);
          else feedAt(p.x, p.y);
        }
      }
      cleaning = false;
      feeding = false;
    }

    tank.addEventListener('pointerdown', e => {
      if (e.button === 2) return;
      const p = scenePoint(e);
      pointer.x = p.x; pointer.y = p.y;
      const touch = isCoarse || (e.pointerType && e.pointerType !== 'mouse');

      if (AQ.UI.tool === 'clean') {
        cleaning = true; cleaningAt = 0;
        try { tank.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        doClean(p.x, p.y);
        return;
      }
      if (AQ.UI.tool === 'plant' && (pendingPlantId || movingPlantUid)) {
        lastPlaceX = clamp(p.x / AQ.Render.W, 0.02, 0.98);
        if (touch) {
          // 手机上：按住拖动调整位置，松手才放下
          placingDrag = true;
          renderGhost(p.x, 0);
          try { tank.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        } else {
          placePlant(p.x, p.y);
        }
        return;
      }

      if (!touch) {
        // 鼠标：保持原来的即时操作
        const f = AQ.Render.hitFish(p.x, p.y);
        if (f) feedFishDirect(f);
        else feedAt(p.x, p.y);
        feeding = true; feedNextAt = performance.now() + 260;
        return;
      }

      // 触摸：先按住 —— 420ms 内抬起算"点"，超过算"长按"
      const f = AQ.Render.hitFish(p.x, p.y);
      const pl = f ? null : AQ.Render.hitPlant(p.x, p.y);
      press = {
        x: p.x, y: p.y,
        uid: f ? f.uid : null,
        plantUid: pl ? pl.uid : null,
        fired: false, moved: false,
        timer: 0
      };
      startPressRing(p.x, p.y);
      press.timer = setTimeout(() => {
        if (!press || press.fired) return;
        press.fired = true;
        removePressRing();
        if (navigator.vibrate) { try { navigator.vibrate(12); } catch (err) { /* ignore */ } }
        const ff = press.uid ? state.fish.find(z => z.uid === press.uid) : null;
        if (ff) { press = null; openFishSheet(ff); return; }
        const pp = press.plantUid ? state.plants.find(z => z.uid === press.plantUid) : null;
        if (pp) { press = null; openPlantSheet(pp); }
      }, 420);
    });

    tank.addEventListener('pointermove', e => {
      const p = scenePoint(e);
      pointer.x = p.x; pointer.y = p.y;
      pointer.inside = true;
      pointer.cx = e.clientX; pointer.cy = e.clientY;

      if (press && !press.fired) {
        const dx = p.x - press.x, dy = p.y - press.y;
        if (dx * dx + dy * dy > 120) {
          clearTimeout(press.timer);
          press = null;
          removePressRing();
          feeding = true;
          feedNextAt = performance.now() + 90;
          feedAt(p.x, p.y);
        }
        return;
      }

      if (pendingPlantId || movingPlantUid) {
        if (isCoarse) {
          // 手机上层次由面板选，手指只决定水平位置
          lastPlaceX = clamp(p.x / AQ.Render.W, 0.02, 0.98);
          renderGhost(p.x, 0);
        } else {
          placingLayer = layerAt(p.y);
          renderGhost(p.x, p.y);
        }
        return;
      }

      if (cleaning) {
        const now = performance.now();
        if (now - cleaningAt > 45) { cleaningAt = now; doClean(p.x, p.y); }
      } else if (feeding && e.buttons) {
        const now = performance.now();
        if (now > feedNextAt) { feedNextAt = now + C().FEED_COOLDOWN_MS; feedAt(p.x, p.y); }
      }
    });

    tank.addEventListener('pointerup', endPress);
    tank.addEventListener('pointercancel', () => {
      placingDrag = false;
      if (press) { clearTimeout(press.timer); press = null; removePressRing(); }
      cleaning = false; feeding = false;
    });
    tank.addEventListener('pointerleave', () => {
      if (press) { clearTimeout(press.timer); press = null; removePressRing(); }
      pointer.inside = false; cleaning = false; feeding = false;
      AQ.UI.hideFishCard(); hoverUid = null;
    });

    tank.addEventListener('wheel', e => {
      if (!pendingPlantId && !movingPlantUid) return;
      e.preventDefault();
      const dir = e.deltaY > 0 ? -1 : 1;
      placingScale = scaleFor(placingLayer, placingScale + dir * C().PLANT_SCALE_STEP);
      renderGhost(pointer.x, pointer.y);
      showPlacePanel(true);
    }, { passive: false });

    tank.addEventListener('contextmenu', e => {
      e.preventDefault();
      if (pendingPlantId || movingPlantUid) { cancelPlacement(); return; }
      const p = scenePoint(e);
      const f = AQ.Render.hitFish(p.x, p.y);
      if (f) { AQ.UI.hideFishCard(); openFishSheet(f); return; }
      const pl = AQ.Render.hitPlant(p.x, p.y);
      if (pl) openPlantSheet(pl);
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && (pendingPlantId || movingPlantUid)) { cancelPlacement(); return; }
      if (!pendingPlantId && !movingPlantUid) return;
      if (e.key === 'q' || e.key === 'Q') {
        placingLayer = (placingLayer + 2) % 3;
        placingScale = scaleFor(placingLayer, placingScale);
        renderGhost(pointer.x, pointer.y);
        showPlacePanel(true);
        e.preventDefault();
      } else if (e.key === 'e' || e.key === 'E') {
        placingLayer = (placingLayer + 1) % 3;
        placingScale = scaleFor(placingLayer, placingScale);
        renderGhost(pointer.x, pointer.y);
        showPlacePanel(true);
        e.preventDefault();
      }
    });
  }

  /* ------------------------------------------------------------------- 行为 */
  function giveXp(n) {
    const up = AQ.Sim.addXp(state, n);
    if (up) {
      AQ.Audio.play('levelup');
      AQ.UI.toast('水族等级提升到 <b>Lv' + up.level + '</b> · ' + (AQ.LEVEL_TITLES[up.level - 1] || ''), 'ok');
      AQ.Sim.pushLog(state, '等级提升到 Lv' + up.level, 'level');
    }
  }
  function openFamilyTree(f) {
    const list = f.ancestorNames || [];
    const sp = AQ.getSpecies(f.sp);
    const row = (x) => {
      const ssp = AQ.getSpecies(x.sp) || sp;
      return '<div class="fam-row"><b>' + (x.sex === 'f' ? '♀' : '♂') + '</b> ' +
        (x.name || ssp.name) + ' · ' + AQ.morphName(ssp, x.morph || 0) + '</div>';
    };
    const parents = list.filter(x => x.gen === 1);
    const elders = list.filter(x => x.gen > 1);
    let html = '<p class="of-lead">' + AQ.morphName(sp, f.morph || 0) + ' 的家谱</p>';
    html += '<h4 class="fam-h">父母</h4>' + (parents.length ? parents.map(row).join('') : '<div class="fam-empty">野生鱼，没有父母记录</div>');
    html += '<h4 class="fam-h">祖辈</h4>' + (elders.length ? elders.map(row).join('') : '<div class="fam-empty">没有祖辈记录</div>');
    html += '<p class="of-tip">近亲判定看的就是这里：父母/祖辈有重合，就算近亲。</p>';
    AQ.UI.openModal('家谱', html);
  }

  const actions = {
    onBuyFish(id, force) {
      const sp = AQ.getSpecies(id);
      if (!sp) return;
      if ((sp.tier || 1) > state.level) {
        AQ.Audio.play('error');
        AQ.UI.toast('水族等级 Lv' + sp.tier + ' 才能解锁 <b>' + sp.name + '</b>', 'warn');
        return;
      }
      const risk = !force && sp.aggr > 0 && state.fish.some(f => {
        const ss = AQ.getSpecies(f.sp);
        return ss && ss.cm * C().BITE_RATIO < sp.cm;
      });
      if (risk) {
        AQ.UI.openModal('混养提醒',
          '<p class="of-lead">' + sp.name + ' 体型较大（' + sp.cm + 'cm）且有攻击性，可能会追咬缸里的小鱼，导致小鱼掉心情、减产。</p>' +
          '<p class="of-lead dim">可以先给小鱼使用「加速药剂」，或者暂时不要混养。</p>' +
          '<div class="modal-actions"><button class="btn" data-close>再想想</button>' +
          '<button class="btn danger" data-buy-confirm="' + id + '">仍然购买</button></div>');
        return;
      }
      const had = !!state.collection[String(id)];
      const r = AQ.Sim.buyFish(state, id);
      if (!r.ok) { AQ.Audio.play('error'); AQ.UI.toast(r.reason, 'warn'); return; }
      AQ.Audio.play('buy');
      AQ.UI.toast('买下了 <b>' + sp.name + '</b> ' + (r.fish && r.fish.sex === 'f' ? '♀ 母鱼' : '♂ 公鱼'), 'ok');
      if (!had) { giveXp(25); AQ.Sim.pushLog(state, '解锁新鱼种：' + sp.name, 'unlock'); }
      giveXp(8);
      AQ.Render.syncFish();
      AQ.UI.render(); AQ.UI.renderShop();
      save();
    },
    onBuyPlant(id) {
      const pdef = AQ.getPlant(id);
      if (!pdef) return;
      if ((pdef.tier || 1) > state.level) {
        AQ.Audio.play('error');
        AQ.UI.toast('水族等级 Lv' + pdef.tier + ' 才能解锁 <b>' + pdef.name + '</b>', 'warn');
        return;
      }
      if (pendingPlantId) cancelPlacement();          // 上一株还没放下，先退掉
      if (state.plants.length >= C().MAX_PLANTS) { AQ.Audio.play('error'); AQ.UI.toast('水草太多了', 'warn'); return; }
      const r = AQ.Sim.buyPlant(state, id);
      if (!r.ok) { AQ.Audio.play('error'); AQ.UI.toast(r.reason, 'warn'); return; }
      AQ.Audio.play('buy');
      pendingPlantId = id;
      placingLayer = 1;
      placingScale = 1;
      lastPlaceX = 0.5;
      AQ.UI.startPlacing(id);
      renderGhost(AQ.Render.W * 0.5, 0);
      showPlacePanel(true);
      AQ.UI.renderShop();
      AQ.UI.closeShop();
      save();
    },
    onBuyFood(id) {
      const r = AQ.Sim.buyFood(state, id);
      if (!r.ok) { AQ.Audio.play('error'); AQ.UI.toast(r.reason, 'warn'); return; }
      AQ.Audio.play('buy');
      giveXp(2);
      AQ.UI.toast('补货 <b>' + r.fd.name + '</b> ×' + r.fd.qty, 'ok');
      AQ.UI.render(); AQ.UI.renderShop();
      save();
    },
    onChangeWater() {
      const r = AQ.Sim.changeWater(state);
      if (!r.ok) { AQ.Audio.play('error'); AQ.UI.toast('金币不足，换水要 ' + C().CHANGE_WATER_COST, 'warn'); return; }
      AQ.Audio.play('water');
      AQ.UI.wash();
      floatText($('#scene').clientWidth / 2, 80, '水质 100', 'good');
      AQ.UI.toast('换水完成，水质拉满', 'ok');
      giveXp(2);
      AQ.Sim.pushLog(state, '换水，水质拉满', 'water');
      AQ.UI.render();
      save();
    }
  };

  /* ---- 新玩法：道具 / 订单 / 繁殖 / 起名 / 送别 ---- */
  actions.onBuyItem = function (id) {
    if (id === 'potion') {
      if (state.level < 6) { AQ.Audio.play('error'); AQ.UI.toast('水族等级 Lv6 解锁加速药剂', 'warn'); return; }
      if (state.coins < 320) { AQ.Audio.play('error'); AQ.UI.toast('金币不足', 'warn'); return; }
      state.coins -= 320;
      state.inventory.potion = (state.inventory.potion || 0) + 1;
      AQ.Audio.play('buy');
      AQ.UI.toast('买了 <b>加速药剂</b>：长按小鱼，在菜单里使用', 'ok');
      AQ.UI.render(); AQ.UI.renderShop(); save();
      return;
    }
    if (id === 'filter') {
      const it = AQ.ITEMS.find(i => i.id === 'filter');
      const lv = state.equipment.filter || 0;
      if (lv >= it.levels.length) return;
      const gate = it.gates[lv];
      if (gate > state.level) { AQ.Audio.play('error'); AQ.UI.toast('水族等级 Lv' + gate + ' 解锁', 'warn'); return; }
      const next = it.levels[lv];
      if (state.coins < next.price) { AQ.Audio.play('error'); AQ.UI.toast('金币不足', 'warn'); return; }
      state.coins -= next.price;
      state.equipment.filter = lv + 1;
      AQ.Audio.play('buy');
      AQ.Sim.pushLog(state, '过滤器升级到 Lv' + (lv + 1), 'gear');
      AQ.UI.toast('过滤器升级到 <b>Lv' + (lv + 1) + '</b>', 'ok');
      AQ.UI.render(); AQ.UI.renderShop(); save();
      return;
    }
    const r = AQ.Sim.buyFeeder(state);
    if (!r.ok) { AQ.Audio.play('error'); AQ.UI.toast(r.reason, 'warn'); return; }
    AQ.Audio.play('buy');
    giveXp(10);
    AQ.Sim.pushLog(state, '自动喂食器升级到 Lv' + r.level, 'gear');
    AQ.UI.toast('自动喂食器升级到 <b>Lv' + r.level + '</b>', 'ok');
    AQ.Render.setFeeder(state.equipment.feeder);
    AQ.UI.render(); AQ.UI.renderShop(); save();
  };

  actions.onOrder = function (orderId) {
    const r = AQ.Sim.deliverOrder(state, orderId, Date.now());
    if (!r.ok) { AQ.Audio.play('error'); AQ.UI.toast(r.reason, 'warn'); return; }
    AQ.Audio.play('order');
    giveXp(15);
    AQ.Sim.pushLog(state, '交付订单：' + r.spName, 'order');
    AQ.UI.toast('交单成功！拿到 <b>' + r.reward + '</b> 金币，口碑 +1', 'ok');
    const p = { x: AQ.Render.W * 0.5, y: 96 };
    floatText(p.x, p.y, '+' + r.reward, 'coin');
    AQ.Render.syncFish();
    AQ.UI.render(); AQ.UI.refreshPanel(); save();
  };

  actions.onBreed = function (spId) {
    const now = Date.now();
    const list = state.fish.filter(f => f.sp === Number(spId))
      .sort((a, b) => (a.lastBredAt || 0) - (b.lastBredAt || 0));
    if (list.length < 2) { AQ.Audio.play('error'); AQ.UI.toast('至少要两条同种成鱼', 'warn'); return; }
    const male = list.find(f => f.sex === 'm');
    const female = list.find(f => f.sex === 'f');
    if (!male || !female) { AQ.Audio.play('error'); AQ.UI.toast('需要一公一母才能繁殖（长按鱼能看到性别）', 'warn'); return; }
    const r = AQ.Sim.breed(state, male.uid, female.uid, now);
    if (!r.ok) { AQ.Audio.play('error'); AQ.UI.toast(r.reason, 'warn'); return; }
    AQ.Audio.play('breed');
    giveXp(20);
    AQ.UI.toast('产下了一枚卵' + (r.egg.inbred ? '（近亲，后代体质会弱一些）' : '') + '，' + Math.round((r.egg.hatchAt - now) / 1000) + ' 秒后孵化', 'ok');
    AQ.Render.syncEggs();
    AQ.UI.render(); AQ.UI.refreshPanel(); save();
  };

  actions.onPotion = function (uid) {
    const f = state.fish.find(x => x.uid === uid);
    if (!f) return;
    if (!state.inventory.potion || state.inventory.potion <= 0) {
      AQ.UI.toast('没有加速药剂了，去商店道具栏买', 'warn');
      return;
    }
    state.inventory.potion--;
    f.boostUntil = Date.now() + C().POTION_MS;
    AQ.Audio.play('levelup');
    AQ.Sim.pushLog(state, '给「' + (f.name || AQ.getSpecies(f.sp).name) + '」用了加速药剂', 'potion');
    AQ.UI.toast('这条鱼 10 分钟内游速 +70%，大鱼追不上', 'ok');
    AQ.UI.closeModal();
    AQ.UI.render(); save();
  };

  actions.onBreedPair = function () {
    const sel = AQ.UI.breedSel || {};
    const a = state.fish.find(f => f.uid === sel.male);
    const b = state.fish.find(f => f.uid === sel.female);
    if (!a || !b) { AQ.Audio.play('error'); AQ.UI.toast('先各选一条公鱼和母鱼', 'warn'); return; }
    const now = Date.now();
    const r = AQ.Sim.breed(state, a.uid, b.uid, now);
    if (!r.ok) { AQ.Audio.play('error'); AQ.UI.toast(r.reason, 'warn'); return; }
    AQ.Audio.play('breed');
    giveXp(20);
    AQ.UI.toast('产下了一枚卵' + (r.egg.inbred ? '（近亲，后代体质会弱一些）' : '') + '，' + Math.round((r.egg.hatchAt - now) / 1000) + ' 秒后孵化', 'ok');
    AQ.UI.breedSel = {};
    AQ.Render.syncEggs();
    AQ.UI.render(); AQ.UI.refreshPanel(); save();
  };

  actions.onRename = function (uid, name) {
    const r = AQ.Sim.rename(state, uid, name);
    if (!r.ok) return;
    AQ.Audio.play('name');
    AQ.UI.closeModal();
    AQ.UI.toast(r.name ? '它现在叫 <b>' + r.name + '</b>' : '名字清空了', 'ok');
    AQ.UI.render(); save();
  };

  actions.onFarewell = function (uid) {
    const f = state.fish.find(x => x.uid === uid);
    if (!f) return;
    const sp = AQ.getSpecies(f.sp);
    AQ.UI.hideFishCard();
    AQ.UI.openModal('送别 ' + (f.name || sp.name),
      '<p class="of-lead">把它放进记忆馆，名字和它一生赚到的金币会留在那里。</p>' +
      '<p class="of-lead dim">养了 ' + Math.round(AQ.Sim.ageOf(state, f, Date.now()) / 60) + ' 分钟 · 赚了 ◈ ' + Math.round(f.earned || 0) + '</p>' +
      '<div class="modal-actions"><button class="btn" data-close>再养养</button>' +
      '<button class="btn danger" data-bye="' + uid + '">送别</button></div>');
  };

  /* ------------------------------------------------------------------- 主循环 */
  function tick() {
    const now = Date.now();
    const adv = AQ.Sim.advance(state, now);

    if (adv.ticks > 0) {
      adv.events.forEach(ev => {
        if (ev.type === 'stage') {
          AQ.Audio.play('levelup');
          AQ.UI.toast('<b>' + ev.name + '</b> 长成了「' + C().STAGES[ev.stage].name + '」', 'ok');
        } else if (ev.type === 'starving') {
          AQ.Audio.play('error');
          AQ.UI.toast('<b>' + ev.name + '</b> 饿坏了，快喂它！', 'warn');
        } else if (ev.type === 'bite') {
          const victim = state.fish.find(x => x.uid === ev.small);
          if (victim) {
            const bp = AQ.Render.px(victim);
            floatText(bp.x, bp.y - 14, '被咬 -心情', 'bad');
            AQ.Audio.play('bad');
            AQ.Sim.pushLog(state, '「' + ev.name + '」被大鱼咬了，心情下降', 'bite');
          }
        } else if (ev.type === 'eggPause') {
          AQ.UI.toast('水质太低，孵化暂停了；换水后继续', 'warn');
        } else if (ev.type === 'eggBad') {
          AQ.Audio.play('bad');
          AQ.UI.toast('鱼卵坏死了，返还 ' + ev.refund + ' 金币', 'bad');
        } else if (ev.type === 'escape') {
          AQ.Audio.play('bad');
          AQ.UI.toast('<b>' + ev.name + '</b> 饿得受不了，跳缸逃走了…', 'bad');
        } else if (ev.type === 'hatch') {
          AQ.Audio.play('hatch');
          AQ.UI.toast('卵孵化了：<b>' + ev.name + '</b> ' + (ev.sex === 'f' ? '♀' : '♂') + (ev.weak ? ' · 体质较弱' : '') + (ev.disc ? ' · 图鉴 +1' : ''), 'ok');
          AQ.Render.syncFish();
          const baby = state.fish.find(x => x.uid === ev.uid);
          if (baby) {
            const bp = AQ.Render.px(baby);
            floatText(bp.x, bp.y - 18, '孵化！', 'good');
          }
        } else if (ev.type === 'feeder') {
          AQ.Audio.play('feed');
          AQ.Render.feederDrop();
        } else if (ev.type === 'feederEmpty') {
          AQ.UI.toast('自动喂食器没有普通鱼粮了，去商店补货', 'warn');
        } else if (ev.type === 'orders') {
          AQ.Audio.play('orderNew');
          if (ev.hot && ev.hot.length) {
            AQ.UI.toast('今日市场热销：<b>' + ev.hot.map(id => AQ.getSpecies(id).name).join(' / ') + '</b>', 'ok');
          }
        }
      });

      if (adv.coinsGain > 0) {
        const nowMs = performance.now();
        if (nowMs - lastCoinFloat > 5200) {
          lastCoinFloat = nowMs;
          const f = state.fish.length
            ? state.fish[(Math.random() * state.fish.length) | 0]
            : null;
          const p = f ? AQ.Render.px(f) : { x: 240, y: 140 };
          const shown = Math.max(1, Math.round(adv.coinsGain * (2 + Math.random() * 4)));
          floatText(p.x, p.y - 24, '+' + shown, 'coin');
          AQ.Audio.play('coin');
        }
      }

      // 鱼会制造污物
      const dN = Math.min(3, state.poopPending || 0);
      state.poopPending = 0;
      if (dN > 0) state.dirtCount = (state.dirtCount || 0) + dN;
      for (let i = 0; i < dN; i++) AQ.Render.addDirt();

      AQ.UI.render();
      AQ.UI.syncBadges();
      AQ.UI.refreshPanel();
      AQ.Render.syncEggs();
      save();
    }

    // 理论产出速率（每分钟）
    const rateNow = AQ.Sim.totalRate(state, now) * 60;
    const rateEl = document.getElementById('incRate');
    if (rateEl) {
      rateEl.textContent = '+' + (rateNow >= 10 ? Math.round(rateNow) : rateNow.toFixed(1)) + '/分';
    }

    // 游戏时钟（现实 1 分钟 = 游戏 1 小时）
    const clk = gameClock(now);
    const hh = Math.floor(clk.minutes / 60);
    const mm = Math.floor(clk.minutes % 60);
    const clockEl = document.getElementById('clockTime');
    if (clockEl) {
      clockEl.textContent = (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
    }

    // 昼夜：06:00 天亮，18:00 天黑
    const night = forceNight || clk.hour < C().DAY_START_HOUR || clk.hour >= C().NIGHT_START_HOUR;
    if (night !== lastNight) { lastNight = night; AQ.UI.setNight(night); }

    // 悬停信息条
    if (pointer.inside && AQ.UI.tool !== 'clean' && !AQ.UI.placing) {
      const f = AQ.Render.hitFish(pointer.x, pointer.y);
      if (f) {
        if (f.uid !== hoverUid || now - hoverRefresh > 450) {
          hoverUid = f.uid; hoverRefresh = now;
          const sp = stagePoint(pointer.cx, pointer.cy);
          AQ.UI.showFishCard(f, sp.x, sp.y);
        }
      } else if (hoverUid) {
        hoverUid = null; AQ.UI.hideFishCard();
      }
    }
  }

  let lastAct = performance.now();
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(function (ev) {
    window.addEventListener(ev, function () { lastAct = performance.now(); }, { passive: true, capture: true });
  });
  let frameAcc = 0;
  let lastRender = 0;

  function frame(t) {
    if (frame.last) frameAcc += Math.min(0.1, (t - frame.last) / 1000);
    frame.last = t;
    if (!document.hidden) {
      const idleFor = performance.now() - lastAct;
      // 活跃 60fps；3 秒无操作 30fps；15 秒无操作 20fps
      const gap = idleFor > 15000 ? 50 : idleFor > 3000 ? 33 : 16;
      if (!lastRender || t - lastRender >= gap) {
        lastRender = t;
        AQ.Render.frame(Math.min(0.08, frameAcc), t);
        frameAcc = 0;
      }
    }
    requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------------- 启动 */
  function makeDemo() {
    const s = AQ.Sim.createState(Date.now());
    s.coins = 980; s.water = 86; s.level = 8; s.xp = 1200;
    AQ.SPECIES.forEach((sp, i) => {
      const f = AQ.Sim.addFish(s, sp.id, 0.1 + ((i * 0.113) % 0.8), 0.16 + ((i * 0.29) % 0.62));
      if (f) { f.stage = i % 3; f.hunger = 62 + (i * 7) % 33; f.growth = (i * 13) % 88; f.mood = 74; }
    });
    ['plant1', 'plant5', 'plant7', 'plant9', 'plant10', 'plant8', 'plant6', 'plant3']
      .forEach((id, i) => AQ.Sim.addPlant(s, id, 0.06 + i * 0.117, i % 3, i % 2 ? 1.12 : 0.9));
    // 再来一条成年鲤鱼，方便试繁殖
    const extra = AQ.Sim.addFish(s, 1, 0.42, 0.38);
    if (extra) { extra.stage = 1; extra.hunger = 82; extra.growth = 30; }
    s.inventory = { basic: 40, premium: 20, special: 10 };
    return s;
  }

  let bootFailed = false;

  function bootFail(where, err) {
    bootFailed = true;
    try {
      const msg = String((err && (err.message || err)) || '未知错误');
      const box = document.getElementById('bootError');
      if (box) {
        box.classList.add('on');
        box.textContent = '启动出错（' + where + '）：' + msg + ' · 先刷新页面；还不行就清除本站缓存再打开';
        box.onclick = function () { location.reload(); };
      }
      const log = document.getElementById('errorLog');
      if (log) log.textContent += 'BOOT ' + where + ': ' + msg + '\n';
      if (window.console && console.error) console.error('[AQ boot]', where, err);
    } catch (e) { /* ignore */ }
  }

  function wrapRot() {
    if (document.getElementById('rot')) return;
    const rot = document.createElement('div');
    rot.id = 'rot';
    ['startSplash', 'app', 'shop', 'scrim', 'modal', 'toasts'].forEach(function (id) {
      const el = document.getElementById(id);
      if (el) rot.appendChild(el);
    });
    document.body.insertBefore(rot, document.body.firstChild);
  }

  function boot() {
    try { localStorage.removeItem('your-aquarium-v2'); localStorage.removeItem('fishfeeding_scene'); } catch (e) { /* ignore */ }
    // 页面内错误收集（方便无头浏览器检查）
    window.addEventListener('error', e => {
      const box = document.getElementById('errorLog');
      if (box) box.textContent += 'ERR: ' + e.message + ' @ ' + (e.filename || '').split('/').pop() + ':' + e.lineno + '\n';
      // 只处理“本站脚本”的启动期错误；跨域注入脚本的 "Script error." 直接忽略
      const fromOurs = !!(e.filename && /(?:\/Aquarium\/|aquarium-(?:mobile|v2)|\/js\/)/.test(e.filename));
      if (!window.__AQ && fromOurs && String(e.message || '') !== 'Script error.') {
        bootFail('脚本', e.error || e.message);
      }
    });
    window.addEventListener('unhandledrejection', e => {
      const box = document.getElementById('errorLog');
      if (box) box.textContent += 'REJECT: ' + String(e.reason || '') + '\n';
      // Promise 失败不一定影响启动（音频/全屏/SW 都可能 reject），不再据此弹启动失败
    });
    // 如果 3 秒后脚本还没跑完，直接把原因显示在屏幕上
    const bootTimer = setTimeout(function () {
      if (!window.__AQ) bootFail('启动', new Error('脚本没有完成初始化（15 秒超时）'));
    }, 15000);

    try { state = load(); } catch (err) { bootFail('读档', err); state = AQ.Sim.createState(Date.now()); }
    if (/[?&]demo=1/.test(location.search)) {
      try { state = makeDemo(); } catch (err) { bootFail('预览数据', err); }
    }
    const qBg = /[?&]bg=(\d+)/.exec(location.search);
    if (qBg && AQ.BACKGROUNDS[Number(qBg[1])]) state.bgIndex = Number(qBg[1]);
    forceNight = /[?&]night=1/.test(location.search);
    if (/[?&]noanim=1/.test(location.search)) document.body.classList.add('no-anim');

    try {
      AQ.Render.init($('#scene'), $('#fx'));
      AQ.Render.state = state;
      AQ.Render.setBackground(state.bgIndex);
      AQ.Render.setFeeder(state.equipment.feeder);
    } catch (err) { bootFail('渲染', err); }

    AQ.onEat = function (f, tier) {
      const p = AQ.Render.px(f);
      const fd = AQ.getFood(tier);
      floatText(p.x + 10, p.y - 20, '+' + fd.hunger, 'good');
      AQ.Audio.play('eat');
    };

    // 离线补算（存档异常时不要让整页起不来）
    let adv = { ticks: 0, events: [], offline: false, coinsGain: 0, elapsed: 0, capped: false };
    try { adv = AQ.Sim.advance(state, Date.now()); } catch (err) { bootFail('离线结算', err); }

    try { AQ.Audio.bindUI(); } catch (err) { bootFail('音频', err); }   // 第一次手势时启动音乐 + 全局点击音

    try { AQ.UI.init(state, actions); } catch (err) { bootFail('界面', err); }
    if (isCoarse) document.documentElement.classList.add('is-touch');
    document.body.classList.toggle('touch', isCoarse);
    if (isCoarse) {
      const hintEl = document.getElementById('hint');
      if (hintEl) hintEl.textContent = '点鱼缸撒鱼粮 · 点鱼直接喂 · 长按鱼/水草打开菜单';
    }
    if (COARSE_MQ.addEventListener) {
      COARSE_MQ.addEventListener('change', e => {
        isCoarse = e.matches || ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0;
        document.body.classList.toggle('touch', isCoarse);
        document.documentElement.classList.toggle('is-touch', isCoarse);
        const hEl = document.getElementById('hint');
        if (hEl && isCoarse) hEl.textContent = '点鱼缸撒鱼粮 · 点鱼直接喂 · 长按鱼/水草打开菜单';
      });
    }
    AQ.UI.syncBadges();
    AQ.Render.syncFish();
    AQ.Render.syncPlants();
    const bootClk = gameClock(Date.now());
    AQ.UI.setNight(forceNight || bootClk.hour < C().DAY_START_HOUR || bootClk.hour >= C().NIGHT_START_HOUR);
    lastNight = document.body.classList.contains('night');

    try { bindTank(); } catch (err) { bootFail('输入绑定', err); }

    // ---- 全屏 / 强制横屏 / 启动页 ----
    wrapRot();
    const fsBtn = document.getElementById('btnFull');
    const rootEl = document.documentElement;
    const splash = document.getElementById('startSplash');
    const btnStart = document.getElementById('btnStart');
    const standalone = window.matchMedia('(display-mode: standalone)').matches ||
      window.navigator.standalone === true;

    function isFullscreen() {
      return !!(document.fullscreenElement || document.webkitFullscreenElement);
    }
    function fsRequest() {
      const el = rootEl;
      const fn = el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen || el.msRequestFullscreen;
      if (!fn) return Promise.reject(new Error('no-fullscreen-api'));
      try { return Promise.resolve(fn.call(el)); } catch (e) { return Promise.reject(e); }
    }
    function lockLandscape() {
      if (screen.orientation && screen.orientation.lock) {
        try { screen.orientation.lock('landscape').catch(function () {}); } catch (e) { /* ignore */ }
      }
    }
    function syncFsBtn() {
      if (!fsBtn) return;
      const on = isFullscreen();
      fsBtn.textContent = on ? '⤡' : '⛶';
      fsBtn.classList.toggle('on', on);
    }
    // 竖屏且拿不到全屏 → 用 CSS 旋转 90° 强制横屏
    function syncOrientation() {
      const portrait = document.documentElement.clientHeight > document.documentElement.clientWidth;
      const force = isCoarse && portrait && !isFullscreen();
      rootEl.classList.toggle('force-landscape', force);
      syncFsBtn();
      if (AQ.Render && AQ.Render.resize) AQ.Render.resize();
    }

    function startGame(ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      const btn = ev && ev.target && ev.target.closest ? ev.target.closest('button') : null;
      if (btn) btn.disabled = true;
      if (splash) splash.classList.add('off');
      try { AQ.Audio.ensure(); AQ.Audio.startMusic(); } catch (e) { /* ignore */ }
      const go = function () {
        syncOrientation();
        setTimeout(syncOrientation, 350);
        if (isCoarse && !isFullscreen()) {
          AQ.UI.toast('拿横手机就能玩；点右上角 <b>⛶</b> 可再试一次全屏', 'ok');
        }
      };
      if (isCoarse && !isFullscreen() && !standalone) {
        fsRequest().then(function () {
          lockLandscape();
          setTimeout(go, 300);
        }).catch(function () { go(); });
      } else {
        go();
      }
    }

    function toggleFullscreen() {
      if (isFullscreen()) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        if (exit) { try { exit.call(document); } catch (e) {} }
        setTimeout(syncOrientation, 300);
        return;
      }
      fsRequest().then(function () {
        lockLandscape();
        setTimeout(syncOrientation, 350);
        if (isCoarse) AQ.UI.toast('已全屏，拿横手机即可', 'ok');
      }).catch(function () {
        if (isCoarse) {
          syncOrientation();
          AQ.UI.toast('微信等内置浏览器禁用了全屏：已帮你强制横屏，把手机横过来即可', 'warn');
        } else {
          AQ.UI.toast('这个浏览器不支持全屏', 'warn');
        }
      });
    }

    if (fsBtn) fsBtn.addEventListener('click', toggleFullscreen);
    if (btnStart) btnStart.addEventListener('click', startGame);
    document.addEventListener('fullscreenchange', function () { syncFsBtn(); syncOrientation(); });
    document.addEventListener('webkitfullscreenchange', function () { syncFsBtn(); syncOrientation(); });
    window.addEventListener('resize', syncOrientation);
    window.addEventListener('orientationchange', function () { setTimeout(syncOrientation, 300); });

    if (splash) {
      if (!isCoarse || standalone) splash.classList.add('off');
      else {
        let entered = false;
        try { entered = !!sessionStorage.getItem('aq-entered'); } catch (e) { entered = false; }
        if (!entered) splash.classList.remove('off');
      }
    }
    syncOrientation();

    if (isCoarse) {
      try {
        if (!sessionStorage.getItem('aq-fs-tip')) {
          sessionStorage.setItem('aq-fs-tip', '1');
          setTimeout(() => AQ.UI.toast('点右上角 <b>⛶</b> 可以全屏，隐藏浏览器地址栏', 'ok'), 6000);
        }
      } catch (e) { /* ignore */ }
    }

    if (adv.ticks > 0 && adv.offline) {
      const sum = AQ.Sim.summary(state);
      const evs = adv.events.map(e => {
        if (e.type === 'stage') return '「' + e.name + '」长成了' + C().STAGES[e.stage].name;
        if (e.type === 'escape') return '「' + e.name + '」饿得跳缸逃走了';
        return null;
      }).filter(Boolean);
      evs.unshift('离开期间，鱼缸按 ' + Math.round(adv.elapsed / 60000) + ' 分钟结算了 ' + adv.ticks + ' 回合');
      if (adv.capped) evs.push('离线结算上限 8 小时，超出部分不补');
      setTimeout(() => {
        AQ.UI.showOffline({
          elapsed: adv.elapsed, coinsGain: adv.coinsGain, waterAfter: state.water,
          fishAfter: state.fish.length, starving: sum.starving, events: evs, capped: adv.capped
        });
      }, 420);
    } else if (firstRun) {
      setTimeout(() => AQ.UI.toast('新缸开张！先点鱼缸撒点鱼粮，鱼会自己游过来吃', 'ok'), 600);
      setTimeout(() => AQ.UI.toast('鱼吃饱后<b>每秒</b>都在产金币，攒钱去 <b>商店</b> 买更多鱼', 'ok'), 4200);
      setTimeout(() => AQ.UI.toast('两条同种成鱼可以<b>繁殖</b>，小鱼会带变异', 'ok'), 8600);
    }

    // 动态弹窗里的按钮（放归 / 关闭）走事件委托
    document.addEventListener('click', e => {
      const closeBtn = e.target.closest ? e.target.closest('[data-close]') : null;
      if (closeBtn) { AQ.UI.closeModal(); AQ.UI.closeShop(); return; }
      const sellBtn = e.target.closest ? e.target.closest('[data-sell]') : null;
      if (sellBtn) {
        const r = AQ.Sim.sellFish(state, sellBtn.dataset.sell);
        AQ.UI.closeModal();
        if (r.ok) {
          AQ.UI.toast('放归了 <b>' + r.name + '</b>，获得 ' + r.price + ' 金币', 'ok');
          AQ.Render.syncFish();
          AQ.UI.render();
          save();
        }
        return;
      }

      const byeBtn = e.target.closest ? e.target.closest('[data-bye]') : null;
      if (byeBtn) {
        const r = AQ.Sim.farewell(state, byeBtn.dataset.bye, Date.now());
        AQ.UI.closeModal();
        AQ.UI.hideFishCard();
        if (r.ok) {
          AQ.Audio.play('bye');
          AQ.UI.toast('送别了 <b>' + (r.entry.name || r.entry.spName) + '</b>，它进了记忆馆', 'ok');
          AQ.Render.syncFish(); AQ.UI.render(); AQ.UI.syncBadges(); save();
        }
        return;
      }

      const upBtn = e.target.closest ? e.target.closest('[data-uproot]') : null;
      if (upBtn) {
        const pl = state.plants.find(v => v.uid === upBtn.dataset.uproot);
        AQ.UI.closeModal();
        if (pl) {
          const def = AQ.getPlant(pl.id);
          AQ.Sim.removePlant(state, pl.uid);
          const refund = Math.round(def.price * 0.5);
          state.coins += refund;
          AQ.Render.syncPlants();
          AQ.Audio.play('plant');
          AQ.UI.toast('拔出了 <b>' + def.name + '</b>，返还 ' + refund + ' 金币', 'ok');
          AQ.UI.render(); save();
        }
        return;
      }

      const moveBtn = e.target.closest ? e.target.closest('[data-moveplant]') : null;
      if (moveBtn) {
        const pl = state.plants.find(v => v.uid === moveBtn.dataset.moveplant);
        AQ.UI.closeModal();
        if (!pl) return;
        movingPlantUid = pl.uid;
        placingLayer = pl.layer === undefined ? 1 : pl.layer;
        placingScale = pl.scale || 1;
        AQ.UI.setTool('plant');
        AQ.UI.setPlaceChip('移动中 · 滚轮缩放 · Q/E 换层 · 点击放下 · Esc 取消', true);
        lastPlaceX = pl.x;
        renderGhost(AQ.Render.W * lastPlaceX, 0);
        showPlacePanel(true);
        return;
      }

      const buyConfirm = e.target.closest ? e.target.closest('[data-buy-confirm]') : null;
      if (buyConfirm) { AQ.UI.closeModal(); actions.onBuyFish(Number(buyConfirm.dataset.buyConfirm), true); return; }

      const fishTreeBtn = e.target.closest ? e.target.closest('[data-fish-tree]') : null;
      if (fishTreeBtn) {
        const f = state.fish.find(x => x.uid === fishTreeBtn.dataset.fishTree);
        if (f) { AQ.UI.closeModal(); openFamilyTree(f); }
        return;
      }
      const fishPotionBtn = e.target.closest ? e.target.closest('[data-fish-potion]') : null;
      if (fishPotionBtn) { actions.onPotion(fishPotionBtn.dataset.fishPotion); return; }

      const fishRenameBtn = e.target.closest ? e.target.closest('[data-fish-rename]') : null;
      if (fishRenameBtn) {
        const f = state.fish.find(x => x.uid === fishRenameBtn.dataset.fishRename);
        if (f) { AQ.Audio.play('click'); AQ.UI.openRename(f); }
        return;
      }

      const fishBreedBtn = e.target.closest ? e.target.closest('[data-fish-breed]') : null;
      if (fishBreedBtn) {
        AQ.UI.closeModal();
        AQ.UI.openBreed();
        return;
      }

      const orderBtn = e.target.closest ? e.target.closest('[data-order]') : null;
      if (orderBtn) { actions.onOrder(orderBtn.dataset.order); return; }

      const breedPick = e.target.closest ? e.target.closest('[data-breed-select]') : null;
      if (breedPick) {
        const f = state.fish.find(x => x.uid === breedPick.dataset.breedSelect);
        if (f) {
          AQ.UI.breedSel = AQ.UI.breedSel || {};
          AQ.UI.breedSel[f.sex === 'f' ? 'female' : 'male'] = f.uid;
          AQ.UI.refreshPanel();
        }
        return;
      }
      const breedPair = e.target.closest ? e.target.closest('[data-breed-pair]') : null;
      if (breedPair) { actions.onBreedPair(); return; }

      const breedBtn = e.target.closest ? e.target.closest('[data-breed]') : null;
      if (breedBtn) { actions.onBreed(breedBtn.dataset.breed); return; }

      const renameBtn = e.target.closest ? e.target.closest('[data-rename]') : null;
      if (renameBtn) {
        const inp = document.getElementById('renameInput');
        actions.onRename(renameBtn.dataset.rename, inp ? inp.value : '');
        return;
      }

      const actBtn = e.target.closest ? e.target.closest('[data-card-act]') : null;
      if (actBtn) {
        const card = document.getElementById('fishCard');
        const uid = card && card.dataset.uid;
        const f = state.fish.find(x => x.uid === uid);
        if (!f) return;
        const act = actBtn.dataset.cardAct;
        if (act === 'rename') AQ.UI.openRename(f);
        else if (act === 'breed') { AQ.UI.hideFishCard(); AQ.UI.openBreed(); }
        else if (act === 'bye') actions.onFarewell(uid);
        return;
      }
    });

    // —— 开发用开关：?night=1 强制夜晚，?open=shop|help|col|offline 自动开面板 ——
    const qOpen = /[?&]open=(\w+)/.exec(location.search);
    if (qOpen) {
      setTimeout(() => {
        const k = qOpen[1];
        if (k === 'shop') AQ.UI.openShop();
        else if (k === 'help') AQ.UI.showHelp();
        else if (k === 'col') AQ.UI.showCollection();
        else if (k === 'orders') AQ.UI.openOrders();
        else if (k === 'breed') AQ.UI.openBreed();
        else if (k === 'mem') AQ.UI.showMemorial();
        else if (k === 'offline') {
          const sum = AQ.Sim.summary(state);
          AQ.UI.showOffline({
            elapsed: 3 * 3600 * 1000 + 24 * 60000, coinsGain: 268, waterAfter: state.water,
            fishAfter: state.fish.length, starving: sum.starving, capped: true,
            events: ['「鲤鱼」长成了成鱼', '「罗非鱼」饿得跳缸逃走了']
          });
        }
      }, 400);
    }

    setInterval(tick, 500);
    requestAnimationFrame(frame);

    document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
    window.addEventListener('beforeunload', save);
    window.addEventListener('pagehide', save);
    setInterval(save, 5000);

    clearTimeout(bootTimer);
    window.__AQ = { state, save, tick, build: 'm18' };
    if (!bootFailed) {
      const be = document.getElementById('bootError');
      if (be) be.classList.remove('on');
    }

    // ?diag=1：屏幕上显示设备 / 音频 / 布局诊断信息（排查真机问题用）
    if (/[?&]diag=1/.test(location.search)) {
      const box = document.createElement('div');
      box.className = 'diag-box';
      document.body.appendChild(box);
      setInterval(function () {
        const a = AQ.Audio;
        const tank = document.getElementById('tank');
        const vv = window.visualViewport;
        box.textContent = [
          'build ' + (document.documentElement.getAttribute('data-build') || '?'),
          'viewport ' + innerWidth + 'x' + innerHeight +
            ' vv ' + (vv ? Math.round(vv.width) + 'x' + Math.round(vv.height) : '-'),
          'touch ' + document.documentElement.classList.contains('is-touch') +
            ' coarse ' + matchMedia('(pointer: coarse)').matches,
          'dvh ' + (window.CSS && CSS.supports ? CSS.supports('height', '100dvh') : '?'),
          'tank ' + (tank ? Math.round(tank.getBoundingClientRect().height) : '-') + 'px',
          'audio ' + (a.ctx ? a.ctx.state : 'none') + ' started ' + a.started,
          'err ' + (document.getElementById('errorLog').textContent || '无')
        ].join('\n');
      }, 800);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);
