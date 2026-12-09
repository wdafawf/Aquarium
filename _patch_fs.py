import io

# ---------------- CSS：放置面板压成底部一条 ----------------
P = r"aquarium-mobile\style.css"
s = io.open(P, encoding="utf-8").read()

start = s.index("/* 放置面板 */")
end = s.index("/* ============================================================== 水草布置 */")
new_css = """/* 放置面板：底部一条，不再遮住鱼缸 */
body.placing #toolbar { display: none; }
body.placing #toasts { opacity: 0; pointer-events: none; transform: translateY(10px); }
body.placing #stage { padding-bottom: calc(var(--pp-h, 96px) + env(safe-area-inset-bottom)); }

.place-panel {
  position: fixed; left: 0; right: 0; bottom: 0;
  z-index: 150; display: none; flex-direction: column; gap: 6px;
  padding: 8px 12px calc(8px + env(safe-area-inset-bottom));
  background: rgba(6, 20, 28, .97);
  border-top: 1px solid rgba(111, 227, 255, .28);
  border-radius: 14px 14px 0 0;
  box-shadow: 0 -12px 30px rgba(0, 0, 0, .45);
  backdrop-filter: blur(12px);
}
.place-panel.on { display: flex; }
.pp-row { display: flex; align-items: center; gap: 8px; }
.pp-head { justify-content: flex-start; }
.pp-head #ppTitle { font-size: 13px; color: var(--ink); }
.pp-head #ppPct {
  margin-left: auto; font-size: 12px; color: var(--gold);
  font-variant-numeric: tabular-nums;
}
.pp-x {
  width: 34px; height: 30px; padding: 0; border-radius: 8px;
  border: 1px solid rgba(255, 123, 114, .35); background: rgba(60, 20, 20, .5);
  color: #ffb0a9; font-size: 13px; line-height: 1;
}
.pp-controls { gap: 8px; }
.pp-layers { display: flex; gap: 4px; flex: 0 0 auto; }
.pp-layers button {
  width: 58px; height: 36px; padding: 0; border-radius: 9px;
  border: 1px solid rgba(126, 205, 240, .18);
  background: rgba(10, 30, 42, .7); color: var(--muted); font-size: 12px;
}
.pp-layers button.on {
  border-color: rgba(255, 207, 107, .7);
  color: var(--gold); background: rgba(255, 207, 107, .12);
}
#ppRange { flex: 1; min-width: 70px; height: 34px; accent-color: #ffcf6b; }
.pp-place {
  flex: 0 0 auto; width: 82px; height: 40px; border-radius: 10px;
  border: 1px solid rgba(111, 227, 255, .5);
  background: linear-gradient(180deg, rgba(111, 227, 255, .26), rgba(111, 227, 255, .1));
  color: #eaffff; font-size: 14px; letter-spacing: 1px;
}
@media (max-width: 700px) {
  .pp-layers button { width: 48px; font-size: 11px; }
  .pp-place { width: 68px; font-size: 13px; }
}
html:fullscreen, html:-webkit-full-screen { background: #04121a; }
.ic-btn.on { border-color: rgba(255, 207, 107, .6); color: var(--gold); }

"""
s = s[:start] + new_css + s[end:]
io.open(P, "w", encoding="utf-8", newline="").write(s)
print("css panel ok")

# ---------------- JS ----------------
M = r"aquarium-mobile\js\main.js"
m = io.open(M, encoding="utf-8").read()

# 1) 拖动放置状态
a = "  let lastPlaceX = 0.5;           // 最后一次放置的横向位置\n"
b = a + "  let placingDrag = false;        // 手机上正在拖动放置\n"
assert m.count(a) == 1
m = m.replace(a, b)

# 2) 面板结构：单行紧凑
a2 = """    el.innerHTML =
      '<div class="pp-row pp-head"><b id="ppTitle">放置</b>' +
        '<button class="pp-x" data-pp="cancel">取消</button></div>' +
      '<div class="pp-row pp-layers">' +
        '<button data-pplayer="0">后景</button>' +
        '<button data-pplayer="1">中景</button>' +
        '<button data-pplayer="2">前景</button></div>' +
      '<div class="pp-row pp-size"><span>大小</span>' +
        '<input id="ppRange" type="range" min="0.8" max="2.4" step="0.05" value="1">' +
        '<b id="ppPct">100%</b></div>' +
      '<button class="pp-place" data-pp="place">放下</button>';"""
b2 = """    el.innerHTML =
      '<div class="pp-row pp-head"><b id="ppTitle">放置</b><b id="ppPct">100%</b>' +
        '<button class="pp-x" data-pp="cancel">✕</button></div>' +
      '<div class="pp-row pp-controls">' +
        '<div class="pp-layers">' +
          '<button data-pplayer="0">后景</button>' +
          '<button data-pplayer="1">中景</button>' +
          '<button data-pplayer="2">前景</button></div>' +
        '<input id="ppRange" type="range" min="0.8" max="2.4" step="0.05" value="1">' +
        '<button class="pp-place" data-pp="place">放下</button>' +
      '</div>';"""
assert m.count(a2) == 1
m = m.replace(a2, b2)

# 3) 面板高度写入 --pp-h（转向 / 键盘弹出时更新）
a3 = """    el.querySelector('#ppRange').addEventListener('input', e => {"""
b3 = """    window.addEventListener('resize', () => {
      if (el.classList.contains('on')) document.body.style.setProperty('--pp-h', el.offsetHeight + 'px');
    });

    el.querySelector('#ppRange').addEventListener('input', e => {"""
assert m.count(a3) == 1
m = m.replace(a3, b3)

a4 = """    el.querySelector('#ppPct').textContent = Math.round(placingScale * 100) + '%';
  }

  /* ------------------------------------------------------------------- 输入 */"""
b4 = """    el.querySelector('#ppPct').textContent = Math.round(placingScale * 100) + '%';
    requestAnimationFrame(() => {
      document.body.style.setProperty('--pp-h', el.offsetHeight + 'px');
    });
  }

  /* ------------------------------------------------------------------- 输入 */"""
assert m.count(a4) == 1
m = m.replace(a4, b4)

# 4) 触摸：拖动预览，松手才种下
a5 = """      if (AQ.UI.tool === 'plant' && (pendingPlantId || movingPlantUid)) {
        lastPlaceX = clamp(p.x / AQ.Render.W, 0.02, 0.98);
        placePlant(p.x, p.y);
        return;
      }"""
b5 = """      if (AQ.UI.tool === 'plant' && (pendingPlantId || movingPlantUid)) {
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
      }"""
assert m.count(a5) == 1
m = m.replace(a5, b5)

# 5) 松手时完成放置
a6 = """    function endPress(e) {
      if (press) {"""
b6 = """    function endPress(e) {
      if (placingDrag) {
        placingDrag = false;
        if (pendingPlantId || movingPlantUid) placePlant(lastPlaceX * AQ.Render.W, 0);
      }
      if (press) {"""
assert m.count(a6) == 1
m = m.replace(a6, b6)

# 6) pointercancel 不放置
a7 = """    tank.addEventListener('pointerup', endPress);
    tank.addEventListener('pointercancel', endPress);"""
b7 = """    tank.addEventListener('pointerup', endPress);
    tank.addEventListener('pointercancel', () => {
      placingDrag = false;
      if (press) { clearTimeout(press.timer); press = null; removePressRing(); }
      cleaning = false; feeding = false;
    });"""
assert m.count(a7) == 1
m = m.replace(a7, b7)

# 7) 全屏按钮
a8 = """    try { bindTank(); } catch (err) { bootFail('输入绑定', err); }"""
b8 = """    try { bindTank(); } catch (err) { bootFail('输入绑定', err); }

    // ---- 全屏 ----
    const fsBtn = document.getElementById('btnFull');
    function isFullscreen() {
      return !!(document.fullscreenElement || document.webkitFullscreenElement);
    }
    function syncFsBtn() {
      if (!fsBtn) return;
      const on = isFullscreen();
      fsBtn.textContent = on ? '⤡' : '⛶';
      fsBtn.classList.toggle('on', on);
      if (window.visualViewport) window.dispatchEvent(new Event('resize'));
    }
    function toggleFullscreen() {
      const el = document.documentElement;
      const p = isFullscreen()
        ? (document.exitFullscreen ? document.exitFullscreen()
          : document.webkitExitFullscreen ? document.webkitExitFullscreen() : null)
        : (el.requestFullscreen ? el.requestFullscreen({ navigationUI: 'hide' })
          : el.webkitRequestFullscreen ? el.webkitRequestFullscreen() : null);
      if (!p) {
        AQ.UI.toast('这个浏览器不支持自动全屏，可以点右上角菜单 →「添加到主屏幕」', 'warn');
        return;
      }
      Promise.resolve(p).then(() => {
        if (screen.orientation) {
          if (isFullscreen() && screen.orientation.lock) {
            screen.orientation.lock('landscape').catch(() => {});
          } else if (screen.orientation.unlock) {
            try { screen.orientation.unlock(); } catch (e) { /* ignore */ }
          }
        }
        setTimeout(syncFsBtn, 250);
      }).catch(() => {
        AQ.UI.toast('全屏被浏览器拦下了，点右上角菜单 →「添加到主屏幕」也可以', 'warn');
      });
    }
    if (fsBtn) fsBtn.addEventListener('click', toggleFullscreen);
    document.addEventListener('fullscreenchange', syncFsBtn);
    document.addEventListener('webkitfullscreenchange', syncFsBtn);
    syncFsBtn();

    if (isCoarse) {
      try {
        if (!sessionStorage.getItem('aq-fs-tip')) {
          sessionStorage.setItem('aq-fs-tip', '1');
          setTimeout(() => AQ.UI.toast('点右上角 <b>⛶</b> 可以全屏，隐藏浏览器地址栏', 'ok'), 6000);
        }
      } catch (e) { /* ignore */ }
    }"""
assert m.count(a8) == 1
m = m.replace(a8, b8)

io.open(M, "w", encoding="utf-8", newline="").write(m)
print("js panel + fullscreen ok")
