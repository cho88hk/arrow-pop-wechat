// renderer.js — Canvas 2D drawing for arrow-pop-wechat.
// "Soft Pastel" style (2026-12-10, docs/cupid-design.md — Toy
// Sticker v2 superseded): the Cupid reference's dreamy sky —
// lavender -> pink -> peach, soft clouds, sparkles, tiny floating
// hearts — with pale pink-white panels, soft mauve outlines and
// gentle shadows, no hard edges, no gloss gradients. Balloons are
// now hearts (heart-<colour>.png) and placed bows are Cupids
// (cupid-<colour>.png); both use the PNG sprites (images/,
// transparent) with Canvas fallbacks while a sprite is loading or
// if a file is missing. The old balloon-/bow- PNGs stay on disk
// unused. No realistic military, no blood.
// Returns rect lists ({id,x,y,w,h}) so main.js can route taps.

(function (root) {
  'use strict';

  var LevelData = (typeof require === 'function')
    ? require('./levelData.js')
    : root.LevelData;
  var Logic = (typeof require === 'function')
    ? require('./logic.js')
    : root.Logic;

  // ---- palette (Soft Pastel, 2026-12-10, docs/cupid-design.md) ----
  var INK = '#7a5e78';          // muted mauve: all outlines + body text
  var MUTED = '#a98ba6';
  var LINE = '#f0d3e2';
  var BG_TOP = '#dcd5f6';       // pastel sky: lavender -> pink -> peach
  var BG_MID = '#f9cfe3';
  var BG_BOTTOM = '#ffe6c8';
  var PANEL = '#fff8fc';        // pale pink-white card / board panel
  var PANEL_LINE = '#f4c8dc';   // soft pink panel outline
  var WHITE = '#ffffff';
  var SKY_TOP = '#dcd5f6';      // home sky, same pastel gradient
  var SKY_MID = '#f9cfe3';
  var SKY_BOTTOM = '#ffe6c8';
  var PINK = '#ff8fb2';         // title gradient start, PLAY, accents
  var LILAC = '#c9b8f0';        // title gradient end
  var PLAY_PINK = '#ff8fb2';    // soft pastel PLAY button
  var GOLD = '#ffc300';
  var GOLD_DARK = '#8a5a00';
  var BOARD_BORDER = '#f4c8dc'; // soft pink border on the pale board
  var BOARD_FILL = '#fff8fc';   // pale pink-white board panel
  var EMPTY_SLOT = '#fdf0f6';   // pale empty-slot card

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

  function drawCloud(ctx, x, y, s, color) {
    ctx.fillStyle = color || 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(x, y, 20 * s, 0, Math.PI * 2);
    ctx.arc(x + 20 * s, y - 9 * s, 15 * s, 0, Math.PI * 2);
    ctx.arc(x + 40 * s, y, 17 * s, 0, Math.PI * 2);
    ctx.arc(x + 20 * s, y + 5 * s, 16 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  // Four-point sparkle (a small diamond star), for the pastel sky.
  function drawSparkle(ctx, x, y, r, color) {
    var k = 0.28;
    ctx.fillStyle = color || 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r * k, y - r * k);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x + r * k, y + r * k);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r * k, y + r * k);
    ctx.lineTo(x - r, y);
    ctx.lineTo(x - r * k, y - r * k);
    ctx.closePath(); ctx.fill();
  }

  // Tiny heart (same classic curve as tools/generate-hearts.py),
  // for floating decoration in the pastel sky. No face, no outline.
  function drawMiniHeart(ctx, cx, cy, s, color) {
    ctx.fillStyle = color || 'rgba(255,143,178,0.55)';
    ctx.beginPath();
    for (var i = 0; i <= 48; i++) {
      var t = 2 * Math.PI * i / 48;
      var x = 16 * Math.pow(Math.sin(t), 3);
      var y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) -
        2 * Math.cos(3 * t) - Math.cos(4 * t);
      var px = cx + x * s / 16, py = cy - y * s / 16 + s * 0.1;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();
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

  // Soft pastel button: flat fill, gentle mauve shadow, thin soft
  // outline, no gloss gradient. `opts.vertical` stacks the icon above
  // the label (used by the play-screen dock).
  Renderer.prototype.button = function (x, y, w, h, label, opts) {
    var c = this.ctx;
    opts = opts || {};
    var bg = opts.bg || WHITE;
    var r = opts.radius != null ? opts.radius : Math.min(h / 2, 16);
    if (opts.shadow !== false) {
      c.fillStyle = 'rgba(190,150,180,0.25)';
      this.roundRect(x, y + 3, w, h, r); c.fill();
    }
    c.fillStyle = bg;
    this.roundRect(x, y, w, h, r); c.fill();
    c.strokeStyle = opts.border || PANEL_LINE;
    c.lineWidth = opts.selected ? 2.5 : 2;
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
    } else if (name === 'trophy') {
      // Cup: bowl + stem + base + two handles (leaderboard dock icon).
      c.beginPath();
      c.moveTo(-s * 0.30, -s * 0.38); c.lineTo(s * 0.30, -s * 0.38);
      c.lineTo(s * 0.22, s * 0.02); c.lineTo(-s * 0.22, s * 0.02);
      c.closePath(); c.fill();
      c.fillRect(-s * 0.08, s * 0.02, s * 0.16, s * 0.22);
      c.fillRect(-s * 0.26, s * 0.24, s * 0.52, s * 0.10);
      c.lineWidth = Math.max(1.5, s * 0.09);
      c.beginPath(); c.arc(-s * 0.30, -s * 0.14, s * 0.14, Math.PI * 0.5, Math.PI * 1.5); c.stroke();
      c.beginPath(); c.arc(s * 0.30, -s * 0.14, s * 0.14, -Math.PI * 0.5, Math.PI * 0.5); c.stroke();
    }
    c.restore();
    c.lineWidth = 1;
  };

  // Rounded "pill" used by HUD chips: soft pastel, gentle shadow,
  // thin soft outline.
  Renderer.prototype.chip = function (x, y, w, h, label, bg, fg, iconName, iconColor) {
    var c = this.ctx;
    c.fillStyle = 'rgba(190,150,180,0.22)';
    this.roundRect(x, y + 2, w, h, h / 2); c.fill();
    c.fillStyle = bg;
    this.roundRect(x, y, w, h, h / 2); c.fill();
    c.strokeStyle = PANEL_LINE; c.lineWidth = 1.5;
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
    // Floor 18px, not 24: a 7x9 board on a 320px-wide screen only
    // has ~19px per cell vertically (2026-12-10, L11-L30); clamping
    // to 24 would push the board over the slots row. Balloons are
    // not tap targets (slots/picker are), so small cells stay readable.
    if (cell < 18) cell = 18;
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

  // Soft pastel sky backdrop (2026-12-10): lavender -> pink -> peach
  // gradient, soft pink clouds, sparkles and tiny floating hearts.
  // Used by the level select and the play screen. Positions are
  // deterministic per index (only a gentle sin drift animates), so
  // the background never jumps between frames.
  Renderer.prototype.clear = function () {
    var c = this.ctx, W = this.W, H = this.H;
    var t = this.timeMs || 0;
    var g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, BG_TOP);
    g.addColorStop(0.55, BG_MID);
    g.addColorStop(1, BG_BOTTOM);
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    var drift = Math.sin(t / 5200) * 6;
    drawCloud(c, 18 + drift, 120 + Math.sin(t / 4300) * 3, 0.6, 'rgba(255,232,242,0.85)');
    drawCloud(c, W - 96 - drift, 210, 0.5, 'rgba(255,232,242,0.85)');
    drawCloud(c, 30 - drift, H - 130, 0.55, 'rgba(255,232,242,0.8)');
    drawCloud(c, W - 110 + drift, H - 90, 0.62, 'rgba(255,232,242,0.8)');
    for (var i = 0; i < 8; i++) {
      var sx = ((i * 173 + 41) % Math.max(1, W - 20)) + 10;
      var sy = ((i * 211 + 67) % Math.max(1, H - 20)) + 10;
      var tw = 0.6 + 0.4 * Math.sin(t / 900 + i * 1.7);
      drawSparkle(c, sx, sy, 5 + (i % 3) * 2, 'rgba(255,255,255,' + tw.toFixed(2) + ')');
    }
    for (var j = 0; j < 5; j++) {
      var hx = ((j * 229 + 90) % Math.max(1, W - 30)) + 15;
      var hy = ((j * 167 + 130) % Math.max(1, H - 30)) + 15 + Math.sin(t / 1400 + j) * 4;
      drawMiniHeart(c, hx, hy, 9 + (j % 2) * 3, 'rgba(255,143,178,0.4)');
    }
  };

  // Home-screen sky: the same soft pastel gradient as clear(), with
  // a soft glow (no hard sun disc), drifting pink clouds, sparkles
  // and tiny floating hearts. Drawn every frame so it can animate.
  Renderer.prototype.fillSky = function () {
    var c = this.ctx, W = this.W, H = this.H;
    var t = this.timeMs || 0;
    var g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, SKY_TOP);
    g.addColorStop(0.55, SKY_MID);
    g.addColorStop(1, SKY_BOTTOM);
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    var sx = W / 2, sy = (this.safeTop || 0) + 38;
    var sg = c.createRadialGradient(sx, sy, 6, sx, sy, 90);
    sg.addColorStop(0, 'rgba(255,250,235,0.55)');
    sg.addColorStop(1, 'rgba(255,250,235,0)');
    c.fillStyle = sg;
    c.beginPath(); c.arc(sx, sy, 90, 0, Math.PI * 2); c.fill();
    var drift = Math.sin(t / 5200) * 8;
    drawCloud(c, 22 + drift, 190 + Math.sin(t / 4300) * 4, 0.7, 'rgba(255,232,242,0.9)');
    drawCloud(c, W - 100 - drift, 258, 0.52, 'rgba(255,232,242,0.9)');
    drawCloud(c, 36 - drift, H - 150, 0.62, 'rgba(255,232,242,0.85)');
    drawCloud(c, W - 116 + drift, H - 100, 0.72, 'rgba(255,232,242,0.85)');
    for (var i = 0; i < 6; i++) {
      var px = ((i * 191 + 60) % Math.max(1, W - 20)) + 10;
      var py = ((i * 173 + 100) % Math.max(1, H - 20)) + 10;
      var tw = 0.6 + 0.4 * Math.sin(t / 900 + i * 1.7);
      drawSparkle(c, px, py, 5 + (i % 3) * 2, 'rgba(255,255,255,' + tw.toFixed(2) + ')');
    }
    for (var j = 0; j < 4; j++) {
      var qx = ((j * 251 + 120) % Math.max(1, W - 30)) + 15;
      var qy = ((j * 197 + 300) % Math.max(1, H - 30)) + 15 + Math.sin(t / 1400 + j) * 4;
      drawMiniHeart(c, qx, qy, 9 + (j % 2) * 3, 'rgba(255,143,178,0.45)');
    }
  };

  // PNG sprites (2026-12-10, Cupid style): heart-<colour>.png,
  // cupid-<colour>.png and arrow-<colour>.png x 6 colours in
  // images/, transparent background. The old balloon-/bow- PNGs stay
  // on disk but are no longer loaded. `base` is '' in
  // WeChat (paths are project-root relative) and '../' in the browser
  // preview (tools/preview.html). Images load async; until one
  // arrives, the draw sites fall back to the Canvas shapes. A missing
  // file never throws — its entry simply stays unset.
  Renderer.prototype.loadSprites = function (base) {
    var self = this;
    SPRITE_COLORS.forEach(function (color) {
      ['heart', 'arrow', 'cupid'].forEach(function (kind) {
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
    c.strokeStyle = '#c9a9bd';
    c.lineWidth = Math.max(2, s * 0.16);
    c.beginPath();
    c.arc(cx, cy - s * 0.12, s * 0.34, Math.PI, 0);
    c.stroke();
    c.lineWidth = 1;
    c.fillStyle = '#c9a9bd';
    this.roundRect(cx - s * 0.5, cy - s * 0.05, s, s * 0.72, s * 0.16);
    c.fill();
    c.fillStyle = '#fff8fc';
    c.beginPath();
    c.arc(cx, cy + s * 0.22, s * 0.09, 0, Math.PI * 2);
    c.fill();
  };

  // Round number badge (v2, sticker style): coloured fill, 3px white
  // ring, hard shadow, white bold number — and nothing else, no words
  // (2026-12-09: 不用寫到咁明). Used by the bow ammo badge and the
  // big-balloon HP badge. `scale` pops the badge 1.25 -> 1.0 on a shot;
  // pass 1 (or omit) for a static badge. Two-digit numbers shrink
  // their font so they still fit inside the circle.
  Renderer.prototype.numBadge = function (cx, cy, r, fill, text, scale) {
    var c = this.ctx;
    var s = (scale === undefined || scale === null) ? 1 : scale;
    c.save();
    c.translate(cx, cy);
    if (s !== 1) c.scale(s, s);
    c.fillStyle = 'rgba(190,150,180,0.35)';
    c.beginPath(); c.arc(1.5, 3, r, 0, Math.PI * 2); c.fill();
    c.fillStyle = fill;
    c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill();
    c.strokeStyle = '#ffffff'; c.lineWidth = 3;
    c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke();
    var label = String(text);
    var fs = label.length > 1 ? Math.round(r * 0.82) : Math.round(r * 1.05);
    c.fillStyle = '#ffffff';
    c.font = 'bold ' + fs + 'px sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(label, 0, 1);
    c.textBaseline = 'alphabetic';
    c.restore();
    c.lineWidth = 1;
  };

  // Rings stay Canvas-drawn: they are UI, not sprite art.
  // Non-shootable balloons stay colourful (72%) instead of washing
  // out — only their glow is removed.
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

  // Canvas heart (fallback while a heart sprite is loading /
  // missing): the classic heart curve, pale tint fill, saturated
  // dark outline, dashed stitch ring and white gloss — the same
  // recipe as tools/generate-hearts.py, with NO face. `r` is the
  // half-height of the heart.
  Renderer.prototype.drawHeartShape = function (cx, cy, r, col) {
    var c = this.ctx;
    var s = r / 15;
    var raw = [];
    var minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    for (var i = 0; i < 60; i++) {
      var t = 2 * Math.PI * i / 60;
      var x = 16 * Math.pow(Math.sin(t), 3);
      var y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) -
        2 * Math.cos(3 * t) - Math.cos(4 * t);
      var notch = Math.exp(-Math.pow(x / 5, 2));
      if (y > 0) y += 2.2 * notch; // deepen the notch, as in the generator
      raw.push([x, y]);
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    var midX = (minX + maxX) / 2, midY = (minY + maxY) / 2;
    function trace(scale) {
      c.beginPath();
      for (var j = 0; j < raw.length; j++) {
        var px = cx + (raw[j][0] - midX) * s * scale;
        var py = cy - (raw[j][1] - midY) * s * scale;
        if (j === 0) c.moveTo(px, py); else c.lineTo(px, py);
      }
      c.closePath();
    }
    c.lineCap = 'round'; c.lineJoin = 'round';
    // Stitch ring: the same curve scaled up, dashed in the main colour.
    if (c.setLineDash) c.setLineDash([7, 6]);
    c.strokeStyle = col.main; c.lineWidth = Math.max(2, r * 0.06);
    trace(1.09); c.stroke();
    if (c.setLineDash) c.setLineDash([]);
    // Solid outline: a slightly larger heart in `dark`, then the pale
    // fill on top — leaves a uniform dark rim around the fill.
    c.fillStyle = col.dark;
    trace(1.05); c.fill();
    c.fillStyle = shade(col.main, 0.78);
    trace(1); c.fill();
    // Gloss: two white shines + a dot, clipped to the heart.
    c.save();
    trace(1); c.clip();
    c.fillStyle = 'rgba(255,255,255,0.55)';
    c.beginPath(); c.arc(cx - r * 0.32, cy - r * 0.34, r * 0.2, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.45)';
    c.beginPath(); c.arc(cx + r * 0.28, cy - r * 0.38, r * 0.14, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.5)';
    c.beginPath(); c.arc(cx + r * 0.05, cy - r * 0.25, r * 0.06, 0, Math.PI * 2); c.fill();
    c.restore();
    c.lineWidth = 1;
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
    var img = this.sprite('heart-' + b.color);
    var alpha = shootable ? 1 : 0.72;

    if (img) {
      if (b.type === 'big') {
        var size = lay.cell * 1.86; // fills the 2x2 footprint
        if (shootable || hinted) this.balloonGlow(cx, cy, size * 0.5, col.main, hinted);
        c.globalAlpha = alpha;
        c.drawImage(img, cx - size / 2, cy - size / 2, size, size);
        c.globalAlpha = 1;
        if (shootable) this.shootableRing(cx, cy, size * 0.52);
        if (hinted) this.hintRing(cx, cy, size * 0.5, t);
        // HP as a bare number badge: same badge as the bow ammo
        // badge, top-right of the heart, clear of its face.
        // No HP bar, no words.
        var br = Math.max(11, Math.min(16, lay.cell * 0.24));
        this.numBadge(cx + size * 0.38, cy - size * 0.38, br, col.main, b.hp);
      } else {
        var ssize = lay.cell * 0.92;
        if (shootable || hinted) this.balloonGlow(cx, cy, ssize * 0.5, col.main, hinted);
        c.globalAlpha = alpha;
        c.drawImage(img, cx - ssize / 2, cy - ssize / 2, ssize, ssize);
        c.globalAlpha = 1;
        if (shootable) this.shootableRing(cx, cy, ssize * 0.52);
        if (hinted) this.hintRing(cx, cy, ssize * 0.5, t);
      }
      return;
    }

    // ---- Canvas fallback (sprite still loading / missing) ----
    // A faceless pastel heart, same recipe as the sprite.
    var rr = b.type === 'big' ? lay.cell * 0.62 : lay.cell * 0.36;
    if (shootable || hinted) this.balloonGlow(cx, cy, rr, col.main, hinted);
    c.globalAlpha = alpha;
    this.drawHeartShape(cx, cy, rr, col);
    c.globalAlpha = 1;
    if (shootable) this.shootableRing(cx, cy, rr * 1.05);
    if (hinted) this.hintRing(cx, cy, rr, t);
    if (b.type === 'big') {
      var br2 = Math.max(11, Math.min(16, lay.cell * 0.24));
      this.numBadge(cx + rr * 0.72, cy - rr * 0.72, br2, col.main, b.hp);
    }
  };

  // White ring around a shootable heart. On the pale board the
  // pastel hearts are low-contrast, so the ring (not the fill) is
  // what says "this one can be shot" — it stays strong on purpose.
  Renderer.prototype.shootableRing = function (cx, cy, r) {
    var c = this.ctx;
    c.strokeStyle = 'rgba(255,255,255,0.95)';
    c.lineWidth = 3;
    c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke();
    c.lineWidth = 1;
  };

  // Placed bow = a Cupid (2026-12-10). The PNG sprite is drawn
  // first, fitted inside the box by its smaller side — Cupids are
  // wide figures (wings + bow), so they render smaller than the old
  // bow in the same slot; the colour signal is the hair + bow. The
  // number badge stays renderer-drawn at the box's top-right (the
  // Cupid's arrow head is top-centre, so they never collide). The
  // Canvas bow below is only the fallback while a sprite is loading
  // or if a file is missing. When ammo is given, the badge shows
  // arrows left (5 at placement, 5->4->3->2->1 as it fires; never 0,
  // the bow leaves instead). `badgePop` is the 0..0.12s pop timer
  // from logic (null = no pop).
  Renderer.prototype.drawBow = function (x, y, w, h, color, ammo, badgePop) {
    var c = this.ctx;
    var col = LevelData.COLORS[color] || LevelData.COLORS.red;
    var hasAmmo = ammo !== undefined && ammo !== null;
    var img = this.sprite('cupid-' + color);
    if (img) {
      var size = Math.min(w, h);
      c.drawImage(img, x + (w - size) / 2, y + (h - size) / 2, size, size);
    } else {
      var S = Math.min(w, h * 0.82) * 0.94;
      var cx = x + w / 2;
      var cy = y + h / 2;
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
    }

    // Ammo number badge, top-right of the bow box. The badge is
    // number-only — no words. It pops 1.25 -> 1.0 for ~0.12s after
    // each shot (badgePop counts 0..0.12s), then sits at rest scale.
    if (hasAmmo && ammo > 0) {
      var n = Math.round(ammo);
      var br = Math.max(11, Math.min(14, w * 0.17));
      var scale = 1;
      if (badgePop !== undefined && badgePop !== null) {
        var pt = Math.max(0, Math.min(1, badgePop / 0.12));
        var pe = 1 - Math.pow(1 - pt, 3); // easeOutCubic
        scale = 1.25 - 0.25 * pe;
      }
      this.numBadge(x + w - br * 0.55, y + br * 0.55, br, col.main, n, scale);
    }
    c.lineWidth = 1;
  };

  // ---- screens ----
  // Home: sky + drifting clouds, gear top-left, star pill top-right,
  // big gradient title on a tagline pill, glossy PLAY, and a balanced
  // 4-button dock (選關 / 規則 / 排行榜 / 音效). Decorative balloons spread
  // through the lower space so the screen never looks empty.
  Renderer.prototype.drawHome = function (progress, nextLevelId, soundOn) {
    var c = this.ctx, W = this.W, H = this.H;
    var self = this;
    var t = this.timeMs || 0;
    var topY = (this.safeTop || 0) + 10;
    this.fillSky();
    var rects = [];

    // Settings gear in a soft white circle.
    c.fillStyle = 'rgba(190,150,180,0.25)';
    c.beginPath(); c.arc(32, topY + 24, 20, 0, Math.PI * 2); c.fill();
    c.fillStyle = WHITE;
    c.beginPath(); c.arc(32, topY + 21, 20, 0, Math.PI * 2); c.fill();
    c.strokeStyle = PANEL_LINE; c.lineWidth = 2;
    c.beginPath(); c.arc(32, topY + 21, 20, 0, Math.PI * 2); c.stroke();
    c.lineWidth = 1;
    this.icon('gear', 32, topY + 21, 20, INK);
    rects.push({ id: 'settings', x: 10, y: topY - 2, w: 44, h: 44 });

    // Total stars pill, top-right (kept clear of the WeChat capsule).
    var total = LevelData.totalStars(progress && progress.stars);
    this.chip(W - this.rightSafe() - 90, topY + 4, 90, 34, '★ ' + total, 'rgba(255,255,255,0.95)', GOLD_DARK);

    // Title: pink->lilac gradient glyphs, thin soft mauve outline,
    // gentle shadow. Drawn shadow -> stroke -> fill, with a round
    // line join, so the outline never reads as a line through the
    // text (the old preview's quirk came from stroking over the fill).
    var titleY = topY + (H < 640 ? 92 : 112);
    var titleSize = Math.min(44, Math.round(W * 0.112));
    c.font = 'bold ' + titleSize + 'px sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.fillStyle = 'rgba(190,150,180,0.28)';
    c.fillText('丘比特心动箭', W / 2 + 2, titleY + 4);
    c.lineWidth = Math.max(4, titleSize * 0.14);
    c.strokeStyle = INK;
    c.strokeText('丘比特心动箭', W / 2, titleY);
    c.fillStyle = vGrad(c, W / 2 - 120, titleY - 20, W / 2 + 120, titleY + 20, PINK, LILAC);
    c.fillText('丘比特心动箭', W / 2, titleY);
    c.lineWidth = 1;
    c.lineJoin = 'miter';
    c.textBaseline = 'alphabetic';

    // Tagline on a soft translucent pill.
    var tag = '按颜色 · 放弓 · 箭自己射爆爱心';
    var tagFont = 'bold 14px sans-serif';
    var tagW = this.measure(tag, tagFont) + 34;
    this.chip(W / 2 - tagW / 2, titleY + 26, tagW, 28, tag, 'rgba(255,255,255,0.92)', INK);

    // Big soft-pink PLAY: gentle shadow, white outline.
    var playW = Math.min(W - 84, 288);
    var playX = (W - playW) / 2;
    var playY = titleY + 74;
    var playH = 66;
    var playLabel = nextLevelId > 1 ? '继续第 ' + nextLevelId + ' 关' : '开始游戏';
    c.fillStyle = 'rgba(190,150,180,0.28)';
    this.roundRect(playX, playY + 4, playW, playH, playH / 2); c.fill();
    c.fillStyle = PLAY_PINK;
    this.roundRect(playX, playY, playW, playH, playH / 2); c.fill();
    c.strokeStyle = WHITE; c.lineWidth = 2.5;
    this.roundRect(playX, playY, playW, playH, playH / 2); c.stroke(); c.lineWidth = 1;
    var labelFont = 'bold 23px sans-serif';
    var labelW = this.measure(playLabel, labelFont);
    this.icon('play', W / 2 - labelW / 2 - 16, playY + playH / 2, 20, WHITE);
    c.fillStyle = WHITE; c.font = labelFont;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(playLabel, W / 2 + 12, playY + playH / 2 + 1);
    c.textBaseline = 'alphabetic';
    rects.push({ id: 'play', x: playX, y: playY, w: playW, h: playH });

    // Balanced dock: 選關 / 規則 / 排行榜 / 音效 (2026-12-10: 4 buttons;
    // 63px each at 320px wide, still tappable).
    var dockY = playY + playH + 16;
    var gap = 12;
    var dockW = Math.min(W - 32, 366);
    var dockX = (W - dockW) / 2;
    var btnW = (dockW - gap * 3) / 4;
    var btnH = 54;
    this.button(dockX, dockY, btnW, btnH, '选关',
      { icon: 'grid', vertical: true, font: 11, iconColor: '#2f7bff' });
    rects.push({ id: 'select', x: dockX, y: dockY, w: btnW, h: btnH });
    this.button(dockX + btnW + gap, dockY, btnW, btnH, '规则',
      { icon: 'rules', vertical: true, font: 11, iconColor: '#ef8a1e' });
    rects.push({ id: 'rules', x: dockX + btnW + gap, y: dockY, w: btnW, h: btnH });
    this.button(dockX + (btnW + gap) * 2, dockY, btnW, btnH, '排行榜',
      { icon: 'trophy', vertical: true, font: 11, iconColor: '#b388eb' });
    rects.push({ id: 'leaderboard', x: dockX + (btnW + gap) * 2, y: dockY, w: btnW, h: btnH });
    this.button(dockX + (btnW + gap) * 3, dockY, btnW, btnH,
      soundOn ? '音效 开' : '音效 关',
      { icon: 'sound', iconExtra: soundOn ? 'on' : 'off', vertical: true, font: 11, iconColor: '#2fae52' });
    rects.push({ id: 'sound', x: dockX + (btnW + gap) * 3, y: dockY, w: btnW, h: btnH });

    // Decorative hearts spread through the space under the dock.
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
      var img = self.sprite('heart-' + d.color);
      var s = d.s * scale;
      var bob = Math.sin(t / 900 + d.ph) * 4;
      var x = W * d.fx, y = decoTop + span * d.fy + bob;
      if (img) {
        c.drawImage(img, x - s / 2, y - s / 2, s, s);
      } else {
        self.drawHeartShape(x, y, s * 0.4, LevelData.COLORS[d.color]);
      }
    });
    c.fillStyle = 'rgba(122,94,120,0.85)'; c.font = '12px sans-serif'; c.textAlign = 'center';
    c.fillText('休闲益智 · 广告只是激励视频，不会中途弹出', W / 2, H - 22);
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
    c.fillText('选关', W / 2, this.safeTop + 30);
    c.textBaseline = 'alphabetic';
    c.fillStyle = MUTED; c.font = '13px sans-serif';
    c.fillText('过上一关，才开下一关', W / 2, this.safeTop + 62);

    // 30 levels, 5 cols x 6 rows (2026-12-10): tile size adapts to
    // BOTH the width and the safeTop+100 .. H-100 band, so the grid
    // fits on short screens too — 62px at 390x844, 32px at 320x568.
    var cols = 5, gap = 12, starH = 16, rowGap = 6;
    var stageW = Math.min(W, 560);
    var rows = Math.ceil(LevelData.LEVELS.length / cols);
    var top = this.safeTop + 100, bottom = H - 100;
    var size = Math.min(72,
      Math.floor((stageW - 32 - (cols - 1) * gap) / cols),
      Math.floor((bottom - top - rows * starH - (rows - 1) * rowGap) / rows));
    var gridW = cols * size + (cols - 1) * gap;
    var gridH = rows * (size + starH) + (rows - 1) * rowGap;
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
      c.fillStyle = 'rgba(190,150,180,0.22)';
      this.roundRect(x, y + 3, size, size, 18); c.fill();
      c.fillStyle = unlocked ? PANEL : '#f6ecf3';
      this.roundRect(x, y, size, size, 18); c.fill();
      c.strokeStyle = done ? '#f5a623' : (unlocked ? PANEL_LINE : '#e3d3de');
      c.lineWidth = done ? 2.5 : 2;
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
      this.drawStarsRow(x + size / 2, y + size + starH / 2, 5, stars);
      if (unlocked) rects.push({ id: 'level:' + lv.id, x: x, y: y, w: size, h: size });
    }

    var bw = 190, bx = (W - bw) / 2;
    var by = Math.min(y0 + gridH + 22, H - 72);
    this.button(bx, by, bw, 50, '返回主页', { icon: 'home', font: 15 });
    rects.push({ id: 'back', x: bx, y: by, w: bw, h: 50 });
    return rects;
  };

  // Cupid avatar in a rounded white frame (leaderboard podium +
  // rows). Falls back to the Canvas bow when the sprite is not
  // loaded. `highlight` (the player's own row) gets a pink frame.
  Renderer.prototype.drawCupidAvatar = function (x, y, size, color, highlight) {
    var c = this.ctx;
    c.fillStyle = 'rgba(190,150,180,0.22)';
    this.roundRect(x, y + 2, size, size, size * 0.22); c.fill();
    c.fillStyle = WHITE;
    this.roundRect(x, y, size, size, size * 0.22); c.fill();
    c.strokeStyle = highlight ? PINK : PANEL_LINE;
    c.lineWidth = highlight ? 2.5 : 1.5;
    this.roundRect(x, y, size, size, size * 0.22); c.stroke(); c.lineWidth = 1;
    var img = this.sprite('cupid-' + color);
    var pad = Math.max(2, size * 0.06);
    if (img) c.drawImage(img, x + pad, y + pad, size - pad * 2, size - pad * 2);
    else this.drawBow(x + pad, y + pad, size - pad * 2, size - pad * 2, color, null);
  };

  // Fake leaderboard (2026-12-10, js/leaderboard.js): bots only, no
  // network. Soft pastel style, NOT the reference's brown hamster
  // look: gradient 排行榜 title (same as the home title), countdown
  // pill, podium (1st centre/tallest gold, 2nd left lavender, 3rd
  // right peach), rows 4-10 as pale cards, and the player's row
  // pinned at the bottom in pink whenever their rank is > 10
  // (name shown as 「你」). Back chip top-left; the footer says
  // 點擊返回 — main.js sends any tap on this screen home.
  // Podium + 7 rows + pinned row fit at both 390x844 (46px rows)
  // and 320x568 (30px rows); sizes shrink with the screen.
  Renderer.prototype.drawLeaderboard = function (board, opts) {
    var c = this.ctx, W = this.W, H = this.H;
    var self = this;
    opts = opts || {};
    this.clear();
    var rects = [];
    var topY = (this.safeTop || 0) + 8;

    // Back chip, top-left (same pattern as the level select).
    this.button(12, topY, 44, 40, '', { icon: 'back', radius: 14 });
    rects.push({ id: 'back', x: 12, y: topY, w: 44, h: 40 });

    // Title: pink->lilac gradient glyphs, thin soft mauve outline,
    // gentle shadow — the same treatment as the home title.
    var titleY = topY + 34;
    var titleSize = Math.min(40, Math.round(W * 0.104));
    c.font = 'bold ' + titleSize + 'px sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.fillStyle = 'rgba(190,150,180,0.28)';
    c.fillText('排行榜', W / 2 + 2, titleY + 4);
    c.lineWidth = Math.max(4, titleSize * 0.14);
    c.strokeStyle = INK;
    c.strokeText('排行榜', W / 2, titleY);
    c.fillStyle = vGrad(c, W / 2 - 120, titleY - 20, W / 2 + 120, titleY + 20, PINK, LILAC);
    c.fillText('排行榜', W / 2, titleY);
    c.lineWidth = 1;
    c.lineJoin = 'miter';
    c.textBaseline = 'alphabetic';

    // Countdown pill under the title (board.countdown is refreshed
    // every frame by main.js, so it ticks while the board is open).
    var cdFont = 'bold 13px sans-serif';
    var cdW = this.measure(board.countdown || '', cdFont) + 34;
    this.chip(W / 2 - cdW / 2, titleY + 22, cdW, 26,
      board.countdown || '', 'rgba(255,255,255,0.92)', INK);

    var entries = board.entries || [];
    var big = H >= 700; // roomy screen: larger podium + rows
    var av1 = big ? 64 : 52;   // 1st-place avatar
    var av23 = big ? 54 : 44;  // 2nd/3rd avatars
    var nameH = big ? 16 : 14, scoreH = big ? 16 : 14;
    var baseH = { 1: big ? 30 : 24, 2: big ? 20 : 16, 3: big ? 16 : 12 };
    var baseFill = { 1: '#ffe36b', 2: '#d9cdf5', 3: '#ffd9b8' };
    var badgeFill = { 1: '#f5a623', 2: '#b9c2d0', 3: '#e09a5f' };

    // ---- podium: 2nd left, 1st centre (tallest), 3rd right ----
    var podiumTop = titleY + 56;
    var podiumW = Math.min(W - 32, 360);
    var podiumX = (W - podiumW) / 2;
    var colW = podiumW / 3;
    var stackH = function (entry) {
      var av = entry.rank === 1 ? av1 : av23;
      return av + 8 + nameH + 4 + scoreH + 6 + baseH[entry.rank];
    };
    var podiumH = 0;
    [entries[0], entries[1], entries[2]].forEach(function (e) {
      if (e) podiumH = Math.max(podiumH, stackH(e));
    });
    var podiumOrder = [entries[1], entries[0], entries[2]]; // 2nd, 1st, 3rd
    podiumOrder.forEach(function (entry, i) {
      if (!entry) return;
      var av = entry.rank === 1 ? av1 : av23;
      var cx = podiumX + colW * (i + 0.5);
      var top = podiumTop + (podiumH - stackH(entry));
      var ax = cx - av / 2;
      self.drawCupidAvatar(ax, top, av, entry.avatarColor, entry.isPlayer);
      // Rank badge overlapping the avatar's bottom-right corner.
      self.numBadge(ax + av - 4, top + av - 4, big ? 12 : 11,
        badgeFill[entry.rank] || '#b9c2d0', entry.rank);
      var ny = top + av + 8 + nameH / 2;
      var nf = 'bold ' + (big ? 13 : 12) + 'px sans-serif';
      if (self.measure(entry.name, nf) > colW - 10) nf = 'bold 11px sans-serif';
      c.fillStyle = entry.isPlayer ? PINK : INK; c.font = nf;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(entry.name, cx, ny);
      c.fillStyle = GOLD_DARK; c.font = 'bold ' + (big ? 13 : 12) + 'px sans-serif';
      c.fillText(String(entry.score), cx, ny + nameH / 2 + scoreH / 2 + 2);
      c.textBaseline = 'alphabetic';
      // Podium base bar, bottom-aligned across the three columns.
      var bw2 = colW - 16, bh = baseH[entry.rank];
      var bx2 = cx - bw2 / 2, by2 = podiumTop + podiumH - bh;
      c.fillStyle = 'rgba(190,150,180,0.22)';
      self.roundRect(bx2, by2 + 2, bw2, bh, 8); c.fill();
      c.fillStyle = baseFill[entry.rank];
      self.roundRect(bx2, by2, bw2, bh, 8); c.fill();
      c.strokeStyle = entry.isPlayer ? PINK : PANEL_LINE; c.lineWidth = entry.isPlayer ? 2.5 : 1.5;
      self.roundRect(bx2, by2, bw2, bh, 8); c.stroke(); c.lineWidth = 1;
    });

    // ---- rows 4-10, plus the pinned player row when rank > 10 ----
    var rowsTop = podiumTop + podiumH + 10;
    var rowsBottom = H - 46;
    var rowCount = 7 + (board.pinned ? 1 : 0);
    var rowH = Math.min(46, Math.floor((rowsBottom - rowsTop) / rowCount));
    var rowsY0 = rowsTop + Math.max(0, Math.floor((rowsBottom - rowsTop - rowCount * rowH) / 2));
    var rowW = Math.min(W - 32, 520);
    var rowX = (W - rowW) / 2;
    var rowFont = rowH >= 40 ? 14 : 12;
    var drawRow = function (entry, y, pinned) {
      var bg = entry.isPlayer ? '#ffd6e7' : PANEL;
      c.fillStyle = 'rgba(190,150,180,0.22)';
      self.roundRect(rowX, y + 2, rowW, rowH, 12); c.fill();
      c.fillStyle = bg;
      self.roundRect(rowX, y, rowW, rowH, 12); c.fill();
      c.strokeStyle = entry.isPlayer ? PINK : PANEL_LINE;
      c.lineWidth = entry.isPlayer ? 2.5 : 1.5;
      self.roundRect(rowX, y, rowW, rowH, 12); c.stroke(); c.lineWidth = 1;
      var rankLabel = pinned ? '第 ' + entry.rank + ' 名' : String(entry.rank);
      var rankZone = pinned ? 72 : 40;
      c.fillStyle = INK; c.font = 'bold ' + (pinned ? 12 : 13) + 'px sans-serif';
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(rankLabel, rowX + rankZone / 2, y + rowH / 2 + 1);
      var avSize = Math.max(20, rowH - 10);
      self.drawCupidAvatar(rowX + rankZone, y + (rowH - avSize) / 2,
        avSize, entry.avatarColor, entry.isPlayer);
      c.fillStyle = entry.isPlayer ? PINK : INK;
      c.font = 'bold ' + rowFont + 'px sans-serif';
      c.textAlign = 'left';
      c.fillText(entry.name, rowX + rankZone + avSize + 8, y + rowH / 2 + 1);
      c.fillStyle = GOLD_DARK; c.textAlign = 'right';
      c.fillText(String(entry.score), rowX + rowW - 12, y + rowH / 2 + 1);
      c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    };
    var y = rowsY0;
    for (var r = 3; r < 10; r++) {
      var rowEntry = entries[r];
      if (!rowEntry) break;
      drawRow(rowEntry, y, false);
      rects.push({ id: 'row:' + rowEntry.rank, x: rowX, y: y, w: rowW, h: rowH });
      y += rowH;
    }
    if (board.pinned) {
      var playerEntry = null;
      entries.forEach(function (e) { if (e.isPlayer) playerEntry = e; });
      if (playerEntry) {
        drawRow(playerEntry, y, true);
        rects.push({ id: 'playerRow', x: rowX, y: y, w: rowW, h: rowH });
      }
    }

    // Bottom hint (same spot as the home footer). After a win the
    // board is the first of two screens, so the hint reads 繼續 and
    // any tap (back chip included) advances to the data screen;
    // from the home dock it reads 返回 and any tap goes home.
    c.fillStyle = 'rgba(122,94,120,0.85)'; c.font = '12px sans-serif';
    c.textAlign = 'center';
    c.fillText(opts.continueMode ? '點擊繼續' : '點擊返回', W / 2, H - 22);
    return rects;
  };

  Renderer.prototype.drawHUD = function (game, lay) {
    var c = this.ctx;
    var x0 = lay.innerX, x1 = lay.innerX + lay.innerW;
    var y = this.safeTop + 8;
    var lvFont = 'bold 15px sans-serif';
    var lv = '第 ' + game.level.id + ' 关';
    var lvW = this.measure(lv, lvFont) + 30;
    this.chip(x0, y, lvW, 32, lv, 'rgba(255,255,255,0.96)', INK);
    var sc = '分数 ' + game.score;
    var scW = this.measure(sc, lvFont) + 30;
    this.chip(x1 - scW, y, scW, 32, sc, 'rgba(255,246,214,0.98)', GOLD_DARK);
    // Remaining balloons (visible + reserve) in the middle, so the
    // player can see a refill level is longer than the board. Only
    // drawn when it fits between the two chips with room to spare.
    var rm = '剩 ' + Logic.remainingTotal(game) + ' 粒';
    var rmW = this.measure(rm, lvFont) + 30;
    var rmX = (x0 + x1 - rmW) / 2;
    if (rmX - 8 >= x0 + lvW && rmX + rmW + 8 <= x1 - scW) {
      this.chip(rmX, y, rmW, 32, rm, 'rgba(255,255,255,0.92)', INK);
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
    c.fillStyle = INK; c.font = '13px sans-serif'; c.textAlign = 'left';
    c.fillText(game.msg, lay.innerX, this.safeTop + 64, lay.innerW);

    // Pale pink-white board panel: soft shadow, soft pink border,
    // thin pale inner border. The pastel hearts are low-contrast on
    // it, so the shootable white rings (drawn per heart) carry the
    // readability — the panel itself stays light on purpose.
    var pad = 12;
    c.fillStyle = 'rgba(190,150,180,0.25)';
    this.roundRect(lay.boardX - pad, lay.boardY - pad + 4,
      lay.boardW + pad * 2, lay.boardH + pad * 2, 30); c.fill();
    c.fillStyle = BOARD_FILL;
    this.roundRect(lay.boardX - pad, lay.boardY - pad,
      lay.boardW + pad * 2, lay.boardH + pad * 2, 30); c.fill();
    c.strokeStyle = BOARD_BORDER; c.lineWidth = 3;
    this.roundRect(lay.boardX - pad, lay.boardY - pad,
      lay.boardW + pad * 2, lay.boardH + pad * 2, 30); c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 1.5;
    this.roundRect(lay.boardX - pad + 6, lay.boardY - pad + 6,
      lay.boardW + pad * 2 - 12, lay.boardH + pad * 2 - 12, 24); c.stroke();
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
    c.fillText('放弓的格', lay.innerX, lay.slotsY - 9);
    var qLabel = '箭袋 ' + Logic.bowsLeft(game);
    var qFont = 'bold 12px sans-serif';
    var qW = this.measure(qLabel, qFont) + 22;
    this.chip(x1 - qW, lay.slotsY - 26, qW, 22, qLabel, 'rgba(255,255,255,0.92)', INK);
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
      this.chip(asX, asY, asW, 22, asLabel, '#e9e0e8', '#a89aa6');
    } else {
      this.chip(asX, asY, asW, 22, asLabel, '#ff8fb2', '#ffffff', 'play', '#ffffff');
      addSlotRect = { id: 'addslot', x: asX, y: asY, w: asW, h: 22 };
    }
    var slotRects = [];
    game.slots.forEach(function (bow, i) {
      var x = lay.innerX + i * lay.slotW, y = lay.slotsY;
      var w = lay.slotW - 6, h = lay.slotH;
      c.fillStyle = 'rgba(190,150,180,0.22)';
      self.roundRect(x, y + 3, w, h, 13); c.fill();
      if (bow) {
        // Occupied: pale card, 5px colour top-bar, soft outline.
        var bc = LevelData.COLORS[bow.color];
        c.fillStyle = PANEL;
        self.roundRect(x, y, w, h, 13); c.fill();
        c.fillStyle = bc.main;
        self.roundRect(x + 10, y + 3, w - 20, 5, 2); c.fill();
        c.strokeStyle = PANEL_LINE; c.lineWidth = 2;
        self.roundRect(x, y, w, h, 13); c.stroke(); c.lineWidth = 1;
        var bw = Math.min(w - 10, 100);
        self.drawBow(x + (w - bw) / 2, y + 7, bw, h - 12, bow.color, bow.ammo, bow.badgePop);
      } else {
        // Empty slot (v2): pale sticker with a big muted ＋ — it
        // reads as "put a bow here", not as a missing asset. The old
        // dashed border + 空格 text is gone.
        c.fillStyle = EMPTY_SLOT;
        self.roundRect(x, y, w, h, 13); c.fill();
        c.strokeStyle = MUTED; c.lineWidth = 2;
        self.roundRect(x, y, w, h, 13); c.stroke(); c.lineWidth = 1;
        c.fillStyle = MUTED; c.font = 'bold 30px sans-serif'; c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText('＋', x + w / 2, y + h / 2 + 1);
        c.textBaseline = 'alphabetic';
      }
      slotRects.push({ id: 'slot:' + i, x: x, y: y, w: w, h: h });
    });

    // ---- colour picker ----
    // One tap places the bow straight into the first empty slot
    // (2026-12-07): no selected state, no checkmark any more.
    c.fillStyle = INK; c.font = 'bold 13px sans-serif'; c.textAlign = 'left';
    c.fillText('按一下，直接放上格', lay.innerX, lay.pickY - 9);
    var ofLabel = '场上 ' + Logic.deployedBows(game);
    var ofW = this.measure(ofLabel, qFont) + 22;
    this.chip(x1 - ofW, lay.pickY - 26, ofW, 22, ofLabel, 'rgba(255,255,255,0.92)', INK);
    var pickRects = [];
    var keys = Object.keys(game.inventory);
    keys.forEach(function (col, i) {
      var x = lay.innerX + i * lay.pickW, y = lay.pickY;
      var w = lay.pickW - 6, h = lay.pickH;
      var empty = (game.inventory[col] || 0) <= 0;
      var cc = LevelData.COLORS[col];
      c.fillStyle = 'rgba(190,150,180,0.22)';
      self.roundRect(x, y + 3, w, h, 14); c.fill();
      c.fillStyle = empty ? '#f6ecf3' : PANEL;
      self.roundRect(x, y, w, h, 14); c.fill();
      c.strokeStyle = empty ? '#e3d3de' : cc.main;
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
      { id: 'home', label: '主页', icon: 'home', color: '#2f7bff' },
      { id: 'restart', label: '重开', icon: 'restart', color: '#ef8a1e' },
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
    c.fillStyle = 'rgba(96,64,96,0.45)';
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

    // Panel: pale pink-white, gentle shadow, soft outline.
    c.fillStyle = 'rgba(190,150,180,0.28)';
    this.roundRect(px, py + 4, panelW, panelH, 26); c.fill();
    c.fillStyle = PANEL;
    this.roundRect(px, py, panelW, panelH, 26); c.fill();
    c.strokeStyle = PANEL_LINE; c.lineWidth = 2;
    this.roundRect(px, py, panelW, panelH, 26); c.stroke();
    c.lineWidth = 1;

    // Flat pink accent bar under the top edge.
    c.fillStyle = PINK;
    this.roundRect(px + 22, py + 16, panelW - 44, 6, 3); c.fill();

    c.fillStyle = INK; c.font = 'bold 25px sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    c.fillText(title, W / 2, py + 54);

    if (hasStars) this.drawStarsRow(W / 2, py + 94, 18, opts.stars);

    c.fillStyle = '#9a7f92'; c.font = '14px sans-serif'; c.fontWeight = 'normal';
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
        ? { bg: '#ff8fb2', color: '#ffffff', border: '#e87ba0', font: 16 }
        : { font: 15 });
      rects.push({ id: b.id, x: x, y: y, w: bw, h: 46 });
    }, this);
    return rects;
  };

  // Win (data) screen — the SECOND screen after a level clear
  // (2026-12-10): the leaderboard comes first, then this panel with
  // the just-played level's data, an encouragement line and the fake
  // percentile pill. Same pastel panel as drawOverlay, same buttons
  // (next / share / select). info = { levelId, score, stars,
  // bowsLeft, popped, isNewBest, wasStuck, percentile (number, one
  // decimal), cheer (string), buttons }. Returns the button rects
  // with the panel attached as rects.panel = {x, y, w, h} for tests.
  Renderer.prototype.drawWinOverlay = function (info) {
    var c = this.ctx, W = this.W, H = this.H;
    var buttons = info.buttons || [];
    var panelW = Math.min(W - 44, 344);
    var panelH = 302;
    var px = (W - panelW) / 2, py = (H - panelH) / 2;

    // Dim the scene.
    c.fillStyle = 'rgba(96,64,96,0.45)';
    c.fillRect(0, 0, W, H);

    // Confetti for a 2-3 star win (same as drawOverlay).
    if (info.stars >= 2) {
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

    // Panel: pale pink-white, gentle shadow, soft outline.
    c.fillStyle = 'rgba(190,150,180,0.28)';
    this.roundRect(px, py + 4, panelW, panelH, 26); c.fill();
    c.fillStyle = PANEL;
    this.roundRect(px, py, panelW, panelH, 26); c.fill();
    c.strokeStyle = PANEL_LINE; c.lineWidth = 2;
    this.roundRect(px, py, panelW, panelH, 26); c.stroke();
    c.lineWidth = 1;

    // Flat pink accent bar under the top edge.
    c.fillStyle = PINK;
    this.roundRect(px + 22, py + 16, panelW - 44, 6, 3); c.fill();

    c.fillStyle = INK; c.font = 'bold 25px sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    c.fillText('过关！', W / 2, py + 54);

    this.drawStarsRow(W / 2, py + 94, 18, info.stars);

    // Stat lines (14px, muted mauve).
    c.fillStyle = '#9a7f92'; c.font = '14px sans-serif';
    c.fillText('分数 ' + info.score + ' · 爆了 ' + (info.popped || 0) + ' 粒爱心',
      W / 2, py + 132);
    var line2 = '第 ' + info.levelId + ' 关完成 · 剩 ' + info.bowsLeft + ' 把弓';
    var line2W = this.measure(line2, '14px sans-serif');
    var newBest = info.isNewBest ? ' 新纪录！' : '';
    var totalW = line2W + (newBest ? this.measure(newBest, 'bold 14px sans-serif') : 0);
    var lx = W / 2 - totalW / 2;
    c.textAlign = 'left';
    c.fillText(line2, lx, py + 156);
    if (newBest) {
      c.fillStyle = GOLD_DARK; c.font = 'bold 14px sans-serif';
      c.fillText(newBest, lx + line2W, py + 156);
    }
    c.textAlign = 'center';

    // Percentile pill (gold, prominent): 「分数比 97.3% 的玩家更高」.
    var pctText = '分数比 ' + info.percentile.toFixed(1) + '% 的玩家更高';
    var pctFont = 'bold 14px sans-serif';
    var pillW = this.measure(pctText, pctFont) + 30;
    var pillH = 32, pillX = (W - pillW) / 2, pillY = py + 168;
    c.fillStyle = 'rgba(190,150,180,0.28)';
    this.roundRect(pillX, pillY + 3, pillW, pillH, 16); c.fill();
    c.fillStyle = GOLD;
    this.roundRect(pillX, pillY, pillW, pillH, 16); c.fill();
    c.fillStyle = GOLD_DARK; c.font = pctFont;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(pctText, W / 2, pillY + pillH / 2 + 1);
    c.textBaseline = 'alphabetic';

    // Encouragement line (13px, warm mauve).
    c.fillStyle = INK; c.font = '13px sans-serif';
    c.textAlign = 'center';
    c.fillText(info.cheer || '', W / 2, py + 222);

    var rects = [];
    var bw = (panelW - 32 - (buttons.length - 1) * 8) / buttons.length;
    buttons.forEach(function (b, i) {
      var x = px + 16 + i * (bw + 8), y = py + panelH - 58;
      var primary = b.primary === true || b.id === 'next' || b.id === 'gotit' ||
        b.id === 'restart';
      this.button(x, y, bw, 46, b.label, primary
        ? { bg: '#ff8fb2', color: '#ffffff', border: '#e87ba0', font: 16 }
        : { font: 15 });
      rects.push({ id: b.id, x: x, y: y, w: bw, h: 46 });
    }, this);
    rects.panel = { x: px, y: py, w: panelW, h: panelH };
    return rects;
  };

  var api = { Renderer: Renderer };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RendererModule = api;
})(typeof window !== 'undefined' ? window : globalThis);
