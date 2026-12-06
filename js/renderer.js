// renderer.js — Canvas 2D drawing for arrow-pop-wechat.
// Cartoon cute style (user's words: 卡通可愛風): pastel palette,
// cream background, thick white outlines, rounded corners everywhere,
// chubby balloons with smiley faces (drawn, no emoji text), chubby
// bows, big friendly buttons. No realistic military, no blood.
// All drawing is pure Canvas 2D; no image files are needed.
// Returns rect lists ({id,x,y,w,h}) so main.js can route taps.

(function (root) {
  'use strict';

  var LevelData = (typeof require === 'function')
    ? require('./levelData.js')
    : root.LevelData;
  var Logic = (typeof require === 'function')
    ? require('./logic.js')
    : root.Logic;

  var BG = '#fdf6ec';
  var PANEL = '#fffdf6';
  var INK = '#5b4a35';
  var MUTED = '#a08b74';
  var LINE = '#f0d9b5';

  function Renderer(ctx, W, H) {
    this.ctx = ctx;
    this.W = W;
    this.H = H;
    this.safeTop = 50;
    this.layoutCache = null;
  }

  Renderer.prototype.roundRect = function (x, y, w, h, r) {
    var c = this.ctx;
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  };

  Renderer.prototype.button = function (x, y, w, h, label, opts) {
    var c = this.ctx;
    opts = opts || {};
    c.fillStyle = opts.bg || '#ffffff';
    c.strokeStyle = opts.border || LINE;
    c.lineWidth = opts.selected ? 3 : 2;
    this.roundRect(x, y, w, h, 16);
    c.fill(); c.stroke(); c.lineWidth = 1;
    c.fillStyle = opts.color || INK;
    c.font = 'bold ' + (opts.font || 16) + 'px sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(label, x + w / 2, y + h / 2 + 1);
    c.textBaseline = 'alphabetic';
  };

  // Layout for a play level. Same numbers are used by main.js tap
  // routing (via layoutForLevel) and by the draw code, so they agree.
  Renderer.prototype.layoutForLevel = function (level) {
    var W = this.W, H = this.H;
    var availH = H - this.safeTop - 78 - 18 - 64 - 80 - 64 - 76;
    var cell = Math.min((W - 32) / level.cols, availH / level.rows, 58);
    if (cell < 34) cell = 34;
    var boardW = cell * level.cols;
    var boardX = (W - boardW) / 2;
    var boardY = this.safeTop + 78;
    var slotsY = boardY + cell * level.rows + 24;
    var slotW = (W - 32) / LevelData.SLOTS;
    var pickY = slotsY + 84;
    var pickW = (W - 32) / level.colors.length;
    var barY = H - 64;
    var lay = {
      cell: cell, boardX: boardX, boardY: boardY,
      slotsY: slotsY, slotW: slotW, slotH: 64,
      pickY: pickY, pickW: pickW, pickH: 64,
      barY: barY, barH: 48,
    };
    this.layoutCache = lay;
    return lay;
  };

  Renderer.prototype.slotPos = function (i, lay) {
    return { x: 16 + i * lay.slotW + lay.slotW / 2, y: lay.slotsY + 32 };
  };
  Renderer.prototype.targetPos = function (b, lay) {
    return {
      x: lay.boardX + (b.x + b.w / 2) * lay.cell,
      y: lay.boardY + (b.y + b.h / 2) * lay.cell,
    };
  };

  Renderer.prototype.clear = function () {
    var c = this.ctx;
    c.fillStyle = BG;
    c.fillRect(0, 0, this.W, this.H);
  };

  // Smiley face inside a balloon: two dot eyes + a smile arc.
  Renderer.prototype.smiley = function (cx, cy, r, big) {
    var c = this.ctx;
    var er = big ? r * 0.11 : r * 0.13;
    c.fillStyle = '#5b4a35';
    c.beginPath(); c.arc(cx - r * 0.32, cy - r * 0.12, er, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(cx + r * 0.32, cy - r * 0.12, er, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#5b4a35';
    c.lineWidth = big ? 3 : 2;
    c.beginPath(); c.arc(cx, cy + r * 0.08, r * 0.38, 0.15 * Math.PI, 0.85 * Math.PI); c.stroke();
    c.lineWidth = 1;
  };

  Renderer.prototype.drawBalloon = function (b, lay, shootable, hinted) {
    var c = this.ctx;
    var cx = lay.boardX + (b.x + b.w / 2) * lay.cell;
    var cy = lay.boardY + (b.y + b.h / 2) * lay.cell;
    var col = LevelData.COLORS[b.color];
    c.globalAlpha = shootable ? 1 : 0.45;
    if (b.type === 'big') {
      var r = lay.cell * 0.92;
      // string
      c.strokeStyle = '#d8cbb8'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(cx, cy + r); c.lineTo(cx, cy + r + 14); c.stroke();
      c.lineWidth = 1;
      c.fillStyle = col.main;
      c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(255,255,255,.55)';
      c.beginPath(); c.arc(cx - r * 0.3, cy - r * 0.3, r * 0.2, 0, Math.PI * 2); c.fill();
      if (shootable || hinted) {
        c.strokeStyle = hinted ? '#ffd54f' : '#ffffff';
        c.lineWidth = 4;
        c.beginPath(); c.arc(cx, cy, r + 3, 0, Math.PI * 2); c.stroke();
        c.lineWidth = 1;
      }
      this.smiley(cx, cy - r * 0.08, r, true);
      c.fillStyle = '#5b4a35';
      c.font = 'bold 15px sans-serif'; c.textAlign = 'center';
      c.fillText(b.hp + ' 箭', cx, cy + r * 0.62);
      // HP bar above the balloon
      c.fillStyle = 'rgba(0,0,0,.22)';
      this.roundRect(cx - r, cy - r - 14, r * 2, 8, 4); c.fill();
      c.fillStyle = '#ffffff';
      this.roundRect(cx - r, cy - r - 14, r * 2 * (b.hp / b.maxHp), 8, 4); c.fill();
    } else {
      var sr = lay.cell * 0.36;
      c.strokeStyle = '#d8cbb8'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(cx, cy + sr); c.lineTo(cx, cy + sr + 12); c.stroke();
      c.lineWidth = 1;
      c.fillStyle = col.main;
      c.beginPath(); c.arc(cx, cy, sr, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(255,255,255,.55)';
      c.beginPath(); c.arc(cx - sr * 0.3, cy - sr * 0.3, sr * 0.22, 0, Math.PI * 2); c.fill();
      if (shootable || hinted) {
        c.strokeStyle = hinted ? '#ffd54f' : '#ffffff';
        c.lineWidth = 3;
        c.beginPath(); c.arc(cx, cy, sr + 2, 0, Math.PI * 2); c.stroke();
        c.lineWidth = 1;
      }
      this.smiley(cx, cy, sr, false);
    }
    c.globalAlpha = 1;
  };

  Renderer.prototype.drawBow = function (x, y, w, h, color, ammo) {
    var c = this.ctx;
    var col = LevelData.COLORS[color];
    c.strokeStyle = col.dark; c.lineWidth = 3;
    c.beginPath(); c.arc(x + w * 0.28, y + h / 2, h * 0.38, -1.1, 1.1); c.stroke();
    c.lineWidth = 1;
    c.strokeStyle = '#b8a88f';
    c.beginPath(); c.moveTo(x + w * 0.28, y + h * 0.14); c.lineTo(x + w * 0.28, y + h * 0.86); c.stroke();
    c.strokeStyle = col.dark; c.lineWidth = 2;
    c.beginPath(); c.moveTo(x + w * 0.3, y + h / 2); c.lineTo(x + w * 0.88, y + h / 2); c.stroke();
    c.lineWidth = 1;
    c.fillStyle = col.dark;
    c.beginPath(); c.moveTo(x + w * 0.88, y + h / 2 - 6); c.lineTo(x + w * 0.98, y + h / 2); c.lineTo(x + w * 0.88, y + h / 2 + 6); c.closePath(); c.fill();
    if (ammo !== undefined && ammo !== null) {
      c.fillStyle = INK; c.font = 'bold 11px sans-serif'; c.textAlign = 'center';
      c.fillText('×' + ammo + '箭', x + w / 2, y + h - 4);
    }
  };

  // ---- screens ----
  Renderer.prototype.drawHome = function (progress, nextLevelId, soundOn) {
    var c = this.ctx, W = this.W, H = this.H;
    this.clear();
    // decorative balloons
    var deco = [
      { x: W * 0.16, y: this.safeTop + 52, color: 'red', r: 30 },
      { x: W * 0.84, y: this.safeTop + 44, color: 'blue', r: 26 },
      { x: W * 0.5, y: this.safeTop + 26, color: 'yellow', r: 22 },
    ];
    deco.forEach(function (d) {
      var col = LevelData.COLORS[d.color];
      c.fillStyle = col.main;
      c.beginPath(); c.arc(d.x, d.y, d.r, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(255,255,255,.5)';
      c.beginPath(); c.arc(d.x - d.r * 0.3, d.y - d.r * 0.3, d.r * 0.2, 0, Math.PI * 2); c.fill();
    });
    var cardY = this.safeTop + 96;
    c.fillStyle = PANEL; c.strokeStyle = LINE; c.lineWidth = 2;
    this.roundRect(24, cardY, W - 48, 250, 24); c.fill(); c.stroke(); c.lineWidth = 1;
    c.fillStyle = INK; c.font = 'bold 40px sans-serif'; c.textAlign = 'center';
    c.fillText('🏹 射箭消除', W / 2, cardY + 72);
    c.fillStyle = MUTED; c.font = '15px sans-serif';
    c.fillText('撳色 · 放弓 · 箭自己射爆氣球', W / 2, cardY + 108);
    c.fillText('只射最底行 · 大氣球要射好多箭', W / 2, cardY + 134);
    var stars = LevelData.totalStars(progress.stars);
    c.fillStyle = '#f5a623'; c.font = 'bold 18px sans-serif';
    c.fillText('★ ' + stars + ' / 30', W / 2, cardY + 172);
    c.fillStyle = MUTED; c.font = '13px sans-serif';
    c.fillText('10 關 · 越嚟越多色 · 無排隊', W / 2, cardY + 202);

    var rects = [];
    var bw = 220, bx = (W - bw) / 2;
    var y = cardY + 250 + 26;
    this.button(bx, y, bw, 56, '▶ 開始遊戲', { bg: '#ff8a80', color: '#ffffff', border: '#e57373', font: 19 });
    rects.push({ id: 'play', x: bx, y: y, w: bw, h: 56 });
    y += 68;
    this.button(bx, y, bw, 48, '選關', {});
    rects.push({ id: 'select', x: bx, y: y, w: bw, h: 48 });
    y += 60;
    this.button(bx, y, bw, 48, '規則', { bg: '#ffe082', border: '#ffd54f' });
    rects.push({ id: 'rules', x: bx, y: y, w: bw, h: 48 });
    y += 60;
    this.button(bx, y, bw, 48, '音效：' + (soundOn ? '開' : '關'), {});
    rects.push({ id: 'sound', x: bx, y: y, w: bw, h: 48 });
    c.fillStyle = MUTED; c.font = '12px sans-serif'; c.textAlign = 'center';
    c.fillText('休閒益智 · 廣告只係激勵影片，唔會中途彈出', W / 2, H - 24);
    return rects;
  };

  Renderer.prototype.drawLevelSelect = function (progress) {
    var c = this.ctx, W = this.W;
    this.clear();
    c.fillStyle = INK; c.font = 'bold 24px sans-serif'; c.textAlign = 'center';
    c.fillText('選關', W / 2, this.safeTop + 36);
    c.fillStyle = MUTED; c.font = '13px sans-serif';
    c.fillText('過上一關，先開下一關', W / 2, this.safeTop + 62);
    var rects = [];
    var cols = 5, size = 58, gap = 12;
    var gridW = cols * size + (cols - 1) * gap;
    var x0 = (W - gridW) / 2, y0 = this.safeTop + 92;
    for (var i = 0; i < LevelData.LEVELS.length; i++) {
      var lv = LevelData.LEVELS[i];
      var col = i % cols, row = Math.floor(i / cols);
      var x = x0 + col * (size + gap), y = y0 + row * (size + gap + 22);
      var unlocked = lv.id <= (progress.unlockedLevel || 1);
      var stars = (progress.stars && progress.stars[lv.id]) || 0;
      c.fillStyle = unlocked ? '#ffffff' : '#efe8da';
      c.strokeStyle = unlocked ? LINE : '#e0d6c2'; c.lineWidth = 2;
      this.roundRect(x, y, size, size, 16); c.fill(); c.stroke(); c.lineWidth = 1;
      c.fillStyle = unlocked ? INK : '#b8a88f';
      c.font = 'bold 22px sans-serif'; c.textAlign = 'center';
      c.fillText(unlocked ? String(lv.id) : '🔒', x + size / 2, y + size / 2 + 8);
      c.fillStyle = '#f5a623'; c.font = '13px sans-serif';
      var s = '';
      for (var k = 0; k < stars; k++) s += '★';
      for (var k2 = stars; k2 < 3; k2++) s += '☆';
      c.fillText(s, x + size / 2, y + size + 16);
      if (unlocked) rects.push({ id: 'level:' + lv.id, x: x, y: y, w: size, h: size });
    }
    var bw = 180, bx = (W - bw) / 2, by = y0 + 2 * (size + gap + 22) + 30;
    this.button(bx, by, bw, 48, '返回主頁', {});
    rects.push({ id: 'back', x: bx, y: by, w: bw, h: 48 });
    return rects;
  };

  Renderer.prototype.drawHUD = function (levelId, score, bowsLeft) {
    var c = this.ctx, W = this.W;
    c.fillStyle = INK; c.font = 'bold 18px sans-serif'; c.textAlign = 'left';
    c.fillText('第 ' + levelId + ' 關', 16, this.safeTop + 22);
    c.textAlign = 'right';
    c.fillText('分數 ' + score, W - 16, this.safeTop + 22);
    c.textAlign = 'left';
    c.fillStyle = MUTED; c.font = '13px sans-serif';
    c.fillText('剩低弓：' + bowsLeft + ' 把', 16, this.safeTop + 46);
  };

  // Play screen: board + slots + picker + bottom buttons.
  // Returns { slotRects, pickRects, barRects } for tap routing.
  Renderer.prototype.drawPlay = function (game) {
    var c = this.ctx, W = this.W;
    var lay = this.layoutForLevel(game.level);
    this.clear();
    this.drawHUD(game.level.id, game.score, Logic.bowsLeft(game));
    c.fillStyle = MUTED; c.font = '13px sans-serif'; c.textAlign = 'left';
    c.fillText(game.msg, 16, this.safeTop + 66);

    // balloons
    var self = this;
    game.board.forEach(function (b) {
      if (!b.alive) return;
      var shootable = Logic.isShootable(game, b);
      var hinted = game.hintTarget === b;
      self.drawBalloon(b, lay, shootable, hinted);
    });

    // floating +10 labels
    game.pops.forEach(function (p) {
      var cx = lay.boardX + (p.x + p.w / 2) * lay.cell;
      var cy = lay.boardY + (p.y + p.h / 2) * lay.cell;
      c.globalAlpha = 1 - p.t;
      c.fillStyle = LevelData.COLORS[p.color].dark;
      c.font = 'bold 16px sans-serif'; c.textAlign = 'center';
      c.fillText(p.label || '+10', cx, cy - p.t * 22);
      c.globalAlpha = 1;
    });

    // flying arrows
    game.projectiles.forEach(function (p) {
      var x = p.sx + (p.tx - p.sx) * p.t;
      var y = p.sy + (p.ty - p.sy) * p.t;
      var ang = Math.atan2(p.ty - p.sy, p.tx - p.sx);
      c.save(); c.translate(x, y); c.rotate(ang);
      c.strokeStyle = 'rgba(0,0,0,.18)'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(-26, 0); c.lineTo(0, 0); c.stroke();
      c.strokeStyle = LevelData.COLORS[p.color].dark; c.lineWidth = 3;
      c.beginPath(); c.moveTo(-22, 0); c.lineTo(6, 0); c.stroke();
      c.fillStyle = LevelData.COLORS[p.color].dark;
      c.beginPath(); c.moveTo(16, 0); c.lineTo(4, -6); c.lineTo(4, 6); c.closePath(); c.fill();
      c.restore();
    });
    game.bursts.forEach(function (b) {
      c.globalAlpha = 1 - b.t;
      c.strokeStyle = LevelData.COLORS[b.color].dark; c.lineWidth = 3;
      c.beginPath(); c.arc(b.x, b.y, 8 + b.t * (b.big ? 55 : 28), 0, Math.PI * 2); c.stroke();
      c.globalAlpha = 1;
    });

    // slots (5)
    c.fillStyle = INK; c.font = 'bold 14px sans-serif'; c.textAlign = 'left';
    c.fillText('放弓嘅格（5 格）— 撳格拎走嗰把弓', 16, lay.slotsY - 6);
    var slotRects = [];
    game.slots.forEach(function (bow, i) {
      var x = 16 + i * lay.slotW, y = lay.slotsY, w = lay.slotW - 6, h = lay.slotH;
      c.fillStyle = bow ? '#ffffff' : '#f5f0e0';
      c.strokeStyle = bow ? INK : '#ddd'; c.lineWidth = bow ? 2 : 1;
      self.roundRect(x, y, w, h, 12); c.fill(); c.stroke(); c.lineWidth = 1;
      if (bow) self.drawBow(x + 4, y + 4, w - 8, h - 8, bow.color, bow.ammo);
      else {
        c.fillStyle = '#c9bba6'; c.font = '13px sans-serif'; c.textAlign = 'center';
        c.fillText('空格', x + w / 2, y + h / 2 + 5);
      }
      slotRects.push({ id: 'slot:' + i, x: x, y: y, w: w, h: h });
    });

    // colour picker
    c.fillStyle = INK; c.font = 'bold 14px sans-serif'; c.textAlign = 'left';
    c.fillText('下面揀弓箭 — 任揀，唔使排隊', 16, lay.pickY - 6);
    var pickRects = [];
    var keys = Object.keys(game.inventory);
    keys.forEach(function (col, i) {
      var x = 16 + i * lay.pickW, y = lay.pickY, w = lay.pickW - 6, h = lay.pickH;
      var sel = game.selected === col;
      var empty = (game.inventory[col] || 0) <= 0;
      c.fillStyle = empty ? '#eee' : (sel ? '#fff8e1' : '#ffffff');
      c.strokeStyle = sel ? INK : LINE; c.lineWidth = sel ? 3 : 2;
      self.roundRect(x, y, w, h, 12); c.fill(); c.stroke(); c.lineWidth = 1;
      if (!empty) self.drawBow(x + 4, y + 2, w - 8, h - 14, col, null);
      c.fillStyle = empty ? '#c9bba6' : INK;
      c.font = 'bold 12px sans-serif'; c.textAlign = 'center';
      c.fillText(LevelData.COLORS[col].name + ' × ' + game.inventory[col], x + w / 2, y + h - 6);
      pickRects.push({ id: 'pick:' + col, x: x, y: y, w: w, h: h });
    });

    // bottom bar
    var barRects = [];
    var labels = [
      { id: 'home', label: '主頁' },
      { id: 'restart', label: '重開' },
      { id: 'hint', label: '提示' },
      { id: 'addbow', label: '+ 弓' },
    ];
    var bw = (W - 32 - 3 * 8) / 4;
    labels.forEach(function (b, i) {
      var x = 16 + i * (bw + 8), y = lay.barY;
      self.button(x, y, bw, lay.barH, b.label, {});
      barRects.push({ id: b.id, x: x, y: y, w: bw, h: lay.barH });
    });
    return { slotRects: slotRects, pickRects: pickRects, barRects: barRects, layout: lay };
  };

  // Overlay panel (win / fail / stuck / rules). `lines` is a string
  // or an array of strings; the panel grows to fit. Returns rects.
  Renderer.prototype.drawOverlay = function (title, lines, buttons) {
    var c = this.ctx, W = this.W, H = this.H;
    if (typeof lines === 'string') lines = [lines];
    var panelW = Math.min(W - 48, 340);
    var panelH = 96 + lines.length * 24 + buttons.length * 0 + 76;
    var px = (W - panelW) / 2, py = (H - panelH) / 2;
    c.fillStyle = 'rgba(0,0,0,.35)';
    c.fillRect(0, 0, W, H);
    c.fillStyle = PANEL; c.strokeStyle = LINE; c.lineWidth = 2;
    this.roundRect(px, py, panelW, panelH, 20); c.fill(); c.stroke(); c.lineWidth = 1;
    c.fillStyle = INK; c.font = 'bold 24px sans-serif'; c.textAlign = 'center';
    c.fillText(title, W / 2, py + 44);
    c.fillStyle = MUTED; c.font = '14px sans-serif';
    lines.forEach(function (ln, i) {
      c.fillText(ln, W / 2, py + 76 + i * 24);
    });
    var rects = [];
    var bw = (panelW - 32 - (buttons.length - 1) * 8) / buttons.length;
    buttons.forEach(function (b, i) {
      var x = px + 16 + i * (bw + 8), y = py + panelH - 60;
      var primary = b.id === 'next' || b.id === 'restart' || b.id === 'gotit';
      // drawOverlay is also used for rules (single 返回 button).
      this.button(x, y, bw, 44, b.label, primary
        ? { bg: '#ff8a80', color: '#ffffff', border: '#e57373' } : {});
      rects.push({ id: b.id, x: x, y: y, w: bw, h: 44 });
    }, this);
    return rects;
  };

  var api = { Renderer: Renderer };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RendererModule = api;
})(typeof window !== 'undefined' ? window : globalThis);
