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
      '<div class="fc-head"><b>' + safe(f.name || sp.name) + '</b>' +
        '<span class="tag">' + st.name + (old ? ' · 老鱼' : '') + '</span></div>' +
      '<div class="fc-chips">' + (UI.geneChips ? UI.geneChips(f) : '') + '</div>' +
      '<div class="fc-row"><span>饱食</span><i class="mini"><u style="width:' + hunger + '%;background:' + (hunger < 30 ? '#ff7b72' : '#7ee08a') + '"></u></i><em>' + hunger + '</em></div>' +
      '<div class="fc-row"><span>心情</span><i class="mini"><u style="width:' + Math.round(f.mood) + '%;background:#c9a6ff"></u></i><em>' + Math.round(f.mood) + '</em></div>' +
      '<div class="fc-row"><span>成长</span><i class="mini"><u style="width:' + Math.round(f.growth) + '%;background:#ffcf6b"></u></i><em>' + (f.stage >= C().STAGES.length - 1 ? 'MAX' : Math.round(f.growth)) + '</em></div>' +
      '<div class="fc-foot">' + (rate > 0
        ? '产出 ' + rate.toFixed(2) + ' 金币/秒'
        : '<span class="warn">现在不产币</span>') +
        ' · 年龄 ' + ageMin + '/' + lifeMin + ' 分</div>' +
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
      AQ.SPECIES.forEach(sp => {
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
    } else if (UI.shopTab === 'plant') {
      html += '<p class="drawer-tip">水草会提升全缸心情，并减少水质下降。点击下方水草 → 再点鱼缸任意位置放下去。</p>';
      AQ.PLANTS.forEach(p => {
        const ok = s.coins >= p.price && s.plants.length < C().MAX_PLANTS;
        html += '<div class="item">' +
          '<img class="thumb plant-thumb" src="assets/plants/' + p.file + '" alt="">' +
          '<div class="item-main"><div class="item-name">' + p.name + '</div>' +
          '<div class="item-sub">全缸心情 +' + p.mood.toFixed(1) + '</div></div>' +
          moneyBtn(p.price, ok, 'plant:' + p.id) + '</div>';
      });
    } else if (UI.shopTab === 'item') {
      html += '<p class="drawer-tip">道具买了就一直在，不用重复购买。自动喂食器会消耗普通鱼粮，离线也工作。</p>';
      AQ.ITEMS.forEach(it => {
        const lv = s.equipment[it.id] || 0;
        const max = lv >= it.levels.length;
        const next = max ? null : it.levels[lv];
        html += '<div class="item item-gear">' +
          '<div class="thumb gear-thumb"><i></i></div>' +
          '<div class="item-main"><div class="item-name">' + it.name +
          (lv ? '<span class="owned">Lv' + lv + '</span>' : '') + '</div>' +
          '<div class="item-sub">' + (max ? '已达最高等级' : (lv ? '升级到 ' : '') + next.label + ' · 每次喂 ' + next.hunger + ' 饱食') + '</div>' +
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
    let html = '<div class="col-grid">';
    AQ.SPECIES.forEach(sp => {
      const got = !!s.collection[String(sp.id)];
      html += '<div class="col-card' + (got ? ' got' : '') + '">' +
        '<img src="assets/species/' + sp.file + '" alt="">' +
        '<div class="col-name">' + (got ? sp.name : '？？？') + '</div>' +
        '<div class="col-sub">' + (got ? sp.cm + 'cm' : '尚未收集') + '</div></div>';
    });
    html += '</div>';
    const sum = AQ.Sim.summary(s);
    html += '<p class="col-foot">已收集 ' + sum.collected + ' / ' + AQ.SPECIES.length +
      ' · 累计赚取 ' + Math.floor(s.stats.earned) + ' 金币 · 累计喂食 ' + s.stats.fed + ' 次' +
      ' · 逃跑 ' + s.stats.escaped + ' 条</p>';
    html += '<div class="col-acts">' +
      '<button class="btn" data-memorial>🕯 记忆馆（' + ((s.memorial && s.memorial.length) || 0) + '）</button>' +
      '<span class="col-acts-tip">订单 ' + sum.orders + ' 个 · 孵化中 ' + sum.eggs + ' 枚卵 · 口碑 ' + sum.reputation + '</span>' +
      '</div>';
    UI.openModal('图鉴', html);
  };

  UI.showHelp = function () {
    const html = `
      <div class="help">
        <h3>核心循环</h3>
        <p><b>喂鱼 → 鱼吃饱心情好 → 每秒持续产金币 → 买鱼 / 水草 / 鱼粮 / 道具 → 鱼会饿、会拉脏水 → 继续喂、换水。</b></p>
        <h3>新玩法</h3>
        <ul>
          <li><b>繁殖</b>：两条<b>同种成鱼</b>（工具栏「繁殖」）花 ${C().BREED_COST} 金币产卵，${Math.round(C().BREED_TIME_MS / 1000)} 秒后孵化。小鱼会继承父母的体色和体型，偶尔<b>突变</b>出更稀有的颜色和词条（贪吃 / 高产 / 长寿 / 温顺 / 金鳞）。</li>
          <li><b>订单</b>：工具栏「订单」里会有顾客指定要几条什么鱼，交单拿到的钱是直接放归的两倍左右，但订单 4 分钟就过期。</li>
          <li><b>起名 / 记忆馆</b>：<b>右键点一条鱼</b> → 起名 / 繁殖 / 放归（鼠标悬停只能看状态，鱼会游走，所以操作都放右键菜单里）。送别的鱼会带着名字、体色和一生赚到的金币进入<b>图鉴 → 记忆馆</b>。</li>
          <li><b>自动喂食器</b>：商店「道具」里买，会定时给最饿的鱼投食（消耗普通鱼粮），离线也工作。</li>
        </ul>
        <h3>操作</h3>
        <ul>
          <li><b>喂食</b>：点工具栏选鱼粮，再点鱼缸任意位置撒下去；或者<b>直接点鱼</b>，立刻喂到它嘴里。</li>
          <li><b>清洁</b>：点「清洁」，按住鼠标在缸底拖动，吸走污物并恢复一点水质。</li>
          <li><b>换水</b>：花 ${C().CHANGE_WATER_COST} 金币把水质拉满。</li>
          <li><b>种水草</b>：买完后底部会出现一条放置栏 —— 选后景 / 中景 / 前景，拖滑杆调大小，到鱼缸里<b>按住拖到想放的位置再松手</b>；电脑上也可以用滚轮和 Q/E。种歪了<b>右键 / 长按水草</b>可以移动或拔出。</li>
          <li><b>放归</b>：右键点一条鱼，或者信息卡上的按钮，可以卖掉（半价）。</li>
        </ul>
        <h3>规则</h3>
        <ul>
          <li>饱食度 0 超过 30 分钟会逃跑（关掉页面时不计算逃跑）。</li>
          <li>饱食 &gt; 55 且水质 &gt; 45 才会成长：幼鱼 → 成鱼 → 巨物，越大产币越多。</li>
          <li>水质 &lt; 40、心情 &lt; 45 或饱食 &lt; 40 时停止产币。</li>
          <li>鱼会变老：寿命的 78% 之后进入「老鱼」，产出减半，可以考虑送别进记忆馆。</li>
          <li>关掉页面期间会按一半速度结算（最多补 8 小时）。</li>
          <li>快捷键：1/2/3 切换鱼粮，C 清洁，M 静音，Q/E 换水草层次，Esc 退出当前工具。</li>
          <li><b>全屏</b>：手机右上角 <b>⛶</b> 按钮，隐藏浏览器地址栏并尝试锁定横屏；微信内置浏览器不支持时可「添加到主屏幕」。</li>
          <li>游戏时钟：现实 1 分钟 = 游戏 1 小时，一整天 24 分钟；06:00 天亮、18:00 天黑，顶部的时钟能看到现在几点。</li>
        </ul>
        <h3>声音</h3>
        <p>右上角的 <b>波形按钮</b>（或按 <b>M</b>）一键开关声音：舒缓的程序化背景音乐 + 所有交互音效（撒粮、吃食、金币、购买、换水、孵化、交单、起名）。第一次点击页面后音乐才会响起（浏览器的自动播放限制）。</p>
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
    $('#modal').classList.remove('sheet');
    $('#modal').classList.add('on');
    $('#scrim').classList.add('on');
  };
  UI.openSheet = function (title, bodyHtml) {
    UI.openPanel = null;
    $('#modalTitle').textContent = title;
    $('#modalBody').innerHTML = bodyHtml;
    $('#modal').classList.add('sheet', 'on');
    $('#scrim').classList.add('on');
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
