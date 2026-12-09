// levelData.js — arrow-pop-wechat level data + pure helpers.
// Plain JavaScript, no engine, no wx dependency. Node-requireable.
// Mirrors the pattern of arrows-wechat-native/js/levelData.js.
//
// Colours ramp up across the 10 levels; big balloons (2x2, multi-HP)
// appear from level 4. Board generation lives in js/logic.js; this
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

  // 10 levels. cols/rows = board grid. colours = the colours used
  // that level (ramp 2 -> 3 -> 3 -> 4 -> 4 -> 5 -> 5 -> 6 -> 6 -> 6).
  // bigHp = 0 means no big balloon; otherwise one big balloon
  // occupying 2x2 cells with that many HP (L9-L10 = 20, the Boss).
  // reserve = extra SMALL balloons (1 hit each) held off-screen per
  // level, dealt into per-column queues at level start (2026-12-06
  // refill: the board stays full until a column's reserve runs out;
  // when a bottom balloon pops, the ones above slide down and a
  // reserve balloon drops in from above the board).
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
