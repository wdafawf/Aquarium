/* =============================================================================
 * data.js — 静态配置层（没有任何逻辑，只有数据）
 * 鱼种 / 植物 / 鱼粮 / 基因 / 订单 / 道具 / 平衡参数 / 阶段表
 * ========================================================================== */
(function (global) {
  'use strict';
  const AQ = global.AQ || (global.AQ = {});

  AQ.CONFIG = {
    SAVE_KEY: 'your-aquarium-v3',
    SAVE_VERSION: 4,

    // ---- 时间 ----
    TICK_MS: 30000,              // 离线结算的步长（在线按秒结算）
    STEP_MS: 500,                // 在线累计结算的检查间隔
    MAX_OFFLINE_MS: 8 * 3600 * 1000,
    DAY_CYCLE_MS: 120000,        // 120 秒一昼夜（和原版一致）

    // ---- 规模 ----
    MAX_FISH: 28,
    MAX_PLANTS: 24,
    START_COINS: 120,
    START_WATER: 100,

    // ---- 每秒速率（成鱼 = 1.0 倍）----
    HUNGER_DECAY: 0.036,         // 每秒掉多少饱食度 → 100 点约 46 分钟
    WATER_DECAY_PER_FISH: 0.004, // 每秒每条鱼造成的水质下降
    GROWTH_RATE: 0.07,           // 吃饱+水质好时每秒的成长 → 约 24 分钟成年
    ESCAPE_SECONDS: 1800,        // 饱食度 0 连续 30 分钟 → 逃走
    POOP_SECONDS: 480,           // 吃饱的鱼约 8 分钟消化一份粮 → 拉一颗
    STARVE_WARN: 30,
    ROT_MS: 25000,
    DIRT_WATER: 1.2,
    CHANGE_WATER_COST: 15,
    FEED_COOLDOWN_MS: 620,

    OFFLINE_HUNGER_RATE: 0.5,
    OFFLINE_WATER_RATE: 0.6,

    // ---- 成长阶段：幼鱼 → 成鱼 → 巨物 ----
    STAGES: [
      { key: 'juvenile', name: '幼鱼', scale: 0.68, coin: 0.55 },
      { key: 'adult',    name: '成鱼', scale: 1.00, coin: 1.00 },
      { key: 'giant',    name: '巨物', scale: 1.30, coin: 1.65 }
    ],

    // ---- 繁殖 ----
    BREED_MIN_STAGE: 1,          // 成鱼才能繁殖
    BREED_COST: 30,              // 一次繁殖的耗材
    BREED_TIME_MS: 90000,        // 产卵 → 孵化 90 秒
    BREED_COOLDOWN_MS: 300000,   // 每条鱼繁殖后的冷却
    MAX_EGGS: 3,

    // ---- 订单 ----
    ORDER_SLOTS: 3,
    ORDER_TTL_MS: 240000,        // 每个订单 4 分钟
    ORDER_REFRESH_MS: 60000,     // 每秒检查，过期就换新
    ORDER_REWARD_MULT: 1.9,      // 相对"卖价"的溢价

    // ---- 衰老 ----
    OLD_AGE_RATE: 0.78,          // 寿命的 78% 之后进入"老鱼"
    DIE_AGE_RATE: 1.15,          // 寿命的 115% 之后自然死亡

    // 摆件尺寸映射：屏幕宽度(px) = BASE + 体长(cm) * K
    SIZE_BASE: 44,
    SIZE_K: 0.62,

    // ---- 昼夜与游戏时钟 ----
    DAY_CYCLE_MS: 24 * 60 * 1000,  // 现实 24 分钟 = 游戏一整天（1 现实分钟 = 游戏 1 小时）
    DAY_START_HOUR: 6,             // 06:00 天亮
    NIGHT_START_HOUR: 18,          // 18:00 天黑
    GAME_START_HOUR: 8,            // 新缸从早上 8 点开始

    // ---- 水草布置：三条深度带（尺寸上限按层给） ----
    PLANT_BASE_W: 118,             // 基准宽度（scale=1）
    PLANT_SCALE_STEP: 0.05
  };

  /* 水草的三条深度带：越靠后可以越高（后景草能长到接近水面），越靠前越矮 */
  AQ.PLANT_LAYERS = [
    { key: 'far',  name: '后景', baseline: 0.845, scale: 2.40, min: 0.80, max: 2.40, alpha: 0.82, blur: 1.6, z: 6,
      tip: '高大茎类，最高能长到接近水面' },
    { key: 'mid',  name: '中景', baseline: 0.920, scale: 1.35, min: 0.80, max: 1.70, alpha: 0.93, blur: 0.5, z: 16,
      tip: '中等高度的过渡草' },
    { key: 'near', name: '前景', baseline: 0.995, scale: 1.00, min: 0.70, max: 1.25, alpha: 1.00, blur: 0,   z: 30,
      tip: '矮小的前景草 / 地毯草' }
  ];

  /* 9 种鱼。cm = 真实体长（决定显示大小）；coin = 成鱼每秒基础产出；life = 寿命（秒） */
  AQ.SPECIES = [
    { id: 1, name: '鲤鱼',       file: 'fish1.webp', cm: 60,  price: 25,  coin: 0.060, life: 3900, speed: 26, desc: '最好养活的入门鱼，吃饱就会给你产金币。' },
    { id: 2, name: '银鲳',       file: 'fish2.webp', cm: 30,  price: 60,  coin: 0.120, life: 3000, speed: 34, desc: '游得急、吃得多，饿得也快。' },
    { id: 3, name: '草鱼',       file: 'fish3.webp', cm: 80,  price: 90,  coin: 0.200, life: 4200, speed: 22, desc: '体型大，胃口也大，长得慢但很值钱。' },
    { id: 4, name: '大黄鱼',     file: 'fish4.webp', cm: 45,  price: 80,  coin: 0.160, life: 3300, speed: 28, desc: '金黄体色，在中层水域巡游。' },
    { id: 5, name: '大口黑鲈',   file: 'fish5.webp', cm: 50,  price: 110, coin: 0.260, life: 3900, speed: 30, desc: '凶一点的鱼，产出高但需要好水质。' },
    { id: 6, name: '锦鲤',       file: 'fish6.webp', cm: 70,  price: 100, coin: 0.220, life: 5400, speed: 20, mood: 8,  desc: '观赏鱼，让整缸鱼的心情 +8，也活得久。' },
    { id: 7, name: '蓝鳍金枪鱼', file: 'fish7.webp', cm: 200, price: 320, coin: 0.700, life: 4800, speed: 40, desc: '缸里的巨无霸，成年后是整个鱼缸的经济支柱。' },
    { id: 8, name: '罗非鱼',     file: 'fish8.webp', cm: 30,  price: 35,  coin: 0.080, life: 3300, speed: 30, desc: '皮实、便宜、回本快。' },
    { id: 9, name: '虹鳟',       file: 'fish9.webp', cm: 55,  price: 130, coin: 0.320, life: 3600, speed: 36, desc: '喜欢凉水与干净的水质。' }
  ];

  AQ.PLANTS = [
    { id: 'plant1',  name: '大水兰',         file: 'plant1.webp',  price: 45, mood: 1.5 },
    { id: 'plant2',  name: '迷你矮珍珠',     file: 'plant2.webp',  price: 30, mood: 1.0 },
    { id: 'plant3',  name: '迷你牛毛',       file: 'plant3.webp',  price: 35, mood: 1.0 },
    { id: 'plant4',  name: '爬地矮珍珠',     file: 'plant4.webp',  price: 30, mood: 1.0 },
    { id: 'plant5',  name: '罗塔拉血红宫廷', file: 'plant5.webp',  price: 60, mood: 2.0 },
    { id: 'plant6',  name: '大叶铁皇冠',     file: 'plant6.webp',  price: 55, mood: 1.5 },
    { id: 'plant7',  name: '红宫廷',         file: 'plant7.webp',  price: 65, mood: 2.0 },
    { id: 'plant8',  name: '绿菊',           file: 'plant8.webp',  price: 50, mood: 1.5 },
    { id: 'plant9',  name: '罗汉松',         file: 'plant9.webp',  price: 70, mood: 2.0 },
    { id: 'plant10', name: '皇冠草',         file: 'plant10.webp', price: 80, mood: 2.5 }
  ];

  AQ.FOODS = [
    { id: 'basic',   name: '普通鱼粮', price: 10, qty: 10, hunger: 22, mood: 0,  growth: 0,   color: '#b98a4e' },
    { id: 'premium', name: '高级鱼粮', price: 24, qty: 10, hunger: 38, mood: 6,  growth: 0.8, color: '#ffcf6b' },
    { id: 'special', name: '特殊鱼粮', price: 55, qty: 6,  hunger: 55, mood: 12, growth: 2.5, color: '#ff8fb1' }
  ];

  /* 程序化背景的三套配色（不再是图片，而是一组水体颜色 + 光柱颜色） */
  AQ.BACKGROUNDS = [
    {
      id: 0, name: '幽暗之境',
      palette: { top: '#0d3a48', mid: '#072330', bottom: '#02101a', ray: '#a9e8ff', beam: 0.14, warm: 0 }
    },
    {
      id: 1, name: '幽绿深潭',
      palette: { top: '#12392e', mid: '#08221b', bottom: '#020d0a', ray: '#b8ffd9', beam: 0.12, warm: 0 }
    },
    {
      id: 2, name: '暖光旧水',
      palette: { top: '#3a3526', mid: '#241f15', bottom: '#0a0804', ray: '#ffe3a8', beam: 0.11, warm: 1 }
    }
  ];

  /* ---------------------------------------------------------------- 基因系统 */
  AQ.HUES = [
    { v: 0,   name: '原色' },
    { v: 22,  name: '暖金' },
    { v: 150, name: '青碧' },
    { v: 205, name: '幽蓝' },
    { v: 285, name: '紫霞' },
    { v: 335, name: '绯红' }
  ];

  AQ.SIZES = [
    { v: 0.90, name: '小体型' },
    { v: 1.00, name: '标准' },
    { v: 1.12, name: '大体型' },
    { v: 1.25, name: '巨型' }
  ];

  /* 特质：决定产出与寿命的小词条 */
  AQ.TRAITS = {
    none:     { name: '普通',   coin: 1.00, grow: 1.00, life: 1.00, mood: 0 },
    greedy:   { name: '贪吃',   coin: 1.00, grow: 1.50, life: 1.00, mood: 0, hunger: 1.25 },
    producer: { name: '高产',   coin: 1.25, grow: 1.00, life: 1.00, mood: 0 },
    longlife: { name: '长寿',   coin: 1.00, grow: 1.00, life: 1.50, mood: 0 },
    calm:     { name: '温顺',   coin: 1.00, grow: 1.00, life: 1.00, mood: 6 },
    radiant:  { name: '金鳞',   coin: 1.40, grow: 1.00, life: 1.20, mood: 4 }
  };

  AQ.RARITY = [
    { key: 'common', name: '普通', color: '#93b2c3' },
    { key: 'uncommon', name: '少见', color: '#7ee08a' },
    { key: 'rare', name: '稀有', color: '#6fe3ff' },
    { key: 'legend', name: '传说', color: '#ffcf6b' }
  ];

  /* ---------------------------------------------------------------- 道具商店 */
  AQ.ITEMS = [
    {
      id: 'feeder',
      name: '自动喂食器',
      file: 'item-feeder',
      desc: '挂在缸口的小机器，会自动给最饿的鱼投食（消耗普通鱼粮）。离线也工作。',
      levels: [
        { price: 300,  interval: 45, hunger: 16, label: 'Lv1 · 每 45 秒' },
        { price: 700,  interval: 30, hunger: 20, label: 'Lv2 · 每 30 秒' },
        { price: 1400, interval: 18, hunger: 24, label: 'Lv3 · 每 18 秒' }
      ]
    }
  ];

  /* 订单顾客名字，纯装饰 */
  AQ.ORDER_NPC = ['隔壁的老王', '水族馆的小刘', '直播间的观众', '退休的张老师', '养鱼群的群主', '开咖啡店的小陈'];

  AQ.getSpecies = function (id) { return AQ.SPECIES.find(s => s.id === Number(id)) || null; };
  AQ.getPlant   = function (id) { return AQ.PLANTS.find(p => p.id === id) || null; };
  AQ.getFood    = function (id) { return AQ.FOODS.find(f => f.id === id) || AQ.FOODS[0]; };
  AQ.getItem    = function (id) { return AQ.ITEMS.find(i => i.id === id) || null; };

  /* 一条鱼的基因 → 稀有度分数 / 售价倍率 / 显示名 */
  AQ.geneScore = function (g) {
    if (!g) return 0;
    let n = 0;
    if (g.trait && g.trait !== 'none') n += 2;
    if (g.hue) n += 1;
    if (g.size && g.size !== 1) n += 1;
    if (g.trait === 'radiant') n += 2;
    return n;
  };

  AQ.rarityOf = function (g) {
    const n = AQ.geneScore(g);
    if (n >= 4) return AQ.RARITY[3];
    if (n === 3) return AQ.RARITY[2];
    if (n === 2) return AQ.RARITY[1];
    return AQ.RARITY[0];
  };

  AQ.valueMult = function (g) { return 1 + AQ.geneScore(g) * 0.28; };

  AQ.hueName = function (v) {
    const h = AQ.HUES.find(x => x.v === v);
    return h ? h.name : '原色';
  };
  AQ.sizeName = function (v) {
    if (v >= 1.18) return '巨型';
    if (v >= 1.05) return '大体型';
    if (v <= 0.95) return '小体型';
    return '标准';
  };
})(window);

  /* ================================================================ 成长 / 解锁 / 经济 */
  AQ.LEVELS = [0, 30, 90, 180, 320, 520, 780, 1100];
  AQ.LEVEL_TITLES = ['新手缸', '养鱼人', '水族爱好者', '造景师', '繁殖家', '收藏家', '水族大师', '传奇鱼房'];

  AQ.CONFIG.HUNGER_DECAY = 0.085;        // 100 点约 20 分钟
  AQ.CONFIG.DIRT_WATER = 0.9;            // 清一颗粪便回的水质
  AQ.CONFIG.ORDER_TTL_MS = AQ.CONFIG.DAY_CYCLE_MS;  // 订单一天一换（游戏一天 24 分钟）
  AQ.CONFIG.ORDER_REFRESH_MS = 60000;
  AQ.CONFIG.WATER_DIRT_RATE = 0.012;     // 每颗粪便每秒造成的水质下降
  AQ.CONFIG.WATER_FISH_RATE = 0.003;     // 每条鱼每秒造成的水质下降
  AQ.CONFIG.WATER_MAX_DECAY = 0.45;      // 每秒最多掉这么多，防止满缸瞬秒
  AQ.CONFIG.BITE_RATIO = 1.7;            // 体长比超过这个才欺负
  AQ.CONFIG.BITE_STRESS = 7;             // 被咬一次掉的心情
  AQ.CONFIG.POTION_MS = 10 * 60 * 1000;  // 加速药剂 10 分钟
  AQ.CONFIG.POTION_SPEED = 1.7;

  // 鱼粮下调：喂一次不会直接喂饱
  if (AQ.FOODS) {
    AQ.FOODS[0].hunger = 10;
    AQ.FOODS[1].hunger = 18;
    AQ.FOODS[2].hunger = 30;
  }

  /* 鱼：tier=解锁等级，aggr=攻击性，价格按“产出 + 体长”重算 */
  const SP_TIER = { 1: 1, 8: 1, 2: 2, 4: 3, 3: 3, 6: 4, 5: 4, 9: 5, 7: 6 };
  const SP_AGGR = { 1: 0.05, 8: 0.10, 2: 0.05, 4: 0.05, 3: 0.10, 6: 0.05, 5: 0.45, 9: 0.20, 7: 0.75 };
  AQ.SPECIES.forEach(sp => {
    sp.tier = SP_TIER[sp.id] || 1;
    sp.aggr = SP_AGGR[sp.id] || 0;
    sp.price = Math.max(20, Math.round(sp.coin * 300 * (1 + sp.cm / 120) / 5) * 5);
  });

  /* 水草：tier 按观赏价值分级 */
  const PL_TIER = { plant2: 1, plant4: 1, plant3: 1, plant1: 2, plant8: 2, plant6: 3, plant5: 3, plant7: 4, plant9: 5, plant10: 6 };
  AQ.PLANTS.forEach(p => {
    p.tier = PL_TIER[p.id] || 1;
    p.price = Math.round((18 + p.tier * 10 + p.mood * 12) / 5) * 5;
  });

  /* 道具：喂食器 / 过滤器 / 加速药剂 */
  AQ.ITEMS.push({
    id: 'filter', kind: 'equipment', name: '过滤器',
    desc: '降低水质下降速度，离线也工作。',
    levels: [
      { price: 260,  reduce: 0.20, label: 'Lv1 · 水质下降 -20%' },
      { price: 620,  reduce: 0.35, label: 'Lv2 · 水质下降 -35%' },
      { price: 1200, reduce: 0.50, label: 'Lv3 · 水质下降 -50%' }
    ],
    gates: [4, 6, 8]
  });
  AQ.ITEMS.push({
    id: 'potion', kind: 'consumable', name: '加速药剂',
    desc: '给小鱼用，10 分钟内游速 +70%，大鱼追不上，混养更安全。',
    price: 320, tier: 6
  });
  if (AQ.ITEMS[0] && AQ.ITEMS[0].id === 'feeder') AQ.ITEMS[0].gates = [3, 5, 7];

  /* ================================================================ 变种 */
  AQ.MORPHS = [
    { key: 'normal',  name: '普通', suffix: '' },
    { key: 'albino',  name: '白化', suffix: '-albino' },
    { key: 'pearl',   name: '珠光', suffix: '-pearl' },
    { key: 'longfin', name: '长鳍', suffix: '-longfin' }
  ];
  AQ.morphOf = function (m) { return AQ.MORPHS[m] || AQ.MORPHS[0]; };
  AQ.morphFile = function (sp, m) {
    const mo = AQ.morphOf(m);
    if (mo.key === 'normal') return sp.file;
    return sp.file.replace('.webp', '') + mo.suffix + '.webp';
  };
  AQ.morphName = function (sp, m) {
    const mo = AQ.morphOf(m);
    return mo.key === 'normal' ? sp.name : mo.name + sp.name;
  };
  AQ.TITLES = [
    { id: 'first',   name: '初次变异',   desc: '第一次繁殖出变种' },
    { id: 'albino9', name: '白化收藏家', desc: '集齐 9 种白化' },
    { id: 'pearl9',  name: '珠光收藏家', desc: '集齐 9 种珠光' },
    { id: 'longfin9',name: '长鳍大师',   desc: '集齐 9 种长鳍' },
    { id: 'half',    name: '变异收集者', desc: '收集 15 种变种' },
    { id: 'all',     name: '变异大师',   desc: '集齐全部 27 种变种' }
  ];

  /* ================================================================ 变种 */
  AQ.MORPHS = [
    { key: 'normal',  name: '普通', suffix: '' },
    { key: 'albino',  name: '白化', suffix: '-albino' },
    { key: 'pearl',   name: '珠光', suffix: '-pearl' },
    { key: 'longfin', name: '长鳍', suffix: '-longfin' }
  ];
  AQ.morphOf = function (m) { return AQ.MORPHS[m] || AQ.MORPHS[0]; };
  AQ.morphFile = function (sp, m) {
    const mo = AQ.morphOf(m);
    if (mo.key === 'normal') return sp.file;
    return sp.file.replace('.webp', '') + mo.suffix + '.webp';
  };
  AQ.morphName = function (sp, m) {
    const mo = AQ.morphOf(m);
    return mo.key === 'normal' ? sp.name : mo.name + sp.name;
  };
  AQ.TITLES = [
    { id: 'first',   name: '初次变异',   desc: '第一次繁殖出变种' },
    { id: 'albino9', name: '白化收藏家', desc: '集齐 9 种白化' },
    { id: 'pearl9',  name: '珠光收藏家', desc: '集齐 9 种珠光' },
    { id: 'longfin9',name: '长鳍大师',   desc: '集齐 9 种长鳍' },
    { id: 'half',    name: '变异收集者', desc: '收集 15 种变种' },
    { id: 'all',     name: '变异大师',   desc: '集齐全部 27 种变种' }
  ];

  /* ================================================================ 公母 / 孵化 / 近亲 */
  AQ.CONFIG.FEMALE_RATE = 0.35;
  AQ.CONFIG.MALE_PITY = 4;              // 连续 4 条公鱼后必出母鱼
  AQ.CONFIG.BREED_WATER_MIN = 55;
  AQ.CONFIG.BREED_HUNGER_MIN = 50;
  AQ.CONFIG.INBREED_FAIL = 0.20;        // 近亲 20% 不受精
  AQ.CONFIG.INBREED_MORPH_BONUS = 0.08; // 近亲变异率 +8%
  AQ.CONFIG.WEAK_BODY = 0.85;           // 近亲后代体质 -15%
  AQ.CONFIG.EGG_PAUSE_WATER = 40;       // 水质低于此值孵化暂停
  AQ.CONFIG.EGG_BAD_WATER = 30;
  AQ.CONFIG.EGG_BAD_SECONDS = 60;
  AQ.CONFIG.EGG_BAD_CHANCE = 0.15;

  /* 成年后多久变老：3–5 个游戏日（1 游戏日 = 现实 24 分钟），长寿鱼更久 */
  AQ.oldAfterAdult = function (f) {
    const sp = AQ.getSpecies(f.sp);
    const life = (sp && sp.life) || 3600;
    const t = AQ.TRAITS[f.genes.trait] || AQ.TRAITS.none;
    const weak = f.weak ? AQ.CONFIG.WEAK_BODY : 1;
    const days = 3 + Math.max(0, Math.min(1, (life - 3000) / 2400)) * 2;
    return days * 24 * 60 * 1000 * (t.life || 1) * weak;
  };
