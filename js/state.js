/* =============================================================================
 * state.js — 纯逻辑层（不碰 DOM，不碰 localStorage，可单独跑测试）
 * 每秒结算 / 饥饿 / 成长 / 水质 / 金币 / 基因 / 繁殖 / 订单 / 道具 / 衰老 / 记忆馆
 * ========================================================================== */
(function (global) {
  'use strict';
  const AQ = global.AQ || (global.AQ = {});
  const C = () => AQ.CONFIG;

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];
  let seq = 0;
  const uid = (p) => p + Date.now().toString(36) + (seq++).toString(36);

  const NEUTRAL = { hue: 0, size: 1, trait: 'none' };

  function normGenes(g) {
    const src = g || {};
    return {
      hue: typeof src.hue === 'number' ? src.hue : 0,
      size: typeof src.size === 'number' ? clamp(src.size, 0.85, 1.3) : 1,
      trait: AQ.TRAITS[src.trait] ? src.trait : 'none'
    };
  }

  /* ---------------------------------------------------------------- 状态创建 */
  function levelOf(xp) {
    let lv = 1;
    for (let i = 0; i < AQ.LEVELS.length; i++) if (xp >= AQ.LEVELS[i]) lv = i + 1;
    return lv;
  }
  function xpToNext(s) {
    const next = AQ.LEVELS[(s.level || 1)];
    return next === undefined ? null : Math.max(0, next - (s.xp || 0));
  }
  function addXp(s, n) {
    if (!n) return null;
    s.xp = (s.xp || 0) + n;
    const lv = levelOf(s.xp);
    if (lv !== (s.level || 1)) {
      const from = s.level || 1;
      s.level = lv;
      pushLog(s, '水族等级提升到 Lv' + lv + ' · ' + (AQ.LEVEL_TITLES[lv - 1] || ''), 'level');
      return { level: lv, from: from };
    }
    return null;
  }
  function pushLog(s, text, kind) {
    if (!text) return;
    s.log = s.log || [];
    s.log.unshift({ t: Date.now(), text: String(text), kind: kind || 'info' });
    if (s.log.length > 40) s.log.length = 40;
  }

  function morphKey(spId, morph) {
    return morph ? spId + ':' + morph : String(spId);
  }
  function grantTitles(s) {
    const got = [];
    const count = function (m) {
      return AQ.SPECIES.filter(sp => s.collection[morphKey(sp.id, m)]).length;
    };
    const variants = count(1) + count(2) + count(3);
    const add = function (id) {
      s.titles = s.titles || [];
      if (s.titles.indexOf(id) >= 0) return;
      s.titles.push(id);
      const t = AQ.TITLES.find(x => x.id === id);
      if (t) got.push(t);
    };
    if (variants >= 1) add('first');
    if (count(1) >= AQ.SPECIES.length) add('albino9');
    if (count(2) >= AQ.SPECIES.length) add('pearl9');
    if (count(3) >= AQ.SPECIES.length) add('longfin9');
    if (variants >= 15) add('half');
    if (variants >= AQ.SPECIES.length * 3) add('all');
    return got;
  }
  function discoverMorph(s, spId, morph) {
    const key = morphKey(spId, morph);
    if (s.collection[key]) return null;
    s.collection[key] = 1;
    const sp = AQ.getSpecies(spId);
    const name = AQ.morphName(sp, morph);
    pushLog(s, '发现新变种：' + name, 'discover');
    addXp(s, morph ? 50 : 10);
    const titles = grantTitles(s);
    return { name: name, morph: morph, titles: titles };
  }

  function rollSex(s, hatch) {
    if (hatch) return Math.random() < C().FEMALE_RATE ? 'f' : 'm';
    const hasFemale = s.fish.some(f => f.sex === 'f');
    if ((s.sexPity || 0) >= C().MALE_PITY || !hasFemale) {
      s.sexPity = 0;
      return 'f';
    }
    const female = Math.random() < C().FEMALE_RATE;
    s.sexPity = female ? 0 : (s.sexPity || 0) + 1;
    return female ? 'f' : 'm';
  }
  function related(a, b) {
    if (!a || !b) return false;
    if ((a.ancestors || []).indexOf(b.uid) >= 0) return true;
    if ((b.ancestors || []).indexOf(a.uid) >= 0) return true;
    const set = new Set(a.ancestors || []);
    return (b.ancestors || []).some(u => set.has(u));
  }
  function mixAncestors(a, b) {
    const arr = [a.uid, b.uid].concat(a.ancestors || [], b.ancestors || []);
    return Array.from(new Set(arr)).slice(0, 14);
  }

  function createState(now) {
    now = (now === undefined || now === null) ? Date.now() : now;
    const s = {
      v: C().SAVE_VERSION,
      coins: C().START_COINS,
      water: C().START_WATER,
      lastTick: now,
      startedAt: now,
      bgIndex: 1,
      fish: [],
      plants: [],
      eggs: [],
      inventory: { basic: 12, premium: 0, special: 0 },
      collection: {},
      equipment: { feeder: 0, filter: 0 },
      feederTimer: 0,
      feederWarnAt: 0,
      orders: [],
      reputation: 0,
      xp: 0, level: 1, dirtCount: 0, log: [], market: { day: 0, hot: [] }, sexPity: 0,
      titles: [],
      memorial: [],
      stats: {
        earned: 0, fed: 0, escaped: 0, cleaned: 0, bred: 0,
        hatched: 0, orders: 0, sold: 0, seconds: 0
      },
      flags: {}
    };
    // 开局：两条鲤鱼 + 两株前景草
    addFish(s, 1, 0.32, 0.42);
    addFish(s, 1, 0.66, 0.55);
    addPlant(s, 'plant4', 0.18, 1);
    addPlant(s, 'plant2', 0.74, 2);
    refreshOrders(s, now, true);
    return s;
  }

  /* ----------------------------------------------------------------- 实体增删 */
  function addFish(s, spId, x, y, extra) {
    const sp = AQ.getSpecies(spId);
    if (!sp || s.fish.length >= C().MAX_FISH) return null;
    const e = extra || {};
    const f = {
      uid: uid('f'),
      sex: e.sex || (Math.random() < 0.5 ? 'm' : 'f'),
      ancestors: Array.isArray(e.ancestors) ? e.ancestors.slice(0, 14) : [],
      ancestorNames: Array.isArray(e.ancestorNames) ? e.ancestorNames.slice(0, 12) : [],
      weak: !!e.weak,
      stress: 0,
      boostUntil: 0,
      sp: sp.id,
      x: clamp(x === undefined ? rnd(0.15, 0.85) : x, 0.05, 0.95),
      y: clamp(y === undefined ? rnd(0.22, 0.8) : y, 0.1, 0.9),
      dir: Math.random() > 0.5 ? 1 : -1,
      hunger: e.hunger === undefined ? 70 : e.hunger,
      growth: e.growth || 0,
      stage: e.stage || 0,
      mood: 62,
      starveSec: 0,
      bornAt: e.bornAt || Date.now(),
      adultAt: e.adultAt || 0,
      name: e.name || '',
      morph: clamp(Math.floor(e.morph || 0), 0, 3),
      genes: normGenes(e.genes),
      lastBredAt: 0,
      earned: 0,
      parents: e.parents || null
    };
    s.fish.push(f);
    s.collection[String(sp.id)] = true;
    return f;
  }

  function addPlant(s, plantId, x, layer, scale) {
    const p = AQ.getPlant(plantId);
    if (!p || s.plants.length >= C().MAX_PLANTS) return null;
    const ly = clamp(Math.round(layer === undefined ? 1 : layer), 0, 2);
    const L = AQ.PLANT_LAYERS[ly];
    const plant = {
      uid: uid('p'),
      id: p.id,
      x: clamp(x === undefined ? rnd(0.08, 0.92) : x, 0.04, 0.96),
      layer: ly,
      scale: clamp(scale === undefined ? 1 : scale, L.min, L.max),
      bottom: 0
    };
    s.plants.push(plant);
    return plant;
  }

  function removeFish(s, fishUid) {
    const i = s.fish.findIndex(f => f.uid === fishUid);
    return i < 0 ? null : s.fish.splice(i, 1)[0];
  }

  function removePlant(s, plantUid) {
    const i = s.plants.findIndex(p => p.uid === plantUid);
    return i < 0 ? null : s.plants.splice(i, 1)[0];
  }

  /* ------------------------------------------------------------------- 心情 */
  function moodOf(s, f) {
    const sp = AQ.getSpecies(f.sp);
    const t = AQ.TRAITS[f.genes.trait] || AQ.TRAITS.none;
    const plantMood = Math.min(s.plants.length, 8) * 1.0;
    const dirt = Math.max(0, s.dirtCount || 0);
    const m = 55
      + plantMood
      + (s.water - 50) * 0.30
      + (f.hunger - 50) * 0.35
      + (sp.mood || 0)
      + (t.mood || 0)
      - Math.min(45, dirt * 0.8)
      - (f.stress || 0);
    return clamp(m, 0, 100);
  }


  /* ------------------------------------------------------------------- 年龄 */
  function lifeOf(f) {
    const sp = AQ.getSpecies(f.sp);
    const t = AQ.TRAITS[f.genes.trait] || AQ.TRAITS.none;
    return ((sp && sp.life) || 3600) * (t.life || 1) * (f.weak ? C().WEAK_BODY : 1);
  }

  if (!AQ.oldAfterAdult) {
    AQ.oldAfterAdult = function (f) {
      const sp = AQ.getSpecies(f.sp);
      const life = (sp && sp.life) || 3600;
      const t = AQ.TRAITS[f.genes.trait] || AQ.TRAITS.none;
      const weak = f.weak ? AQ.CONFIG.WEAK_BODY : 1;
      const days = 3 + Math.max(0, Math.min(1, (life - 3000) / 2400)) * 2;
      return days * 24 * 60 * 1000 * (t.life || 1) * weak;
    };
  }

  function ageOf(s, f, now) {
    now = now === undefined ? Date.now() : now;
    return Math.max(0, (now - f.bornAt) / 1000);
  }

  function isOld(s, f, now) {
    // 成年后才开始计算“老鱼”，且至少 3 个游戏日
    if (!f || f.stage < 1 || !f.adultAt) return false;
    return now - f.adultAt >= AQ.oldAfterAdult(f);
  }

  /* ------------------------------------------------------------- 每秒产出速率 */
  function coinRateOf(s, f, now) {
    const sp = AQ.getSpecies(f.sp);
    if (!sp) return 0;
    if (f.hunger < 40 || f.mood < 45 || s.water < 40) return 0;
    const st = C().STAGES[f.stage] || C().STAGES[0];
    const t = AQ.TRAITS[f.genes.trait] || AQ.TRAITS.none;
    const oldFactor = isOld(s, f, now) ? 0.45 : 1;
    return sp.coin * st.coin * (t.coin || 1) * oldFactor * (f.weak ? 0.9 : 1);
  }

  function totalRate(s, now) {
    let n = 0;
    for (let i = 0; i < s.fish.length; i++) n += coinRateOf(s, s.fish[i], now);
    return n;
  }

  /* ------------------------------------------------------------------- 价值 */
  function valueOf(s, f) {
    const sp = AQ.getSpecies(f.sp);
    if (!sp) return 0;
    const st = C().STAGES[f.stage] || C().STAGES[0];
    return Math.round(sp.price * st.scale * 0.5 * AQ.valueMult(f.genes) * (f.weak ? C().WEAK_BODY : 1));
  }

  /* --------------------------------------------------------------- 一次结算 */
  /**
   * @param {object} s   状态
   * @param {number} dt  经过的秒数
   * @param {number} now 该步对应的虚拟时间戳
   * @param {object} [opt] { hungerRate, waterRate, allowEscape, feeds }
   * @returns {Array} 事件数组
   */
  function stepOnce(s, dt, now, opt) {
    const cfg = C();
    const o = Object.assign({ hungerRate: 1, waterRate: 1, allowEscape: true, feeds: true, coinRate: 1, poop: true }, opt || {});
    const ev = [];

    s.stats.seconds += dt;

    // ---- 水质：鱼越多越脏，草越多越能吸收 ----
    const plantFilter = Math.max(0.35, 1 - Math.min(s.plants.length, 12) * 0.05);
    const filterLv = (s.equipment && s.equipment.filter) || 0;
    const equip = 1 - (filterLv ? [0, 0.20, 0.35, 0.50][filterLv] : 0);
    const dirt = Math.max(0, s.dirtCount || 0);
    const rate = (s.fish.length * cfg.WATER_FISH_RATE + dirt * cfg.WATER_DIRT_RATE) * plantFilter * equip;
    const decay = Math.min(cfg.WATER_MAX_DECAY, rate) * o.waterRate * dt;
    s.water = clamp(s.water - decay, 0, 100);

    // ---- 自动喂食器 ----
    if (o.feeds && s.equipment && s.equipment.feeder > 0) {
      const item = AQ.getItem('feeder');
      const lv = item && item.levels[s.equipment.feeder - 1];
      if (lv) {
        s.feederTimer = (s.feederTimer || 0) + dt;
        while (s.feederTimer >= lv.interval) {
          s.feederTimer -= lv.interval;
          const r = feedAuto(s, lv, now);
          if (r) ev.push({ type: 'feeder', name: r.name });
          else if (now - (s.feederWarnAt || 0) > 300000) {
            s.feederWarnAt = now;
            ev.push({ type: 'feederEmpty' });
          }
        }
      }
    }

    // ---- 逐条鱼结算 ----
    for (let i = s.fish.length - 1; i >= 0; i--) {
      const f = s.fish[i];
      const sp = AQ.getSpecies(f.sp);
      if (!sp) { s.fish.splice(i, 1); continue; }
      const tr = AQ.TRAITS[f.genes.trait] || AQ.TRAITS.none;

      f.hunger = clamp(f.hunger - cfg.HUNGER_DECAY * (tr.hunger || 1) * o.hungerRate * dt, 0, 100);
      f.stress = Math.max(0, (f.stress || 0) - dt * 0.08);
      f.mood = moodOf(s, f);

      if (f.hunger <= 0) f.starveSec = (f.starveSec || 0) + dt;
      else f.starveSec = 0;

      // 粪便来自消化：只有吃饱的鱼才拉，12 条鱼约 1–2 颗/分
      if (o.poop !== false && f.hunger > 10) {
        f.poopSec = (f.poopSec || 0) + dt;
        while (f.poopSec >= cfg.POOP_SECONDS) {
          f.poopSec -= cfg.POOP_SECONDS;
          s.poopPending = (s.poopPending || 0) + 1;
          ev.push({ type: 'poop', uid: f.uid });
        }
      }

      if (o.allowEscape && f.starveSec >= cfg.ESCAPE_SECONDS) {
        s.fish.splice(i, 1);
        s.stats.escaped++;
        ev.push({ type: 'escape', name: sp.name, uid: f.uid });
        continue;
      }
      if (o.allowEscape && f.starveSec >= cfg.ESCAPE_SECONDS * 0.5 && !f.warnedStarve) {
        f.warnedStarve = true;
        ev.push({ type: 'starving', name: sp.name, uid: f.uid });
      }
      if (f.starveSec < 5) f.warnedStarve = false;

      // ---- 成长 ----
      if (f.hunger >= 55 && s.water >= 45 && f.stage < cfg.STAGES.length - 1) {
        const bonus = s.water >= 70 ? 1.2 : 1;
        f.growth = clamp(f.growth + cfg.GROWTH_RATE * (tr.grow || 1) * bonus * (f.weak ? C().WEAK_BODY : 1) * dt, 0, 100);
        if (f.growth >= 100) {
          f.growth = 0;
          f.stage++;
          if (f.stage === 1 && !f.adultAt) f.adultAt = now;
          ev.push({ type: 'stage', name: sp.name, stage: f.stage, uid: f.uid });
        }
      } else if (f.stage < cfg.STAGES.length - 1 && f.growth > 0) {
        f.growth = clamp(f.growth - 0.02 * dt, 0, 100);
      }

      // ---- 产币（每秒连续）----
      const rate = coinRateOf(s, f, now);
      if (rate > 0) {
        const gain = rate * dt * (o.coinRate == null ? 1 : o.coinRate);
        s.coins += gain;
        f.earned += gain;
        s.stats.earned += gain;
      }
    }

    // ---- 鱼卵孵化 ----
    // 混养冲突：大鱼欺负小鱼（喝过加速药剂的小鱼免疫）
    if (s.fish.length > 1 && o.allowBite !== false) {
      for (let i = 0; i < s.fish.length; i++) {
        const big = s.fish[i];
        const bsp = AQ.getSpecies(big.sp);
        if (!bsp || !bsp.aggr) continue;
        for (let j = 0; j < s.fish.length; j++) {
          if (i === j) continue;
          const small = s.fish[j];
          const ssp = AQ.getSpecies(small.sp);
          if (!ssp) continue;
          if (ssp.cm * cfg.BITE_RATIO >= bsp.cm) continue;
          if (small.boostUntil && small.boostUntil > now) continue;
          if (Math.random() < bsp.aggr * dt / 300) {
            small.stress = clamp((small.stress || 0) + cfg.BITE_STRESS, 0, 45);
            ev.push({ type: 'bite', big: big.uid, small: small.uid, name: ssp.name });
          }
        }
      }
    }

    for (let i = s.eggs.length - 1; i >= 0; i--) {
      const e = s.eggs[i];
      const badWater = s.water < C().EGG_PAUSE_WATER;
      if (badWater) {
        e.hatchAt += dt * 1000;
        e.badSec = (e.badSec || 0) + dt;
        if (!e.warned) { e.warned = true; ev.push({ type: 'eggPause' }); }
        if (e.badSec >= C().EGG_BAD_SECONDS && !e.rotRolled) {
          e.rotRolled = true;
          if (Math.random() < C().EGG_BAD_CHANCE) {
            s.eggs.splice(i, 1);
            const refund = Math.floor(C().BREED_COST / 2);
            s.coins += refund;
            ev.push({ type: 'eggBad', refund: refund });
            continue;
          }
        }
      } else {
        e.warned = false;
      }
      if (now >= e.hatchAt) {
        s.eggs.splice(i, 1);
        const baby = addFish(s, e.sp, rnd(0.25, 0.75), rnd(0.3, 0.7), {
          genes: e.genes, bornAt: now, hunger: 80, morph: e.morph || 0,
          sex: rollSex(s, true), ancestors: e.ancestors || [], weak: !!e.inbred,
          ancestorNames: e.ancestorNames || []
        });
        if (baby) {
          s.stats.hatched++;
          const disc = (e.morph || 0) ? discoverMorph(s, e.sp, e.morph || 0) : null;
          ev.push({ type: 'hatch', name: AQ.morphName(AQ.getSpecies(e.sp), e.morph || 0), uid: baby.uid, genes: e.genes, morph: e.morph || 0, sex: baby.sex, weak: !!baby.weak, disc: disc });
        }
      }
    }

    return ev;
  }

  function feedAuto(s, lv, now) {
    if (!s.inventory.basic || s.inventory.basic <= 0) return null;
    let best = null;
    for (let i = 0; i < s.fish.length; i++) {
      const f = s.fish[i];
      if (f.hunger >= 55) continue;
      if (!best || f.hunger < best.hunger) best = f;
    }
    if (!best) return null;
    s.inventory.basic--;
    best.hunger = clamp(best.hunger + lv.hunger, 0, 100);
    best.starveSec = 0;
    s.stats.fed++;
    return { name: AQ.getSpecies(best.sp).name, uid: best.uid };
  }

  /* ------------------------------------------------- 推进时间（含离线补算） */
  function offlineCoinMul(secs) {
    // 0–2h 50%，2–6h 35%，6–8h 20%
    const h = Math.max(0, secs) / 3600;
    const w = Math.min(h, 2) * 0.5 +
      Math.min(Math.max(h - 2, 0), 4) * 0.35 +
      Math.min(Math.max(h - 6, 0), 2) * 0.2;
    return h > 0 ? w / h : 1;
  }

  function advance(s, now, opts) {
    const cfg = C();
    const elapsed = now - s.lastTick;
    if (!(elapsed >= 1000)) return { ticks: 0, events: [], coinsGain: 0, offline: false };

    const secs = Math.floor(elapsed / 1000);
    const offline = elapsed >= 30000;      // 超过 30 秒算离开过
    const capSecs = Math.floor(cfg.MAX_OFFLINE_MS / 1000);
    const runSecs = Math.min(secs, capSecs);
    const capped = secs > capSecs;

    // 离线用 30 秒一步（快），在线按 1 秒结算
    const idle = !!(opts && opts.idle);
    const stepSec = offline ? 30 : 1;
    // 鱼不再跳缸：在线 / 离线 / 挂机都 allowEscape=false，饿到 0 只是停产
    const opt = offline
      ? { hungerRate: cfg.OFFLINE_HUNGER_RATE, waterRate: cfg.OFFLINE_WATER_RATE,
          allowEscape: false, feeds: true, coinRate: offlineCoinMul(runSecs), poop: false }
      : (idle
        ? { hungerRate: 0.5, waterRate: 0.6, allowEscape: false, feeds: true, coinRate: 0.6, poop: false }
        : { hungerRate: 1, waterRate: 1, allowEscape: false, feeds: true, coinRate: 1, poop: true });

    const coinsStart = s.coins;
    const events = [];
    let t = now - runSecs * 1000;
    let left = runSecs;

    while (left > 0) {
      const d = Math.min(stepSec, left);
      t += d * 1000;
      const e = stepOnce(s, d, t, opt);
      for (let k = 0; k < e.length; k++) events.push(e[k]);
      left -= d;
    }

    s.lastTick = now;
    s.tickCount = (s.tickCount || 0) + 1;

    // 订单刷新（离线回来也直接换新）
    const oe = refreshOrders(s, now, false);
    for (let k = 0; k < oe.length; k++) events.push(oe[k]);

    return {
      secs: runSecs,
      ticks: Math.max(1, Math.round(runSecs / 30)),
      events,
      offline,
      capped,
      elapsed,
      coinsGain: Math.round((s.coins - coinsStart) * 10) / 10
    };
  }

  /* ------------------------------------------------------------------- 喂鱼 */
  function takeFoodUnit(s, tier) {
    if (!s.inventory[tier] || s.inventory[tier] <= 0) return false;
    s.inventory[tier]--;
    return true;
  }

  function feedFish(s, f, tier) {
    const fd = AQ.getFood(tier);
    f.hunger = clamp(f.hunger + fd.hunger, 0, 100);
    if (fd.growth) f.growth = clamp(f.growth + fd.growth, 0, 100);
    f.mood = clamp(moodOf(s, f) + (fd.mood || 0), 0, 100);
    f.starveSec = 0;
    s.stats.fed++;
    return fd;
  }

  /* --------------------------------------------------------------- 水质操作 */
  function changeWater(s) {
    const cost = C().CHANGE_WATER_COST;
    if (s.coins < cost) return { ok: false, reason: '金币不足' };
    s.coins -= cost;
    s.water = 100;
    s.stats.cleaned++;
    return { ok: true, cost };
  }

  function absorbWater(s, amount) {
    s.water = clamp(s.water + amount, 0, 100);
  }

  /* ------------------------------------------------------------------- 商店 */
  function buyFish(s, spId) {
    const sp = AQ.getSpecies(spId);
    if (!sp) return { ok: false, reason: '没有这种鱼' };
    if (s.fish.length >= C().MAX_FISH) return { ok: false, reason: '鱼缸满了（' + C().MAX_FISH + ' 条）' };
    if (s.coins < sp.price) return { ok: false, reason: '金币不足，还差 ' + Math.ceil(sp.price - s.coins) };
    s.coins -= sp.price;
    const sex = rollSex(s, false);
    const f = addFish(s, spId, rnd(0.2, 0.8), rnd(0.25, 0.7), { sex: sex });
    return { ok: true, fish: f };
  }

  function buyPlant(s, plantId) {
    const p = AQ.getPlant(plantId);
    if (!p) return { ok: false, reason: '没有这种水草' };
    if (s.coins < p.price) return { ok: false, reason: '金币不足，还差 ' + Math.ceil(p.price - s.coins) };
    if (s.plants.length >= C().MAX_PLANTS) return { ok: false, reason: '水草太多了' };
    s.coins -= p.price;
    return { ok: true };
  }

  function buyFood(s, tier) {
    const fd = AQ.getFood(tier);
    if (s.coins < fd.price) return { ok: false, reason: '金币不足，还差 ' + Math.ceil(fd.price - s.coins) };
    s.coins -= fd.price;
    s.inventory[tier] = (s.inventory[tier] || 0) + fd.qty;
    return { ok: true, fd };
  }

  function buyFeeder(s) {
    const item = AQ.getItem('feeder');
    const lv = s.equipment.feeder || 0;
    if (lv >= item.levels.length) return { ok: false, reason: '已经是最高的等级了' };
    const price = item.levels[lv].price;
    if (s.coins < price) return { ok: false, reason: '金币不足，还差 ' + Math.ceil(price - s.coins) };
    s.coins -= price;
    s.equipment.feeder = lv + 1;
    s.feederTimer = 0;
    return { ok: true, level: lv + 1 };
  }

  function sellFish(s, fishUid) {
    const f = s.fish.find(x => x.uid === fishUid);
    if (!f) return { ok: false };
    const sp = AQ.getSpecies(f.sp);
    const price = valueOf(s, f);
    removeFish(s, fishUid);
    s.coins += price;
    s.stats.sold++;
    return { ok: true, price, name: sp.name };
  }

  /* ------------------------------------------------------------------- 繁殖 */
  function breedBlocked(s, f, now) {
    if (!f) return '没有这条鱼';
    if (f.stage < C().BREED_MIN_STAGE) return '还没成年，再养养';
    if (f.lastBredAt && now - f.lastBredAt < C().BREED_COOLDOWN_MS) return '还在恢复体力';
    return null;
  }

  function mixGenes(a, b) {
    const ga = a.genes, gb = b.genes;
    // 体色：一半概率继承父母之一，14% 概率突变出新色
    let hue = Math.random() < 0.5 ? ga.hue : gb.hue;
    if (Math.random() < 0.14) hue = pick(AQ.HUES).v;
    // 体型：父母平均 + 微扰
    let size = clamp((ga.size + gb.size) / 2 + rnd(-0.05, 0.05), 0.88, 1.28);
    // 特质：45% 继承一个非普通特质，7% 突变，2% 金鳞
    const inherit = [ga.trait, gb.trait].filter(t => t && t !== 'none');
    let trait = (inherit.length && Math.random() < 0.45) ? pick(inherit) : 'none';
    if (Math.random() < 0.07) trait = pick(['greedy', 'producer', 'longlife', 'calm']);
    if (Math.random() < 0.02) trait = 'radiant';
    return { hue, size, trait };
  }

  function rollMorph(a, b, inbred) {
    const pa = a.morph || 0, pb = b.morph || 0;
    const r = Math.random();
    if (pa && pa === pb && r < 0.35) return pa;
    if (pa && pb && pa !== pb && r < 0.22) return Math.random() < 0.5 ? pa : pb;
    if ((pa || pb) && r < 0.45) return pa || pb;
    const mut = 0.05 + (inbred ? C().INBREED_MORPH_BONUS : 0);
    if (r < mut) return 1 + Math.floor(Math.random() * 3);
    return 0;
  }

  function breedFailChance(s, a, b, now) {
    let c = 0;
    if (isOld(s, a, now)) c += 0.35;
    if (isOld(s, b, now)) c += 0.35;
    if (related(a, b)) c += C().INBREED_FAIL;
    return Math.min(0.8, c);
  }

  function canBreed(s, aUid, bUid, now) {
    now = now === undefined ? Date.now() : now;
    const a = s.fish.find(f => f.uid === aUid);
    const b = s.fish.find(f => f.uid === bUid);
    if (!a || !b || a.uid === b.uid) return { ok: false, reason: '要选两条不同的鱼' };
    if (a.sp !== b.sp) return { ok: false, reason: '只有同种鱼才能繁殖' };
    if (a.sex === b.sex) return { ok: false, reason: '需要一公一母（♂ + ♀）' };
    if (s.water < C().BREED_WATER_MIN) return { ok: false, reason: '水质需要 ' + C().BREED_WATER_MIN + ' 以上（现在 ' + Math.round(s.water) + '）' };
    if (a.hunger < C().BREED_HUNGER_MIN || b.hunger < C().BREED_HUNGER_MIN) {
      return { ok: false, reason: '父母都要吃饱（饱食 ' + C().BREED_HUNGER_MIN + ' 以上）' };
    }
    if (s.eggs.length >= C().MAX_EGGS) return { ok: false, reason: '鱼卵太多了，等它们孵化' };
    if (s.coins < C().BREED_COST) return { ok: false, reason: '金币不足，繁殖要 ' + C().BREED_COST };
    const ba = breedBlocked(s, a, now);
    const bb = breedBlocked(s, b, now);
    if (ba) return { ok: false, reason: ba };
    if (bb) return { ok: false, reason: bb };
    return { ok: true };
  }

  function breed(s, aUid, bUid, now) {
    now = now === undefined ? Date.now() : now;
    const chk = canBreed(s, aUid, bUid, now);
    if (!chk.ok) return chk;
    const a = s.fish.find(f => f.uid === aUid);
    const b = s.fish.find(f => f.uid === bUid);
    const inbred = related(a, b);
    const failChance = breedFailChance(s, a, b, now);
    if (failChance > 0 && Math.random() < failChance) {
      const oldA = isOld(s, a, now), oldB = isOld(s, b, now);
      const why = (oldA || oldB) && inbred ? '年老且近亲' : (oldA || oldB) ? '鱼年纪太大了' : '近亲繁殖';
      return { ok: false, reason: why + '：这次鱼卵没有受精（金币未扣）' };
    }
    s.coins -= C().BREED_COST;
    a.lastBredAt = now;
    b.lastBredAt = now;
    const ancestorNames = [];
    const pushAnc = (src, gen) => {
      (src.ancestorNames || []).forEach(x => {
        if (!ancestorNames.some(y => y.uid === x.uid)) ancestorNames.push(Object.assign({}, x, { gen: gen }));
      });
    };
    [a, b].forEach(f => {
      if (!ancestorNames.some(y => y.uid === f.uid)) {
        ancestorNames.push({ uid: f.uid, name: displayName(f), sp: f.sp, morph: f.morph || 0, sex: f.sex, gen: 1 });
      }
      pushAnc(f, 2);
    });
    const egg = {
      uid: uid('e'),
      sp: a.sp,
      genes: mixGenes(a, b),
      morph: rollMorph(a, b, inbred),
      inbred: inbred,
      ancestors: mixAncestors(a, b),
      ancestorNames: ancestorNames.slice(0, 12),
      laidAt: now,
      hatchAt: now + C().BREED_TIME_MS,
      x: clamp((a.x + b.x) / 2 + rnd(-0.06, 0.06), 0.08, 0.92),
      parents: [a.uid, b.uid]
    };
    s.eggs.push(egg);
    s.stats.bred++;
    return { ok: true, egg };
  }

  /* ------------------------------------------------------------------- 订单 */
  function pickOrderSpecies(s) {
    const known = Object.keys(s.collection).map(Number).filter(id => AQ.getSpecies(id));
    // 也放一些"你现在买得起"的鱼进来，给玩家一个花钱的理由
    const affordable = AQ.SPECIES
      .filter(sp => sp.price <= Math.max(120, s.coins * 4))
      .map(sp => sp.id);
    // 自己养过的鱼权重更高，订单更容易交得上
    const pool = known.concat(known, known, affordable);
    if (!pool.length) return 1;
    return pick(pool);
  }

  function maxStageFor(s, spId) {
    let m = 0;
    s.fish.forEach(f => { if (f.sp === spId) m = Math.max(m, f.stage); });
    return m;
  }

  function makeOrder(s, now) {
    let spId = pickOrderSpecies(s);
    // 尽量别让三个订单要同一种鱼
    for (let k = 0; k < 5 && s.orders.some(o => o && o.sp === spId); k++) {
      spId = pickOrderSpecies(s);
    }
    const sp = AQ.getSpecies(spId);
    const maxStage = Math.max(0, Math.min(2, maxStageFor(s, spId)));
    // 偏向要求更成熟的鱼，但不会超出玩家当前养到的阶段
    const stage = maxStage > 0 && Math.random() < 0.65 ? maxStage : Math.max(0, maxStage - 1);
    const qty = Math.random() < (stage === 0 ? 0.35 : 0.72) ? 1 : 2;
    const st = C().STAGES[stage];
    const rep = 1 + Math.min(1, s.reputation * 0.02);
    const hot = s.market && s.market.hot && s.market.hot.indexOf(spId) >= 0;

    // 变种 / 母鱼需求：只要求玩家已经解锁过的变种
    const knownMorphs = [1, 2, 3].filter(m => s.collection[spId + ':' + m]);
    let morph = 0;
    let sex = null;
    if (knownMorphs.length && Math.random() < 0.18) morph = pick(knownMorphs);
    if (Math.random() < 0.15) sex = 'f';
    const qtyFinal = (morph || sex) ? 1 : qty;
    const special = (morph ? 1.7 : 1) * (sex ? 1.35 : 1);
    const reward = Math.max(5, Math.round(
      sp.price * st.scale * qtyFinal * C().ORDER_REWARD_MULT * 0.55 * rep * (hot ? 1.6 : 1) * special * rnd(0.92, 1.08)
    ));
    return {
      id: uid('o'),
      sp: spId,
      stage,
      qty: qtyFinal,
      morph: morph,
      sex: sex,
      reward,
      npc: pick(AQ.ORDER_NPC),
      createdAt: now,
      // 对齐到下一个“游戏日”开始，全天同一批
      expiresAt: s.startedAt + (Math.floor(Math.max(0, now - s.startedAt) / C().DAY_CYCLE_MS) + 1) * C().DAY_CYCLE_MS
    };
  }

  function refreshOrders(s, now, force) {
    const ev = [];
    if (!Array.isArray(s.orders)) s.orders = [];
    const dayIdx = Math.floor(Math.max(0, now - s.startedAt) / C().DAY_CYCLE_MS);
    if (!s.market || s.market.day !== dayIdx || !s.market.hot || !s.market.hot.length) {
      const hot = [];
      while (hot.length < 3) {
        const id = AQ.SPECIES[(Math.random() * AQ.SPECIES.length) | 0].id;
        if (hot.indexOf(id) < 0) hot.push(id);
      }
      s.market = { day: dayIdx, hot: hot };
      s.orders = [];
      for (let i = 0; i < C().ORDER_SLOTS; i++) s.orders.push(makeOrder(s, now));
      if (!force) ev.push({ type: 'orders', hot: hot });
      return ev;
    }
    let changed = false;
    for (let i = s.orders.length - 1; i >= 0; i--) {
      if (!s.orders[i] || now >= s.orders[i].expiresAt) { s.orders.splice(i, 1); changed = true; }
    }
    while (s.orders.length < C().ORDER_SLOTS) { s.orders.push(makeOrder(s, now)); changed = true; }
    if (changed && !force) ev.push({ type: 'orders' });
    return ev;
  }

  function orderFits(s, o) {
    return s.fish.filter(f => f.sp === o.sp && f.stage >= o.stage &&
      (!o.morph || (f.morph || 0) === o.morph) &&
      (!o.sex || f.sex === o.sex)).length;
  }

  function deliverOrder(s, orderId, now) {
    now = now === undefined ? Date.now() : now;
    const i = s.orders.findIndex(o => o.id === orderId);
    if (i < 0) return { ok: false, reason: '这个订单已经过期了' };
    const o = s.orders[i];
    if (now >= o.expiresAt) { s.orders.splice(i, 1); return { ok: false, reason: '这个订单已经过期了' }; }
    const pool = s.fish.filter(f => f.sp === o.sp && f.stage >= o.stage &&
      (!o.morph || (f.morph || 0) === o.morph) &&
      (!o.sex || f.sex === o.sex));
    if (pool.length < o.qty) {
      const sp0 = AQ.getSpecies(o.sp);
      return { ok: false, reason: '鱼不够：需要 ' + o.qty + ' 条' +
        (o.morph ? AQ.morphOf(o.morph).name : '') + sp0.name +
        (o.stage > 0 ? ' · ' + C().STAGES[o.stage].name : '') + (o.sex ? ' · 母鱼' : '') };
    }
    // 优先交最老的（让玩家保留年轻鱼）
    pool.sort((a, b) => a.bornAt - b.bornAt);
    const give = pool.slice(0, o.qty);
    give.forEach(f => removeFish(s, f.uid));
    s.coins += o.reward;
    s.reputation++;
    s.stats.orders++;
    s.orders.splice(i, 1);
    refreshOrders(s, now, true);
    const spName = AQ.morphName(AQ.getSpecies(o.sp), o.morph || 0);
    return { ok: true, reward: o.reward, spName: spName, qty: o.qty, rep: s.reputation, sex: o.sex || null };
  }

  /* ------------------------------------------------------------- 起名 / 送别 */
  function rename(s, fishUid, name) {
    const f = s.fish.find(x => x.uid === fishUid);
    if (!f) return { ok: false };
    const clean = String(name || '').replace(/[\s]+/g, '').slice(0, 10);
    f.name = clean;
    return { ok: true, name: clean };
  }

  function displayName(f) {
    return f.name || '无名的' + AQ.getSpecies(f.sp).name;
  }

  function farewell(s, fishUid, now) {
    now = now === undefined ? Date.now() : now;
    const f = s.fish.find(x => x.uid === fishUid);
    if (!f) return { ok: false };
    const sp = AQ.getSpecies(f.sp);
    const entry = {
      id: uid('m'),
      name: f.name || '',
      sp: f.sp,
      spName: sp.name,
      genes: f.genes,
      bornAt: f.bornAt,
      leftAt: now,
      age: Math.round(ageOf(s, f, now)),
      stage: f.stage,
      earned: Math.round(f.earned || 0),
      rarity: AQ.rarityOf(f.genes).name,
      cause: isOld(s, f, now) ? '寿终正寝' : '送别'
    };
    removeFish(s, fishUid);
    s.memorial.unshift(entry);
    if (s.memorial.length > 120) s.memorial.length = 120;
    return { ok: true, entry };
  }

  /* --------------------------------------------------------------- 存档序列 */
  function serialize(s) {
    return JSON.stringify({
      v: C().SAVE_VERSION,
      coins: Math.round(s.coins * 10) / 10,
      water: s.water,
      lastTick: s.lastTick,
      startedAt: s.startedAt,
      bgIndex: s.bgIndex,
      inventory: s.inventory,
      collection: s.collection,
      stats: s.stats,
      flags: s.flags,
      equipment: s.equipment,
      feederTimer: s.feederTimer,
      reputation: s.reputation,
      xp: s.xp || 0, level: s.level || 1, dirtCount: s.dirtCount || 0, sexPity: s.sexPity || 0,
      titles: s.titles || [],
      log: s.log || [], market: s.market || { day: 0, hot: [] },
      memorial: s.memorial,
      eggs: s.eggs.map(e => ({ uid: e.uid, sp: e.sp, genes: e.genes, laidAt: e.laidAt, hatchAt: e.hatchAt, x: e.x })),
      fish: s.fish.map(f => ({
        uid: f.uid, sp: f.sp, x: f.x, y: f.y, dir: f.dir,
        hunger: f.hunger, growth: f.growth, stage: f.stage, mood: f.mood,
        starveSec: f.starveSec, bornAt: f.bornAt, adultAt: f.adultAt || 0, name: f.name,
        genes: f.genes,
        morph: f.morph || 0,
        sex: f.sex || 'm',
        ancestors: f.ancestors || [],
        ancestorNames: f.ancestorNames || [],
        weak: !!f.weak, lastBredAt: f.lastBredAt, earned: f.earned
      })),
      plants: s.plants.map(p => ({ uid: p.uid, id: p.id, x: p.x, layer: p.layer, scale: p.scale }))
    });
  }

  function deserialize(raw) {
    let d;
    try { d = JSON.parse(raw); } catch (e) { return null; }
    if (!d || (d.v !== 2 && d.v !== C().SAVE_VERSION)) return null;

    const num = (v, dflt) => (typeof v === 'number' && isFinite(v) ? v : dflt);
    const s = {
      v: C().SAVE_VERSION,
      coins: Math.max(0, num(d.coins, C().START_COINS)),
      water: clamp(num(d.water, C().START_WATER), 0, 100),
      lastTick: num(d.lastTick, Date.now()),
      startedAt: num(d.startedAt, Date.now()),
      bgIndex: num(d.bgIndex, 0),
      fish: [],
      plants: [],
      eggs: [],
      inventory: { basic: 0, premium: 0, special: 0 },
      collection: d.collection && typeof d.collection === 'object' ? d.collection : {},
      equipment: { feeder: 0, filter: 0 },
      feederTimer: num(d.feederTimer, 0),
      feederWarnAt: 0,
      orders: [],
      reputation: Math.max(0, Math.floor(num(d.reputation, 0))),
      xp: Math.max(0, num(d.xp, 0)), level: clamp(Math.floor(num(d.level, 1)), 1, AQ.LEVELS.length),
      titles: Array.isArray(d.titles) ? d.titles.slice(0, 20) : [],
      sexPity: Math.max(0, Math.floor(num(d.sexPity, 0))),
      dirtCount: Math.max(0, Math.floor(num(d.dirtCount, 0))),
      log: Array.isArray(d.log) ? d.log.slice(0, 40) : [],
      market: d.market && typeof d.market === 'object' ? d.market : { day: 0, hot: [] },
      memorial: Array.isArray(d.memorial) ? d.memorial.slice(0, 120) : [],
      stats: Object.assign({
        earned: 0, fed: 0, escaped: 0, cleaned: 0, bred: 0,
        hatched: 0, orders: 0, sold: 0, seconds: 0
      }, d.stats || {}),
      flags: d.flags || {}
    };

    if (d.inventory) {
      ['basic', 'premium', 'special'].forEach(k => {
        s.inventory[k] = Math.max(0, Math.floor(num(d.inventory[k], 0)));
      });
    }
    if (d.equipment && typeof d.equipment.feeder === 'number') {
      s.equipment.feeder = clamp(Math.floor(d.equipment.feeder), 0, 3);
    }
    if (d.equipment && typeof d.equipment.filter === 'number') {
      s.equipment.filter = clamp(Math.floor(d.equipment.filter), 0, 3);
    }
    // 老存档迁移：按已有进度估算等级，避免突然被锁
    if (d.level === undefined) {
      const colN = d.collection ? Object.keys(d.collection).length : 0;
      let xp = (Array.isArray(d.fish) ? d.fish.length : 0) * 10 + colN * 25;
      if (d.stats) xp += (d.stats.orders || 0) * 15 + (d.stats.bred || 0) * 20 + Math.min(60, (d.stats.cleaned || 0) * 0.2);
      s.xp = xp;
      s.level = levelOf(xp);
    }
    (Array.isArray(d.fish) ? d.fish : []).forEach(f => {
      if (!f || !AQ.getSpecies(f.sp)) return;
      s.fish.push({
        uid: f.uid || uid('f'),
        sp: Number(f.sp),
        x: clamp(num(f.x, 0.5), 0.04, 0.96),
        y: clamp(num(f.y, 0.5), 0.08, 0.92),
        dir: f.dir > 0 ? 1 : -1,
        hunger: clamp(num(f.hunger, 60), 0, 100),
        growth: clamp(num(f.growth, 0), 0, 100),
        stage: clamp(Math.floor(num(f.stage, 0)), 0, C().STAGES.length - 1),
        mood: clamp(num(f.mood, 60), 0, 100),
        starveSec: Math.max(0, num(f.starveSec, 0)),
        bornAt: num(f.bornAt, Date.now()),
        adultAt: num(f.adultAt, (num(f.stage, 0) >= 1 ? Date.now() : 0)),
        name: typeof f.name === 'string' ? f.name.slice(0, 10) : '',
        genes: normGenes(f.genes),
        morph: clamp(Math.floor(num(f.morph, 0)), 0, 3),
        sex: f.sex === 'f' ? 'f' : 'm',
        ancestors: Array.isArray(f.ancestors) ? f.ancestors.slice(0, 14) : [],
        ancestorNames: Array.isArray(f.ancestorNames) ? f.ancestorNames.slice(0, 12) : [],
        weak: !!f.weak,
        lastBredAt: num(f.lastBredAt, 0),
        earned: Math.max(0, num(f.earned, 0))
      });
    });
    (Array.isArray(d.eggs) ? d.eggs : []).forEach(e => {
      if (!e || !AQ.getSpecies(e.sp)) return;
      s.eggs.push({
        uid: e.uid || uid('e'),
        sp: Number(e.sp),
        genes: normGenes(e.genes),
        laidAt: num(e.laidAt, Date.now()),
        hatchAt: num(e.hatchAt, Date.now() + C().BREED_TIME_MS),
        x: clamp(num(e.x, 0.5), 0.05, 0.95)
      });
    });
    (Array.isArray(d.plants) ? d.plants : []).forEach(p => {
      if (!p || !AQ.getPlant(p.id)) return;
      const ly = p.layer === undefined ? 1 : clamp(Math.round(num(p.layer, 1)), 0, 2);
      const L = AQ.PLANT_LAYERS[ly];
      s.plants.push({
        uid: p.uid || uid('p'),
        id: p.id,
        x: clamp(num(p.x, 0.5), 0.04, 0.96),
        layer: ly,
        scale: clamp(num(p.scale, 1), L.min, L.max)
      });
    });
    return s;
  }

  /* ------------------------------------------------------------------ 汇总 */
  function summary(s, now) {
    const n = s.fish.length;
    const avgHunger = n ? s.fish.reduce((a, f) => a + f.hunger, 0) / n : 0;
    const avgMood = n ? s.fish.reduce((a, f) => a + f.mood, 0) / n : 0;
    const starving = s.fish.filter(f => f.hunger < C().STARVE_WARN).length;
    const old = s.fish.filter(f => isOld(s, f, now)).length;
    return {
      fishCount: n,
      plantCount: s.plants.length,
      avgHunger,
      avgMood,
      starving,
      old,
      eggs: s.eggs.length,
      rate: totalRate(s, now),
      collected: Object.keys(s.collection).length,
      orders: s.orders.length,
      reputation: s.reputation || 0
    };
  }

  AQ.Sim = {
    createState, addFish, addPlant, removeFish, removePlant,
    moodOf, stepOnce, advance, addXp, pushLog, levelOf, xpToNext, related, rollSex, coinRateOf, totalRate, valueOf,
    lifeOf, ageOf, isOld, breedFailChance,
    takeFoodUnit, feedFish, changeWater, absorbWater,
    buyFish, buyPlant, buyFood, buyFeeder, sellFish,
    canBreed, breed, breedBlocked, mixGenes,
    refreshOrders, deliverOrder, orderFits, makeOrder,
    rename, displayName, farewell,
    serialize, deserialize, summary
  };
})(window);
