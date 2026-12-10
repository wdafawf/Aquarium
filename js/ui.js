/* =============================================================================
 * ui.js — 界面层：HUD / 工具栏 / 商店 / 图鉴 / 提示气泡 / 弹窗 / 吐司
 * 只负责"显示成什么样"和"点了之后回调谁"，不直接改数值
 * ========================================================================== */
(function (global) {
  'use strict';
  const AQ = global.AQ || (global.AQ = {});
  const C = () => AQ.CONFIG;
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

  const UI = {
    state: null,
    act: null,
    tool: 'feed',
    tier: 'basic',
    placing: null,
    selected: null,
    shopTab: 'fish',
    lastCoinsShown: 0,
    _coinAnim: 0
  };

  UI.init = function (state, actions) {
    UI.state = state;
    UI.act = actions;

    // ---- 工具栏 ----
    $$('#toolbar [data-tool]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.tool === 'feed') { UI.setTool('feed'); UI.setTier(btn.dataset.tier); }
        else UI.setTool(btn.dataset.tool);
      });
    });
    $('#btnShop').addEventListener('click', () => UI.openShop());
    $('#btnWater').addEventListener('click', () => UI.act.onChangeWater());
    $('#btnHelp').addEventListener('click', () => UI.showHelp());
    $('#btnCollection').addEventListener('click', () => UI.showCollection());

    // ---- 新玩法入口 ----
    const bOrders = document.getElementById('btnOrders');
    if (bOrders) bOrders.addEventListener('click', () => UI.openOrders());
    const bBreed = document.getElementById('btnBreed');
    if (bBreed) bBreed.addEventListener('click', () => UI.openBreed());
    document.addEventListener('click', e => {
      const m = e.target.closest ? e.target.closest('[data-memorial]') : null;
      if (m) UI.showMemorial();
    });

    // ---- 声音开关 ----
    $('#btnSound').addEventListener('click', () => {
      AQ.Audio.toggle();
      UI.syncSound();
    });
    UI.syncSound();

    // ---- 按钮涟漪（视觉反馈，与点击音效同步） ----
    UI.bindRipples();

    // ---- 商店 ----
    $('#shopClose').addEventListener('click', () => UI.closeShop());
    $('#scrim').addEventListener('click', () => { UI.closeShop(); UI.closeModal(); });
    $$('#shopTabs [data-tab]').forEach(b => {
      b.addEventListener('click', () => { UI.shopTab = b.dataset.tab; UI.renderShop(); });
    });

    // ---- 弹窗关闭 ----
    $$('[data-close]').forEach(b => b.addEventListener('click', () => UI.closeModal()));

    // ---- 键盘 ----
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') { UI.closeModal(); UI.closeShop(); UI.setTool('feed'); }
      if (e.key === '1') { UI.setTool('feed'); UI.setTier('basic'); }
      if (e.key === '2') { UI.setTool('feed'); UI.setTier('premium'); }
      if (e.key === '3') { UI.setTool('feed'); UI.setTier('special'); }
      if (e.key === 'c') UI.setTool('clean');
      if (e.key === 'm' || e.key === 'M') { AQ.Audio.toggle(); UI.syncSound(); }
    });

    UI.render();
    UI.setTool('feed');            // 默认选中普通鱼粮，按钮要有高亮
  };

  /* -------------------------------------------------------------- 声音反馈 */
  UI.syncSound = function () {
    const btn = $('#btnSound');
    if (!btn) return;
    const on = AQ.Audio.isOn();
    btn.classList.toggle('muted', !on);
    btn.title = on ? '声音开（点击静音，快捷键 M）' : '已静音（点击开启，快捷键 M）';
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  };

  UI.bindRipples = function () {
    const SEL = '.tool, .ic-btn, .buy, .tabs button, .modal .btn, #shopClose, .modal-head .x';
    document.addEventListener('pointerdown', e => {
      const el = e.target.closest ? e.target.closest(SEL) : null;
      if (!el || el.disabled) return;
      const r = el.getBoundingClientRect();
      const size = Math.max(r.width, r.height) * 1.4;
      const s = document.createElement('span');
      s.className = 'ripple';
      s.style.width = s.style.height = size + 'px';
      s.style.left = (e.clientX - r.left) + 'px';
      s.style.top = (e.clientY - r.top) + 'px';
      el.appendChild(s);
      setTimeout(() => s.remove(), 600);
    }, true);
  };

  /* 换水时让整缸闪一层水花（动效，配合 water 音效） */
  UI.wash = function () {
    const w = $('#wash');
    if (!w) return;
    w.classList.remove('on');
    void w.offsetWidth;
    w.classList.add('on');
  };

  /* ------------------------------------------------------------------ 工具栏 */
  UI.setTool = function (tool) {
    UI.tool = tool;
    if (tool !== 'plant') {
      UI.placing = null;
      UI.setPlaceChip('', false);
    }
    $$('#toolbar .tool').forEach(b => b.classList.remove('active'));
    if (tool === 'feed') {
      const b = $('#toolbar [data-tool="feed"][data-tier="' + UI.tier + '"]');
      if (b) b.classList.add('active');
    } else {
      const b = $('#toolbar [data-tool="' + tool + '"]');
      if (b) b.classList.add('active');
    }
    const tank = $('#tank');
    tank.dataset.tool = tool;
    UI.render();
  };

  UI.setTier = function (tier) {
    UI.tier = tier;
    UI.setTool('feed');
    UI.render();
  };

  /* --------------------------------------------------------------------- HUD */
  UI.render = function () {
    const s = UI.state;
    if (!s) return;

    const coins = Math.floor(s.coins);
    if (coins !== UI.lastCoinsShown) {
      const lvlEl = document.getElementById('lvlVal');
      if (lvlEl) lvlEl.textContent = UI.state.level || 1;
      const el = $('#coinVal');
      el.textContent = coins;
      el.classList.remove('bump');
      void el.offsetWidth;
      el.classList.add('bump');
      UI.lastCoinsShown = coins;
    }

    const w = Math.round(s.water);
    $('#waterVal').textContent = w;
    $('#waterBar').style.width = w + '%';
    $('#waterBar').dataset.level = w >= 70 ? 'good' : w >= 40 ? 'warn' : 'bad';
    $('#fishVal').textContent = s.fish.length;

    // 鱼粮数量
    ['basic', 'premium', 'special'].forEach(t => {
      const el = document.getElementById('cnt_' + t);
      if (el) el.textContent = s.inventory[t] || 0;
      const btn = $('#toolbar [data-tool="feed"][data-tier="' + t + '"]');
      if (btn) btn.classList.toggle('empty', !(s.inventory[t] > 0));
    });

    // 水质滤镜
    const tank = $('#tank');
    const clean = clamp(s.water / 100, 0, 1);
    tank.style.setProperty('--clean', clean.toFixed(3));

    // 换水按钮是否买得起
    $('#btnWater').classList.toggle('poor', s.coins < C().CHANGE_WATER_COST);
  };

  /* ------------------------------------------------------------------- 昼夜 */
  UI.setNight = function (night) {
    document.body.classList.toggle('night', night);
    $('#dnIcon').textContent = night ? '☾' : '☀';
    $('#dnLabel').textContent = night ? '夜晚' : '白天';
    $('#dnPill').classList.toggle('is-night', night);
  };

  /* ------------------------------------------------------------------- 吐司 */
  UI.toast = function (msg, kind) {
    const box = $('#toasts');
    const el = document.createElement('div');
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.innerHTML = msg;
    box.appendChild(el);
    requestAnimationFrame(() => el.classList.add('in'));
    setTimeout(() => {
      el.classList.remove('in');
      setTimeout(() => el.remove(), 320);
    }, 3200);
    while (box.children.length > 4) box.firstChild.remove();
  };

  /* --------------------------------------------------------------- 鱼的信息条 */
  UI.showFishCard = function (f, px, py) {
    const s = UI.state;
    const sp = AQ.getSpecies(f.sp);
    if (!sp) return;
    const safe = (t) => String(t === undefined || t === null ? '' : t)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const card = $('#fishCard');
    const st = C().STAGES[f.stage];
    const now = Date.now();
    const hunger = Math.round(f.hunger);
    const rate = AQ.Sim.coinRateOf(s, f, now);
    const ageMin = Math.round(AQ.Sim.ageOf(s, f, now) / 60);
    const lifeMin = Math.round(AQ.Sim.lifeOf(f) / 60);
    const old = AQ.Sim.isOld(s, f, now);
    card.innerHTML =
      '<div class="fc-head"><b>' + safe(f.name || sp.name) + ' ' + (f.sex === 'f' ? '♀' : '♂') + '</b>' +
        '<span class="tag">' + st.name + (old ? ' · 老鱼' : '') + (f.weak ? ' · 体弱' : '') + '</span></div>' +
      '<div class="fc-chips">' + (UI.geneChips ? UI.geneChips(f) : '') + '</div>' +
      '<div class="fc-row"><span>饱食</span><i class="mini"><u style="width:' + hunger + '%;background:' + (hunger < 30 ? '#ff7b72' : '#7ee08a') + '"></u></i><em>' + hunger + '</em></div>' +
      '<div class="fc-row"><span>心情</span><i class="mini"><u style="width:' + Math.round(f.mood) + '%;background:#c9a6ff"></u></i><em>' + Math.round(f.mood) + '</em></div>' +
      '<div class="fc-row"><span>成长</span><i class="mini"><u style="width:' + Math.round(f.growth) + '%;background:#ffcf6b"></u></i><em>' + (f.stage >= C().STAGES.length - 1 ? 'MAX' : Math.round(f.growth)) + '</em></div>' +
      '<div class="fc-foot">' + (rate > 0
        ? '产出 ' + rate.toFixed(2) + ' 金币/秒'
        : '<span class="warn">现在不产币</span>') +
        ' · 年龄 ' + ageMin + '/' + lifeMin + ' 分' +
        (f.boostUntil && f.boostUntil > now ? ' · <b style="color:#ffcf6b">加速中</b>' : '') + '</div>' +
      '<div class="fc-acts2"><button class="mini-btn" data-card-act="tree">家谱</button></div>' +
      '<div class="fc-hint">右键这条鱼：起名 / 繁殖 / 放归</div>';

    const rect = $('#stage').getBoundingClientRect();
    const x = clamp(px + 18, 12, rect.width - 236);
    const y = clamp(py - 40, 12, rect.height - 260);
    card.style.transform = 'translate(' + x + 'px,' + y + 'px)';
    card.classList.add('on');
    card.dataset.uid = f.uid;
  };

  UI.hideFishCard = function () { $('#fishCard').classList.remove('on'); };

  /* ------------------------------------------------------------------- 商店 */
  UI.openShop = function () {
    UI.shopTab = UI.shopTab || 'fish';
    UI.renderShop();
    $('#shop').classList.add('on');
    $('#scrim').classList.add('on');
    UI.syncTabs();
  };
  UI.closeShop = function () {
    $('#shop').classList.remove('on');
    if (!$('#modal').classList.contains('on')) $('#scrim').classList.remove('on');
  };
  UI.syncTabs = function () {
    $$('#shopTabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === UI.shopTab));
  };

  function moneyBtn(price, ok, key) {
    return '<button class="buy' + (ok ? '' : ' no') + '" data-buy="' + key + '" ' +
      (ok ? '' : 'disabled') + '>◈ ' + price + '</button>';
  }

  function speciesOwned(spId) {
    return UI.state.fish.filter(f => f.sp === spId).length;
  }

  UI.renderShop = function () {
    const s = UI.state;
    const body = $('#shopBody');
    UI.syncTabs();
    let html = '';

    if (UI.shopTab === 'fish') {
      html += '<p class="drawer-tip">买来的鱼会立刻放进鱼缸。鱼越多越脏水，记得种水草、勤换水。</p>';
      const lockedFish = AQ.SPECIES.filter(sp => (sp.tier || 1) > s.level).length;
      AQ.SPECIES.forEach(sp => {
        if ((sp.tier || 1) > s.level) return;
        const owned = speciesOwned(sp.id);
        const ok = s.coins >= sp.price && s.fish.length < C().MAX_FISH;
        html += '<div class="item">' +
          '<img class="thumb" src="assets/species/' + sp.file + '" alt="">' +
          '<div class="item-main"><div class="item-name">' + sp.name +
          (owned ? '<span class="owned">已有 ' + owned + '</span>' : '') + '</div>' +
          '<div class="item-sub">体长 ' + sp.cm + 'cm · 产出 ' + (sp.coin * 60).toFixed(1) + '/分</div>' +
          '<div class="item-desc">' + sp.desc + '</div></div>' +
          moneyBtn(sp.price, ok, 'fish:' + sp.id) + '</div>';
      });
      if (lockedFish > 0) html += '<div class="gear-note">还有 <b>' + lockedFish + '</b> 种鱼未解锁 · 提升水族等级可见</div>';
    } else if (UI.shopTab === 'plant') {
      html += '<p class="drawer-tip">水草会提升全缸心情，并减少水质下降。点击下方水草 → 再点鱼缸任意位置放下去。</p>';
      const lockedPlants = AQ.PLANTS.filter(p => (p.tier || 1) > s.level).length;
      AQ.PLANTS.forEach(p => {
        if ((p.tier || 1) > s.level) return;
        const ok = s.coins >= p.price && s.plants.length < C().MAX_PLANTS;
        html += '<div class="item">' +
          '<img class="thumb plant-thumb" src="assets/plants/' + p.file + '" alt="">' +
          '<div class="item-main"><div class="item-name">' + p.name + '</div>' +
          '<div class="item-sub">全缸心情 +' + p.mood.toFixed(1) + '</div></div>' +
          moneyBtn(p.price, ok, 'plant:' + p.id) + '</div>';
      });
      if (lockedPlants > 0) html += '<div class="gear-note">还有 <b>' + lockedPlants + '</b> 种水草未解锁 · 提升水族等级可见</div>';
    } else if (UI.shopTab === 'item') {
      html += '<p class="drawer-tip">道具买了就一直在，不用重复购买。自动喂食器会消耗普通鱼粮，离线也工作。</p>';
      AQ.ITEMS.forEach(it => {
        if (it.kind === 'consumable') {
          if ((it.tier || 1) > s.level) return;
          const have = (s.inventory && s.inventory[it.id]) || 0;
          html += '<div class="item item-gear">' +
            '<div class="thumb gear-thumb"><i></i></div>' +
            '<div class="item-main"><div class="item-name">' + it.name +
            (have ? '<span class="owned">x' + have + '</span>' : '') + '</div>' +
            '<div class="item-desc">' + it.desc + '</div></div>' +
            moneyBtn(it.price, s.coins >= it.price, 'item:' + it.id) + '</div>';
          return;
        }
        const lv = s.equipment[it.id] || 0;
        const max = lv >= it.levels.length;
        const next = max ? null : it.levels[lv];
        const gate = it.gates ? it.gates[lv] : 1;
        if (gate > s.level) {
          html += '<div class="item item-gear locked">' +
            '<div class="thumb gear-thumb"><i></i></div>' +
            '<div class="item-main"><div class="item-name">' + it.name + ' · 未解锁</div>' +
            '<div class="item-sub">水族等级 Lv' + gate + ' 解锁</div>' +
            '<div class="item-desc">' + it.desc + '</div></div>' +
            '<span class="maxed">🔒</span></div>';
          return;
        }
        html += '<div class="item item-gear">' +
          '<div class="thumb gear-thumb"><i></i></div>' +
          '<div class="item-main"><div class="item-name">' + it.name +
          (lv ? '<span class="owned">Lv' + lv + '</span>' : '') + '</div>' +
          '<div class="item-sub">' + (max ? '已达最高等级' : (lv ? '升级到 ' : '') + next.label + (next.hunger === undefined ? '' : ' · 每次喂 ' + next.hunger + ' 饱食')) + '</div>' +
          '<div class="item-desc">' + it.desc + '</div></div>' +
          (max ? '<span class="maxed">MAX</span>' : moneyBtn(next.price, s.coins >= next.price, 'item:' + it.id)) +
          '</div>';
      });
      html += '<div class="gear-note">需要普通鱼粮：现在有 <b>' + (s.inventory.basic || 0) + '</b> 粒</div>';
    } else {
      html += '<p class="drawer-tip">鱼粮会消耗，用完要再买。高级粮更抗饿、还能加快成长。</p>';
      AQ.FOODS.forEach(fd => {
        const ok = s.coins >= fd.price;
        html += '<div class="item">' +
          '<div class="thumb food-thumb" style="--c:' + fd.color + '"></div>' +
          '<div class="item-main"><div class="item-name">' + fd.name + '</div>' +
          '<div class="item-sub">+' + fd.hunger + ' 饱食 · 每份 ' + fd.qty + ' 粒</div>' +
          '<div class="item-desc">持有 ' + (s.inventory[fd.id] || 0) + ' 粒</div></div>' +
          moneyBtn(fd.price, ok, 'food:' + fd.id) + '</div>';
      });
    }
    body.innerHTML = html;

    $$('[data-buy]', body).forEach(btn => btn.addEventListener('click', e => {
      e.stopPropagation();
      const parts = btn.dataset.buy.split(':');
      if (parts[0] === 'fish') UI.act.onBuyFish(Number(parts[1]));
      else if (parts[0] === 'plant') UI.act.onBuyPlant(parts[1]);
      else if (parts[0] === 'food') UI.act.onBuyFood(parts[1]);
      else if (parts[0] === 'item') UI.act.onBuyItem(parts[1]);
    }));
  };

  /* ------------------------------------------------------------------- 图鉴 */
  UI.showCollection = function () {
    const s = UI.state;
    let html = '<div class="col-grid col-grid-morph">';
    AQ.SPECIES.forEach(sp => {
      let gotN = 0;
      let cells = '';
      [0, 1, 2, 3].forEach(m => {
        const key = m ? sp.id + ':' + m : String(sp.id);
        const got = !!s.collection[key];
        if (got) gotN++;
        const mo = AQ.morphOf(m);
        cells += '<div class="morph' + (got ? ' got' : '') + '">' +
          '<img src="assets/species/' + AQ.morphFile(sp, m) + '" alt="">' +
          '<span>' + (got ? mo.name : '?') + '</span></div>';
      });
      html += '<div class="col-species">' +
        '<div class="col-species-name">' + sp.name + ' <em>' + gotN + '/4</em></div>' +
        '<div class="col-morphs">' + cells + '</div></div>';
    });
    html += '</div>';

    const sum = AQ.Sim.summary(s);
    html += '<p class="col-foot">已收集 <b>' + sum.collected + ' / ' + (AQ.SPECIES.length * 4) +
      '</b> 种形态 · 累计赚取 ' + Math.floor(s.stats.earned) + ' 金币 · 累计喂食 ' + s.stats.fed + ' 次</p>';

    const titles = (s.titles || []).map(id => AQ.TITLES.find(t => t.id === id)).filter(Boolean);
    html += '<div class="col-titles"><h4>称号</h4>' +
      (titles.length
        ? titles.map(t => '<span class="title-chip" title="' + t.desc + '">' + t.name + '</span>').join('')
        : '<span class="col-titles-empty">还没有称号：繁殖出第一只变种就能拿到「初次变异」</span>') +
      '</div>';

    html += '<div class="log-list"><h4>鱼缸日志</h4>' +
      ((s.log || []).slice(0, 12).map(e => '<div class="log-row"><span>' +
        new Date(e.t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) +
        '</span>' + e.text + '</div>').join('') || '<div class="log-row dim">还没有记录</div>') +
      '</div>';

    html += '<div class="col-acts">' +
      '<button class="btn" data-memorial>🏛 记忆馆（' + ((s.memorial && s.memorial.length) || 0) + '）</button>' +
      '<span class="col-acts-tip">订单 ' + sum.orders + ' 个 · 孵化中 ' + sum.eggs + ' 枚蛋 · 口碑 ' + sum.reputation + '</span>' +
      '</div>';
    UI.openModal('图鉴', html);
  };

  UI.showHelp = function () {
    const cfg = C();
    const html = `
      <div class="help">
        <h3>核心玩法</h3>
        <p>这是一缸需要你照顾的鱼：<b>把鱼喂饱 → 鱼每秒产金币 → 用金币买鱼、水草、设备和鱼粮 → 提升等级解锁更多内容 → 繁殖出变种，填满图鉴</b>。</p>
        <p>鱼饿着不会死，但会停产；水脏了、心情差了也会停产。手机版的操作都是围绕“点、拖、长按”设计的。</p>

        <h3>机制：饱食与喂食</h3>
        <p>每条鱼有一条 0–100 的<b>饱食度</b>，约 20 分钟从满掉到 0。点鱼缸空白处撒粮，附近的鱼会游过来吃；直接点鱼会把粮喂到它嘴里。三档鱼粮：普通 +10、高级 +18、特殊 +30。饱食低于 40 的鱼不再产金币。</p>

        <h3>机制：水质与粪便</h3>
        <p>鱼吃饱后会拉粪便。每颗粪便会持续拉低水质，并让全缸鱼心情下降；水质低于 40 时所有鱼停产。点工具栏「清洁」，按住手指在缸底拖动就能吸走粪便并恢复一点水质。粪便太多时点「换水」花 15 金币拉满。水草和「过滤器」能减缓水质下降。</p>

        <h3>机制：心情与游速</h3>
        <p>心情由水质、饱食、水草、粪便数量和是否被咬决定。心情越低游得越慢，<b>心情降到 0 时鱼会沉到缸底趴着不动</b>，喂回来才会恢复。</p>

        <h3>机制：金币与等级解锁</h3>
        <p>鱼饱食 ≥ 40、心情 ≥ 45、水质 ≥ 40 时会每秒自动产金币。金币旁的 <b>★</b> 是水族等级：喂食、清洁、换水、交订单、繁殖、第一次买到某种鱼都会给经验。等级越高，商店里能看到的鱼、水草、设备越多；没到等级的会显示未解锁。</p>

        <h3>机制：繁殖与公母</h3>
        <p>鱼分公母：买鱼时 <b>35% 是母鱼</b>，连续 4 条公鱼后下一条必出母鱼；缸里没有母鱼时下一条购买也必出母鱼。长按鱼打开菜单就能看到 <b>♀ / ♂</b>。</p>
        <p>繁殖需要同种、都成年、一公一母，并且水质 ≥ 55、两条鱼饱食都 ≥ 50。花 30 金币，90 秒后孵化；每次繁殖后这两条鱼冷却 5 分钟。孵化性别同样 35% 母鱼，但没有购买保底。</p>

        <h3>机制：变种与遗传</h3>
        <p>每条鱼有 4 种形态：普通、白化、珠光、长鳍。变种只能靠繁殖：同变种父母 35% 遗传；不同变种父母 22% 随机继承；单方变种 45% 遗传；双方普通有 <b>5% 突变</b>。首次发现变种会写进图鉴、+50 经验、发称号。</p>

        <h3>机制：孵化与近亲</h3>
        <p>孵化中水质低于 40 会暂停，换水后继续；水质长时间低于 30 有 15% 概率坏卵，返还一半繁殖费。近亲（3 代内共同祖先）繁殖：20% 不受精，但变异率 +8%，后代体质 -15%（标记“体弱”）。长按鱼 →「家谱」可以看父母和祖辈。</p>
        <p>老鱼不是不能繁殖，只是成功率降低：一条老鱼约 -35%，两条老鱼约 -70%；失败不扣金币。老鱼的产出会降到 45%。</p>

        <h3>机制：订单与每日市场</h3>
        <p>工具栏「订单」每天 3 位顾客，按游戏日刷新，有时会指定<b>变种</b>或<b>母鱼</b>，报酬更高；每天还有 3 种热销鱼，奖励 ×1.6。订单过期就没了。</p>

        <h3>机制：混养与加速药剂</h3>
        <p>体长相差 1.7 倍以上时，有攻击性的大鱼会追咬小鱼，小鱼掉心情、减产。买大鱼前会弹窗提醒。给小鱼用「加速药剂」（水族等级 6、320 金币，10 分钟游速 +70%）可以避免被咬：长按小鱼 →「加速药剂」。</p>

        <h3>机制：离线与挂机</h3>
        <p>关掉页面后回来按离开时间补算：0–2 小时 50%，2–6 小时 35%，6–8 小时 20%，最多 8 小时。离线鱼不会跳缸，饿到 0 只停产；喂食器和过滤器离线也工作。页面开着但 5 分钟无操作会进入挂机模式，产出降到 60%。</p>

        <h3>手机操作</h3>
        <ul>
          <li><b>喂食</b>：点鱼缸撒粮；点鱼直接喂到嘴里。</li>
          <li><b>清洁</b>：选「清洁」，手指按住缸底拖动。</li>
          <li><b>种水草</b>：商店买完 → 底部放置栏选后景/中景/前景、拖滑杆调大小 → 在鱼缸里按住拖到位置，松手放下。</li>
          <li><b>长按鱼 0.4 秒</b>：起名 / 繁殖 / 放归 / 家谱 / 加速药剂。</li>
          <li><b>长按水草</b>：移动 / 拔出。</li>
          <li><b>全屏</b>：右上角 ⛶；竖屏锁定环境会自动强制横屏，把手机横过来即可。</li>
        </ul>
      </div>`;
    UI.openModal('怎么玩', html);
  };

  /* --------------------------------------------------------------- 离线报告 */
  UI.showOffline = function (rep) {
    const mins = Math.round(rep.elapsed / 60000);
    const time = mins >= 60 ? Math.floor(mins / 60) + ' 小时 ' + (mins % 60) + ' 分钟' : mins + ' 分钟';
    let html = '<div class="offline">' +
      '<p class="of-lead">你离开了 <b>' + time + '</b>' + (rep.capped ? '（结算已封顶 8 小时）' : '') + '</p>' +
      '<div class="of-grid">' +
      '<div><em>+' + Math.floor(rep.coinsGain) + '</em><span>金币</span></div>' +
      '<div><em>' + Math.round(rep.waterAfter) + '</em><span>当前水质</span></div>' +
      '<div><em>' + rep.fishAfter + '</em><span>缸中鱼数</span></div>' +
      '</div>';
    if (rep.events && rep.events.length) {
      html += '<ul class="of-events">' + rep.events.map(e => '<li>' + e + '</li>').join('') + '</ul>';
    }
    html += '<p class="of-tip">' + (rep.starving > 0 ? '有 ' + rep.starving + ' 条鱼饿坏了，快喂它们。' : '鱼缸状态还不错。') + '</p></div>';
    UI.openModal('欢迎回来', html);
  };

  /* ------------------------------------------------------------------- 弹窗 */
  UI.openModal = function (title, bodyHtml) {
    UI.openPanel = null;                 // 默认不自动刷新，面板自己再设置
    $('#modalTitle').textContent = title;
    $('#modalBody').innerHTML = bodyHtml;
    $('#modal').classList.add('on');
    $('#scrim').classList.add('on');
  };
  UI.openSheet = function (title, bodyHtml) {
    UI.openPanel = null;
    document.getElementById('modalTitle').textContent = title;
    document.getElementById('modalBody').innerHTML = bodyHtml;
    document.getElementById('modal').classList.add('sheet', 'on');
    document.getElementById('scrim').classList.add('on');
  };
  UI.closeModal = function () {
    UI.openPanel = null;
    $('#modal').classList.remove('on', 'sheet');
    if (!$('#shop').classList.contains('on')) $('#scrim').classList.remove('on');
  };

  /* --------------------------------------------------------------- 放置模式 */
  UI.setPlaceChip = function (html, on) {
    const el = document.getElementById('placeChip');
    if (!el) return;
    if (html) el.innerHTML = html;
    el.classList.toggle('on', !!on);
  };

  UI.startPlacing = function (plantId) {
    UI.placing = plantId;
    UI.setTool('plant');
    const name = AQ.getPlant(plantId).name;
    UI.setPlaceChip('<b>中景</b> · 大小 <em>100%</em> ｜ 滚轮缩放 · Q/E 换层 · 点击放下 · Esc 取消', true);
    UI.toast('把 <b>' + name + '</b> 放进鱼缸：上下移动选远近，滚轮调大小', 'ok');
  };

  AQ.UI = UI;
})(window);
