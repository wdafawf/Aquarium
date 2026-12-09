# YOUR AQUARIUM · 手机版（安卓 · 横屏）

这是鱼缸游戏的**独立手机版**，和电脑版（`aquarium-v2/`）完全分开，可以单独作为一个 GitHub 仓库部署。

- 目标平台：**安卓手机、横屏**（iOS 未适配）
- 打开方式：浏览器链接 / 添加到主屏幕（PWA）
- 玩法与电脑版一致：喂食、清洁、换水、买鱼买草、繁殖变异、订单、起名、记忆馆、自动喂食器

---

## 一、手机上怎么玩

| 操作 | 手机上的做法 |
| --- | --- |
| 撒鱼粮 | 点鱼缸空白处；按住拖动可以连撒 |
| 直接喂某条鱼 | 轻点那条鱼 |
| 看鱼的信息 / 起名 / 繁殖 / 放归 | **长按鱼 0.4 秒** → 底部弹出抽屉，按钮都在里面 |
| 移动水草 / 拔出 | **长按水草 0.4 秒** → 底部抽屉 |
| 买水草后放下去 | 买完会弹出底部面板：选 **后景 / 中景 / 前景**，拖滑杆调大小，点「放下」；也可以在鱼缸里点一下直接放 |
| 清洁缸底 | 点「清洁」，手指按住缸底拖动 |
| 换水 / 商店 / 订单 / 繁殖 / 图鉴 / 声音 | 底部工具栏和右上角按钮 |

- 长按的时候鱼身上会出现一个青色圆环，蓄满就弹出菜单。
- 鱼游走了也没关系：长按锁定的是**按下那一刻**的那条鱼。
- 手机端鱼缸是横屏比例（约 2.1:1），竖屏会提示「请横屏游玩」。

---

## 二、本地预览（不部署也能看）

手机和电脑连同一个 Wi-Fi，在电脑上进入本文件夹执行：

```powershell
python -m http.server 8000
```

然后手机浏览器打开 `http://<电脑的局域网 IP>:8000`（Windows 上用 `ipconfig` 查 IPv4 地址），并允许防火墙放行 8000 端口。

> 直接双击 `index.html` 也能玩，但 `file://` 下 Service Worker 不会注册，PWA / 离线能力不可用。

---

## 三、部署到 GitHub Pages（详细步骤）

### 1. 建仓库

1. 登录 GitHub → 右上角 **+** → **New repository**
2. Repository name 填 `aquarium`（可换）
3. 选 **Public**（免费版 Pages 要求公开仓库）
4. 不要勾选 README / .gitignore / license，直接 **Create repository**

### 2. 上传文件

1. 在空仓库页面点 **uploading an existing file**（或 Add file → Upload files）
2. 打开本文件夹（`aquarium-mobile`），**选中里面的所有文件和文件夹**
   （`index.html`、`style.css`、`sw.js`、`manifest.webmanifest`、`.nojekyll`、`js/`、`assets/`、`icons/`、`README.md`）
3. 拖进上传区域 —— **不要**把 `aquarium-mobile` 这个文件夹本身拖进去，否则站点会多一层子目录
4. 等文件列表加载完 → **Commit changes**

> `.nojekyll` 是隐藏文件；如果系统不显示隐藏文件，可以在网页上传后点 **Add file → Create new file**，文件名填 `.nojekyll`，内容留空，提交。

### 3. 开启 Pages

1. 仓库 → **Settings** → 左侧 **Pages**
2. **Source** 选 **Deploy from a branch**
3. **Branch** 选 `main`，目录选 **/ (root)** → **Save**
4. 等 1–5 分钟，页面顶部会出现网址：

```
https://<你的用户名>.github.io/aquarium/
```

这就是发给别人的链接，手机浏览器直接打开即可玩。

### 4. 添加到主屏幕（可选，体验最好）

安卓 Chrome 打开上面的链接 → 右上角菜单 → **添加到主屏幕 / 安装应用**。
安装后是全屏、横屏锁定、可离线打开（Service Worker 会缓存约 1.5MB 资源）。

### 5. 以后更新

- 网页上传：删掉旧文件再传新的，或在 GitHub Desktop 里提交
- `sw.js` 顶部的 `VERSION` 改成 `aq-mobile-v2`、`v3`……否则已安装的用户可能还在用旧缓存
- 更新后约 1 分钟生效；已安装的 PWA 关闭重开一次即可拿到新版

---

## 四、目录结构

```
aquarium-mobile/
├── index.html             页面骨架（含横屏提示、PWA 注册）
├── style.css              全部样式 + 手机端布局（长按环、抽屉、放置面板）
├── sw.js                  Service Worker（离线缓存，改版本号即可更新）
├── manifest.webmanifest   PWA 配置（横屏、图标、主题色）
├── .nojekyll              让 GitHub Pages 跳过 Jekyll
├── js/
│   ├── data.js            数值、鱼种、水草三层参数、订单/道具
│   ├── state.js           纯逻辑（每秒结算、繁殖、订单、存档）
│   ├── render.js          渲染 + 场景缩放 + 程序化水体背景
│   ├── audio.js           程序化音乐与音效
│   ├── ui.js              界面基础（HUD、商店、抽屉 API）
│   ├── ui2.js             订单 / 繁殖 / 起名 / 记忆馆 / 道具
│   └── main.js            启动、输入（长按 / 点击 / 拖动）、放置面板
├── assets/                鱼、水草、背景素材（WebP）
└── icons/                 PWA 图标 192/512/maskable
```

---

## 五、手机端做了哪些适配

- **长按 0.42 秒**：鱼 / 水草弹出底部抽屉（起名、繁殖、放归、移动、拔出）
- **轻点**：喂鱼 / 撒粮；长按结束后不会再误喂
- **放置面板**：后景 / 中景 / 前景 + 大小滑杆（各层上限不同），替代电脑端的滚轮 / Q / E
- **横屏专属布局**：HUD 压到 44px、工具栏 58px、安全区留白、`100dvh`
- **场景缩放**：横屏鱼缸只有约 280px 高，鱼和草按 `R.k`（约 0.42）整体缩小，保持和电脑版一样的比例
- **禁止误触**：`touch-action: none`、禁止长按系统菜单、禁双击缩放
- **PWA**：离线缓存、添加到主屏幕、安卓端锁定横屏

---

## 六、已知限制

- 只在安卓 Chrome / 微信内置浏览器测试过；iOS 未适配
- GitHub Pages 在国内访问速度不稳定，必要时可换 Cloudflare Pages 或自己的服务器
- 手机端没有「悬停信息卡」，信息都在长按抽屉里
- 存档在浏览器 `localStorage`，换浏览器 / 清缓存会丢
