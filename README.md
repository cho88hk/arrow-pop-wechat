# 丘比特心动箭 — 原生微信小遊戲版（無引擎）

Native WeChat mini-game version of the arrow-pop heart shooter.
**遊戲名：丘比特心动箭（簡稱 丘比特）**，2026-12-10 揀定。
**No engine, no build step** — plain JavaScript + the WeChat Canvas API,
mirroring `arrows-wechat-native` (巨箭了又箭). Ported from the v6 web
prototype in `~/workspace/tank-pop-prototype/` (index.html + SPEC.md).

> **Repo:** `cho88hk/arrow-pop-wechat` (branch `main`, created
> 2026-12-06; initial shell pushed as commit `3c1aac34`). Text-only
> source, no binary art assets.

## 玩法（一句）

下面撳一隻色嘅弓，直接放上格，弓自己每 0.65 秒射一支
同色箭，爆最底行嘅愛心。上面嘅愛心俾下面擋住，射唔到；大愛心佔
2×2 格，要射 6–20 箭。無排隊 — 下面幾多色任揀。

## 呢版會直接調用微信 API

All of them are plain `wx.*` calls in `js/wechat.js` (no engine wrapper):

| 用途 | 直接調用 |
|---|---|
| 獎勵影片（+1 把弓 / 提示 / 加多一格） | `wx.createRewardedVideoAd` |
| 插屏廣告（每過 3 關） | `wx.createInterstitialAd` |
| 橫幅廣告（只在選關畫面） | `wx.createBannerAd` |
| 分享（分享關卡） | `wx.shareAppMessage`、`wx.showShareMenu` |
| 存檔（進度 / 設定） | `wx.setStorageSync` / `wx.getStorageSync` |
| 音效（合成短音，無音檔） | `wx.createWebAudioContext` |
| 提示 / 震動 | `wx.showToast` / `wx.showModal` / `wx.vibrateShort` |

Every call is guarded: when `wx` is undefined (browser preview) the
game falls back to in-memory storage and no-op ads, so it still runs.

**廣告單元 ID 沒有亂填**：`js/wechat.js` 的 `AD_UNITS` 三個都係空字串。
要去微信後台（流量主）攞到真 ID 先貼入去。未填之前，+1 把弓、提示
同加多一格都會**每關免費送一次**（toast 會講明「廣告未配置，免費一次」），填咗 ID
之後三個都要睇完激勵影片先有，遊戲本身唔會被廣告卡住。

## 畫面

- **主頁**（柔和粉彩風，2026-12-10 改版）：薰衣草→粉紅→蜜桃漸變天 +
  柔雲 + 閃爍星星 + 飄浮細愛心、左上角設置齒輪、右上角總星數、粉→紫
  漸變大標題（柔紫幼邊）、柔粉紅大「開始遊戲」、選關 + 橙色規則
  （同一行）、音效開關。**無關卡預視**（用戶決定：主頁有開始遊戲，
  唔使預視關卡）。設置齒輪開一個細設置頁（音效開關）。
- **選關**：30 關格仔（5×6），鎖住嘅關灰色，過上一關先開下一關；每關顯示
  1–3 粒星。格仔大細會跟畫面縮放（390×844 係 62px，320×568 係 32px）。
  橫幅廣告只喺呢個畫面出現（無 ID 就唔出）。
- **遊玩**：柔和粉彩天、淺粉白愛心板、HUD（關數 / 分數 / 剩低愛心
  總數 / 箭袋 + 場上弓數）、4 格（格上面有柔粉紅「＋ 加一格」掣，睇
  廣告每關加多一格；每隻邱比特右上角有數字 badge，5→4→3→2→1；大愛心
  右上角一樣有數字 badge）、下面揀色（撳一下直接放上格）、底欄
  （主頁 / 重開 / 提示 / +弓）。第 9–13 關 7 行、14–16 關 8 行、17–19 關
  7 行 7 列、20–25 關 8 行、26–30 關 9 行，格仔會自動縮細
  （390 闊 ~50–60px，320 闊 7×9 板 ~19px）。
  愛心喺淺色板上面對比偏低，靠白色可射圈 + 深色邊 + 縫線圈認色。
  版面會避開 iPhone 底部安全區；平板會置中喺 560px 舞台，唔會拉到
  成個畫面咁闊。
- **遊戲入面所有字都係簡體中文**（2026-12-09，廣東話口語改做書面簡體）。
- **過關（兩個畫面，2026-12-10）**：(1) 過關先出**排行榜**（每關必出，已經計入啱啱嗰關嘅分，撳任何地方都係「繼續」去下一個畫面，唔會返主頁）；(2) 再出**數據畫面**：分數、爆咗幾多粒愛心、剩幾多把弓、係咪新紀錄、假百分比金色 pill（見下面）同一句打氣說話；掣係下一關 / 分享 / 選關。**插屏廣告每過 3 關出一次**。
- **失敗**：弓用晒，仲有愛心剩 — 重開 / 選關。
- **卡住**：格入面嘅弓顏色唔啱最底行 — 撳格拎走一把，再放啱色嗰把。
  （按「知道了」可以收起提示，繼續拆弓。）
- 一把弓嘅顏色喺盤面上完全清晒之後，嗰把弓會自己走，唔會白佔一個格。

## 星數規則

- **3 粒星**：過關嗰陣仲有 ≥1 把弓剩低（未計格入面嗰啲）
- **2 粒星**：過關嗰陣弓用晒，但全程無卡住過
- **1 粒星**：過關之前卡住過至少一次

見 `js/levelData.js` `starsForLevel()`，同 `SPEC.md` 寫法一致。

## 排行榜（假榜，bots only）

- **總分**：每關最好分數加埋（30 關打晒最高 42,910 分），打差咗唔會跌。
- **14 隻假 bot + 玩家**：名係 `Player` + 6 個隨機英數字，頭像係 6 色邱比特其中一隻。**無真人、無聯網、無 wx.login、無雲、無 open-data**，成隻 game 依然係單機。
- **絕對分梯級**：bot 分大約 2,000–42,000，按星期 seed 派。玩家由第 15 名開始爬，打得越多升得越高；去到頭 3 要大約 30,000+ 分。
- **每日浮動 ±2%，逢星期一 00:00 換新一批 bot 名 + 分**（玩家總分唔會洗）。
- **頭名橡筋**：玩家就算贏晒都永遠唔會係第 1，最高第 2，喺頭 3 附近上上落落。
- 畫面：粉→紫漸變「排行榜」標題、倒數 pill、頒獎台（第 1 中間最高金色、第 2 左薰衣草色、第 3 右蜜桃色）、第 4–10 行淺色卡；玩家第 11 名或之後，最底釘住自己嗰行（粉紅底，名顯示「你」，第 N 名 + 分）。主頁撳「排行榜」入，任何撳掣都返主頁；過關之後出嗰次係「繼續」模式，撳任何地方都去數據畫面。

## 過關數據畫面（2026-12-10）

過關第二個畫面，顯示啱啱嗰關嘅數據 + 打氣 + 假百分比：

- **數據**：分數、星數（1–3 粒大星）、爆咗幾多粒愛心、剩幾多把弓、係咪新紀錄（打贏舊最好分數先顯示「新纪录！」）。
- **打氣說話**：按實際結果分 4 檔，每檔 3 句、按（檔，關號）seed 揀，唔同關唔同句：3 星 + 新紀錄（慶祝）、3 星（讚）、2 星（鼓勵）、1 星 / 卡住過（支持，「卡住了也能过关，你真厉害！」嗰類）。
- **假百分比**（金色 pill，「分数比 97.3% 的玩家更高」）：計出嚟嘅假數字，唔係真人統計。公式見 `js/leaderboard.js` `winPercentile()`：滿分 = (格數 + 後備 + 大愛心血）× 10 + 40；百分比 = 80 + (分數 / 滿分）× 19.5 + 按關號 seed 嘅 ±1.5 浮動，夾喺 80.0–99.5 之間，一個小數位。同分數越高百分比越高，唔同關唔同 %（滿分成績：L1 95.9%、L10 97.5%、L30 99.5%）。

## 關卡（30 關）

| 關 | 格 | 色 | 大愛心 HP | 後備愛心 | 總數 |
|---|---|---|---|---|---|
| 1 | 4×3 | 2（紅藍） | — | 12 | 24 |
| 2 | 5×3 | 3（+綠） | — | 15 | 30 |
| 3 | 5×4 | 3 | — | 18 | 38 |
| 4 | 5×4 | 4（+黃） | 6 | 20 | 37 |
| 5 | 6×4 | 4 | 8 | 24 | 45 |
| 6 | 6×5 | 5（+紫） | 10 | 28 | 55 |
| 7 | 6×5 | 5 | 12 | 32 | 59 |
| 8 | 6×5 | 6（+橙） | 15 | 36 | 63 |
| 9 | 6×7 | 6 | 20（Boss） | 40 | 79 |
| 10 | 6×7 | 6 | 20（Boss） | 48 | 87 |
| 11 | 6×7 | 6 | 22 | 52 | 91 |
| 12 | 6×7 | 6 | 24 | 56 | 95 |
| 13 | 6×7 | 6 | 26 | 60 | 99 |
| 14 | 6×8 | 6 | 28 | 64 | 109 |
| 15 | 6×8 | 6 | 30 | 68 | 113 |
| 16 | 6×8 | 6 | 32 | 72 | 117 |
| 17 | 7×7 | 6 | 32 | 76 | 122 |
| 18 | 7×7 | 6 | 34 | 80 | 126 |
| 19 | 7×7 | 6 | 36 | 84 | 130 |
| 20 | 7×8 | 6 | 38 | 88 | 141 |
| 21 | 7×8 | 6 | 40 | 92 | 145 |
| 22 | 7×8 | 6 | 42 | 96 | 149 |
| 23 | 7×8 | 6 | 44 | 100 | 153 |
| 24 | 7×8 | 6 | 46 | 104 | 157 |
| 25 | 7×8 | 6 | 48 | 108 | 161 |
| 26 | 7×9 | 6 | 50 | 112 | 172 |
| 27 | 7×9 | 6 | 52 | 116 | 176 |
| 28 | 7×9 | 6 | 54 | 120 | 180 |
| 29 | 7×9 | 6 | 56 | 124 | 184 |
| 30 | 7×9 | 6 | 60（終極 Boss） | 128 | 188 |

L11–L30（2026-12-10 加）：顏色維持 6 色，板逐步加到 7×9，總星數上限 90。

- 每把弓 5 支箭（2026-12-09 由 3 改做 5，數字 badge 顯示）；每色弓數 = ceil（嗰色要射嘅總數 / 5）+ 1 把後備。
  總數 = 細愛心（每隻 1，枱面 + 後備）+ 大愛心 HP（如果大愛心係嗰隻色）。
- **補位（2026-12-06；2026-12-09 改做淨係由頂入）**：爆咗最底嗰粒，
  上面嘅愛心會跌落去補位，後備愛心由上面跌入嚟；大愛心下面嗰段
  永遠唔會由後備填返，嗰段吉出嚟之後大愛心就會一路沉落去。贏要
  枱面清晒 **加** 後備清晒；大愛心都有重力 — 下面兩直行無嘢頂住
  就會跌落去，上面嘅細愛心跟住滑落去補返佢後面（淨係一邊頂住就唔跌，
  另一邊會留一個窿喺大愛心下面）。
- 射箭動畫：支箭由格飛去目標約 0.2 秒，射中先爆，有擴散圈 + +10。
  箭飛緊嗰陣，目標會鎖住，唔會有第二把弓同時射同一個。

## 柔和粉彩風（Cupid，2026-12-10 改版，取代玩具貼紙風）

- 柔和粉彩（Soft Pastel）：淺色 + 柔邊 + 柔陰影，唔用粗邊、硬陰影、
  gloss 漸變。主頁同遊戲底都係薰衣草→粉紅→蜜桃漸變天
  （`#dcd5f6→#f9cfe3→#ffe6c8`）+ 柔雲 + 閃爍星星 + 飄浮細愛心，
  棋盤淺粉白（`#fff8fc`、柔粉邊 `#f4c8dc`），PLAY 柔粉紅 `#ff8fb2`。
  詳見 `docs/cupid-design.md`。
- 愛心顏色（糖果風高飽和鮮色，2026-12-06）：
  紅 `#ff3b47`、藍 `#2f7bff`、綠 `#2fd35a`、黃 `#ffc300`、
  紫 `#a55eff`、橙 `#ff8a00`。愛心本身係無面柔和粉彩心：淺色填色
  （主色向白混 78%）+ 深色實邊 + 主色虛線縫線圈 + 白色光澤。
- 目標係**愛心**，射手係**邱比特**（水彩風小天使，AI 生成，6 隻淨係
  頭髮色 + 弓色唔同；格入面按闊度 fit，畫出嚟細過舊弓係預期之內）。
  愛心 / 邱比特 / 箭係 **PNG 圖**（`images/`，透明底；12 張新圖
  `heart-*` / `cupid-*` × 6 色，`tools/generate-hearts.py` +
  `tools/slice-cupids.py` 生成，`tools/qa-assets.py` 驗過 42/42）；
  飛箭繼續用舊 `arrow-*.png`。未 load 到或者檔案唔見嗰陣，畫布舊畫法
  會頂住，遊戲唔會爛。大愛心同每隻邱比特右上角有細圓數字 badge
  （淨係得數字，冇字）— 大愛心顯示仲要幾多箭，邱比特顯示仲剩幾多支箭。
  舊嘅 18 張糖果 PNG（`balloon-*` / `bow-*`）仲留喺 `images/` 入面，
  但已經無 load、唔再用。
- 無寫實軍事、無血、無尖角。
- 音效係每隻色唔同音高嘅合成短音，無音檔。

## Open in WeChat DevTools

1. Open WeChat DevTools → Import → select `~/workspace/arrow-pop-wechat/`.
2. `project.config.json` now uses the **sandbox game account**
   `wxc4f48ce873e95f35` for local development. It is a mini-game account,
   so the simulator can boot `game.js` / `game.json`. After registering
   this game as a NEW mini-program, replace it with the real appid.
   Do NOT reuse 巨箭了又箭's appid, and do not point it at the
   mini-program sandbox account `wx3d417ee32619e15d` (that one expects
   `app.js` / `app.json` and fails with "app.json is not found").
3. The game starts on the **home screen**. Tap 開始遊戲 to play the
   next unlocked level.
4. No build step: DevTools runs `game.js` directly. `tools/preview.html`
   is dev-only — do not ship it in the mini-game package (it is already
   in `packOptions.ignore`).

## Browser preview (no DevTools needed)

```sh
cd ~/workspace/arrow-pop-wechat
python3 -m http.server 8000
# open http://localhost:8000/tools/preview.html
```

Mouse click = tap. Ads/share fall back to toasts in the browser.

## Verify

- `node --check` on every `js/*.js` file — passes.
- `node tools/smoke-test.js` — levels, bottommost rule, big balloons,
  inventory formula, stuck detection (including 0-ammo bows), bows
  leaving via `update(dt)` (no `setTimeout`), exhausted-colour
  auto-leave, star rule, responsive layout on phone/tablet sizes, and
  auto-play of levels 1–10 to a win (seeded boards).
- `python3 tools/qa-assets.py` — 42/42 PNG sprites pass (RGBA, size,
  <50KB, real transparent corners, dominant colour = palette).
- Headless boot test (fake DOM/canvas): home → tap 開始遊戲 → play
  screen, settings gear → sound toggle → back, all with no exceptions;
  with `images/` renamed away the Canvas fallback still draws.
- WeChat DevTools (sandbox game account): home → play → place bows →
  arrows fly and pop → stuck overlay → win overlay with 3 drawn stars.
  Checked via the wechat-devtools MCP simulator.

## Still NOT included

- **GitHub:** `cho88hk/arrow-pop-wechat` (branch `main`). Text files
  are pushed by Muse; the 12 new PNG sprites (`heart-*` / `cupid-*`)
  are binary and must be committed from VS Code by the user (see above).
  The old 18 candy PNGs stay on disk unused — they are NOT deleted
  (snapshot push cannot delete files).
- **No appid for production, no ad unit IDs.** `project.config.json` uses
  the sandbox **game** appid for local DevTools runs; fill in the real
  appid after registration. Fill `js/wechat.js` `AD_UNITS` after creating
  ad units in the backend (流量主).
- **No registration / filing.** No WeChat account was created, no
  personal data entered. This is a NEW game: it needs its own
  mini-program account + filing, separate from 巨箭了又箭. Filing
  category: 休闲益智. Ad-only, no IAP.
- **PNG sprites are binary and Muse cannot push them.** The 12 new
  sprites in `images/` (`heart-*` / `cupid-*`, plus `docs/`,
  `tools/generate-hearts.py`, `tools/slice-cupids.py`,
  `tools/qa-assets.py`) are local only — the user must commit
  `images/*.png` from VS Code, exactly as with Arrows' cat/heart PNG
  heads. The 3 preview mockups (`images/*-mockup.png`,
  `images/contact-sheet.png`) are in `packOptions.ignore` and are
  never uploaded to WeChat.

## Files

| Path | What |
|---|---|
| `game.json`, `game.js`, `project.config.json` | Mini-game entry + config (sandbox game appid for local DevTools) |
| `images/` | 12 new PNG sprites (heart/cupid × 6 colours) + old 18 candy PNGs (balloon/arrow/bow, unused) + 3 preview mockups (ignored on upload) |
| `js/levelData.js` | Colours, 30 levels, slots/ammo, inventory formula, star rule |
| `js/leaderboard.js` | Fake leaderboard: 14 seeded bots + player, absolute score ladder, Monday reset, top-place rubber-band (player never #1) |
| `js/logic.js` | Pure game logic: board gen, bottommost rule, firing, stuck/win/fail |
| `js/renderer.js` | Canvas 2D: home / select / board / hearts / Cupids / overlays |
| `js/wechat.js` | Direct `wx.*` calls: ads, share, storage, synth sound, toast |
| `js/main.js` | Boot, frame loop, input routing, progress, interstitial |
| `tools/smoke-test.js` | Node verification |
| `tools/preview.html` | Dev-only browser preview (do not ship) |
| `SPEC.md` | Full spec |
