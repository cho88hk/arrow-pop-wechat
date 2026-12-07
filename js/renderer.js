// renderer.js — Canvas 2D drawing for arrow-pop-wechat.
// "Candy sky" style (2026-12-06 restyle): soft blue gradient backdrop,
// glossy rounded panels/buttons with offset shadows and top gloss,
// high-saturation candy palette, thick white outlines. Balloons use the
// PNG sprites (images/, transparent) with Canvas fallbacks while a
// sprite is loading or if a file is missing; bows are drawn so they
// stay readable at slot size. No realistic military, no blood.
// Returns rect lists ({id,x,y,w,h}) so main.js can route taps.

(function (root) {
  'use strict';

  var LevelData = (typeof require === 'function')
    ? require('./levelData.js')
    : root.LevelData;
  var Logic = (typeof require === 'function')
    ? require('./logic.js')
    : root.Logic;

  // ---- palette ----
  var INK = '#4a3b2a';
  var MUTED = '#9a8a76';
  var LINE = '#ecdfc8';
  var BG_TOP = '#f8fdff';
  var BG_BOTTOM = '#dcefff';
  var PANEL = '#fffdf8';
  var WHITE = '#ffffff';
  var SKY_TOP = '#53b4f0';
  var SKY_BOTTOM = '#cdeeff';
  var PINK = '#ff6fa5';
  var ORANGE = '#ff9f43';
  var GREEN_TOP = '#9ceb63';
  var GREEN_BOTTOM = '#4fb52b';
  var GOLD = '#ffc300';
  var GOLD_DARK = '#8a5a00';
  var BOARD_BORDER = '#efdcb4';

  var SPRITE_COLORS = ['red', 'blue', 'green', 'yellow', 'purple', 'orange'];

  // ---- colour helpers ----
  function hexToRgb(hex) {
    var h = String(hex || '#000000').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  function clamp255(v) { return v < 0 ? 0 : (v > 255 ? 255 : Math.round(v)); }
  // amt > 0 lightens toward white, amt < 0 darkens toward black.
  function shade(hex, amt) {
    var c = hexToRgb(hex);
    var f = function (v) { return clamp255(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt)); };
    return 'rgb(' + f(c.r) + ',' + f(c.g) + ',' + f(c.b) + ')';
  }
  function rgba(hex, a) {
    var c = hexToRgb(hex);
    return 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + a + ')';
  }

  function vGrad(ctx, x0, y0, x1, y1, c0, c1) {
    var g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, c0);
    g.addColorStop(1, c1);
    return g;
  }

  function drawCloud(ctx, x, y, s) {
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(x, y, 20 * s, 0, Math.PI * 2);
    ctx.arc(x + 20 * s, y - 9 * s, 15 * s, 0, Math.PI * 2);
    ctx.arc(x + 40 * s, y, 17 * s, 0, Math.PI * 2);
    ctx.arc(x + 20 * s, y + 5 * s, 16 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  function Renderer(ctx, W, H) {
    this.ctx = ctx;
    this.W = W;
    this.H = H;
    this.safeTop = 50;
    this.safeBottom = H;
    this.timeMs = 0;
    this.menuLeft = 0; // left edge of the WeChat capsule (0 = unknown)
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

  // Glossy rounded button with an offset shadow (cheap depth), a top
  // highlight, and optional drawn icon. `opts.bg` may be any colour;
  // white buttons get a warm cream gradient. `opts.vertical` stacks the
  // icon above the label (used by the play-screen dock).
  Renderer.prototype.button = function (x, y, w, h, label, opts) {
    var c = this.ctx;
    opts = opts || {};
    var bg = opts.bg || WHITE;
    var isWhite = (bg === WHITE || bg === '#ffffff');
    var r = opts.radius != null ? opts.radius : Math.min(h / 2, 16);
    if (opts.shadow !== false) {
      c.fillStyle = 'rgba(74,59,42,0.14)';
      this.roundRect(x, y + 4, w, h, r); c.fill();
    }
    var top = isWhite ? '#ffffff' : shade(bg, 0.22);
    var bot = isWhite ? '#fdf6e9' : shade(bg, -0.14);
    c.fillStyle = vGrad(c, x, y, x, y + h, top, bot);
    this.roundRect(x, y, w, h, r); c.fill();
    // top gloss
    c.save();
    this.roundRect(x + 2, y + 2, w - 4, h * 0.5, Math.max(4, r - 2)); c.clip();
    c.fillStyle = 'rgba(255,255,255,0.28)';
    c.fillRect(x + 2, y + 2, w - 4, h * 0.5);
    c.restore();
    c.strokeStyle = opts.border || (isWhite ? LINE : shade(bg, -0.28));
    c.lineWidth = opts.selected ? 3 : 2;
    this.roundRect(x, y, w, h, r); c.stroke();
    c.lineWidth = 1;
    var fg = opts.color || INK;
    if (opts.icon && opts.vertical) {
      this.icon(opts.icon, x + w / 2, y + h * 0.35, h * 0.38, opts.iconColor || fg, opts.iconExtra);
      c.fillStyle = fg; c.font = 'bold ' + (opts.font || 11) + 'px sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(label, x + w / 2, y + h * 0.75);
    } else if (opts.icon) {
      this.icon(opts.icon, x + 21, y + h / 2, Math.min(18, h * 0.42), opts.iconColor || fg, opts.iconExtra);
      c.fillStyle = fg; c.font = 'bold ' + (opts.font || 15) + 'px sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(label, x + w / 2 + 9, y + h / 2 + 1);
    } else {
      c.fillStyle = fg; c.font = 'bold ' + (opts.font || 16) + 'px sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(label, x + w / 2, y + h / 2 + 1);
    }
    c.textBaseline = 'alphabetic';
  };

  // Small vector icons, drawn so nothing depends on emoji fonts.
  Renderer.prototype.icon = function (name, cx, cy, s, color, extra) {
    var c = this.ctx;
    c.save(); c.translate(cx, cy);
    c.fillStyle = color; c.strokeStyle = color;
    c.lineCap = 'round'; c.lineJoin = 'round';
    if (name === 'home') {
      c.beginPath();
      c.moveTo(-s * 0.46, s * 0.02); c.lineTo(0, -s * 0.42); c.lineTo(s * 0.46, s * 0.02);
      c.lineTo(s * 0.46, s * 0.42); c.lineTo(-s * 0.46, s * 0.42); c.closePath(); c.fill();
      c.fillStyle = 'rgba(255,255,255,0.82)';
      c.fillRect(-s * 0.10, s * 0.12, s * 0.20, s * 0.30);
    } else if (name === 'restart') {
      c.lineWidth = Math.max(2, s * 0.16);
      c.beginPath(); c.arc(0, 0, s * 0.30, -Math.PI * 0.65, Math.PI * 0.95); c.stroke();
      c.beginPath();
      c.moveTo(-s * 0.30, -s * 0.42); c.lineTo(-s * 0.48, -s * 0.10); c.lineTo(-s * 0.08, -s * 0.10);
      c.closePath(); c.fill();
    } else if (name === 'hint') {
      c.beginPath(); c.arc(0, -s * 0.06, s * 0.27, 0, Math.PI * 2); c.fill();
      c.fillRect(-s * 0.11, s * 0.16, s * 0.22, s * 0.16);
      c.fillStyle = shade(color, -0.18);
      c.fillRect(-s * 0.13, s * 0.34, s * 0.26, s * 0.09);
      c.fillStyle = 'rgba(255,255,255,0.85)';
      c.beginPath(); c.arc(-s * 0.08, -s * 0.15, s * 0.08, 0, Math.PI * 2); c.fill();
    } else if (name === 'plus') {
      var th = s * 0.20, ln = s * 0.62;
      c.fillRect(-th / 2, -ln / 2, th, ln);
      c.fillRect(-ln / 2, -th / 2, ln, th);
    } else if (name === 'gear' || name === 'settings') {
      c.lineWidth = Math.max(2, s * 0.09);
      var ys = [-0.28, 0, 0.28];
      for (var g = 0; g < 3; g++) {
        var yy = ys[g] * s;
        c.beginPath(); c.moveTo(-s * 0.38, yy); c.lineTo(s * 0.38, yy); c.stroke();
        var kx = (g === 0 ? -0.12 : g === 1 ? 0.15 : -0.04) * s;
        c.beginPath(); c.arc(kx, yy, s * 0.10, 0, Math.PI * 2); c.fill();
      }
    } else if (name === 'sound') {
      c.beginPath();
      c.moveTo(-s * 0.42, -s * 0.14); c.lineTo(-s * 0.16, -s * 0.14); c.lineTo(s * 0.10, -s * 0.40);
      c.lineTo(s * 0.10, s * 0.40); c.lineTo(-s * 0.16, s * 0.14); c.lineTo(-s * 0.42, s * 0.14);
      c.closePath(); c.fill();
      c.lineWidth = Math.max(1.5, s * 0.08);
      c.beginPath(); c.arc(s * 0.05, 0, s * 0.22, -0.7, 0.7); c.stroke();
      if (extra === 'off') {
        c.lineWidth = Math.max(2, s * 0.10);
        c.beginPath();
        c.moveTo(s * 0.20, -s * 0.32); c.lineTo(s * 0.50, s * 0.32);
        c.moveTo(s * 0.50, -s * 0.32); c.lineTo(s * 0.20, s * 0.32);
        c.stroke();
      } else {
        c.beginPath(); c.arc(s * 0.05, 0, s * 0.40, -0.7, 0.7); c.stroke();
      }
    } else if (name === 'play') {
      c.beginPath();
      c.moveTo(-s * 0.28, -s * 0.36); c.lineTo(s * 0.38, 0); c.lineTo(-s * 0.28, s * 0.36);
      c.closePath(); c.fill();
    } else if (name === 'grid') {
      var g = s * 0.30, off = s * 0.06;
      c.fillRect(-g - off, -g - off, g, g); c.fillRect(off, -g - off, g, g);
      c.fillRect(-g - off, off, g, g); c.fillRect(off, off, g, g);
    } else if (name === 'rules') {
      c.lineWidth = Math.max(2, s * 0.11);
      for (var k = -1; k <= 1; k++) {
        c.beginPath(); c.moveTo(-s * 0.34, k * s * 0.26); c.lineTo(s * 0.34, k * s * 0.26); c.stroke();
        c.beginPath(); c.arc(s * 0.42, k * s * 0.26, s * 0.05, 0, Math.PI * 2); c.fill();
      }
    } else if (name === 'back') {
      c.lineWidth = Math.max(2, s * 0.16);
      c.beginPath(); c.moveTo(s * 0.10, -s * 0.34); c.lineTo(-s * 0.24, 0); c.lineTo(s * 0.10, s * 0.34); c.stroke();
    } else if (name === 'share') {
      c.lineWidth = Math.max(2, s * 0.09);
      c.beginPath(); c.moveTo(-s * 0.20, -s * 0.20); c.lineTo(s * 0.20, 0); c.lineTo(-s * 0.20, s * 0.20); c.stroke();
      var dots = [[-0.30, -0.26], [0.34, 0], [-0.30, 0.26]];
      dots.forEach(function (d) {
        c.beginPath(); c.arc(d[0] * s, d[1] * s, s * 0.12, 0, Math.PI * 2); c.fill();
      });
    }
    c.restore();
    c.lineWidth = 1;
  };

  // Rounded "pill" used by HUD chips.
  Renderer.prototype.chip = function (x, y, w, h, label, bg, fg, iconName, iconColor) {
    var c = this.ctx;
    c.fillStyle = 'rgba(60,90,120,0.12)';
    this.roundRect(x, y + 2, w, h, h / 2); c.fill();
    c.fillStyle = bg;
    this.roundRect(x, y, w, h, h / 2); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 1.5;
    this.roundRect(x, y, w, h, h / 2); c.stroke(); c.lineWidth = 1;
    var tx = x + w / 2;
    if (iconName) {
      this.icon(iconName, x + 17, y + h / 2, h * 0.5, iconColor || fg);
      tx = x + w / 2 + 8;
    }
    c.fillStyle = fg; c.font = 'bold ' + (h > 32 ? 15 : 13) + 'px sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(label, tx, y + h / 2 + 1);
    c.textBaseline = 'alphabetic';
  };

  // Distance to keep the top-right UI clear of the WeChat capsule
  // (main.js sets menuLeft from wx.getMenuButtonBoundingClientRect).
  Renderer.prototype.rightSafe = function () {
    if (this.menuLeft && this.menuLeft > 40 && this.menuLeft < this.W) {
      return Math.max(12, this.W - this.menuLeft + 8);
    }
    return 12;
  };

  Renderer.prototype.measure = function (text, font) {
    var c = this.ctx;
    c.font = font || '13px sans-serif';
    if (c.measureText) { var m = c.measureText(text); return m.width || 0; }
    return String(text).length * 8;
  };

  // Soft coloured halo behind a shootable / hinted balloon. A radial
  // gradient ring reads as "glow" without the cost of shadowBlur.
  Renderer.prototype.balloonGlow = function (cx, cy, r, color, hinted) {
    var c = this.ctx;
    var glow = hinted ? GOLD : color;
    var g = c.createRadialGradient(cx, cy, r * 0.55, cx, cy, r * 1.18);
    g.addColorStop(0, rgba(glow, 0));
    g.addColorStop(0.55, rgba(glow, hinted ? 0.30 : 0.18));
    g.addColorStop(1, rgba(glow, 0));
    c.fillStyle = g;
    c.beginPath(); c.arc(cx, cy, r * 1.18, 0, Math.PI * 2); c.fill();
  };

  // Layout for a play level. Same numbers are used by main.js tap
  // routing (via layoutForLevel) and by the draw code, so they agree.
  // The bottom bar sits above the home-indicator safe area, the slot +
  // picker group is anchored just above it, and the board fills the
  // space that is left (centred, with a cap so it never looks huge).
  // `slotCount` is the live slot count (4 normally, 5 after the
  // rewarded +1 slot unlock); default is LevelData.SLOTS.
  Renderer.prototype.layoutForLevel = function (level, slotCount) {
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
    var nSlots = slotCount || LevelData.SLOTS;
    var lay = {
      stageX: stageX, stageW: stageW, innerX: innerX, innerW: innerW,
      cell: cell, boardX: stageX + (stageW - boardW) / 2,
      boardY: boardTop + freeH * 0.5, boardW: boardW, boardH: boardH,
      slotsY: slotsY, slotW: innerW / nSlots, slotH: slotH,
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

  // Soft sky backdrop used by the level select and the play screen.
  Renderer.prototype.clear = function () {
    var c = this.ctx, W = this.W, H = this.H;
    c.fillStyle = vGrad(c, 0, 0, 0, H, BG_TOP, BG_BOTTOM);
    c.fillRect(0, 0, W, H);
    // a few very faint bubbles for depth
    c.fillStyle = 'rgba(255,255,255,0.45)';
    var dots = [[0.10, 0.14, 26], [0.90, 0.10, 15], [0.82, 0.62, 20], [0.08, 0.70, 17]];
    for (var i = 0; i < dots.length; i++) {
      c.beginPath(); c.arc(W * dots[i][0], H * dots[i][1], dots[i][2], 0, Math.PI * 2); c.fill();
    }
  };

  // Home-screen sky: deep-to-pale blue gradient, a warm sun glow, and
  // drifting clouds. Drawn every frame so it can animate gently.
  Renderer.prototype.fillSky = function () {
    var c = this.ctx, W = this.W, H = this.H;
    var t = this.timeMs || 0;
    c.fillStyle = vGrad(c, 0, 0, 0, H, SKY_TOP, SKY_BOTTOM);
    c.fillRect(0, 0, W, H);
    var sx = W - 54, sy = (this.safeTop || 0) + 44;
    var sg = c.createRadialGradient(sx, sy, 6, sx, sy, 80);
    sg.addColorStop(0, 'rgba(255,247,205,0.95)');
    sg.addColorStop(0.45, 'rgba(255,236,150,0.42)');
    sg.addColorStop(1, 'rgba(255,236,150,0)');
    c.fillStyle = sg;
    c.beginPath(); c.arc(sx, sy, 80, 0, Math.PI * 2); c.fill();
    var drift = Math.sin(t / 5200) * 8;
    drawCloud(c, 22 + drift, 190 + Math.sin(t / 4300) * 4, 0.7);
    drawCloud(c, W - 100 - drift, 258, 0.52);
    drawCloud(c, 36 - drift, H - 150, 0.62);
    drawCloud(c, W - 116 + drift, H - 100, 0.72);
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
      c.save();
      c.shadowColor = 'rgba(245,166,35,0.55)';
      c.shadowBlur = r * 0.9;
      c.fillStyle = vGrad(c, cx, cy - r, cx, cy + r, '#ffe36b', '#f5a623');
      c.fill();
      c.restore();
      c.strokeStyle = '#e08e00'; c.lineWidth = Math.max(1, r * 0.12);
      c.stroke(); c.lineWidth = 1;
    } else {
      c.fillStyle = 'rgba(80,70,50,0.06)';
      c.fill();
      c.strokeStyle = '#d9cdb8'; c.lineWidth = Math.max(1, r * 0.12);
      c.stroke(); c.lineWidth = 1;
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

  // Rings, HP bar and the 「剩 X 箭」 label stay Canvas-drawn: they are
  // UI, not sprite art. Non-shootable balloons stay colourful (72%)
  // instead of washing out — only their glow is removed.
  Renderer.prototype.hintRing = function (cx, cy, r, t) {
    var c = this.ctx;
    c.save();
    c.translate(cx, cy); c.rotate((t / 700) % (Math.PI * 2));
    if (c.setLineDash) c.setLineDash([7, 6]);
    c.strokeStyle = '#ffb300'; c.lineWidth = 3.5;
    c.beginPath(); c.arc(0, 0, r + 7, 0, Math.PI * 2); c.stroke();
    if (c.setLineDash) c.setLineDash([]);
    c.restore();
    c.fillStyle = 'rgba(255,214,64,0.95)';
    for (var i = 0; i < 3; i++) {
      var a = t / 500 + i * 2.09;
      c.beginPath();
      c.arc(cx + Math.cos(a) * (r + 7), cy + Math.sin(a) * (r + 7), 2.4, 0, Math.PI * 2);
      c.fill();
    }
    c.lineWidth = 1;
  };

  Renderer.prototype.hpBar = function (cx, y, w, frac, col) {
    var c = this.ctx, h = 10, x = cx - w / 2;
    c.fillStyle = 'rgba(40,32,20,0.28)';
    this.roundRect(x - 2, y - 2, w + 4, h + 4, (h + 4) / 2); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.55)';
    this.roundRect(x, y, w, h, h / 2); c.fill();
    var f = Math.max(0, Math.min(1, frac));
    if (f > 0) {
      var g = vGrad(c, 0, y, 0, y + h, '#ffffff', col.main);
      c.fillStyle = g;
      this.roundRect(x, y, Math.max(w * f, h), h, h / 2); c.fill();
    }
    c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 1;
    this.roundRect(x, y, w, h, h / 2); c.stroke();
  };

  Renderer.prototype.ammoPill = function (cx, y, label) {
    var c = this.ctx;
    var font = 'bold 13px sans-serif';
    var pw = this.measure(label, font) + 18, ph = 20;
    c.fillStyle = 'rgba(20,30,45,0.55)';
    this.roundRect(cx - pw / 2, y, pw, ph, ph / 2); c.fill();
    c.fillStyle = '#ffffff'; c.font = font;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(label, cx, y + ph / 2 + 1);
    c.textBaseline = 'alphabetic';
  };

  Renderer.prototype.drawBalloon = function (b, lay, shootable, hinted) {
    var c = this.ctx;
    var t = this.timeMs || 0;
    var phase = b.x * 1.9 + b.y * 2.7 + (b.type === 'big' ? 1.7 : 0);
    var bob = Math.sin(t / 700 + phase) * (b.type === 'big' ? 2.2 : 1.4);
    // Refill fall: while fallT < 1 the balloon slides from its old
    // row (fallFrom, which may be negative — above the board) to its
    // logical row, eased. The logical row never moves after the fall.
    var vy = b.y;
    if (b.fallFrom !== undefined && b.fallT !== undefined && b.fallT < 1) {
      var e = 1 - Math.pow(1 - b.fallT, 3); // easeOutCubic
      vy = b.fallFrom + (b.y - b.fallFrom) * e;
    }
    var cx = lay.boardX + (b.x + b.w / 2) * lay.cell;
    var cy = lay.boardY + (vy + b.h / 2) * lay.cell + bob;
    var col = LevelData.COLORS[b.color];
    var img = this.sprite('balloon-' + b.color);
    var alpha = shootable ? 1 : 0.72;

    if (img) {
      if (b.type === 'big') {
        var size = lay.cell * 1.86; // fills the 2x2 footprint
        if (shootable || hinted) this.balloonGlow(cx, cy, size * 0.5, col.main, hinted);
        c.globalAlpha = alpha;
        c.drawImage(img, cx - size / 2, cy - size / 2, size, size);
        c.globalAlpha = 1;
        if (hinted) this.hintRing(cx, cy, size * 0.5, t);
        this.hpBar(cx, cy - size / 2 - 16, size * 0.9, b.hp / b.maxHp, col);
        this.ammoPill(cx, cy + size * 0.20, '剩 ' + b.hp + ' 箭');
      } else {
        var ssize = lay.cell * 0.92;
        if (shootable || hinted) this.balloonGlow(cx, cy, ssize * 0.5, col.main, hinted);
        c.globalAlpha = alpha;
        c.drawImage(img, cx - ssize / 2, cy - ssize / 2, ssize, ssize);
        c.globalAlpha = 1;
        if (hinted) this.hintRing(cx, cy, ssize * 0.5, t);
      }
      return;
    }

    // ---- Canvas fallback (sprite still loading / missing) ----
    var rr = b.type === 'big' ? lay.cell * 0.62 : lay.cell * 0.36;
    if (shootable || hinted) this.balloonGlow(cx, cy, rr, col.main, hinted);
    c.globalAlpha = alpha;
    c.strokeStyle = '#cdbfa8'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(cx, cy + rr * 0.9); c.lineTo(cx, cy + rr + 14); c.stroke();
    var g = c.createRadialGradient(cx - rr * 0.3, cy - rr * 0.35, rr * 0.15, cx, cy, rr);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.18, shade(col.main, 0.35));
    g.addColorStop(1, col.main);
    c.fillStyle = g;
    c.beginPath(); c.arc(cx, cy, rr, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.9)';
    c.lineWidth = Math.max(2, rr * 0.08);
    c.beginPath(); c.arc(cx, cy, rr, 0, Math.PI * 2); c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.55)';
    c.beginPath(); c.arc(cx - rr * 0.32, cy - rr * 0.34, rr * 0.2, 0, Math.PI * 2); c.fill();
    this.smiley(cx, cy - rr * 0.08, rr, b.type === 'big');
    c.fillStyle = col.dark;
    c.beginPath();
    c.moveTo(cx - rr * 0.12, cy + rr * 0.92); c.lineTo(cx + rr * 0.12, cy + rr * 0.92);
    c.lineTo(cx, cy + rr * 1.08); c.closePath(); c.fill();
    c.globalAlpha = 1;
    c.lineWidth = 1;
    if (hinted) this.hintRing(cx, cy, rr, t);
    if (b.type === 'big') {
      this.hpBar(cx, cy - rr - 16, rr * 2, b.hp / b.maxHp, col);
      this.ammoPill(cx, cy + rr * 0.55, '剩 ' + b.hp + ' 箭');
    }
  };

  // Drawn bow (the PNG sprite reads as a thin bent line at slot size,
  // so we draw a bolder one): thick white-outlined limb, visible arrow
  // head, and up to 3 ammo pips instead of a cramped text label.
  Renderer.prototype.drawBow = function (x, y, w, h, color, ammo) {
    var c = this.ctx;
    var col = LevelData.COLORS[color] || LevelData.COLORS.red;
    var hasAmmo = ammo !== undefined && ammo !== null;
    var S = Math.min(w, hasAmmo ? h * 0.72 : h) * 0.94;
    var cx = x + w / 2;
    var cy = y + (hasAmmo ? h * 0.44 : h / 2);
    var bowX = cx - S * 0.12;
    var top = cy - S * 0.34, bot = cy + S * 0.34;
    var bulge = S * 0.32;
    c.lineCap = 'round'; c.lineJoin = 'round';

    // White outline behind the limb.
    c.strokeStyle = 'rgba(255,255,255,0.96)';
    c.lineWidth = S * 0.21;
    c.beginPath();
    c.moveTo(bowX + S * 0.20, top);
    c.quadraticCurveTo(bowX - bulge * 2.1, cy, bowX + S * 0.20, bot);
    c.stroke();

    // Coloured limb.
    c.strokeStyle = col.main;
    c.lineWidth = S * 0.14;
    c.beginPath();
    c.moveTo(bowX + S * 0.20, top);
    c.quadraticCurveTo(bowX - bulge * 2.1, cy, bowX + S * 0.20, bot);
    c.stroke();

    // Grip.
    c.strokeStyle = col.dark;
    c.lineWidth = S * 0.16;
    c.beginPath();
    c.moveTo(bowX - bulge * 0.95, cy - S * 0.11);
    c.lineTo(bowX - bulge * 0.95, cy + S * 0.11);
    c.stroke();

    // String.
    c.strokeStyle = '#c9b7a0';
    c.lineWidth = Math.max(1.2, S * 0.035);
    c.beginPath();
    c.moveTo(bowX + S * 0.20, top);
    c.lineTo(bowX + S * 0.20, bot);
    c.stroke();

    // Nocked arrow shaft.
    c.strokeStyle = '#8a6a44';
    c.lineWidth = Math.max(1.5, S * 0.055);
    c.beginPath();
    c.moveTo(bowX + S * 0.12, cy);
    c.lineTo(bowX + S * 0.66, cy);
    c.stroke();

    // Arrow head.
    c.fillStyle = col.main;
    c.strokeStyle = col.dark;
    c.lineWidth = Math.max(1, S * 0.02);
    c.beginPath();
    c.moveTo(bowX + S * 0.76, cy);
    c.lineTo(bowX + S * 0.60, cy - S * 0.10);
    c.lineTo(bowX + S * 0.63, cy);
    c.lineTo(bowX + S * 0.60, cy + S * 0.10);
    c.closePath(); c.fill(); c.stroke();

    // Fletching near the string.
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.moveTo(bowX + S * 0.14, cy);
    c.lineTo(bowX - S * 0.02, cy - S * 0.10);
    c.lineTo(bowX + S * 0.04, cy);
    c.lineTo(bowX - S * 0.02, cy + S * 0.10);
    c.closePath(); c.fill();

    // Ammo pips.
    if (hasAmmo) {
      var n = Math.max(0, Math.round(ammo));
      var pipGap = Math.min(10, w * 0.16);
      var pipR = Math.min(3.4, w * 0.055);
      var pipY = y + h - 8;
      for (var i = 0; i < 3; i++) {
        c.beginPath();
        c.arc(cx + (i - 1) * pipGap, pipY, pipR, 0, Math.PI * 2);
        c.fillStyle = i < n ? col.main : 'rgba(90,70,40,0.16)';
        c.fill();
      }
    }
    c.lineWidth = 1;
  };

  // ---- screens ----
  // Home: sky + drifting clouds, gear top-left, star pill top-right,
  // big gradient title on a tagline pill, glossy PLAY, and a balanced
  // 3-button dock (選關 / 規則 / 音效). Decorative balloons spread
  // through the lower space so the screen never looks empty.
  Renderer.prototype.drawHome = function (progress, nextLevelId, soundOn) {
    var c = this.ctx, W = this.W, H = this.H;
    var self = this;
    var t = this.timeMs || 0;
    var topY = (this.safeTop || 0) + 10;
    this.fillSky();
    var rects = [];

    // Settings gear in a white circle.
    c.fillStyle = 'rgba(30,80,130,0.16)';
    c.beginPath(); c.arc(32, topY + 23, 20, 0, Math.PI * 2); c.fill();
    c.fillStyle = WHITE;
    c.beginPath(); c.arc(32, topY + 21, 20, 0, Math.PI * 2); c.fill();
    this.icon('gear', 32, topY + 21, 20, '#5b7b9a');
    rects.push({ id: 'settings', x: 10, y: topY - 2, w: 44, h: 44 });

    // Total stars pill, top-right (kept clear of the WeChat capsule).
    var total = LevelData.totalStars(progress && progress.stars);
    this.chip(W - this.rightSafe() - 90, topY + 4, 90, 34, '★ ' + total, 'rgba(255,255,255,0.95)', GOLD_DARK);

    // Title with a thick white outline + candy gradient.
    var titleY = topY + (H < 640 ? 92 : 112);
    var titleSize = Math.min(44, Math.round(W * 0.112));
    c.font = 'bold ' + titleSize + 'px sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = Math.max(4, titleSize * 0.17);
    c.strokeStyle = 'rgba(255,255,255,0.95)';
    c.strokeText('射箭消除', W / 2, titleY);
    c.fillStyle = vGrad(c, W / 2 - 120, titleY - 20, W / 2 + 120, titleY + 20, PINK, ORANGE);
    c.fillText('射箭消除', W / 2, titleY);
    c.lineWidth = 1;
    c.textBaseline = 'alphabetic';

    // Tagline on a soft translucent pill.
    var tag = '撳色 · 放弓 · 箭自己射爆氣球';
    var tagFont = 'bold 14px sans-serif';
    var tagW = this.measure(tag, tagFont) + 34;
    this.chip(W / 2 - tagW / 2, titleY + 26, tagW, 28, tag, 'rgba(255,255,255,0.55)', '#3f6f96');

    // Big glossy green PLAY.
    var playW = Math.min(W - 84, 288);
    var playX = (W - playW) / 2;
    var playY = titleY + 74;
    var playH = 66;
    var playLabel = nextLevelId > 1 ? '繼續第 ' + nextLevelId + ' 關' : '開始遊戲';
    c.fillStyle = 'rgba(30,70,20,0.22)';
    this.roundRect(playX, playY + 5, playW, playH, playH / 2); c.fill();
    c.fillStyle = vGrad(c, 0, playY, 0, playY + playH, GREEN_TOP, GREEN_BOTTOM);
    this.roundRect(playX, playY, playW, playH, playH / 2); c.fill();
    c.save();
    this.roundRect(playX + 3, playY + 3, playW - 6, playH * 0.48, playH / 2); c.clip();
    c.fillStyle = 'rgba(255,255,255,0.30)';
    c.fillRect(playX + 3, playY + 3, playW - 6, playH * 0.48);
    c.restore();
    c.strokeStyle = 'rgba(255,255,255,0.92)'; c.lineWidth = 2.5;
    this.roundRect(playX, playY, playW, playH, playH / 2); c.stroke(); c.lineWidth = 1;
    var labelFont = 'bold 23px sans-serif';
    var labelW = this.measure(playLabel, labelFont);
    this.icon('play', W / 2 - labelW / 2 - 16, playY + playH / 2, 20, WHITE);
    c.fillStyle = WHITE; c.font = labelFont;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(playLabel, W / 2 + 12, playY + playH / 2 + 1);
    c.textBaseline = 'alphabetic';
    rects.push({ id: 'play', x: playX, y: playY, w: playW, h: playH });

    // Balanced dock: 選關 / 規則 / 音效.
    var dockY = playY + playH + 16;
    var gap = 12;
    var dockW = Math.min(W - 32, 366);
    var dockX = (W - dockW) / 2;
    var btnW = (dockW - gap * 2) / 3;
    var btnH = 54;
    this.button(dockX, dockY, btnW, btnH, '選關',
      { icon: 'grid', vertical: true, font: 11, iconColor: '#2f7bff' });
    rects.push({ id: 'select', x: dockX, y: dockY, w: btnW, h: btnH });
    this.button(dockX + btnW + gap, dockY, btnW, btnH, '規則',
      { icon: 'rules', vertical: true, font: 11, iconColor: '#ef8a1e' });
    rects.push({ id: 'rules', x: dockX + btnW + gap, y: dockY, w: btnW, h: btnH });
    this.button(dockX + (btnW + gap) * 2, dockY, btnW, btnH,
      soundOn ? '音效 開' : '音效 關',
      { icon: 'sound', iconExtra: soundOn ? 'on' : 'off', vertical: true, font: 11, iconColor: '#2fae52' });
    rects.push({ id: 'sound', x: dockX + (btnW + gap) * 2, y: dockY, w: btnW, h: btnH });

    // Decorative balloons spread through the space under the dock.
    var decoTop = dockY + btnH + 46;
    var decoBot = H - 54;
    var span = Math.max(0, decoBot - decoTop);
    var scale = H < 640 ? 0.74 : 1;
    var deco = [
      { fx: 0.18, fy: 0.18, color: 'red', s: 112, ph: 0 },
      { fx: 0.82, fy: 0.08, color: 'blue', s: 98, ph: 1.7 },
      { fx: 0.50, fy: 0.46, color: 'yellow', s: 80, ph: 3.1 },
      { fx: 0.19, fy: 0.80, color: 'green', s: 90, ph: 4.2 },
      { fx: 0.81, fy: 0.72, color: 'purple', s: 76, ph: 5.3 },
    ];
    deco.forEach(function (d) {
      var img = self.sprite('balloon-' + d.color);
      var s = d.s * scale;
      var bob = Math.sin(t / 900 + d.ph) * 4;
      var x = W * d.fx, y = decoTop + span * d.fy + bob;
      if (img) {
        c.drawImage(img, x - s / 2, y - s / 2, s, s);
      } else {
        var col = LevelData.COLORS[d.color];
        c.fillStyle = col.main;
        c.beginPath(); c.arc(x, y, s * 0.4, 0, Math.PI * 2); c.fill();
        self.smiley(x, y, s * 0.4, false);
      }
    });
    c.fillStyle = 'rgba(60,100,130,0.7)'; c.font = '12px sans-serif'; c.textAlign = 'center';
    c.fillText('休閒益智 · 廣告只係激勵影片，唔會中途彈出', W / 2, H - 22);
    return rects;
  };

  Renderer.prototype.drawLevelSelect = function (progress) {
    var c = this.ctx, W = this.W, H = this.H;
    this.clear();
    var rects = [];

    // Top bar: back chip, title, total stars.
    this.button(12, this.safeTop + 8, 44, 40, '', { icon: 'back', radius: 14 });
    rects.push({ id: 'back', x: 12, y: this.safeTop + 8, w: 44, h: 40 });
    var total = LevelData.totalStars(progress && progress.stars);
    this.chip(W - 12 - 84, this.safeTop + 12, 84, 32, '★ ' + total, 'rgba(255,255,255,0.95)', GOLD_DARK);
    c.fillStyle = INK; c.font = 'bold 26px sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('選關', W / 2, this.safeTop + 30);
    c.textBaseline = 'alphabetic';
    c.fillStyle = MUTED; c.font = '13px sans-serif';
    c.fillText('過上一關，先開下一關', W / 2, this.safeTop + 62);

    var cols = 5, gap = 12, starH = 28, rowGap = 16;
    var stageW = Math.min(W, 560);
    var size = Math.min(72, Math.floor((stageW - 32 - (cols - 1) * gap) / cols));
    var rows = Math.ceil(LevelData.LEVELS.length / cols);
    var gridW = cols * size + (cols - 1) * gap;
    var gridH = rows * (size + starH) + (rows - 1) * rowGap;
    var top = this.safeTop + 100, bottom = H - 100;
    var y0 = top + Math.max(0, (bottom - top - gridH) / 2);
    var x0 = (W - gridW) / 2;

    for (var i = 0; i < LevelData.LEVELS.length; i++) {
      var lv = LevelData.LEVELS[i];
      var col = i % cols, row = Math.floor(i / cols);
      var x = x0 + col * (size + gap);
      var y = y0 + row * (size + starH + rowGap);
      var unlocked = lv.id <= (progress.unlockedLevel || 1);
      var stars = (progress.stars && progress.stars[lv.id]) || 0;
      var done = stars > 0;
      c.fillStyle = 'rgba(60,90,120,0.14)';
      this.roundRect(x, y + 4, size, size, 18); c.fill();
      c.fillStyle = unlocked
        ? vGrad(c, 0, y, 0, y + size, '#ffffff', '#fff4dc')
        : '#eef4fa';
      this.roundRect(x, y, size, size, 18); c.fill();
      c.strokeStyle = done ? '#f5a623' : (unlocked ? LINE : '#dbe8f3');
      c.lineWidth = done ? 3 : 2;
      this.roundRect(x, y, size, size, 18); c.stroke(); c.lineWidth = 1;
      if (unlocked) {
        c.fillStyle = INK;
        c.font = 'bold ' + Math.round(size * 0.4) + 'px sans-serif';
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(String(lv.id), x + size / 2, y + size / 2 + size * 0.14);
        c.textBaseline = 'alphabetic';
      } else {
        this.drawLock(x + size / 2, y + size / 2, size * 0.55);
      }
      this.drawStarsRow(x + size / 2, y + size + 15, 6.5, stars);
      if (unlocked) rects.push({ id: 'level:' + lv.id, x: x, y: y, w: size, h: size });
    }

    var bw = 190, bx = (W - bw) / 2;
    var by = Math.min(y0 + gridH + 22, H - 72);
    this.button(bx, by, bw, 50, '返回主頁', { icon: 'home', font: 15 });
    rects.push({ id: 'back', x: bx, y: by, w: bw, h: 50 });
    return rects;
  };

  Renderer.prototype.drawHUD = function (game, lay) {
    var c = this.ctx;
    var x0 = lay.innerX, x1 = lay.innerX + lay.innerW;
    var y = this.safeTop + 8;
    var lvFont = 'bold 15px sans-serif';
    var lv = '第 ' + game.level.id + ' 關';
    var lvW = this.measure(lv, lvFont) + 30;
    this.chip(x0, y, lvW, 32, lv, 'rgba(255,255,255,0.96)', '#2f6b9a');
    var sc = '分數 ' + game.score;
    var scW = this.measure(sc, lvFont) + 30;
    this.chip(x1 - scW, y, scW, 32, sc, 'rgba(255,246,214,0.98)', GOLD_DARK);
    // Remaining balloons (visible + reserve) in the middle, so the
    // player can see a refill level is longer than the board. Only
    // drawn when it fits between the two chips with room to spare.
    var rm = '剩 ' + Logic.remainingTotal(game) + ' 粒';
    var rmW = this.measure(rm, lvFont) + 30;
    var rmX = (x0 + x1 - rmW) / 2;
    if (rmX - 8 >= x0 + lvW && rmX + rmW + 8 <= x1 - scW) {
      this.chip(rmX, y, rmW, 32, rm, 'rgba(255,255,255,0.92)', '#2f6b9a');
    }
  };

  // Play screen: board + slots + picker + bottom dock.
  // Returns { slotRects, pickRects, barRects, addSlotRect } for tap routing.
  Renderer.prototype.drawPlay = function (game) {
    var c = this.ctx, self = this;
    var lay = this.layoutForLevel(game.level, game.slots.length);
    var x1 = lay.innerX + lay.innerW;
    this.clear();
    this.drawHUD(game, lay);
    c.fillStyle = '#4f6f88'; c.font = '13px sans-serif'; c.textAlign = 'left';
    c.fillText(game.msg, lay.innerX, this.safeTop + 64, lay.innerW);

    // Sky board panel with depth.
    var pad = 12;
    c.fillStyle = 'rgba(40,90,140,0.16)';
    this.roundRect(lay.boardX - pad, lay.boardY - pad + 6,
      lay.boardW + pad * 2, lay.boardH + pad * 2, 30); c.fill();
    c.fillStyle = vGrad(c, 0, lay.boardY - pad, 0, lay.boardY + lay.boardH + pad,
      '#ffffff', '#e9f7ff');
    this.roundRect(lay.boardX - pad, lay.boardY - pad,
      lay.boardW + pad * 2, lay.boardH + pad * 2, 30); c.fill();
    c.strokeStyle = '#ffffff'; c.lineWidth = 3;
    this.roundRect(lay.boardX - pad, lay.boardY - pad,
      lay.boardW + pad * 2, lay.boardH + pad * 2, 30); c.stroke();
    c.strokeStyle = 'rgba(120,180,230,0.25)'; c.lineWidth = 1.5;
    this.roundRect(lay.boardX - pad + 5, lay.boardY - pad + 5,
      lay.boardW + pad * 2 - 10, lay.boardH + pad * 2 - 10, 25); c.stroke();
    c.lineWidth = 1;

    // Balloons, clipped to the board panel (plus a little above it,
    // so a big balloon on the top row keeps its HP bar) so a reserve
    // balloon dropping in from above the board slides in from behind
    // the panel's top edge instead of drawing over the HUD.
    c.save();
    c.beginPath();
    c.rect(lay.boardX - pad, lay.boardY - pad - 24,
      lay.boardW + pad * 2, lay.boardH + pad * 2 + 24);
    c.clip();
    game.board.forEach(function (b) {
      if (!b.alive) return;
      var shootable = Logic.isShootable(game, b);
      var hinted = game.hintTarget === b;
      self.drawBalloon(b, lay, shootable, hinted);
    });
    c.restore();

    // Floating +10 labels, with a white outline for readability.
    game.pops.forEach(function (p) {
      var cx = lay.boardX + (p.x + p.w / 2) * lay.cell;
      var cy = lay.boardY + (p.y + p.h / 2) * lay.cell;
      var label = p.label || '+10';
      c.globalAlpha = 1 - p.t;
      c.font = 'bold 17px sans-serif'; c.textAlign = 'center';
      c.lineWidth = 3; c.strokeStyle = 'rgba(255,255,255,0.92)';
      c.strokeText(label, cx, cy - p.t * 24);
      c.fillStyle = LevelData.COLORS[p.color].dark;
      c.fillText(label, cx, cy - p.t * 24);
      c.lineWidth = 1; c.globalAlpha = 1;
    });

    // Flying arrows: PNG sprite (256x64) rotated to the flight angle,
    // Canvas arrow as fallback. A soft trail + glow stays Canvas.
    game.projectiles.forEach(function (p) {
      var x = p.sx + (p.tx - p.sx) * p.t;
      var y = p.sy + (p.ty - p.sy) * p.t;
      var ang = Math.atan2(p.ty - p.sy, p.tx - p.sx);
      var img = self.sprite('arrow-' + p.color);
      var col = LevelData.COLORS[p.color];
      c.save(); c.translate(x, y); c.rotate(ang);
      c.strokeStyle = rgba(col.main, 0.18); c.lineWidth = 8;
      c.beginPath(); c.moveTo(-34, 0); c.lineTo(-4, 0); c.stroke();
      c.strokeStyle = 'rgba(0,0,0,.14)'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(-26, 0); c.lineTo(0, 0); c.stroke();
      if (img) {
        c.drawImage(img, -28, -8, 56, 14);
      } else {
        c.strokeStyle = col.dark; c.lineWidth = 3;
        c.beginPath(); c.moveTo(-22, 0); c.lineTo(6, 0); c.stroke();
        c.fillStyle = col.dark;
        c.beginPath(); c.moveTo(16, 0); c.lineTo(4, -6); c.lineTo(4, 6); c.closePath(); c.fill();
      }
      c.restore();
    });

    // Pop bursts: soft flash + ring + sparks.
    game.bursts.forEach(function (b) {
      var col = LevelData.COLORS[b.color];
      var r = 8 + b.t * (b.big ? 58 : 30);
      c.globalAlpha = 1 - b.t;
      c.fillStyle = rgba(col.main, 0.16);
      c.beginPath(); c.arc(b.x, b.y, r * 0.8, 0, Math.PI * 2); c.fill();
      c.strokeStyle = col.main; c.lineWidth = 4;
      c.beginPath(); c.arc(b.x, b.y, r, 0, Math.PI * 2); c.stroke();
      c.fillStyle = col.dark;
      for (var s = 0; s < 6; s++) {
        var a = s * 1.047 + b.t * 3;
        c.beginPath();
        c.arc(b.x + Math.cos(a) * r * 1.1, b.y + Math.sin(a) * r * 1.1,
          2.6 * (1 - b.t), 0, Math.PI * 2);
        c.fill();
      }
      c.globalAlpha = 1;
    });

    // ---- slots ----
    c.fillStyle = INK; c.font = 'bold 13px sans-serif'; c.textAlign = 'left';
    c.fillText('放弓嘅格', lay.innerX, lay.slotsY - 9);
    var qLabel = '箭袋 ' + Logic.bowsLeft(game);
    var qFont = 'bold 12px sans-serif';
    var qW = this.measure(qLabel, qFont) + 22;
    this.chip(x1 - qW, lay.slotsY - 26, qW, 22, qLabel, 'rgba(255,255,255,0.92)', '#2f6b9a');
    // +1 slot, once per level via rewarded video (the grant lives in
    // main.js). The pill sits in the slots header row, left of the
    // quiver chip: the row is otherwise just a label, so it fits even
    // at 320px wide. Once unlocked it greys out and stops being a tap
    // target (addSlotRect stays null).
    var addSlotRect = null;
    var asLabel = game.extraSlotUnlocked ? '已加格' : '＋ 加一格';
    var asW = this.measure(asLabel, qFont) + 32; // room for the play icon
    var asX = x1 - qW - 8 - asW, asY = lay.slotsY - 26;
    if (game.extraSlotUnlocked) {
      this.chip(asX, asY, asW, 22, asLabel, '#dfe6ec', '#8a97a3');
    } else {
      this.chip(asX, asY, asW, 22, asLabel, '#ff9f43', '#ffffff', 'play', '#ffffff');
      addSlotRect = { id: 'addslot', x: asX, y: asY, w: asW, h: 22 };
    }
    var slotRects = [];
    game.slots.forEach(function (bow, i) {
      var x = lay.innerX + i * lay.slotW, y = lay.slotsY;
      var w = lay.slotW - 6, h = lay.slotH;
      c.fillStyle = 'rgba(40,90,140,0.12)';
      self.roundRect(x, y + 3, w, h, 13); c.fill();
      if (bow) {
        var bc = LevelData.COLORS[bow.color];
        c.fillStyle = vGrad(c, 0, y, 0, y + h, '#ffffff', '#fff8ec');
        self.roundRect(x, y, w, h, 13); c.fill();
        c.fillStyle = bc.main;
        self.roundRect(x + 10, y + 3, w - 20, 4, 2); c.fill();
        c.strokeStyle = rgba(bc.dark, 0.55); c.lineWidth = 2;
        self.roundRect(x, y, w, h, 13); c.stroke(); c.lineWidth = 1;
        var bw = Math.min(w - 10, 100);
        self.drawBow(x + (w - bw) / 2, y + 7, bw, h - 12, bow.color, bow.ammo);
      } else {
        // Empty slot. No selection highlight any more: tapping a
        // colour in the picker places the bow straight away (2026-12-07).
        c.fillStyle = 'rgba(255,255,255,0.55)';
        self.roundRect(x, y, w, h, 13); c.fill();
        if (c.setLineDash) c.setLineDash([6, 5]);
        c.strokeStyle = 'rgba(140,160,180,0.5)'; c.lineWidth = 1.5;
        self.roundRect(x, y, w, h, 13); c.stroke();
        if (c.setLineDash) c.setLineDash([]);
        c.lineWidth = 1;
        c.fillStyle = '#9aa8b6'; c.font = '12px sans-serif'; c.textAlign = 'center';
        c.fillText('空格', x + w / 2, y + h / 2 + 5);
      }
      slotRects.push({ id: 'slot:' + i, x: x, y: y, w: w, h: h });
    });

    // ---- colour picker ----
    // One tap places the bow straight into the first empty slot
    // (2026-12-07): no selected state, no checkmark any more.
    c.fillStyle = INK; c.font = 'bold 13px sans-serif'; c.textAlign = 'left';
    c.fillText('撳一下，直接放上格', lay.innerX, lay.pickY - 9);
    var ofLabel = '場上 ' + Logic.deployedBows(game);
    var ofW = this.measure(ofLabel, qFont) + 22;
    this.chip(x1 - ofW, lay.pickY - 26, ofW, 22, ofLabel, 'rgba(255,255,255,0.92)', '#2f6b9a');
    var pickRects = [];
    var keys = Object.keys(game.inventory);
    keys.forEach(function (col, i) {
      var x = lay.innerX + i * lay.pickW, y = lay.pickY;
      var w = lay.pickW - 6, h = lay.pickH;
      var empty = (game.inventory[col] || 0) <= 0;
      var cc = LevelData.COLORS[col];
      c.fillStyle = 'rgba(40,90,140,0.12)';
      self.roundRect(x, y + 3, w, h, 14); c.fill();
      c.fillStyle = empty ? '#f2f5f8'
        : vGrad(c, 0, y, 0, y + h, '#ffffff', rgba(cc.main, 0.10));
      self.roundRect(x, y, w, h, 14); c.fill();
      c.strokeStyle = empty ? '#d6dee6' : rgba(cc.main, 0.45);
      c.lineWidth = 2;
      self.roundRect(x, y, w, h, 14); c.stroke(); c.lineWidth = 1;
      if (!empty) {
        var bw2 = Math.min(w - 12, 110);
        self.drawBow(x + (w - bw2) / 2, y + 3, bw2, h - 14, col, null);
      }
      // count badge
      var cnt = '× ' + (game.inventory[col] || 0);
      var cf = 'bold 11px sans-serif';
      var cw = self.measure(cnt, cf) + 14;
      c.fillStyle = empty ? '#c2ccd6' : cc.dark;
      self.roundRect(x + w / 2 - cw / 2, y + h - 16, cw, 15, 7.5); c.fill();
      c.fillStyle = '#ffffff'; c.font = cf;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(cnt, x + w / 2, y + h - 8);
      c.textBaseline = 'alphabetic';
      pickRects.push({ id: 'pick:' + col, x: x, y: y, w: w, h: h });
    });

    // ---- bottom dock ----
    var barRects = [];
    var labels = [
      { id: 'home', label: '主頁', icon: 'home', color: '#2f7bff' },
      { id: 'restart', label: '重開', icon: 'restart', color: '#ef8a1e' },
      { id: 'hint', label: '提示', icon: 'hint', color: '#e0a300' },
      { id: 'addbow', label: '+ 弓', icon: 'plus', color: '#2fae52' },
    ];
    var bw = (lay.innerW - 3 * 8) / 4;
    labels.forEach(function (b, i) {
      var x = lay.innerX + i * (bw + 8), y = lay.barY;
      self.button(x, y, bw, lay.barH, b.label,
        { icon: b.icon, vertical: true, font: 11, iconColor: b.color });
      barRects.push({ id: b.id, x: x, y: y, w: bw, h: lay.barH });
    });
    return { slotRects: slotRects, pickRects: pickRects, barRects: barRects, addSlotRect: addSlotRect, layout: lay };
  };

  // Overlay panel (win / fail / stuck / rules / settings). `lines` is
  // a string or array; `opts.stars` (0-3) draws a star row and, from
  // 2 stars, celebratory confetti around the panel. Returns rects.
  Renderer.prototype.drawOverlay = function (title, lines, buttons, opts) {
    var c = this.ctx, W = this.W, H = this.H;
    if (typeof lines === 'string') lines = [lines];
    opts = opts || {};
    var hasStars = typeof opts.stars === 'number';
    var starBlock = hasStars ? 64 : 0;
    var panelW = Math.min(W - 44, 344);
    var panelH = 108 + starBlock + lines.length * 24 + 72;
    var px = (W - panelW) / 2, py = (H - panelH) / 2;

    // Dim the scene.
    c.fillStyle = 'rgba(18,32,52,0.5)';
    c.fillRect(0, 0, W, H);

    // Confetti around the panel for a 2-3 star win.
    if (hasStars && opts.stars >= 2) {
      var t = this.timeMs || 0;
      var conf = ['#ff6fa5', '#ffc300', '#4fb52b', '#2f7bff', '#a55eff'];
      for (var i = 0; i < 26; i++) {
        var seed = i * 97.13;
        var cx2 = (seed % W + Math.sin(t / 1200 + i) * 12 + W) % W;
        var cy2 = ((seed * 1.7 + t * 0.06 * (0.6 + (i % 4) * 0.15)) % (H + 40)) - 20;
        var ss = 4 + (i % 3) * 2;
        c.save(); c.translate(cx2, cy2); c.rotate(t / 600 + i);
        c.globalAlpha = 0.78;
        c.fillStyle = conf[i % conf.length];
        c.fillRect(-ss / 2, -ss / 4, ss, ss / 2);
        c.restore();
      }
      c.globalAlpha = 1;
    }

    // Panel with a soft drop shadow + cream gradient.
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.35)';
    c.shadowBlur = 26; c.shadowOffsetY = 10;
    c.fillStyle = vGrad(c, 0, py, 0, py + panelH, '#fffdf8', '#fff4df');
    this.roundRect(px, py, panelW, panelH, 26); c.fill();
    c.restore();
    c.strokeStyle = 'rgba(255,255,255,0.9)'; c.lineWidth = 3;
    this.roundRect(px, py, panelW, panelH, 26); c.stroke();
    c.strokeStyle = LINE; c.lineWidth = 1;
    this.roundRect(px, py, panelW, panelH, 26); c.stroke();

    // Candy accent bar under the top edge.
    c.fillStyle = vGrad(c, px + 20, 0, px + panelW - 20, 0, PINK, ORANGE);
    this.roundRect(px + 22, py + 16, panelW - 44, 6, 3); c.fill();

    c.fillStyle = INK; c.font = 'bold 25px sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    c.fillText(title, W / 2, py + 54);

    if (hasStars) this.drawStarsRow(W / 2, py + 94, 18, opts.stars);

    c.fillStyle = '#7d6a55'; c.font = '14px sans-serif'; c.fontWeight = 'normal';
    lines.forEach(function (ln, i) {
      c.fillText(ln, W / 2, py + 86 + starBlock + i * 24);
    });

    var rects = [];
    var bw = (panelW - 32 - (buttons.length - 1) * 8) / buttons.length;
    buttons.forEach(function (b, i) {
      var x = px + 16 + i * (bw + 8), y = py + panelH - 58;
      var primary = b.primary === true || b.id === 'next' || b.id === 'gotit' ||
        b.id === 'restart';
      this.button(x, y, bw, 46, b.label, primary
        ? { bg: '#ff7aa2', color: '#ffffff', border: '#e85c88', font: 16 }
        : { font: 15 });
      rects.push({ id: b.id, x: x, y: y, w: bw, h: 46 });
    }, this);
    return rects;
  };

  var api = { Renderer: Renderer };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RendererModule = api;
})(typeof window !== 'undefined' ? window : globalThis);
