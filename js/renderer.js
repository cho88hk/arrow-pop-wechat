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
    this.safeBottom = H;
    this.timeMs = 0;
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
  // The bottom bar sits above the home-indicator safe area, the slot +
  // picker group is anchored just above it, and the board fills the
  // space that is left (centred, with a cap so it never looks huge).
  Renderer.prototype.layoutForLevel = function (level) {
    var W = this.W, H = this.H;
    var safeTop = this.safeTop;
    var safeBottom = Math.min(this.safeBottom || H, H);
    // Keep the play area phone-sized on tablets: everything is
    // centred inside a 560px stage instead of stretching edge to edge.
    var stageW = Math.min(W, 560);
    var stageX = (W - stageW) / 2;
    var innerX = stageX + 16;
    var innerW = stageW - 32;
    var barH = 48;
    var barY = Math.min(H - 16 - barH, safeBottom - 16 - barH);
    var pickH = 64;
    var pickY = barY - 20 - pickH;
    var slotH = 64;
    var slotsY = pickY - 24 - slotH;
    var boardTop = safeTop + 82;
    var boardBottom = slotsY - 26;
    var cell = Math.min(
      innerW / level.cols,
      (boardBottom - boardTop) / level.rows,
      96
    );
    if (cell < 24) cell = 24;
    var boardW = cell * level.cols;
    var boardH = cell * level.rows;
    var freeH = Math.max(0, boardBottom - boardTop - boardH);
    var lay = {
      stageX: stageX, stageW: stageW, innerX: innerX, innerW: innerW,
      cell: cell, boardX: stageX + (stageW - boardW) / 2,
      boardY: boardTop + freeH * 0.5, boardW: boardW, boardH: boardH,
      slotsY: slotsY, slotW: innerW / LevelData.SLOTS, slotH: slotH,
      pickY: pickY, pickW: innerW / level.colors.length, pickH: pickH,
      barY: barY, barH: barH,
    };
    this.layoutCache = lay;
    return lay;
  };

  Renderer.prototype.slotPos = function (i, lay) {
    return { x: lay.innerX + i * lay.slotW + lay.slotW / 2, y: lay.slotsY + 32 };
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

  // Five-point star, used on the level select and the win panel.
  Renderer.prototype.drawStar = function (cx, cy, r, filled) {
    var c = this.ctx;
    c.beginPath();
    for (var k = 0; k < 10; k++) {
      var ang = -Math.PI / 2 + k * Math.PI / 5;
      var rad = (k % 2 === 0) ? r : r * 0.45;
      var x = cx + Math.cos(ang) * rad;
      var y = cy + Math.sin(ang) * rad;
      if (k === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.closePath();
    if (filled) {
      c.fillStyle = '#f5a623';
      c.fill();
    } else {
      c.strokeStyle = '#e0d6c2';
      c.lineWidth = 1.5;
      c.stroke();
      c.lineWidth = 1;
    }
  };

  Renderer.prototype.drawStarsRow = function (cx, cy, r, count) {
    var gap = r * 2 + 5;
    for (var i = 0; i < 3; i++) {
      this.drawStar(cx + (i - 1) * gap, cy, r, i < count);
    }
  };

  // Cute padlock for locked levels (drawn, not an emoji).
  Renderer.prototype.drawLock = function (cx, cy, s) {
    var c = this.ctx;
    c.strokeStyle = '#b8a88f';
    c.lineWidth = Math.max(2, s * 0.16);
    c.beginPath();
    c.arc(cx, cy - s * 0.12, s * 0.34, Math.PI, 0);
    c.stroke();
    c.lineWidth = 1;
    c.fillStyle = '#b8a88f';
    this.roundRect(cx - s * 0.5, cy - s * 0.05, s, s * 0.72, s * 0.16);
    c.fill();
    c.fillStyle = '#fdf6ec';
    c.beginPath();
    c.arc(cx, cy + s * 0.22, s * 0.09, 0, Math.PI * 2);
    c.fill();
  };

  Renderer.prototype.drawBalloon = function (b, lay, shootable, hinted) {
    var c = this.ctx;
    var t = this.timeMs || 0;
    var phase = b.x * 1.9 + b.y * 2.7 + (b.type === 'big' ? 1.7 : 0);
    var bob = Math.sin(t / 700 + phase) * (b.type === 'big' ? 2.4 : 1.6);
    var cx = lay.boardX + (b.x + b.w / 2) * lay.cell;
    var cy = lay.boardY + (b.y + b.h / 2) * lay.cell + bob;
    var col = LevelData.COLORS[b.color];
    c.globalAlpha = shootable ? 1 : 0.45;
    if (b.type === 'big') {
      // Fits inside its 2x2 footprint without overlapping the small
      // balloons in the neighbouring cells.
      var r = lay.cell * 0.62;
      // string
      c.strokeStyle = '#d8cbb8'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(cx, cy + r); c.lineTo(cx, cy + r + 14); c.stroke();
      c.lineWidth = 1;
      c.fillStyle = col.main;
      c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(255,255,255,.55)';
      c.beginPath(); c.arc(cx - r * 0.3, cy - r * 0.3, r * 0.2, 0, Math.PI * 2); c.fill();
      if (shootable || hinted) {
        var bigPulse = hinted ? 2 + Math.sin(t / 140) * 2 : 0;
        c.strokeStyle = hinted ? '#ffd54f' : '#ffffff';
        c.lineWidth = hinted ? 4 : 4;
        c.beginPath(); c.arc(cx, cy, r + 3 + bigPulse, 0, Math.PI * 2); c.stroke();
        c.lineWidth = 1;
      }
      this.smiley(cx, cy - r * 0.08, r, true);
      c.fillStyle = '#5b4a35';
      c.font = 'bold 15px sans-serif'; c.textAlign = 'center';
      c.fillText('剩 ' + b.hp + ' 箭', cx, cy + r * 0.62);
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
        var pulse = hinted ? 1.5 + Math.sin(t / 140) * 1.5 : 0;
        c.strokeStyle = hinted ? '#ffd54f' : '#ffffff';
        c.lineWidth = 3;
        c.beginPath(); c.arc(cx, cy, sr + 2 + pulse, 0, Math.PI * 2); c.stroke();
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
    var self = this;
    var short = H < 700;
    var t = this.timeMs || 0;
    this.clear();
    // decorative floating balloons (drawn smiles, no emoji)
    var deco = [
      { x: W * 0.16, y: this.safeTop + (short ? 32 : 52), color: 'red', r: short ? 22 : 30 },
      { x: W * 0.84, y: this.safeTop + (short ? 26 : 44), color: 'blue', r: short ? 19 : 26 },
      { x: W * 0.5, y: this.safeTop + (short ? 16 : 26), color: 'yellow', r: short ? 16 : 22 },
    ];
    deco.forEach(function (d, i) {
      var bob = Math.sin(t / 900 + i * 1.7) * 2;
      var dy = d.y + bob;
      c.fillStyle = LevelData.COLORS[d.color].main;
      c.beginPath(); c.arc(d.x, dy, d.r, 0, Math.PI * 2); c.fill();
      c.fillStyle = 'rgba(255,255,255,.5)';
      c.beginPath(); c.arc(d.x - d.r * 0.3, dy - d.r * 0.3, d.r * 0.2, 0, Math.PI * 2); c.fill();
      self.smiley(d.x, dy, d.r * 0.9, false);
    });
    var cardW = Math.min(W - 32, 420);
    var cardX = (W - cardW) / 2;
    var cardY = this.safeTop + (short ? 66 : 96);
    var cardH = short ? 196 : 236;
    c.fillStyle = PANEL; c.strokeStyle = LINE; c.lineWidth = 2;
    this.roundRect(cardX, cardY, cardW, cardH, 24); c.fill(); c.stroke(); c.lineWidth = 1;

    // Little drawn bow above the title.
    this.drawBow(W / 2 - 48, cardY + (short ? 10 : 14), 96, short ? 38 : 44, 'red', null);

    c.fillStyle = INK; c.font = 'bold ' + (short ? 30 : 34) + 'px sans-serif'; c.textAlign = 'center';
    c.fillText('射箭消除', W / 2, cardY + (short ? 82 : 92));
    c.fillStyle = MUTED; c.font = (short ? 13 : 14) + 'px sans-serif';
    c.fillText('撳色 · 放弓 · 箭自己射爆氣球', W / 2, cardY + (short ? 108 : 122));
    c.fillText('只射最底行 · 大氣球要射好多箭', W / 2, cardY + (short ? 130 : 146));
    var stars = LevelData.totalStars(progress.stars);
    c.fillStyle = '#f5a623'; c.font = 'bold ' + (short ? 16 : 18) + 'px sans-serif';
    c.fillText('★ ' + stars + ' / 30', W / 2, cardY + (short ? 158 : 180));
    c.fillStyle = MUTED; c.font = '12px sans-serif';
    c.fillText('10 關 · 越嚟越多色 · 無排隊', W / 2, cardY + (short ? 180 : 207));

    var rects = [];
    var btnW = Math.min(260, W - 72), btnX = (W - btnW) / 2;
    var btnH = short ? 42 : 52;
    var gap = short ? 10 : 12;
    var y = cardY + cardH + (short ? 16 : 24);
    var playLabel = nextLevelId > 1 ? '▶ 繼續第 ' + nextLevelId + ' 關' : '▶ 開始遊戲';
    this.button(btnX, y, btnW, btnH, playLabel,
      { bg: '#ff8a80', color: '#ffffff', border: '#e57373', font: short ? 17 : 19 });
    rects.push({ id: 'play', x: btnX, y: y, w: btnW, h: btnH });
    y += btnH + gap;
    this.button(btnX, y, btnW, btnH - 4, '選關', {});
    rects.push({ id: 'select', x: btnX, y: y, w: btnW, h: btnH - 4 });
    y += btnH - 4 + gap;
    this.button(btnX, y, btnW, btnH - 4, '規則', { bg: '#ffe082', border: '#ffd54f' });
    rects.push({ id: 'rules', x: btnX, y: y, w: btnW, h: btnH - 4 });
    y += btnH - 4 + gap;
    this.button(btnX, y, btnW, btnH - 4, '音效：' + (soundOn ? '開' : '關'), {});
    rects.push({ id: 'sound', x: btnX, y: y, w: btnW, h: btnH - 4 });
    c.fillStyle = MUTED; c.font = '12px sans-serif'; c.textAlign = 'center';
    c.fillText('休閒益智 · 廣告只係激勵影片，唔會中途彈出', W / 2, H - 16);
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
    var cols = 5, gap = 12;
    var stageW = Math.min(W, 560);
    var size = Math.min(64, Math.floor((stageW - 32 - (cols - 1) * gap) / cols));
    var gridW = cols * size + (cols - 1) * gap;
    var x0 = (W - gridW) / 2, y0 = this.safeTop + 92;
    for (var i = 0; i < LevelData.LEVELS.length; i++) {
      var lv = LevelData.LEVELS[i];
      var col = i % cols, row = Math.floor(i / cols);
      var x = x0 + col * (size + gap), y = y0 + row * (size + gap + 26);
      var unlocked = lv.id <= (progress.unlockedLevel || 1);
      var stars = (progress.stars && progress.stars[lv.id]) || 0;
      c.fillStyle = unlocked ? '#ffffff' : '#efe8da';
      c.strokeStyle = unlocked ? LINE : '#e0d6c2'; c.lineWidth = 2;
      this.roundRect(x, y, size, size, 16); c.fill(); c.stroke(); c.lineWidth = 1;
      if (unlocked) {
        c.fillStyle = INK;
        c.font = 'bold ' + Math.round(size * 0.38) + 'px sans-serif'; c.textAlign = 'center';
        c.fillText(String(lv.id), x + size / 2, y + size / 2 + size * 0.13);
      } else {
        this.drawLock(x + size / 2, y + size / 2, size * 0.55);
      }
      this.drawStarsRow(x + size / 2, y + size + 14, 6, stars);
      if (unlocked) rects.push({ id: 'level:' + lv.id, x: x, y: y, w: size, h: size });
    }
    var bw = 180, bx = (W - bw) / 2, by = y0 + 2 * (size + gap + 26) + 26;
    this.button(bx, by, bw, 48, '返回主頁', {});
    rects.push({ id: 'back', x: bx, y: by, w: bw, h: 48 });
    return rects;
  };

  Renderer.prototype.drawHUD = function (game, lay) {
    var c = this.ctx;
    var x0 = lay.innerX, x1 = lay.innerX + lay.innerW;
    var quiver = Logic.bowsLeft(game);
    var onField = Logic.deployedBows(game);
    c.fillStyle = INK; c.font = 'bold 18px sans-serif'; c.textAlign = 'left';
    c.fillText('第 ' + game.level.id + ' 關', x0, this.safeTop + 22);
    c.textAlign = 'right';
    c.fillText('分數 ' + game.score, x1, this.safeTop + 22);
    c.textAlign = 'left';
    c.fillStyle = MUTED; c.font = '13px sans-serif';
    c.fillText('箭袋 ' + quiver + ' 把 · 場上 ' + onField + ' 把', x0, this.safeTop + 46);
  };

  // Play screen: board + slots + picker + bottom buttons.
  // Returns { slotRects, pickRects, barRects } for tap routing.
  Renderer.prototype.drawPlay = function (game) {
    var c = this.ctx, self = this;
    var lay = this.layoutForLevel(game.level);
    this.clear();
    this.drawHUD(game, lay);
    c.fillStyle = MUTED; c.font = '13px sans-serif'; c.textAlign = 'left';
    c.fillText(game.msg, lay.innerX, this.safeTop + 66, lay.innerW);

    // Soft board panel so the balloons sit on a little "sky".
    var pad = 10;
    c.fillStyle = 'rgba(255,253,246,.78)';
    c.strokeStyle = LINE; c.lineWidth = 2;
    this.roundRect(lay.boardX - pad, lay.boardY - pad,
      lay.boardW + pad * 2, lay.boardH + pad * 2, 24);
    c.fill(); c.stroke(); c.lineWidth = 1;

    // balloons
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
    c.fillText('放弓嘅格（5 格）— 撳格拎走嗰把弓', lay.innerX, lay.slotsY - 8);
    var slotRects = [];
    var selCol = game.selected ? LevelData.COLORS[game.selected] : null;
    game.slots.forEach(function (bow, i) {
      var x = lay.innerX + i * lay.slotW, y = lay.slotsY;
      var w = lay.slotW - 6, h = lay.slotH;
      if (bow) {
        c.fillStyle = '#ffffff';
        c.strokeStyle = INK; c.lineWidth = 2;
        self.roundRect(x, y, w, h, 12); c.fill(); c.stroke(); c.lineWidth = 1;
        var bw = Math.min(w - 8, 96);
        self.drawBow(x + (w - bw) / 2, y + 6, bw, h - 14, bow.color, bow.ammo);
      } else if (selCol) {
        c.save();
        c.globalAlpha = 0.16;
        c.fillStyle = selCol.main;
        self.roundRect(x, y, w, h, 12); c.fill();
        c.restore();
        c.strokeStyle = selCol.dark; c.lineWidth = 2;
        self.roundRect(x, y, w, h, 12); c.stroke(); c.lineWidth = 1;
        c.fillStyle = selCol.dark; c.font = 'bold 13px sans-serif'; c.textAlign = 'center';
        c.fillText('放呢度', x + w / 2, y + h / 2 + 5);
      } else {
        c.fillStyle = '#f5f0e0';
        c.strokeStyle = '#ddd'; c.lineWidth = 1;
        self.roundRect(x, y, w, h, 12); c.fill(); c.stroke();
        c.fillStyle = '#c9bba6'; c.font = '13px sans-serif'; c.textAlign = 'center';
        c.fillText('空格', x + w / 2, y + h / 2 + 5);
      }
      slotRects.push({ id: 'slot:' + i, x: x, y: y, w: w, h: h });
    });

    // colour picker
    c.fillStyle = INK; c.font = 'bold 14px sans-serif'; c.textAlign = 'left';
    c.fillText('下面揀弓箭 — 任揀，唔使排隊', lay.innerX, lay.pickY - 8);
    var pickRects = [];
    var keys = Object.keys(game.inventory);
    keys.forEach(function (col, i) {
      var x = lay.innerX + i * lay.pickW, y = lay.pickY;
      var w = lay.pickW - 6, h = lay.pickH;
      var sel = game.selected === col;
      var empty = (game.inventory[col] || 0) <= 0;
      c.fillStyle = empty ? '#eee' : (sel ? '#fff8e1' : '#ffffff');
      c.strokeStyle = sel ? INK : LINE; c.lineWidth = sel ? 3 : 2;
      self.roundRect(x, y, w, h, 12); c.fill(); c.stroke(); c.lineWidth = 1;
      if (!empty) {
        var bw2 = Math.min(w - 16, 104);
        self.drawBow(x + (w - bw2) / 2, y + 6, bw2, h - 26, col, null);
      }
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
    var bw = (lay.innerW - 3 * 8) / 4;
    labels.forEach(function (b, i) {
      var x = lay.innerX + i * (bw + 8), y = lay.barY;
      self.button(x, y, bw, lay.barH, b.label, {});
      barRects.push({ id: b.id, x: x, y: y, w: bw, h: lay.barH });
    });
    return { slotRects: slotRects, pickRects: pickRects, barRects: barRects, layout: lay };
  };

  // Overlay panel (win / fail / stuck / rules). `lines` is a string
  // or an array of strings; the panel grows to fit. `opts.stars` (0-3)
  // draws a proper star row under the title. Returns rects.
  Renderer.prototype.drawOverlay = function (title, lines, buttons, opts) {
    var c = this.ctx, W = this.W, H = this.H;
    if (typeof lines === 'string') lines = [lines];
    opts = opts || {};
    var hasStars = typeof opts.stars === 'number';
    var starBlock = hasStars ? 58 : 0;
    var panelW = Math.min(W - 48, 340);
    var panelH = 96 + starBlock + lines.length * 24 + 76;
    var px = (W - panelW) / 2, py = (H - panelH) / 2;
    c.fillStyle = 'rgba(0,0,0,.35)';
    c.fillRect(0, 0, W, H);
    c.fillStyle = PANEL; c.strokeStyle = LINE; c.lineWidth = 2;
    this.roundRect(px, py, panelW, panelH, 20); c.fill(); c.stroke(); c.lineWidth = 1;
    c.fillStyle = INK; c.font = 'bold 24px sans-serif'; c.textAlign = 'center';
    c.fillText(title, W / 2, py + 44);
    if (hasStars) this.drawStarsRow(W / 2, py + 84, 16, opts.stars);
    c.fillStyle = MUTED; c.font = '14px sans-serif';
    lines.forEach(function (ln, i) {
      c.fillText(ln, W / 2, py + 76 + starBlock + i * 24);
    });
    var rects = [];
    var bw = (panelW - 32 - (buttons.length - 1) * 8) / buttons.length;
    buttons.forEach(function (b, i) {
      var x = px + 16 + i * (bw + 8), y = py + panelH - 60;
      var primary = b.primary === true || b.id === 'next' || b.id === 'gotit';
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
