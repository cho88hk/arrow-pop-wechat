// renderer.js — Canvas 2D drawing for arrow-pop-wechat.
// Cartoon cute style (user's words: 卡通可愛風): candy palette
// (high-saturation vivid colours, 2026-12-06 restyle), cream
// background, thick white outlines, rounded corners everywhere.
// Balloons / arrows / bows are PNG sprites (images/, transparent
// background) with the old Canvas shapes kept as fallback while a
// sprite is loading or if a file is missing. No realistic military,
// no blood. Returns rect lists ({id,x,y,w,h}) so main.js can route taps.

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
  // Home-screen sky (Arrows-style home, docs/home-redesign-plan.md).
  var SKY_TOP = '#6ec1f5';
  var SKY_BOTTOM = '#d8f1ff';
  var PINK = '#ff6b9d';
  var GREEN_TOP = '#8be04e';
  var GREEN_BOTTOM = '#5cb531';
  var GOLD_DARK = '#7a5200';
  var WHITE = '#ffffff';
  var BOARD_BORDER = '#f3dfae';

  var SPRITE_COLORS = ['red', 'blue', 'green', 'yellow', 'purple', 'orange'];

  function vGrad(ctx, x0, y0, x1, y1, c0, c1) {
    var g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, c0);
    g.addColorStop(1, c1);
    return g;
  }

  function drawCloud(ctx, x, y, s) {
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(x, y, 18 * s, 0, Math.PI * 2);
    ctx.arc(x + 18 * s, y - 8 * s, 14 * s, 0, Math.PI * 2);
    ctx.arc(x + 36 * s, y, 16 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  function Renderer(ctx, W, H) {
    this.ctx = ctx;
    this.W = W;
    this.H = H;
    this.safeTop = 50;
    this.safeBottom = H;
    this.timeMs = 0;
    this.layoutCache = null;
    this.images = {}; // loaded PNG sprites, by name (see loadSprites)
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

  // Sky background for the home screen (Arrows pattern).
  Renderer.prototype.fillSky = function () {
    var c = this.ctx;
    c.fillStyle = vGrad(c, 0, 0, 0, this.H, SKY_TOP, SKY_BOTTOM);
    c.fillRect(0, 0, this.W, this.H);
    drawCloud(c, 30, 200, 0.7);
    drawCloud(c, this.W - 70, 260, 0.55);
    drawCloud(c, 40, this.H - 110, 0.6);
    drawCloud(c, this.W - 90, this.H - 80, 0.7);
  };

  // PNG sprites (2026-12-06, candy restyle): balloon/arrow/bow x 6
  // colours in images/, transparent background. `base` is '' in WeChat
  // (paths are project-root relative) and '../' in the browser preview
  // (tools/preview.html). Images load async; until one arrives, the
  // draw sites fall back to the Canvas shapes. A missing file never
  // throws — its entry simply stays unset.
  Renderer.prototype.loadSprites = function (base) {
    var self = this;
    SPRITE_COLORS.forEach(function (color) {
      ['balloon', 'arrow', 'bow'].forEach(function (kind) {
        var name = kind + '-' + color;
        var img = null;
        if (typeof wx !== 'undefined' && wx.createImage) img = wx.createImage();
        else if (typeof Image !== 'undefined') img = new Image();
        if (!img) return;
        img.onload = function () { self.images[name] = img; };
        img.onerror = function () { /* keep the Canvas fallback live */ };
        img.src = (base || '') + 'images/' + name + '.png';
      });
    });
  };

  // The loaded image for a sprite name, or null while it is loading
  // or if the file is missing. Every draw site checks this helper —
  // never draw an incomplete image.
  Renderer.prototype.sprite = function (name) {
    var img = this.images && this.images[name];
    if (img && img.complete && img.naturalWidth > 0) return img;
    return null;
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

  // PNG sprite first, Canvas shape as fallback (see loadSprites).
  // Rings, HP bar and the 「剩 X 箭」 label stay Canvas-drawn: they
  // are UI, not sprite art. The ring is sized to the sprite, not to
  // the old circle radius, so it hugs the sprite's edge.
  Renderer.prototype.drawBalloon = function (b, lay, shootable, hinted) {
    var c = this.ctx;
    var t = this.timeMs || 0;
    var phase = b.x * 1.9 + b.y * 2.7 + (b.type === 'big' ? 1.7 : 0);
    var bob = Math.sin(t / 700 + phase) * (b.type === 'big' ? 2.4 : 1.6);
    var cx = lay.boardX + (b.x + b.w / 2) * lay.cell;
    var cy = lay.boardY + (b.y + b.h / 2) * lay.cell + bob;
    var col = LevelData.COLORS[b.color];
    var img = this.sprite('balloon-' + b.color);
    c.globalAlpha = shootable ? 1 : 0.45;
    if (img) {
      if (b.type === 'big') {
        var size = lay.cell * 1.84; // fills the 2x2 footprint
        c.drawImage(img, cx - size / 2, cy - size / 2, size, size);
        c.globalAlpha = 1;
        if (shootable || hinted) {
          var bigPulse = hinted ? 2 + Math.sin(t / 140) * 2 : 0;
          c.strokeStyle = hinted ? '#ffd54f' : '#ffffff';
          c.lineWidth = 4;
          c.beginPath(); c.arc(cx, cy, size / 2 + 3 + bigPulse, 0, Math.PI * 2); c.stroke();
          c.lineWidth = 1;
        }
        // HP bar above the sprite.
        var barW = size * 0.9;
        c.fillStyle = 'rgba(0,0,0,.22)';
        this.roundRect(cx - barW / 2, cy - size / 2 - 14, barW, 8, 4); c.fill();
        c.fillStyle = '#ffffff';
        this.roundRect(cx - barW / 2, cy - size / 2 - 14, barW * (b.hp / b.maxHp), 8, 4); c.fill();
        // 「剩 X 箭」 on a small white pill over the lower sprite
        // (kept off the smile, as in the gameplay mockup).
        var label = '剩 ' + b.hp + ' 箭';
        c.font = 'bold 15px sans-serif';
        var tw = c.measureText ? c.measureText(label).width : 52;
        var pw = tw + 16;
        c.fillStyle = 'rgba(255,255,255,.92)';
        this.roundRect(cx - pw / 2, cy + size * 0.22, pw, 22, 11); c.fill();
        c.fillStyle = '#5b4a35'; c.textAlign = 'center';
        c.fillText(label, cx, cy + size * 0.22 + 16);
      } else {
        var ssize = lay.cell * 0.92;
        c.drawImage(img, cx - ssize / 2, cy - ssize / 2, ssize, ssize);
        c.globalAlpha = 1;
        if (shootable || hinted) {
          var pulse = hinted ? 1.5 + Math.sin(t / 140) * 1.5 : 0;
          c.strokeStyle = hinted ? '#ffd54f' : '#ffffff';
          c.lineWidth = 3;
          c.beginPath(); c.arc(cx, cy, ssize / 2 + 2 + pulse, 0, Math.PI * 2); c.stroke();
          c.lineWidth = 1;
        }
      }
      c.globalAlpha = 1;
      return;
    }
    // Canvas fallback (sprite not loaded / file missing).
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
        var bigPulse2 = hinted ? 2 + Math.sin(t / 140) * 2 : 0;
        c.strokeStyle = hinted ? '#ffd54f' : '#ffffff';
        c.lineWidth = 4;
        c.beginPath(); c.arc(cx, cy, r + 3 + bigPulse2, 0, Math.PI * 2); c.stroke();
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
        var pulse2 = hinted ? 1.5 + Math.sin(t / 140) * 1.5 : 0;
        c.strokeStyle = hinted ? '#ffd54f' : '#ffffff';
        c.lineWidth = 3;
        c.beginPath(); c.arc(cx, cy, sr + 2 + pulse2, 0, Math.PI * 2); c.stroke();
        c.lineWidth = 1;
      }
      this.smiley(cx, cy, sr, false);
    }
    c.globalAlpha = 1;
  };

  // PNG sprite first, Canvas bow as fallback. When an ammo count is
  // shown, the sprite is kept in the upper 72% of the box so the
  // ×N箭 label at the bottom never overlaps it (the old mockup bug).
  Renderer.prototype.drawBow = function (x, y, w, h, color, ammo) {
    var c = this.ctx;
    var img = this.sprite('bow-' + color);
    if (img) {
      if (ammo !== undefined && ammo !== null) {
        var s = Math.min(w, h * 0.72);
        c.drawImage(img, x + (w - s) / 2, y + 2, s, s);
      } else {
        var s2 = Math.min(w, h) * 0.92;
        c.drawImage(img, x + (w - s2) / 2, y + (h - s2) / 2, s2, s2);
      }
      if (ammo !== undefined && ammo !== null) {
        c.fillStyle = INK; c.font = 'bold 11px sans-serif'; c.textAlign = 'center';
        c.fillText('×' + ammo + '箭', x + w / 2, y + h - 4);
      }
      return;
    }
    // Canvas fallback (sprite not loaded / file missing).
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
  // Home screen, Arrows pattern (docs/home-redesign-plan.md).
  // Sky + clouds, settings gear top-left, total-stars pill top-right,
  // bubbly gradient title, one-line tagline, big green PLAY, white
  // 选关 pill centred with the orange 规则 pill at the far left on
  // the same row, sound pill below, decorative candy balloon PNGs.
  // NO level preview (user decision 2026-12-06: 主頁有個開始遊戲，
  // 不用預視關卡) — no card, no mini board, no 第 N 關 pill, no
  // per-level stars on home. PLAY label keeps the user's "繼續第 N 關"
  // wording when progress is past level 1.
  Renderer.prototype.drawHome = function (progress, nextLevelId, soundOn) {
    var c = this.ctx, W = this.W, H = this.H;
    var self = this;
    var t = this.timeMs || 0;
    var topY = (this.safeTop || 0) + 10;
    this.fillSky();
    var rects = [];
    // Settings gear, top-left (white circle, gear glyph).
    c.fillStyle = 'rgba(120,90,40,0.16)';
    c.beginPath(); c.arc(32, topY + 22, 20, 0, Math.PI * 2); c.fill();
    c.fillStyle = WHITE;
    c.beginPath(); c.arc(32, topY + 20, 20, 0, Math.PI * 2); c.fill();
    c.strokeStyle = BOARD_BORDER; c.lineWidth = 1; c.stroke();
    c.fillStyle = INK; c.font = '22px sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('⚙', 32, topY + 21);
    c.textBaseline = 'alphabetic';
    rects.push({ id: 'settings', x: 12, y: topY, w: 40, h: 40 });
    // Total stars pill, top-right.
    var total = LevelData.totalStars(progress && progress.stars);
    var pillW = 88;
    c.fillStyle = 'rgba(255,255,255,0.92)';
    this.roundRect(W - 12 - pillW, topY + 4, pillW, 32, 16); c.fill();
    c.strokeStyle = BOARD_BORDER; c.lineWidth = 1; c.stroke();
    c.fillStyle = GOLD_DARK; c.font = 'bold 17px sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('★ ' + total, W - 12 - pillW / 2, topY + 21);
    c.textBaseline = 'alphabetic';
    // Bubbly gradient title.
    var titleY = topY + 62;
    c.font = 'bold 30px sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 6; c.strokeStyle = 'rgba(255,255,255,0.9)';
    c.strokeText('射箭消除', W / 2, titleY);
    c.fillStyle = vGrad(c, W / 2 - 110, 0, W / 2 + 110, 0, PINK, '#ff9f43');
    c.fillText('射箭消除', W / 2, titleY);
    c.lineWidth = 1; c.textBaseline = 'alphabetic';
    // Tagline, one line only.
    c.fillStyle = MUTED; c.font = '15px sans-serif'; c.textAlign = 'center';
    c.fillText('撳色 · 放弓 · 箭自己射爆氣球', W / 2, titleY + 34);
    // Big green PLAY button.
    var playW = Math.min(W - 96, 260);
    var playX = (W - playW) / 2;
    var playY = titleY + 76;
    var playLabel = nextLevelId > 1 ? '▶ 繼續第 ' + nextLevelId + ' 關' : '▶ 開始遊戲';
    c.fillStyle = 'rgba(120,90,40,0.16)';
    this.roundRect(playX, playY + 4, playW, 64, 32); c.fill();
    c.fillStyle = vGrad(c, playX, playY, playX, playY + 64, GREEN_TOP, GREEN_BOTTOM);
    this.roundRect(playX, playY, playW, 64, 32); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 2; c.stroke(); c.lineWidth = 1;
    c.fillStyle = WHITE; c.font = 'bold 22px sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(playLabel, W / 2, playY + 33);
    c.textBaseline = 'alphabetic';
    rects.push({ id: 'play', x: playX, y: playY, w: playW, h: 64 });
    // Level-select pill (white, centred) + rules pill (orange, far
    // left, same row as 选关）. Narrow phones (<375px): shrink both
    // pills, or the centred 选关 would overlap the 规则 pill at x=12
    // (at 360px the 150px pill starts at x=105, inside 规则's 12..112).
    var selW = W < 375 ? 130 : 150;
    var selX = (W - selW) / 2;
    var selY = playY + 78;
    c.fillStyle = 'rgba(120,90,40,0.16)';
    this.roundRect(selX, selY + 3, selW, 46, 23); c.fill();
    c.fillStyle = WHITE;
    this.roundRect(selX, selY, selW, 46, 23); c.fill();
    c.strokeStyle = BOARD_BORDER; c.lineWidth = 1; c.stroke();
    c.fillStyle = INK; c.font = 'bold 18px sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('选关', W / 2, selY + 24);
    c.textBaseline = 'alphabetic';
    rects.push({ id: 'select', x: selX, y: selY, w: selW, h: 46 });
    var ruleW = W < 375 ? 80 : 100, ruleX = 12, ruleY = selY;
    c.fillStyle = 'rgba(120,90,40,0.16)';
    this.roundRect(ruleX, ruleY + 3, ruleW, 46, 23); c.fill();
    c.fillStyle = '#ff9f43';
    this.roundRect(ruleX, ruleY, ruleW, 46, 23); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 1; c.stroke();
    c.fillStyle = WHITE; c.font = 'bold 18px sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('规则', ruleX + ruleW / 2, ruleY + 24);
    c.textBaseline = 'alphabetic';
    rects.push({ id: 'rules', x: ruleX, y: ruleY, w: ruleW, h: 46 });
    // Sound pill, one row below 选关/规则.
    var soundW = 150, soundX = (W - soundW) / 2, soundY = selY + 60;
    c.fillStyle = 'rgba(120,90,40,0.16)';
    this.roundRect(soundX, soundY + 3, soundW, 46, 23); c.fill();
    c.fillStyle = WHITE;
    this.roundRect(soundX, soundY, soundW, 46, 23); c.fill();
    c.strokeStyle = BOARD_BORDER; c.lineWidth = 1; c.stroke();
    c.fillStyle = INK; c.font = 'bold 18px sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('音效：' + (soundOn ? '開' : '關'), W / 2, soundY + 24);
    c.textBaseline = 'alphabetic';
    rects.push({ id: 'sound', x: soundX, y: soundY, w: soundW, h: 46 });
    // Decorative candy balloon PNGs in the space below (no tap
    // rects; skipped while the sprites are still loading).
    var deco = [
      { x: W * 0.18, y: H - 170, color: 'red', s: 90 },
      { x: W * 0.82, y: H - 190, color: 'blue', s: 80 },
      { x: W * 0.5, y: H - 110, color: 'yellow', s: 70 },
    ];
    deco.forEach(function (d, i) {
      var img = self.sprite('balloon-' + d.color);
      if (!img) return;
      var bob = Math.sin(t / 900 + i * 1.7) * 3;
      c.drawImage(img, d.x - d.s / 2, d.y - d.s / 2 + bob, d.s, d.s);
    });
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

    // flying arrows — PNG sprite (256x64, 4:1) rotated to the flight
    // angle, Canvas arrow as fallback. The faint trail stays Canvas.
    game.projectiles.forEach(function (p) {
      var x = p.sx + (p.tx - p.sx) * p.t;
      var y = p.sy + (p.ty - p.sy) * p.t;
      var ang = Math.atan2(p.ty - p.sy, p.tx - p.sx);
      var img = self.sprite('arrow-' + p.color);
      c.save(); c.translate(x, y); c.rotate(ang);
      c.strokeStyle = 'rgba(0,0,0,.18)'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(-26, 0); c.lineTo(0, 0); c.stroke();
      if (img) {
        c.drawImage(img, -28, -8, 56, 14);
      } else {
        c.strokeStyle = LevelData.COLORS[p.color].dark; c.lineWidth = 3;
        c.beginPath(); c.moveTo(-22, 0); c.lineTo(6, 0); c.stroke();
        c.fillStyle = LevelData.COLORS[p.color].dark;
        c.beginPath(); c.moveTo(16, 0); c.lineTo(4, -6); c.lineTo(4, 6); c.closePath(); c.fill();
      }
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
