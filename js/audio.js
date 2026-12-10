/* =============================================================================
 * audio.js — 声音层（纯 WebAudio 程序化合成，不依赖任何音频文件）
 *
 * 背景音乐：A 小调四和弦循环（Am7 → Fmaj7 → C → G6），16 秒一个和弦，
 *           三角波长音铺底 + 稀疏的高音铃 + 极轻的水声噪底 + 卷积混响。
 *           全部由代码实时合成，所以不需要下载 mp3，循环永远不会卡顿。
 * 交互音效：点击 / 撒粮（落水）/ 吃食 / 金币 / 购买 / 换水 / 清洁 / 升级 / 报错。
 *
 * 自动播放策略：AudioContext 必须在用户第一次手势之后创建，因此 bindUI()
 * 监听第一次 pointerdown / keydown 时再初始化并淡入音乐。
 * ========================================================================== */
(function (global) {
  'use strict';
  const AQ = global.AQ || (global.AQ = {});
  const PREF_KEY = 'your-aquarium-v2-audio';

  const A = {
    ctx: null,
    ready: false,
    supported: !!(global.AudioContext || global.webkitAudioContext),
    started: false,          // 音乐引擎是否已启动
    musicOn: true,
    sfxOn: true,
    musicVol: 0.55,
    sfxVol: 0.85,
    voices: 0,
    last: {},
    timer: null,
    _chordAt: 0,
    _chordIdx: 0,
    _bellAt: 0,
    _bed: null,
    _ir: null,
    _noise: null
  };

  const SFX_GAIN = 2.6;   // 音效轨整体抬升，让点击声盖得住背景音乐
  const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
  const rnd = (a, b) => a + Math.random() * (b - a);

  /* 和弦：MIDI 音高，低音 + 三和声 */
  const CHORDS = [
    [45, 52, 57, 60],   // Am7  A2 E3 A3 C4
    [41, 48, 53, 57],   // Fmaj7 F2 C3 F3 A3
    [36, 43, 52, 55],   // C    C2 G2 E3 G3
    [43, 50, 55, 59]    // G6   G2 D3 G3 B3
  ];
  const CHORD_DUR = 16;                 // 秒
  const BELL_SCALE = [69, 72, 74, 76, 79, 81, 84];  // A 小调五声，高八度

  /* ------------------------------------------------------------ 偏好持久化 */
  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
      if (typeof p.musicOn === 'boolean') A.musicOn = p.musicOn;
      if (typeof p.sfxOn === 'boolean') A.sfxOn = p.sfxOn;
      if (typeof p.musicVol === 'number') A.musicVol = Math.min(1, Math.max(0, p.musicVol));
      if (typeof p.sfxVol === 'number') A.sfxVol = Math.min(1, Math.max(0, p.sfxVol));
    } catch (e) { /* 存档坏了就用默认值 */ }
  }
  function savePrefs() {
    try {
      localStorage.setItem(PREF_KEY, JSON.stringify({
        musicOn: A.musicOn, sfxOn: A.sfxOn, musicVol: A.musicVol, sfxVol: A.sfxVol
      }));
    } catch (e) { /* 隐私模式可能拒绝写 */ }
  }
  loadPrefs();

  /* ------------------------------------------------------------------ 初始化 */
  function makeNoiseBuffer(ctx, seconds) {
    const n = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  function makeIR(ctx, seconds, decay) {
    const rate = ctx.sampleRate;
    const n = Math.floor(rate * seconds);
    const buf = ctx.createBuffer(2, n, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < n; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay);
      }
    }
    return buf;
  }

  A.ensure = function () {
    if (A.ready) return true;
    if (!A.supported) return false;
    try {
      const Ctx = global.AudioContext || global.webkitAudioContext;
      A.ctx = new Ctx();
      const ctx = A.ctx;

      A.master = ctx.createGain();
      A.master.gain.value = 0.9;
      A.master.connect(ctx.destination);

      A.musicGain = ctx.createGain();
      A.musicGain.gain.value = 0;
      A.musicGain.connect(A.master);

      A.sfxGain = ctx.createGain();
      A.sfxGain.gain.value = A.sfxOn ? A.sfxVol * SFX_GAIN : 0;
      A.sfxGain.connect(A.master);

      // 混响：给音乐和音效都留一点空间感
      A.conv = ctx.createConvolver();
      A.conv.buffer = makeIR(ctx, 1.4, 2.0);
      A.revSend = ctx.createGain();
      A.revSend.gain.value = 0;
      A.revSend.connect(A.conv);
      A.conv.connect(A.master);

      A._noise = makeNoiseBuffer(ctx, 2);
      A.ready = true;
      applyVolumes(0.2);
      if (ctx.state === 'suspended') {
        try { ctx.resume(); } catch (e) { /* ignore */ }
      }
      return true;
    } catch (e) {
      A.supported = false;
      return false;
    }
  };

  function applyVolumes(ramp) {
    if (!A.ready) return;
    const t = A.ctx.currentTime;
    const r = ramp === undefined ? 0.35 : ramp;
    const wantMusic = A.musicOn && A.started;
    A.musicGain.gain.setTargetAtTime(wantMusic ? A.musicVol * 0.5 : 0, t, r);
    A.sfxGain.gain.setTargetAtTime(A.sfxOn ? A.sfxVol * SFX_GAIN : 0, t, 0.05);
    A.revSend.gain.setTargetAtTime(wantMusic ? 0.5 : 0.16, t, r);
  }

  /* -------------------------------------------------------------------- 乐器 */
  function padChord(when, notes, dur) {
    const ctx = A.ctx;
    notes.forEach((m, i) => {
      const f = hz(m);
      [-7, 7].forEach((det, k) => {
        const o = ctx.createOscillator();
        o.type = 'triangle';
        o.frequency.setValueAtTime(f, when);
        o.detune.setValueAtTime(det + rnd(-2, 2), when);

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(600 + i * 130 + k * 40, when);
        lp.Q.value = 0.4;

        const g = ctx.createGain();
        const peak = (i === 0 ? 0.27 : 0.17) * (k ? 0.72 : 1);
        // 3.5s 淡入 → 保持到 dur-2 → 4s 交叉淡出（与下一个和弦重叠）
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(peak, when + 3.5);
        g.gain.setValueAtTime(peak, when + dur - 2);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur + 4);

        o.connect(lp); lp.connect(g);
        g.connect(A.musicGain);
        const send = ctx.createGain(); send.gain.value = 0.45;
        g.connect(send); send.connect(A.revSend);

        o.start(when);
        o.stop(when + dur + 3);
        o.onended = () => { try { o.disconnect(); g.disconnect(); lp.disconnect(); send.disconnect(); } catch (e) {} };
      });
    });
  }

  function bell(when, midi) {
    const ctx = A.ctx;
    const f = hz(midi);
    [[1, 0.14, 3.4], [2.004, 0.045, 2.2], [3.01, 0.022, 1.6]].forEach(([mult, vol, dec]) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(f * mult, when);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, when);
      g.gain.exponentialRampToValueAtTime(vol, when + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, when + dec);
      o.connect(g);
      g.connect(A.musicGain);
      const send = ctx.createGain(); send.gain.value = 0.7;
      g.connect(send); send.connect(A.revSend);
      o.start(when); o.stop(when + dec + 0.1);
      o.onended = () => { try { o.disconnect(); g.disconnect(); send.disconnect(); } catch (e) {} };
    });
  }

  function waterBed() {
    const ctx = A.ctx;
    const src = ctx.createBufferSource();
    src.buffer = A._noise;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 420;
    bp.Q.value = 0.6;
    const g = ctx.createGain();
    g.gain.value = 0.017;
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.055;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.009;
    lfo.connect(lfoGain); lfoGain.connect(g.gain);
    src.connect(bp); bp.connect(g); g.connect(A.musicGain);
    const send = ctx.createGain(); send.gain.value = 0.25;
    g.connect(send); send.connect(A.revSend);
    src.start();
    lfo.start();
    A._bed = { src, lfo, g, bp, send };
  }

  /* ------------------------------------------------------------------ 调度器 */
  function schedule() {
    if (!A.ready || !A.started) return;
    const ctx = A.ctx;
    const now = ctx.currentTime;
    const horizon = now + 2.5;

    while (A._chordAt < horizon) {
      padChord(A._chordAt, CHORDS[A._chordIdx % CHORDS.length], CHORD_DUR);
      A._chordIdx++;
      A._chordAt += CHORD_DUR;
    }
    while (A._bellAt < horizon) {
      if (Math.random() < 0.55) {
        bell(A._bellAt, BELL_SCALE[Math.floor(Math.random() * BELL_SCALE.length)]);
      }
      A._bellAt += rnd(2.6, 5.6);
    }
  }

  function resync() {
    if (!A.ready) return;
    const now = A.ctx.currentTime;
    A._chordAt = now + 0.25;
    A._bellAt = now + 1.4;
  }

  A.startMusic = function () {
    if (!A.ensure()) return false;
    if (A.ctx.state === 'suspended') A.ctx.resume();
    if (!A.started) {
      A.started = true;
      resync();
      try { waterBed(); } catch (e) {}
      A.timer = setInterval(schedule, 700);
      schedule();
    }
    applyVolumes(1.2);
    return true;
  };

  A.stopMusic = function () {
    if (!A.ready) return;
    A.started = false;
    clearInterval(A.timer);
    A.timer = null;
    if (A._bed) {
      try { A._bed.src.stop(); A._bed.lfo.stop(); } catch (e) {}
      A._bed = null;
    }
    applyVolumes(0.5);
  };

  /* -------------------------------------------------------------------- 音效 */
  function tone(when, o) {
    const ctx = A.ctx;
    const osc = ctx.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f, when);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), when + (o.slide || o.dur));

    const g = ctx.createGain();
    const vol = o.vol === undefined ? 0.1 : o.vol;
    const atk = o.attack === undefined ? 0.006 : o.attack;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(vol, when + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, when + o.dur);

    let out = g;
    if (o.lp) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = o.lp;
      g.connect(lp); out = lp;
    }
    osc.connect(g);
    out.connect(A.sfxGain);
    if (o.rev) {
      const s = ctx.createGain(); s.gain.value = o.rev;
      out.connect(s); s.connect(A.revSend);
    }
    osc.start(when);
    osc.stop(when + o.dur + 0.06);
    A.voices++;
    osc.onended = () => {
      A.voices--;
      try { osc.disconnect(); g.disconnect(); } catch (e) {}
    };
  }

  function noiseBurst(when, o) {
    const ctx = A.ctx;
    const src = ctx.createBufferSource();
    src.buffer = A._noise;
    src.loop = true;
    src.playbackRate.value = o.rate || 1;
    const f = ctx.createBiquadFilter();
    f.type = o.filter || 'bandpass';
    f.frequency.setValueAtTime(o.f0 || 900, when);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(Math.max(30, o.f1), when + o.dur);
    f.Q.value = o.q === undefined ? 0.9 : o.q;
    const g = ctx.createGain();
    const vol = o.vol === undefined ? 0.06 : o.vol;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(vol, when + (o.attack || 0.008));
    g.gain.exponentialRampToValueAtTime(0.0001, when + o.dur);
    src.connect(f); f.connect(g); g.connect(A.sfxGain);
    const offset = Math.random() * 1.5;
    src.start(when, offset);
    src.stop(when + o.dur + 0.05);
    A.voices++;
    src.onended = () => {
      A.voices--;
      try { src.disconnect(); f.disconnect(); g.disconnect(); } catch (e) {}
    };
  }

  const SFX = {
    /* 按钮：一声短促的水泡音 */
    click(t) {
      tone(t, { f: 820, f1: 520, dur: 0.075, vol: 0.075, type: 'sine' });
      noiseBurst(t, { filter: 'highpass', f0: 3200, dur: 0.035, vol: 0.028, q: 0.7 });
    },
    /* 撒粮：鱼粮落水 */
    feed(t) {
      tone(t, { f: 1500, f1: 320, dur: 0.14, vol: 0.1, slide: 0.1 });
      noiseBurst(t, { filter: 'bandpass', f0: 900, f1: 260, dur: 0.12, vol: 0.05, q: 1.2 });
    },
    /* 鱼吃到了 */
    eat(t) {
      tone(t, { f: 640, f1: 300, dur: 0.08, vol: 0.055, type: 'sine' });
    },
    /* 金币入账 */
    coin(t) {
      tone(t, { f: 1046, dur: 0.22, vol: 0.055, rev: 0.25 });
      tone(t + 0.07, { f: 1568, dur: 0.3, vol: 0.04, rev: 0.3 });
    },
    /* 购买成功 */
    buy(t) {
      [659, 880, 1175].forEach((f, i) => {
        tone(t + i * 0.07, { f, dur: 0.24, vol: 0.05, rev: 0.2 });
      });
    },
    /* 换水 */
    water(t) {
      noiseBurst(t, { filter: 'bandpass', f0: 320, f1: 1900, dur: 0.75, vol: 0.11, q: 0.8, attack: 0.05 });
      tone(t + 0.05, { f: 300, f1: 620, dur: 0.5, vol: 0.03, type: 'sine' });
    },
    /* 清洁笔刷 */
    clean(t) {
      noiseBurst(t, { filter: 'highpass', f0: 1100, dur: 0.1, vol: 0.045, q: 0.6 });
    },
    /* 种下水草 */
    plant(t) {
      tone(t, { f: 320, f1: 170, dur: 0.16, vol: 0.07, type: 'triangle', lp: 900 });
      noiseBurst(t, { filter: 'lowpass', f0: 600, dur: 0.12, vol: 0.03 });
    },
    /* 操作失败 */
    error(t) {
      tone(t, { f: 196, f1: 150, dur: 0.2, vol: 0.075, type: 'triangle', lp: 700 });
    },
    /* 成长阶段提升 */
    levelup(t) {
      [523, 659, 784, 1047].forEach((f, i) => {
        tone(t + i * 0.085, { f, dur: 0.6, vol: 0.05, rev: 0.45 });
      });
    },
    /* 坏消息（鱼逃走） */
    bad(t) {
      tone(t, { f: 220, f1: 130, dur: 0.35, vol: 0.07, type: 'triangle', lp: 800 });
    },
    /* 繁殖：温柔的双音 */
    breed(t) {
      tone(t, { f: 659, dur: 0.5, vol: 0.05, attack: 0.06, rev: 0.4 });
      tone(t + 0.12, { f: 880, dur: 0.7, vol: 0.045, attack: 0.06, rev: 0.5 });
      noiseBurst(t, { filter: 'lowpass', f0: 700, dur: 0.3, vol: 0.02, attack: 0.08 });
    },
    /* 孵化：水泡破开 + 高音闪光 */
    hatch(t) {
      tone(t, { f: 330, f1: 980, dur: 0.26, vol: 0.08, slide: 0.2 });
      noiseBurst(t, { filter: 'bandpass', f0: 1500, f1: 520, dur: 0.16, vol: 0.045, q: 1.3 });
      tone(t + 0.16, { f: 1046, dur: 0.5, vol: 0.045, rev: 0.6 });
      tone(t + 0.24, { f: 1568, dur: 0.6, vol: 0.03, rev: 0.6 });
    },
    /* 交单：收银机三连音 */
    order(t) {
      [1046, 1318, 1568].forEach((f, i) => {
        tone(t + i * 0.06, { f, dur: 0.32, vol: 0.055, rev: 0.3 });
      });
      noiseBurst(t + 0.2, { filter: 'highpass', f0: 4200, dur: 0.18, vol: 0.02 });
    },
    /* 新订单：轻轻一声铃 */
    orderNew(t) {
      tone(t, { f: 880, dur: 0.45, vol: 0.045, rev: 0.5 });
      tone(t + 0.1, { f: 1175, dur: 0.55, vol: 0.035, rev: 0.5 });
    },
    /* 起名：木琴一声 */
    name(t) {
      tone(t, { f: 784, dur: 0.35, vol: 0.05, rev: 0.3 });
      tone(t + 0.07, { f: 1046, dur: 0.45, vol: 0.035 });
    },
    /* 送别：低沉的一声钟 */
    bye(t) {
      tone(t, { f: 220, dur: 1.5, vol: 0.07, attack: 0.03, type: 'triangle', lp: 600, rev: 0.6 });
      tone(t + 0.05, { f: 165, dur: 1.8, vol: 0.05, attack: 0.05, type: 'sine', lp: 500, rev: 0.7 });
    }
  };

  const MIN_GAP = {
    click: 0.045, feed: 0.05, eat: 0.08, clean: 0.07, coin: 0.4, buy: 0.1, plant: 0.05,
    error: 0.3, water: 0.5, levelup: 0.8, bad: 0.8,
    breed: 0.8, hatch: 0.3, order: 0.4, orderNew: 0.6, name: 0.3, bye: 0.8
  };

  A.play = function (name) {
    if (!A.ready || !A.sfxOn) return false;
    if (A.ctx.state === 'suspended') {
      try { A.ctx.resume(); } catch (e) { /* ignore */ }
    }
    const fn = SFX[name];
    if (!fn) return false;
    const now = A.ctx.currentTime;
    const gap = MIN_GAP[name] === undefined ? 0.02 : MIN_GAP[name];
    if (A.last[name] && now - A.last[name] < gap) return false;
    if (A.voices > 32) return false;
    A.last[name] = now;
    try { fn(now + 0.008); } catch (e) { return false; }
    return true;
  };

  /* -------------------------------------------------------------------- 开关 */
  A.isOn = function () { return A.musicOn || A.sfxOn; };

  A.toggle = function () {
    const on = A.isOn();
    A.musicOn = !on;
    A.sfxOn = !on;
    if (A.musicOn) {
      A.startMusic();
    } else {
      A.stopMusic();
    }
    applyVolumes();
    savePrefs();
    A.play('click');
    return A.isOn();
  };

  A.setMusic = function (on) {
    A.musicOn = !!on;
    if (A.musicOn) A.startMusic(); else A.stopMusic();
    applyVolumes();
    savePrefs();
  };

  A.setSfx = function (on) {
    A.sfxOn = !!on;
    applyVolumes();
    savePrefs();
    if (A.sfxOn) A.play('click');
  };

  /* --------------------------------------------------------------- 自动接线 */
  A.bindUI = function () {
    const kick = () => {
      if (!A.ready) A.ensure();
      if (A.ctx && A.ctx.state === 'suspended') {
        try { A.ctx.resume(); } catch (e) { /* ignore */ }
      }
      if (A.ready && !A.started && A.isOn()) A.startMusic();
    };
    // 第一次用户手势：创建音频上下文 + 淡入音乐
    // 多事件兜底：没有 PointerEvent 的老浏览器也能解锁
    ['pointerdown', 'touchstart', 'mousedown', 'keydown', 'click'].forEach(function (ev) {
      global.addEventListener(ev, kick, { once: true, capture: true });
    });

    // 所有按钮统一"点击音"
    document.addEventListener('pointerdown', function (e) {
      const el = e.target.closest ? e.target.closest('button, .item, .col-card') : null;
      if (!el || el.disabled) return;
      A.play('click');
    }, true);

    // 没有 PointerEvent 时用 click 补点击音（和 pointerdown 去重）
    document.addEventListener('click', function (e) {
      const el = e.target.closest ? e.target.closest('button, .item, .col-card') : null;
      if (!el || el.disabled) return;
      const t = A.ctx ? A.ctx.currentTime : 0;
      if (A.last.click && t - A.last.click < 0.12) return;
      A.play('click');
    }, true);

    // 保险：每个手势都尝试恢复（安卓 / 微信第一次 resume 常被拦截）
    function resume() {
      if (!A.ready) return;
      if (A.ctx.state === 'suspended' && A.isOn()) {
        try { A.ctx.resume(); } catch (e) { /* ignore */ }
      }
      if (!A.started && A.isOn()) A.startMusic();
    }
    document.addEventListener('pointerdown', resume, true);
    document.addEventListener('touchstart', resume, { capture: true, passive: true });
    document.addEventListener('mousedown', resume, true);

    // 切到后台时暂停，回来时继续（省电，也不会在后台白响）
    document.addEventListener('visibilitychange', function () {
      if (!A.ready) return;
      if (document.hidden) {
        if (A.ctx.state === 'running') A.ctx.suspend();
      } else if (A.isOn()) {
        A.ctx.resume().then(() => {
          if (A.started) resync();
        }).catch(() => {});
      }
    });
  };

  /* --------------------------------------------- 离线渲染（自检音乐不是静音） */
  A.renderOffline = function (seconds, opts) {
    if (typeof opts === 'boolean') opts = { keep: opts };
    opts = opts || {};
    const OAC = global.OfflineAudioContext || global.webkitOfflineAudioContext;
    if (!OAC) return Promise.resolve(null);
    const rate = 44100;
    const secs = seconds || 4;
    const oc = new OAC(2, Math.floor(rate * secs), rate);

    const mg = oc.createGain();
    mg.gain.value = 0.5 * A.musicVol;
    mg.connect(oc.destination);

    const sg = oc.createGain();
    sg.gain.value = A.sfxVol * SFX_GAIN;
    sg.connect(oc.destination);

    const conv = oc.createConvolver();
    conv.buffer = makeIR(oc, 2.6, 2.2);
    conv.connect(oc.destination);
    const send = oc.createGain();
    send.gain.value = 0.5;
    send.connect(conv);

    const saved = {
      ctx: A.ctx, musicGain: A.musicGain, revSend: A.revSend,
      noise: A._noise, sfxGain: A.sfxGain
    };
    A.ctx = oc; A.musicGain = mg; A.revSend = send;
    A._noise = makeNoiseBuffer(oc, 2); A.sfxGain = sg;
    try {
      if (opts.sfx) {
        if (SFX[opts.sfx]) SFX[opts.sfx](0.05);
      } else {
        padChord(0.05, CHORDS[0], 10);
        bell(0.5, 76);
        bell(1.6, 81);
        bell(2.9, 72);
      }
    } finally {
      A.ctx = saved.ctx; A.musicGain = saved.musicGain; A.revSend = saved.revSend;
      A._noise = saved.noise; A.sfxGain = saved.sfxGain;
    }

    return oc.startRendering().then(function (buf) {
      if (opts.keep) A._lastBuf = buf;
      let peak = 0, sum = 0, n = 0;
      for (let ch = 0; ch < buf.numberOfChannels; ch++) {
        const d = buf.getChannelData(ch);
        for (let i = 0; i < d.length; i++) {
          const v = d[i] < 0 ? -d[i] : d[i];
          if (v > peak) peak = v;
          sum += d[i] * d[i];
          n++;
        }
      }
      return { seconds: secs, peak: Math.round(peak * 10000) / 10000, rms: Math.round(Math.sqrt(sum / n) * 10000) / 10000 };
    });
  };

  A.diagnose = function () {
    return {
      supported: A.supported,
      ready: A.ready,
      state: A.ready ? A.ctx.state : 'none',
      started: A.started,
      musicOn: A.musicOn,
      sfxOn: A.sfxOn,
      voices: A.voices,
      gain: A.ready ? Math.round(A.musicGain.gain.value * 1000) / 1000 : 0
    };
  };

  AQ.Audio = A;
})(window);
