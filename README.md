# 射箭消除 — 原生微信小遊戲版（無引擎）

Native WeChat mini-game version of the arrow-pop balloon shooter.
**No engine, no build step** — plain JavaScript + the WeChat Canvas API,
mirroring `arrows-wechat-native` (巨箭了又箭). Ported from the v6 web
prototype in `~/workspace/tank-pop-prototype/` (index.html + SPEC.md).

> **Repo:** the user created the empty GitHub repo
> `cho88hk/arrow-pop-wechat` on 2026-12-06. This shell was built
> locally only — **nothing has been pushed yet**. The main agent
> pushes it to that repo when the user says so.

## 玩法（一句）

下面揀一隻色嘅弓，撳 5 格其中一格放上去，弓自己每 0.65 秒射一支
同色箭，爆最底行嘅氣球。上面嘅氣球俾下面擋住，射唔到；大氣球佔
2×2 格，要射 6–20 箭。無排隊 — 下面幾多色任揀。

## 呢版會直接調用微信 API

All of them are plain `wx.*` calls in `js/wechat.js` (no engine wrapper):

| 用途 | 直接調用 |
|---|---|
| 獎勵影片（+1 把弓 / 提示） | `wx.createRewardedVideoAd` |
| 插屏廣告（每過 3 關） | `wx.createInterstitialAd` |
| 橫幅廣告（只在選關畫面） | `wx.createBannerAd` |
| 分享（分享關卡） | `wx.shareAppMessage`、`wx.showShareMenu` |
| 存檔（進度 / 設定） | `wx.setStorageSync` / `wx.getStorageSync` |
| 音效（合成短音，無音檔） | `wx.createWebAudioContext` |
| 提示 / 震動 | `wx.showToast` / `wx.showModal` / `wx.vibrateShort` |

Every call is guarded: when `wx` is undefined (browser preview) the
game falls back to in-memory storage and no-op ads, so it still runs.

**廣告單元 ID 沒有亂填**：`js/wechat.js` 的 `AD_UNITS` 三個都係空字串。
要去微信後台（流量主）攞到真 ID 先貼入去。未填之前，+1 把弓同提示
都會免費送一次（toast 會講明「廣告未配置，免費體驗」），填咗 ID 之
後兩個都要睇完激勵影片先有，遊戲本身唔會被廣告卡住。

## 畫面

- **主頁**：標題、開始遊戲（下一關未解鎖嘅關）、選關、規則、音效開關。
- **選關**：10 關格仔，鎖住嘅關灰色，過上一關先開下一關；每關顯示
  1–3 粒星。橫幅廣告只喺呢個畫面出現（無 ID 就唔出）。
- **遊玩**：HUD（關數 / 分數 / 剩低弓）、氣球板、5 格、下面揀色、
  底欄（主頁 / 重開 / 提示 / +弓）。
- **過關**：星數 + 下一關 / 分享 / 選關。**插屏廣告每過 3 關出一次**。
- **失敗**：弓用晒，仲有氣球剩 — 重開 / 選關。
- **卡住**：格入面嘅弓顏色唔啱最底行 — 撳格拎走一把，再放啱色嗰把。
  （按「知道了」可以收起提示，繼續拆弓。）

## 星數規則

- **3 粒星**：過關嗰陣仲有 ≥1 把弓剩低（未計格入面嗰啲）
- **2 粒星**：過關嗰陣弓用晒，但全程無卡住過
- **1 粒星**：過關之前卡住過至少一次

見 `js/levelData.js` `starsForLevel()`，同 `SPEC.md` 寫法一致。

## 關卡（10 關）

| 關 | 格 | 色 | 大氣球 HP |
|---|---|---|---|
| 1 | 4×3 | 2（紅藍） | — |
| 2 | 5×3 | 3（+綠） | — |
| 3 | 5×4 | 3 | — |
| 4 | 5×4 | 4（+黃） | 6 |
| 5 | 6×4 | 4 | 8 |
| 6 | 6×5 | 5（+紫） | 10 |
| 7 | 6×5 | 5 | 12 |
| 8 | 6×5 | 6（+橙） | 15 |
| 9 | 6×6 | 6 | 20（Boss） |
| 10 | 6×6 | 6 | 20（Boss） |

- 每把弓 3 支箭；每色弓數 = ceil（嗰色要射嘅總數 / 3）+ 1 把後備。
  總數 = 細氣球（每隻 1）+ 大氣球 HP（如果大氣球係嗰隻色）。
- 射箭動畫：支箭由格飛去目標約 0.2 秒，射中先爆，有擴散圈 + +10。
  箭飛緊嗰陣，目標會鎖住，唔會有第二把弓同時射同一個。

## 卡通可愛風

- 奶油底色 `#fdf6ec`，粉彩氣球，粗白邊，全部圓角。
- 氣球係畫出嚟嘅笑臉（兩點眼 + 微笑），唔係 emoji 文字；大氣球
  笑臉大啲，上面有血條 +「剩幾多箭」。
- 弓都係圓潤粗線畫，無寫實軍事、無血、無尖角。
- 音效係每隻色唔同音高嘅合成短音，無音檔。

## Open in WeChat DevTools

1. Open WeChat DevTools → Import → select `~/workspace/arrow-pop-wechat/`.
2. `project.config.json` has `"appid": ""` — use a **test appid** in
   DevTools, or fill in the real appid **after registering this game**
   as a NEW mini-program. Do NOT reuse 巨箭了又箭's appid.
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
  inventory formula, stuck detection, star rule, and auto-play of
  levels 1–10 to a win (seeded boards).

## Still NOT included

- **No GitHub push.** Files are local only; the empty repo
  `cho88hk/arrow-pop-wechat` is ready for the main agent to push to.
- **No appid, no ad unit IDs.** Fill `project.config.json` appid after
  registration; fill `js/wechat.js` `AD_UNITS` after creating ad units
  in the backend (流量主).
- **No registration / filing.** No WeChat account was created, no
  personal data entered. This is a NEW game: it needs its own
  mini-program account + filing, separate from 巨箭了又箭. Filing
  category: 休闲益智. Ad-only, no IAP.
- **No binary images.** All art is Canvas-drawn; there is nothing to
  download/commit separately (unlike Arrows' cat/heart PNG heads).

## Files

| Path | What |
|---|---|
| `game.json`, `game.js`, `project.config.json` | Mini-game entry + config (appid empty) |
| `js/levelData.js` | Colours, 10 levels, slots/ammo, inventory formula, star rule |
| `js/logic.js` | Pure game logic: board gen, bottommost rule, firing, stuck/win/fail |
| `js/renderer.js` | Canvas 2D: home / select / board / balloons / bows / overlays |
| `js/wechat.js` | Direct `wx.*` calls: ads, share, storage, synth sound, toast |
| `js/main.js` | Boot, frame loop, input routing, progress, interstitial |
| `tools/smoke-test.js` | Node verification |
| `tools/preview.html` | Dev-only browser preview (do not ship) |
| `SPEC.md` | Full spec |
