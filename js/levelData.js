// levelData.js — arrow-pop-wechat level data + pure helpers.
// Plain JavaScript, no engine, no wx dependency. Node-requireable.
// Mirrors the pattern of arrows-wechat-native/js/levelData.js.
//
// Colours ramp up across the 30 levels (2 -> 6 by L8, 6 from L9 on);
// big balloons (2x2, multi-HP) appear from level 4, up to 60 HP at
// L30 (the final Boss). Board generation lives in js/logic.js; this
// file only holds the data and the formulas the game and the tests
// share, so a formula change cannot drift between game and tests.

(function (root) {
  'use strict';

  // Candy palette (2026-12-06 restyle: high-saturation vivid colours,
  // user asked for 糖果可愛風): main body colour, dark accent, and a
  // per-colour synth blip frequency. Main = the sprite body colour.
  // (The user's 2026-12-06 VS Code commit was based on the pre-candy
  // tree and reverted this to pastel; restored here, as approved.)
  var COLORS = {
    red:    { name: '紅', main: '#ff3b47', dark: '#d81e2c', freq: 520 },
    blue:   { name: '藍', main: '#2f7bff', dark: '#0f5fe8', freq: 440 },
    green:  { name: '綠', main: '#2fd35a', dark: '#17a83f', freq: 620 },
    yellow: { name: '黃', main: '#ffc300', dark: '#e09e00', freq: 700 },
    purple: { name: '紫', main: '#a55eff', dark: '#7d2be8', freq: 780 },
    orange: { name: '橙', main: '#ff8a00', dark: '#e06a00', freq: 580 },
  };

  var SLOTS = 4;          // deployment slots (user: 4 格, 2026-12-07; was 5)
  var BOW_AMMO = 5;       // arrows per bow (2026-12-09: was 3, now 5, shown as a number badge)
  var FIRE_INTERVAL_MS = 650; // a placed bow fires every 0.65s
  var ARROW_FLIGHT_MS = 200;  // arrow flight animation, ~0.2s
  var SMALL_SCORE = 10;   // per hit, small or big
  var BIG_POP_BONUS = 40; // extra on the killing hit, so a big pop is +50 total
  var FALL_SECONDS = 0.25; // refill fall animation: balloons slide down one cell

  // 30 levels (2026-12-10: L11-L30 added). cols/rows = board grid.
  // colours ramp 2 -> 6 by L8 and stay at 6 colours from L9 on;
  // boards grow 6x7 -> 6x8 -> 7x7 -> 7x8 -> 7x9, capped at 7 cols /
  // 9 rows (a 320px screen already gives ~19px cells at 7x9).
  // bigHp = 0 means no big balloon; otherwise one big balloon
  // occupying 2x2 cells with that many HP (L9-L10 = 20; L30 = 60,
  // the final Boss). 30 levels x 3 stars = 90 stars max.
  // reserve = extra SMALL balloons (1 hit each) held off-screen per
  // level, dealt into per-column queues at level start (2026-12-06
  // refill: the board stays full until a column's reserve runs out;
  // when a bottom balloon pops, the ones above slide down and a
  // reserve balloon drops in from above the board). Reserve grows
  // to 128 at L30.
  var LEVELS = [
    { id: 1,  cols: 4, rows: 3, colors: ['red', 'blue'], bigHp: 0,  reserve: 12 },
    { id: 2,  cols: 5, rows: 3, colors: ['red', 'blue', 'green'], bigHp: 0,  reserve: 15 },
    { id: 3,  cols: 5, rows: 4, colors: ['red', 'blue', 'green'], bigHp: 0,  reserve: 18 },
    { id: 4,  cols: 5, rows: 4, colors: ['red', 'blue', 'green', 'yellow'], bigHp: 6,  reserve: 20 },
    { id: 5,  cols: 6, rows: 4, colors: ['red', 'blue', 'green', 'yellow'], bigHp: 8,  reserve: 24 },
    { id: 6,  cols: 6, rows: 5, colors: ['red', 'blue', 'green', 'yellow', 'purple'], bigHp: 10, reserve: 28 },
    { id: 7,  cols: 6, rows: 5, colors: ['red', 'blue', 'green', 'yellow', 'purple'], bigHp: 12, reserve: 32 },
    { id: 8,  cols: 6, rows: 5, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 15, reserve: 36 },
    { id: 9,  cols: 6, rows: 7, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 20, reserve: 40 },
    { id: 10, cols: 6, rows: 7, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 20, reserve: 48 },
    { id: 11, cols: 6, rows: 7, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 22, reserve: 52 },
    { id: 12, cols: 6, rows: 7, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 24, reserve: 56 },
    { id: 13, cols: 6, rows: 7, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 26, reserve: 60 },
    { id: 14, cols: 6, rows: 8, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 28, reserve: 64 },
    { id: 15, cols: 6, rows: 8, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 30, reserve: 68 },
    { id: 16, cols: 6, rows: 8, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 32, reserve: 72 },
    { id: 17, cols: 7, rows: 7, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 32, reserve: 76 },
    { id: 18, cols: 7, rows: 7, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 34, reserve: 80 },
    { id: 19, cols: 7, rows: 7, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 36, reserve: 84 },
    { id: 20, cols: 7, rows: 8, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 38, reserve: 88 },
    { id: 21, cols: 7, rows: 8, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 40, reserve: 92 },
    { id: 22, cols: 7, rows: 8, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 42, reserve: 96 },
    { id: 23, cols: 7, rows: 8, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 44, reserve: 100 },
    { id: 24, cols: 7, rows: 8, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 46, reserve: 104 },
    { id: 25, cols: 7, rows: 8, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 48, reserve: 108 },
    { id: 26, cols: 7, rows: 9, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 50, reserve: 112 },
    { id: 27, cols: 7, rows: 9, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 52, reserve: 116 },
    { id: 28, cols: 7, rows: 9, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 54, reserve: 120 },
    { id: 29, cols: 7, rows: 9, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 56, reserve: 124 },
    { id: 30, cols: 7, rows: 9, colors: ['red', 'blue', 'green', 'yellow', 'purple', 'orange'], bigHp: 60, reserve: 128 },
  ];

  function levelById(id) {
    for (var i = 0; i < LEVELS.length; i++) if (LEVELS[i].id === id) return LEVELS[i];
    return null;
  }

  // Total hits needed for one colour on a finished board:
  // 1 per small balloon of that colour + big HP if the big is that colour.
  // `board` is the generated board from js/logic.js (array of balloons).
  function hitsNeeded(board) {
    var hits = {};
    board.forEach(function (b) {
      hits[b.color] = (hits[b.color] || 0) + (b.type === 'big' ? b.maxHp : 1);
    });
    return hits;
  }

  // Bow inventory per colour: ceil(total hits / BOW_AMMO) + 1 spare bow.
  // The +1 is the slack that makes every level solvable even if the
  // player wastes one bow (places it, removes it, loses its ammo).
  function inventoryForBoard(board, colors) {
    var hits = hitsNeeded(board);
    var inv = {};
    colors.forEach(function (c) {
      inv[c] = Math.ceil((hits[c] || 0) / BOW_AMMO) + 1;
    });
    return inv;
  }

  // Total hits including the per-column reserves: 1 per reserve
  // balloon of that colour, on top of the visible board hits.
  // `reserves` is the game.reserves map (column -> array of colours).
  function hitsNeededWithReserves(board, reserves) {
    var hits = hitsNeeded(board);
    if (reserves) {
      Object.keys(reserves).forEach(function (x) {
        reserves[x].forEach(function (c) {
          hits[c] = (hits[c] || 0) + 1;
        });
      });
    }
    return hits;
  }

  // Inventory for a whole level (visible board + reserves), so the
  // refill levels stay solvable by construction, like the old ones.
  function inventoryForGame(board, reserves, colors) {
    var hits = hitsNeededWithReserves(board, reserves);
    var inv = {};
    colors.forEach(function (c) {
      inv[c] = Math.ceil((hits[c] || 0) / BOW_AMMO) + 1;
    });
    return inv;
  }

  // Star rule (stated in SPEC.md, implemented here and in main.js):
  // 3 stars = cleared with at least 1 bow left in inventory,
  // 2 stars = cleared with no bows left but never stuck,
  // 1 star  = cleared after being stuck at least once.
  function starsForLevel(bowsLeft, stuckEver) {
    if (stuckEver) return 1;
    return bowsLeft > 0 ? 3 : 2;
  }

  function totalStars(stars) {
    var t = 0;
    if (stars) for (var k in stars) t += stars[k] || 0;
    return t;
  }

  var api = {
    COLORS: COLORS,
    SLOTS: SLOTS,
    BOW_AMMO: BOW_AMMO,
    FIRE_INTERVAL_MS: FIRE_INTERVAL_MS,
    ARROW_FLIGHT_MS: ARROW_FLIGHT_MS,
    SMALL_SCORE: SMALL_SCORE,
    BIG_POP_BONUS: BIG_POP_BONUS,
    FALL_SECONDS: FALL_SECONDS,
    LEVELS: LEVELS,
    levelById: levelById,
    hitsNeeded: hitsNeeded,
    hitsNeededWithReserves: hitsNeededWithReserves,
    inventoryForBoard: inventoryForBoard,
    inventoryForGame: inventoryForGame,
    starsForLevel: starsForLevel,
    totalStars: totalStars,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LevelData = api;
})(typeof window !== 'undefined' ? window : globalThis);
