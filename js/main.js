// main.js — boot + game loop + input routing for arrow-pop-wechat.
// Plain JavaScript, no engine, no build step. Mirrors
// arrows-wechat-native/js/main.js: canvas from wx.createCanvas() on
// WeChat (or a <canvas> in the browser preview), frame loop with
// requestAnimationFrame, tap routing (buttons first, then slots /
// picker), progress save/load, interstitial every 3rd cleared level.
// No zoom/pan here — the board always fits the screen.

(function (root) {
  'use strict';

  var LevelData = (typeof require === 'function')
    ? require('./levelData.js')
    : root.LevelData;
  var Logic = (typeof require === 'function')
    ? require('./logic.js')
    : root.Logic;
  var Renderer = (typeof require === 'function')
    ? require('./renderer.js').Renderer
    : root.RendererModule.Renderer;
  var Leaderboard = (typeof require === 'function')
    ? require('./leaderboard.js')
    : root.Leaderboard;
  var WX = (typeof require === 'function')
    ? require('./wechat.js')
    : root.WeChat;

  // Only auto-boot where there is a runtime to draw on (WeChat or a
  // browser). Requiring this file from Node (e.g. for tests) does nothing.
  var hasRuntime = (typeof wx !== 'undefined') ||
    (typeof document !== 'undefined' && typeof window !== 'undefined');
  if (!hasRuntime) {
    if (typeof module !== 'undefined' && module.exports) {
      module.exports = { hasRuntime: false };
    }
    return;
  }

  // ---- canvas ----
  var info = WX.getSystemInfo();
  var W = info.windowWidth;
  var H = info.windowHeight;
  var DPR = info.pixelRatio || 1;
  var safeTop = info.safeArea ? info.safeArea.top : 0;
  var canvas;
  var ctx;
  if (typeof wx !== 'undefined' && wx.createCanvas) {
    canvas = wx.createCanvas();
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    ctx = canvas.getContext('2d');
  } else {
    canvas = document.createElement('canvas');
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    document.body.style.margin = '0';
    document.body.style.background = '#fdf6ec';
    document.body.appendChild(canvas);
    ctx = canvas.getContext('2d');
  }

  var renderer = new Renderer(ctx, W, H);
  renderer.safeTop = Math.max(safeTop || 0, 50);
  renderer.safeBottom = (info.safeArea && info.safeArea.bottom) || H;
  // Candy PNG sprites: '' in WeChat (project-root paths), '../' in the
  // browser preview (tools/preview.html). Sprites load async; until
  // one arrives the renderer draws the Canvas fallback shapes.
  renderer.loadSprites(typeof wx !== 'undefined' ? '' : '../');
  var progress = WX.loadProgress();
  if (!progress || typeof progress !== 'object') progress = { unlockedLevel: 1, stars: {}, scores: {} };
  if (!progress.stars || typeof progress.stars !== 'object') progress.stars = {};
  if (!progress.scores || typeof progress.scores !== 'object') progress.scores = {};
  if (typeof progress.unlockedLevel !== 'number') progress.unlockedLevel = 1;
  var clearedCount = 0;

  var screen = 'home'; // 'home' | 'settings' | 'select' | 'rules' | 'leaderboard' | 'clearedBoard' | 'play' | 'cleared' | 'failed'
  var game = null;      // Logic game state, or null outside play
  var currentLevelId = 1;
  var leaderboardBoard = null; // built when the leaderboard opens
  var lastStars = 0;
  var lastIsNewBest = false; // this clear beat the stored best for the level
  var stuckDismissed = false;
  var prevGameStatus = 'play';
  // When no rewarded-video ad unit is configured, each reward is free
  // once per level (SPEC.md: 免費送一次), not unlimited.
  var freeRewards = { hint: false, bow: false, slot: false };

  var homeRects = [];
  var selectRects = [];
  var leaderboardRects = [];
  var overlayRects = [];
  var slotRects = [];
  var pickRects = [];
  var barRects = [];
  var addSlotRect = null;

  // Position adapter for Logic.update / fireOnce: slot centres and
  // balloon centres in canvas (CSS) coordinates, from the renderer layout.
  function posAdapter() {
    var lay = renderer.layoutCache || renderer.layoutForLevel(game.level, game.slots.length);
    return {
      slotPos: function (i) { return renderer.slotPos(i, lay); },
      targetPos: function (b) { return renderer.targetPos(b, lay); },
    };
  }

  function inventoryLeft(g) {
    var n = 0;
    Object.keys(g.inventory).forEach(function (c) { n += g.inventory[c] || 0; });
    return n;
  }

  function startLevel(levelId) {
    var level = LevelData.levelById(currentLevelId);
    if (!level) return;
    currentLevelId = levelId;
    game = Logic.createGame(level);
    lastStars = 0;
    lastIsNewBest = false;
    stuckDismissed = false;
    prevGameStatus = 'play';
    freeRewards = { hint: false, bow: false, slot: false };
    screen = 'play';
    WX.hideBanner();
    WX.setupShare(levelId);
  }

  function showHome() {
    screen = 'home';
    game = null;
    WX.hideBanner();
  }

  function showSelect() {
    screen = 'select';
    game = null;
    WX.showBanner(); // banner only on the level-select screen
  }

  // Fake leaderboard (bots only, js/leaderboard.js): built fresh on
  // open, so the countdown is live and the week's bots are current.
  function showLeaderboard() {
    leaderboardBoard = Leaderboard.buildBoard(
      Leaderboard.totalScore(progress.scores), new Date());
    screen = 'leaderboard';
    game = null;
    WX.playTap();
  }

  function nextLevelId() {
    return Math.min(progress.unlockedLevel || 1, LevelData.LEVELS.length);
  }

  function onWin() {
    var stars = LevelData.starsForLevel(inventoryLeft(game), game.stuckEver);
    lastStars = stars;
    progress.unlockedLevel = Math.max(progress.unlockedLevel || 1, currentLevelId + 1);
    if (currentLevelId >= LevelData.LEVELS.length) {
      progress.unlockedLevel = LevelData.LEVELS.length;
    }
    progress.stars[currentLevelId] = Math.max(progress.stars[currentLevelId] || 0, stars);
    // New best? Compare BEFORE recording — first clear always counts.
    lastIsNewBest = Leaderboard.isNewBest(progress.scores, currentLevelId, game.score);
    // Best score per level: replaying worse never lowers it. The
    // leaderboard's 總分 is the sum of these bests.
    Leaderboard.recordScore(progress.scores, currentLevelId, game.score);
    WX.saveProgress(progress);
    clearedCount += 1;
    // Two-screen win flow (2026-12-10): the leaderboard comes FIRST
    // on EVERY level clear, built AFTER recordScore so the rank
    // already reflects the level just cleared; tapping anywhere on
    // it advances to the data screen ('cleared').
    leaderboardBoard = Leaderboard.buildBoard(
      Leaderboard.totalScore(progress.scores), new Date());
    screen = 'clearedBoard';
    WX.playClear();
    if (clearedCount % 3 === 0) WX.showInterstitial(); // every 3rd cleared level
  }

  function onFail() {
    screen = 'failed';
    WX.playFail();
  }

  // ---- rewarded grants (free once per level while no ad unit is set) ----
  function grantHint() {
    var t = Logic.hint(game);
    if (!t) { WX.toast('暂无可提示的爱心'); return; }
    return true;
  }

  function onHintButton() {
    if (!game) return;
    if (!WX.AD_UNITS.rewardedVideo) {
      if (freeRewards.hint) { WX.toast('本关免费提示已用过'); return; }
      if (!grantHint()) return;
      freeRewards.hint = true;
      WX.toast('提示（广告未配置，免费一次）：留意金色圈');
      return;
    }
    WX.showRewardedVideo().then(function (watched) {
      if (watched) {
        if (grantHint()) WX.toast('提示：留意金色圈');
      } else {
        WX.toast('看完广告才能获得提示');
      }
    });
  }

  function grantBow() {
    if (!game) return;
    var color = game.selected;
    if (!color) {
      var shootable = Logic.shootableTargets(game);
      color = shootable.length ? shootable[0].color
        : (Object.keys(game.inventory)[0] || 'red');
    }
    Logic.grantBow(game, color);
    WX.playTap();
  }

  function onAddBowButton() {
    if (!game) return;
    if (!WX.AD_UNITS.rewardedVideo) {
      if (freeRewards.bow) { WX.toast('本关免费 +弓 已用过'); return; }
      freeRewards.bow = true;
      grantBow();
      WX.toast('+1 弓（广告未配置，免费一次）');
      return;
    }
    WX.showRewardedVideo().then(function (watched) {
      if (watched) grantBow();
      else WX.toast('看完广告才能获得多一把弓');
    });
  }

  // +1 slot for this level only (2026-12-07): same reward flow as
  // hint / +bow — a completed rewarded view unlocks it; free once
  // per level while no ad unit is configured.
  function onAddSlotButton() {
    if (!game) return;
    if (game.extraSlotUnlocked) { WX.toast('本关已经加了一格'); return; }
    if (!WX.AD_UNITS.rewardedVideo) {
      if (freeRewards.slot) { WX.toast('本关免费加格已用过'); return; }
      if (!Logic.unlockExtraSlot(game)) return;
      freeRewards.slot = true;
      WX.toast('加多一格（广告未配置，免费一次）');
      return;
    }
    WX.showRewardedVideo().then(function (watched) {
      if (watched) {
        if (Logic.unlockExtraSlot(game)) WX.toast('加多一格！');
      } else {
        WX.toast('看完广告才能加多一格');
      }
    });
  }

  // ---- input ----
  function hit(rects, x, y) {
    for (var i = 0; i < rects.length; i++) {
      var r = rects[i];
      if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r.id;
    }
    return null;
  }

  function handleTap(x, y) {
    if (screen === 'home') {
      var h = hit(homeRects, x, y);
      if (h === 'play') startLevel(nextLevelId());
      else if (h === 'select') showSelect();
      else if (h === 'leaderboard') showLeaderboard();
      else if (h === 'rules') screen = 'rules';
      else if (h === 'settings') screen = 'settings';
      else if (h === 'sound') {
        var s = WX.loadSettings();
        s.sound = !s.sound;
        WX.saveSettings(s);
        if (s.sound) WX.playTap();
      }
      return;
    }
    if (screen === 'select') {
      var sel = hit(selectRects, x, y);
      if (sel === 'back') showHome();
      else if (sel && sel.indexOf('level:') === 0) {
        startLevel(parseInt(sel.slice(6), 10));
      }
      return;
    }
    if (screen === 'leaderboard') {
      // The whole board is a dead end: any tap (back chip or
      // anywhere else — the footer says 點擊返回) goes home.
      showHome();
      return;
    }
    if (screen === 'clearedBoard') {
      // Post-win leaderboard: ANY tap (繼續 footer, back chip, or
      // anywhere else) advances to the data screen — never home,
      // so the data screen is always reached after a win.
      screen = 'cleared';
      WX.playTap();
      return;
    }
    if (screen === 'rules') {
      var rl = hit(overlayRects, x, y);
      if (rl === 'rulesBack') screen = 'home';
      return;
    }
    if (screen === 'settings') {
      var sg = hit(overlayRects, x, y);
      if (sg === 'soundToggle') {
        var s2 = WX.loadSettings();
        s2.sound = !s2.sound;
        WX.saveSettings(s2);
        if (s2.sound) WX.playTap();
      } else if (sg === 'settingsBack') screen = 'home';
      return;
    }
    if (screen === 'cleared') {
      var cl = hit(overlayRects, x, y);
      if (cl === 'next') {
        var next = currentLevelId + 1;
        if (next <= LevelData.LEVELS.length) startLevel(next);
        else showSelect();
      } else if (cl === 'share') WX.shareLevel(currentLevelId);
      else if (cl === 'select') showSelect();
      return;
    }
    if (screen === 'failed') {
      var f = hit(overlayRects, x, y);
      if (f === 'restart') startLevel(currentLevelId);
      else if (f === 'select') showSelect();
      return;
    }
    // screen === 'play'
    if (!game) return;
    // Stuck overlay first: its buttons win over the board.
    if (game.status === 'stuck' && !stuckDismissed) {
      var st = hit(overlayRects, x, y);
      if (st === 'gotit') { stuckDismissed = true; return; }
      if (st === 'restart') { startLevel(currentLevelId); return; }
      return;
    }
    var p = hit(pickRects, x, y);
    if (p && p.indexOf('pick:') === 0) {
      var color = p.slice(5);
      // One tap places the bow straight into the first empty slot
      // (2026-12-07: no more tap-colour-then-tap-slot).
      if (Logic.placeBow(game, color) !== null) WX.playTap();
      else { WX.playBlocked(); WX.vibrateBlocked(); }
      return;
    }
    var sl = hit(slotRects, x, y);
    if (sl && sl.indexOf('slot:') === 0) {
      var res = Logic.tapSlot(game, parseInt(sl.slice(5), 10));
      if (res === 'placed') WX.playTap();
      else if (res === 'removed') WX.playTap();
      else { WX.playBlocked(); WX.vibrateBlocked(); }
      if (game.status === 'play') stuckDismissed = false;
      return;
    }
    if (addSlotRect && x >= addSlotRect.x && x <= addSlotRect.x + addSlotRect.w &&
        y >= addSlotRect.y && y <= addSlotRect.y + addSlotRect.h) {
      onAddSlotButton();
      return;
    }
    var b = hit(barRects, x, y);
    if (!b) return;
    if (b === 'home') showHome();
    else if (b === 'restart') startLevel(currentLevelId);
    else if (b === 'hint') onHintButton();
    else if (b === 'addbow') onAddBowButton();
  }

  var tapStart = null; // { id, x, y, t } — a tap that started on the canvas
  function onDown(id, x, y) {
    WX.unlockAudio();
    tapStart = { id: id, x: x, y: y, t: Date.now() };
  }
  function onMove(id, x, y) {
    if (tapStart && tapStart.id === id) {
      if (Math.hypot(x - tapStart.x, y - tapStart.y) > 10) tapStart = null;
    }
  }
  function onUp(id, x, y) {
    if (tapStart && tapStart.id === id) {
      if (Date.now() - tapStart.t < 500) handleTap(x, y);
      tapStart = null;
    }
  }

  if (typeof wx !== 'undefined' && wx.onTouchStart) {
    wx.onTouchStart(function (e) {
      for (var i = 0; i < e.touches.length; i++) {
        var t = e.touches[i];
        onDown(t.identifier, t.clientX, t.clientY);
      }
    });
    wx.onTouchMove(function (e) {
      for (var i = 0; i < e.changedTouches.length; i++) {
        var t = e.changedTouches[i];
        onMove(t.identifier, t.clientX, t.clientY);
      }
    });
    wx.onTouchEnd(function (e) {
      for (var i = 0; i < e.changedTouches.length; i++) {
        var t = e.changedTouches[i];
        onUp(t.identifier, t.clientX, t.clientY);
      }
    });
    wx.onTouchCancel(function (e) {
      for (var i = 0; i < e.changedTouches.length; i++) {
        if (tapStart && tapStart.id === e.changedTouches[i].identifier) tapStart = null;
      }
    });
  } else {
    var mouseDown = false;
    canvas.addEventListener('touchstart', function (e) {
      e.preventDefault();
      for (var i = 0; i < e.changedTouches.length; i++) {
        var t = e.changedTouches[i];
        onDown(t.identifier, t.clientX, t.clientY);
      }
    }, { passive: false });
    canvas.addEventListener('touchmove', function (e) {
      e.preventDefault();
      for (var i = 0; i < e.changedTouches.length; i++) {
        var t = e.changedTouches[i];
        onMove(t.identifier, t.clientX, t.clientY);
      }
    }, { passive: false });
    canvas.addEventListener('touchend', function (e) {
      for (var i = 0; i < e.changedTouches.length; i++) {
        var t = e.changedTouches[i];
        onUp(t.identifier, t.clientX, t.clientY);
      }
    });
    canvas.addEventListener('mousedown', function (e) { mouseDown = true; onDown('mouse', e.clientX, e.clientY); });
    canvas.addEventListener('mousemove', function (e) { if (mouseDown) onMove('mouse', e.clientX, e.clientY); });
    canvas.addEventListener('mouseup', function (e) { mouseDown = false; onUp('mouse', e.clientX, e.clientY); });
  }

  // ---- frame loop ----
  var lastT = Date.now();
  if (typeof wx !== 'undefined') {
    if (wx.onHide) wx.onHide(function () { lastT = Date.now(); });
    if (wx.onShow) wx.onShow(function () {
      lastT = Date.now();
      if (screen === 'select') WX.showBanner();
    });
  }
  var raf = (typeof requestAnimationFrame === 'function')
    ? requestAnimationFrame
    : function (cb) { setTimeout(function () { cb(Date.now()); }, 16); };

  function frame() {
    var now = Date.now();
    var dt = Math.min((now - lastT) / 1000, 0.1);
    lastT = now;
    renderer.timeMs = now;

    // Game tick: keep animating bursts and letting spent bows leave
    // even while the win / fail overlay is up, so nothing freezes
    // mid-animation behind the panel. Only the play screen advances
    // the win / fail transition itself.
    if (game && (screen === 'play' || screen === 'cleared' || screen === 'failed')) {
      var prevProj = game.projectiles.length;
      var hits = Logic.update(game, dt, posAdapter());
      if (game.projectiles.length > prevProj) {
        for (var pi = prevProj; pi < game.projectiles.length; pi++) {
          WX.playShoot(LevelData.COLORS[game.projectiles[pi].color].freq);
        }
      }
      hits.forEach(function (h) {
        WX.playPop(LevelData.COLORS[h.color].freq);
      });
      if (screen === 'play') {
        if (prevGameStatus !== 'stuck' && game.status === 'stuck') stuckDismissed = false;
        prevGameStatus = game.status;
        if (game.status === 'win') onWin();
        else if (game.status === 'fail') onFail();
      }
    }

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    homeRects = [];
    selectRects = [];
    leaderboardRects = [];
    overlayRects = [];
    slotRects = [];
    pickRects = [];
    barRects = [];
    addSlotRect = null;

    if (screen === 'home') {
      homeRects = renderer.drawHome(progress, nextLevelId(), WX.loadSettings().sound !== false);
    } else if (screen === 'select') {
      selectRects = renderer.drawLevelSelect(progress);
    } else if (screen === 'leaderboard') {
      if (leaderboardBoard) {
        // Keep the countdown live while the board is open.
        leaderboardBoard.countdown = Leaderboard.formatCountdown(
          leaderboardBoard.resetAt - Date.now());
        leaderboardRects = renderer.drawLeaderboard(leaderboardBoard);
      }
    } else if (screen === 'clearedBoard') {
      if (leaderboardBoard) {
        // Post-win board: same draw, continue-mode footer (點擊繼續);
        // any tap advances to the data screen (see handleTap).
        leaderboardBoard.countdown = Leaderboard.formatCountdown(
          leaderboardBoard.resetAt - Date.now());
        leaderboardRects = renderer.drawLeaderboard(leaderboardBoard, { continueMode: true });
      }
    } else if (screen === 'rules') {
      homeRects = renderer.drawHome(progress, nextLevelId(), WX.loadSettings().sound !== false);
      overlayRects = renderer.drawOverlay('规则', [
        '按下面一只颜色的弓，直接放上格',
        '弓会自动射最底行的同色爱心',
        '上面的爱心被下面挡住，射不到',
        '爆了最底行，上面的会掉下来补位',
        '每把弓有 5 支箭，打完自动离开',
        '大爱心占 2×2 格，数字是还要射的箭数',
        '看广告可以加多一格（每关一次）',
        '卡住了就按格子拿走一把弓',
      ], [{ id: 'rulesBack', label: '返回' }]);
    } else if (screen === 'settings') {
      homeRects = renderer.drawHome(progress, nextLevelId(), WX.loadSettings().sound !== false);
      var st = WX.loadSettings();
      overlayRects = renderer.drawOverlay('设置', ['音效开关'], [
        { id: 'soundToggle', label: '音效：' + (st.sound !== false ? '开' : '关') },
        { id: 'settingsBack', label: '返回' },
      ]);
    } else if (game) {
      var drawn = renderer.drawPlay(game);
      slotRects = drawn.slotRects;
      pickRects = drawn.pickRects;
      barRects = drawn.barRects;
      addSlotRect = drawn.addSlotRect || null;
      if (screen === 'cleared') {
        var nextId = currentLevelId + 1;
        var level = LevelData.levelById(currentLevelId);
        overlayRects = renderer.drawWinOverlay({
          levelId: currentLevelId,
          score: game.score,
          stars: lastStars,
          bowsLeft: inventoryLeft(game),
          popped: game.popped || 0,
          isNewBest: lastIsNewBest,
          wasStuck: game.stuckEver,
          percentile: Leaderboard.winPercentile(level, game.score),
          cheer: Leaderboard.encouragement(lastStars, lastIsNewBest, game.stuckEver, currentLevelId),
          buttons: [
            { id: 'next', label: nextId <= LevelData.LEVELS.length ? '下一关' : '完成' },
            { id: 'share', label: '分享' },
            { id: 'select', label: '选关' },
          ],
        });
      } else if (screen === 'failed') {
        overlayRects = renderer.drawOverlay(
          '弓用完了',
          ['还有爱心没爆', '重开再试一次'],
          [{ id: 'restart', label: '重开', primary: true }, { id: 'select', label: '选关' }]);
      } else if (game.status === 'stuck' && !stuckDismissed) {
        overlayRects = renderer.drawOverlay(
          '卡住了',
          ['格子里的弓，颜色不合最底行', '按格子拿走一把，再放一把合适颜色的'],
          [{ id: 'gotit', label: '知道了' }, { id: 'restart', label: '重开' }]);
      }
    }

    raf(frame);
  }

  WX.setupShare();
  raf(frame);

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { startLevel: startLevel, showHome: showHome, showSelect: showSelect };
  }
})(typeof window !== 'undefined' ? window : globalThis);
