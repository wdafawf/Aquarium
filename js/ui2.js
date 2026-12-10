/* =============================================================================
 * ui2.js — 新玩法的界面：订单 / 繁殖 / 起名 / 记忆馆 / 道具
 * 扩展 AQ.UI，不改动 ui.js 里的原有面板
 * ========================================================================== */
(function (global) {
  'use strict';
  const AQ = global.AQ;
  const UI = AQ.UI;
  const C = () => AQ.CONFIG;
  const $ = s => document.querySelector(s);
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

  const esc = s => String(s === undefined || s === null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  function fmtSec(sec) {
    sec = Math.max(0, Math.ceil(sec));
    if (sec >= 60) return Math.floor(sec / 60) + ' 分 ' + (sec % 60) + ' 秒';
    return sec + ' 秒';
  }

  /* ------------------------------------------------------------------- 订单 */
  UI.ordersHtml = function () {
    const s = UI.state;
    const now = Date.now();
    let html = '<p class="drawer-tip">顾客要指定的鱼，交单比直接放归赚得多。订单一到时间就过期，抓紧。</p>';
    if (!s.orders || !s.orders.length) {
      html += '<p class="empty-tip">暂时没有订单，稍等一会儿。</p>';
    } else {
      html += '<div class="order-list">';
      s.orders.forEach(o => {
        const sp = AQ.getSpecies(o.sp);
        if (!sp) return;
        const st = C().STAGES[o.stage];
        const have = AQ.Sim.orderFits(s, o);
        const left = (o.expiresAt - now) / 1000;
        const total = Math.max(1, (o.expiresAt - o.createdAt) / 1000);
        const pct = clamp(left / total * 100, 0, 100);
        const can = have >= o.qty;
        const label = (o.morph ? AQ.morphOf(o.morph).name : '') + sp.name +
          (o.stage > 0 ? ' · ' + st.name : '') + (o.sex ? ' · 母鱼' : '');
        const imgFile = o.morph ? AQ.morphFile(sp, o.morph) : sp.file;
        html += '<div class="order-card' + (can ? ' ready' : '') + '">' +
          '<img class="order-img" src="assets/species/' + imgFile + '" alt="">' +
          '<div class="order-main">' +
            '<div class="order-who">' + esc(o.npc) + '</div>' +
            '<div class="order-want">要 <b>' + o.qty + '</b> 条 <b>' + label + '</b>' +
              (o.morph ? '<span class="order-tag">变种</span>' : '') + (o.sex ? '<span class="order-tag">母鱼</span>' : '') + '</div>' +
            '<div class="order-bar"><i style="width:' + pct.toFixed(1) + '%"></i></div>' +
            '<div class="order-meta"><span>剩 ' + fmtSec(left) + ' · 缸里 ' + have + '/' + o.qty + '</span>' +
            '<span class="reward">◈ ' + o.reward + '</span></div>' +
          '</div>' +
          '<button class="btn order-go" data-order="' + o.id + '"' + (can ? '' : ' disabled') + '>' +
            (can ? '交单' : '鱼不够') + '</button>' +
        '</div>';
      });
      html += '</div>';
    }
    html += '<p class="col-foot">口碑 ' + (s.reputation || 0) + ' · 每完成一单，后续报酬都会更高一点</p>';
    return html;
  };

  UI.openOrders = function () {
    UI.openModal('订单', UI.ordersHtml());
    UI.openPanel = 'orders';
  };

  /* ------------------------------------------------------------------- 繁殖 */
  UI.breedHtml = function () {
    const s = UI.state;
    const now = Date.now();
    const sel = UI.breedSel = UI.breedSel || {};
    let male = s.fish.find(f => f.uid === sel.male && f.stage >= 1 && f.sex === 'm') || null;
    let female = s.fish.find(f => f.uid === sel.female && f.stage >= 1 && f.sex === 'f') || null;
    if (!male) sel.male = null;
    if (!female) sel.female = null;

    const cooldown = (f) => {
      const left = (f.lastBredAt || 0) + C().BREED_COOLDOWN_MS - now;
      if (left <= 0) return '就绪';
      return '恢复 ' + Math.ceil(left / 1000) + 's';
    };
    const card = (f, sex) => {
      const sp = AQ.getSpecies(f.sp);
      const on = sel[sex] === f.uid;
      return '<button class="breed-pick' + (on ? ' on' : '') + '" data-breed-select="' + f.uid + '">' +
        '<img src="assets/species/' + AQ.morphFile(sp, f.morph || 0) + '" alt="">' +
        '<span>' + esc(AQ.Sim.displayName(f)) + '</span>' +
        '<em>' + sp.name + ' · 饱食 ' + Math.round(f.hunger) + ' · ' + cooldown(f) + '</em>' +
      '</button>';
    };

    const males = s.fish.filter(f => f.stage >= 1 && f.sex === 'm' && (!female || f.sp === female.sp));
    const females = s.fish.filter(f => f.stage >= 1 && f.sex === 'f' && (!male || f.sp === male.sp));

    let html = '<p class="drawer-tip">手动选择<b>一公一母</b>（只列成鱼）。水质 ≥ ' + C().BREED_WATER_MIN +
      '、两条饱食 ≥ ' + C().BREED_HUNGER_MIN + '；每次繁殖后冷却 ' + Math.round(C().BREED_COOLDOWN_MS / 60000) + ' 分钟。</p>';

    if (!s.fish.some(f => f.stage >= 1)) {
      html += '<p class="empty-tip">还没有成鱼。先把鱼养大（饱食 ≥ 50、水质 ≥ 55）。</p>';
    } else {
      html += '<div class="breed-picker">' +
        '<div class="breed-col"><h4>公鱼</h4>' +
          (males.length ? males.map(f => card(f, 'male')).join('') : '<div class="fam-empty">没有可选的公鱼</div>') +
        '</div>' +
        '<div class="breed-col"><h4>母鱼</h4>' +
          (females.length ? females.map(f => card(f, 'female')).join('') : '<div class="fam-empty">没有可选的母鱼</div>') +
        '</div>' +
      '</div>';
    }

    if (male && female) {
      const chk = AQ.Sim.canBreed(s, male.uid, female.uid, now);
      const inbred = AQ.Sim.related ? AQ.Sim.related(male, female) : false;
      const oldParents = !!(AQ.Sim.isOld && (AQ.Sim.isOld(s, male, now) || AQ.Sim.isOld(s, female, now)));
      const failChance = AQ.Sim.breedFailChance ? AQ.Sim.breedFailChance(s, male, female, now) : (inbred ? 0.2 : 0);
      const warns = [];
      if (inbred) warns.push('近亲：变异率 +8%，后代体质 -15%');
      if (oldParents) warns.push('老鱼：可以繁殖，但成功率降低');
      if (inbred || oldParents) warns.push('本次成功率约 ' + Math.round((1 - failChance) * 100) + '%');

      html += '<div class="breed-result">' +
        '<div class="breed-pair">' +
          '<img src="assets/species/' + AQ.morphFile(AQ.getSpecies(male.sp), male.morph || 0) + '" alt="">' +
          '<b>♂</b> ' + esc(AQ.Sim.displayName(male)) +
          ' <span>+</span> ' +
          '<img src="assets/species/' + AQ.morphFile(AQ.getSpecies(female.sp), female.morph || 0) + '" alt="">' +
          '<b>♀</b> ' + esc(AQ.Sim.displayName(female)) +
        '</div>' +
        (warns.length ? '<div class="breed-warn">' + warns.join('；') + '</div>' : '') +
        (chk.ok ? '' : '<div class="breed-no">' + esc(chk.reason) + '</div>') +
        '<button class="btn primary" data-breed-pair="1"' + (chk.ok ? '' : ' disabled') + '>开始繁殖</button>' +
        '<div class="breed-price">消耗 ' + C().BREED_COST + ' 金币，产卵后 ' + Math.round(C().BREED_TIME_MS / 1000) + ' 秒孵化</div>' +
      '</div>';
    } else {
      html += '<div class="breed-result"><div class="breed-no">请先在上方各选一条公鱼和母鱼</div></div>';
    }

    if (s.eggs.length) {
      html += '<h3 class="panel-h">孵化中</h3><div class="egg-list">';
      s.eggs.forEach(e => {
        const sp = AQ.getSpecies(e.sp);
        const left = (e.hatchAt - now) / 1000;
        const paused = s.water < C().EGG_PAUSE_WATER;
        html += '<div class="egg-row' + (paused ? ' paused' : '') + '">' +
          '<span class="egg-dot"></span>' +
          '<span class="egg-name">' + AQ.morphName(sp, e.morph || 0) + '的卵' + (e.inbred ? ' · 近亲' : '') + '</span>' +
          '<span class="egg-gene">' + geneChips({ genes: e.genes }) + '</span>' +
          '<span class="egg-left">' + (paused ? '水质不足 · 暂停' : fmtSec(left)) + '</span></div>';
      });
      html += '</div>';
    }
    html += '<p class="col-foot">共 ' + s.eggs.length + ' / ' + C().MAX_EGGS + ' 枚卵 · 已繁殖 ' + (s.stats.bred || 0) + ' 次</p>';
    return html;
  };

  function geneChips(f) {
    const g = f.genes || { hue: 0, size: 1, trait: 'none' };
    const rare = AQ.rarityOf(g);
    let out = '<span class="chip" style="--c:' + rare.color + '">' + rare.name + '</span>';
    if (g.hue) out += '<span class="chip hue">' + AQ.hueName(g.hue) + '</span>';
    if (g.size !== 1) out += '<span class="chip">' + AQ.sizeName(g.size) + '</span>';
    if (g.trait && g.trait !== 'none') out += '<span class="chip trait">' + AQ.TRAITS[g.trait].name + '</span>';
    return out;
  }
  UI.geneChips = geneChips;

  function geneText(g) {
    const bits = [];
    if (g.hue) bits.push(AQ.hueName(g.hue));
    if (g.size && g.size !== 1) bits.push(AQ.sizeName(g.size));
    if (g.trait && g.trait !== 'none') bits.push(AQ.TRAITS[g.trait].name);
    return bits.length ? ' · ' + bits.join(' · ') : '';
  }

  UI.openBreed = function () {
    UI.breedSel = {};
    UI.openModal('繁殖', UI.breedHtml());
    UI.openPanel = 'breed';
  };

  /* ------------------------------------------------------------------- 起名 */
  UI.openRename = function (f) {
    const s = UI.state;
    UI.hideFishCard();
    const sp = AQ.getSpecies(f.sp);
    const html = '<div class="rename-box">' +
      '<img class="rename-img" src="assets/species/' + sp.file + '" alt="">' +
      '<div class="rename-main">' +
        '<p class="of-lead">给这条' + sp.name + '起个名字吧，名字会记在它的档案和记忆馆里。</p>' +
        '<input id="renameInput" class="rename-input" maxlength="10" placeholder="' + sp.name + '" value="' + esc(f.name || '') + '">' +
      '</div></div>' +
      '<div class="modal-actions"><button class="btn" data-close>算了</button>' +
      '<button class="btn primary" data-rename="' + f.uid + '">就叫这个</button></div>';
    UI.openModal('起名', html);
    setTimeout(() => { const i = $('#renameInput'); if (i) { i.focus(); i.select(); } }, 60);
    document.addEventListener('keydown', UI._renameKey = function (e) {
      if (e.key !== 'Enter') return;
      const btn = document.querySelector('[data-rename]');
      if (btn) btn.click();
    });
  };

  /* ----------------------------------------------------------------- 记忆馆 */
  UI.memorialHtml = function () {
    const s = UI.state;
    const list = s.memorial || [];
    if (!list.length) {
      return '<p class="empty-tip">记忆馆还是空的。养大的鱼可以在信息卡里「送别」，它的名字、体色和一生赚到的金币会留在这里。</p>';
    }
    let html = '<div class="mem-list">';
    list.forEach(m => {
      const sp = AQ.getSpecies(m.sp) || { file: 'fish1.webp', name: m.spName || '鱼' };
      const rare = AQ.rarityOf(m.genes || {});
      const days = Math.round((m.leftAt - m.bornAt) / 60000);
      html += '<div class="mem-card">' +
        '<img src="assets/species/' + sp.file + '" alt="" style="filter:' +
          ((m.genes && m.genes.hue) ? 'hue-rotate(' + m.genes.hue + 'deg) ' : '') + 'grayscale(.25)">' +
        '<div class="mem-main">' +
          '<div class="mem-name">' + (m.name ? esc(m.name) : '无名的' + esc(m.spName || sp.name)) +
            '<span class="chip" style="--c:' + rare.color + '">' + (m.rarity || rare.name) + '</span></div>' +
          '<div class="mem-sub">' + esc(m.spName || sp.name) + ' · 养了 ' + days + ' 分钟 · 赚了 ◈ ' + (m.earned || 0) + '</div>' +
          '<div class="mem-sub dim">' + (m.cause || '送别') + geneText(m.genes || {}) + '</div>' +
        '</div></div>';
    });
    html += '</div>';
    html += '<p class="col-foot">共送别 ' + list.length + ' 条鱼 · 它们赚过的金币已经留在鱼缸里了</p>';
    return html;
  };

  UI.showMemorial = function () {
    UI.openModal('记忆馆', UI.memorialHtml());
    UI.openPanel = 'memorial';
  };

  /* --------------------------------------------------------------- 面板刷新 */
  UI.refreshPanel = function () {
    if (!UI.openPanel) return;
    const modal = $('#modal');
    if (!modal || !modal.classList.contains('on')) return;
    const body = $('#modalBody');
    if (!body) return;
    if (UI.openPanel === 'orders') body.innerHTML = UI.ordersHtml();
    else if (UI.openPanel === 'breed') body.innerHTML = UI.breedHtml();
  };

  /* --------------------------------------------------------------- 工具栏角标 */
  UI.syncBadges = function () {
    const s = UI.state;
    if (!s) return;
    const b = document.getElementById('orderBadge');
    if (b) {
      const n = s.orders.filter(o => AQ.Sim.orderFits(s, o) >= o.qty).length;
      b.textContent = n;
      b.classList.toggle('on', n > 0);
    }
    const eb = document.getElementById('eggBadge');
    if (eb) {
      const n = s.eggs.length;
      eb.textContent = n;
      eb.classList.toggle('on', n > 0);
    }
  };
})(window);
