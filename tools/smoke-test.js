// tools/smoke-test.js — Node gameplay smoke test (no canvas, no wx).
// Drives js/logic.js through whole levels using only the shipped
// logic: board generation, bottommost rule, big balloons, inventory,
// stuck detection, star rule, and a full auto-play to win.
// Run:  node tools/smoke-test.js

'use strict';

const LevelData = require('../js/levelData.js');
const Logic = require('../js/logic.js');

let failures = 0;
function check(cond, msg) {
  if (!cond) { failures += 1; console.log('FAIL: ' + msg); }
}

// Dummy screen positions: logic only needs numbers, not a canvas.
const POS = {
  slotPos: (i) => ({ x: 10 + i * 10, y: 500 }),
  targetPos: (b) => ({ x: b.x * 10, y: b.y * 10 }),
};

function boardCells(game) {
  const seen = {};
  let n = 0;
  game.board.forEach((b) => {
    if (!b.alive) return; // dead balloons (popped, not yet settled) hold no cell
    for (let x = b.x; x < b.x + b.w; x++) {
      for (let y = b.y; y < b.y + b.h; y++) {
        const k = x + ',' + y;
        check(!seen[k], 'cell ' + k + ' occupied twice (L' + game.level.id + ')');
        seen[k] = true;
        n += 1;
      }
    }
  });
  return n;
}

async function autoPlay(levelId) {
  const level = LevelData.levelById(levelId);
  const game = Logic.createGame(level, { rng: Logic.mulberry32(1000 + levelId) });
  let steps = 0;
  while (game.status === 'play' || game.status === 'stuck') {
    steps += 1;
    if (steps > 4000) break;
    // If stuck, remove the first bow that cannot hit any shootable target.
    if (game.status === 'stuck') {
      const shootable = Logic.shootableTargets(game);
      const idx = game.slots.findIndex((s) => s &&
        !shootable.some((t) => t.color === s.color));
      check(idx >= 0, 'L' + levelId + ': stuck but no removable bow');
      if (idx < 0) break;
      Logic.tapSlot(game, idx);
    }
    // Place a bow for a shootable colour if none placed can hit it.
    // One tap places it straight into the first empty slot (2026-12-07).
    const shootable = Logic.shootableTargets(game);
    const canHit = game.slots.some((s) => s &&
      shootable.some((t) => t.color === s.color));
    if (!canHit && shootable.length) {
      const color = shootable[0].color;
      const empty = game.slots.findIndex((s) => !s);
      if (empty >= 0) {
        // placeBow must use the first empty slot.
        const res = Logic.placeBow(game, color);
        check(res === empty, 'L' + levelId + ': should place a ' + color + ' bow in slot ' + empty + ' (got ' + res + ')');
      }
      // No empty slot: the next update() marks the game stuck, and
      // the stuck branch above removes a non-matching bow.
    }
    Logic.update(game, 0.05, POS);
  }
  return { game, steps };
}

(async () => {
  // 1. Every level: board covers every cell exactly once, colours ramp.
  const expectedColors = [2, 3, 3, 4, 4, 5, 5, 6, 6, 6,
    6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6];
  const expectedRows = [3, 3, 4, 4, 4, 5, 5, 5, 7, 7,
    7, 7, 7, 8, 8, 8, 7, 7, 7, 8, 8, 8, 8, 8, 8, 9, 9, 9, 9, 9];
  const expectedReserves = [12, 15, 18, 20, 24, 28, 32, 36, 40, 48,
    52, 56, 60, 64, 68, 72, 76, 80, 84, 88, 92, 96, 100, 104, 108, 112, 116, 120, 124, 128];
  LevelData.LEVELS.forEach((level, i) => {
    const game = Logic.createGame(level, { rng: Logic.mulberry32(42) });
    check(level.colors.length === expectedColors[i],
      'L' + level.id + ': ' + level.colors.length + ' colours, expected ' + expectedColors[i]);
    check(level.rows === expectedRows[i],
      'L' + level.id + ': ' + level.rows + ' rows, expected ' + expectedRows[i] + ' (L9/L10 are 7 rows since 2026-12-09; L11-L30 grow to 9 rows)');
    check(boardCells(game) === level.cols * level.rows,
      'L' + level.id + ': board covers all ' + (level.cols * level.rows) + ' cells');
    const bigs = game.board.filter((b) => b.type === 'big');
    check(bigs.length === (level.bigHp > 0 ? 1 : 0),
      'L' + level.id + ': ' + bigs.length + ' big balloons, expected ' + (level.bigHp > 0 ? 1 : 0));
    if (bigs.length) {
      const b = bigs[0];
      check(b.w === 2 && b.h === 2, 'L' + level.id + ': big balloon is 2x2');
      check(b.hp === level.bigHp && b.maxHp === level.bigHp,
        'L' + level.id + ': big HP ' + b.hp + ', expected ' + level.bigHp);
      check(b.x + 2 <= level.cols && b.y + 2 <= level.rows,
        'L' + level.id + ': big balloon inside the board');
    }
    // Inventory formula: ceil(TOTAL hits/5)+1 per colour, and enough
    // ammo — total hits include the reserves, so refill levels stay
    // solvable by construction. (BOW_AMMO 5 since 2026-12-09.)
    const hits = LevelData.hitsNeededWithReserves(game.board, game.reserves);
    const inv = LevelData.inventoryForGame(game.board, game.reserves, level.colors);
    level.colors.forEach((c) => {
      check(inv[c] === Math.ceil((hits[c] || 0) / 5) + 1,
        'L' + level.id + ' ' + c + ': inventory ' + inv[c] + ' != ceil(' + (hits[c] || 0) + '/5)+1');
      check(inv[c] * 5 >= (hits[c] || 0),
        'L' + level.id + ' ' + c + ': inventory ammo ' + (inv[c] * 5) + ' < hits ' + (hits[c] || 0));
    });
    check(JSON.stringify(inv) === JSON.stringify(game.inventory),
      'L' + level.id + ': game inventory matches the formula');
    // Reserve queues: total equals the level's reserve count, dealt
    // across the columns, colours only from the level's colours.
    const expectedReserve = expectedReserves[i];
    check(Logic.reserveLeft(game) === expectedReserve,
      'L' + level.id + ': reserve ' + Logic.reserveLeft(game) + ', expected ' + expectedReserve);
    // A big balloon is 1 balloon on 4 cells, so the visible count is
    // cols*rows - 3 on big levels, not cols*rows.
    const visibleBalloons = level.cols * level.rows - (level.bigHp > 0 ? 3 : 0);
    check(Logic.remainingTotal(game) === visibleBalloons + expectedReserve,
      'L' + level.id + ': total balloons ' + Logic.remainingTotal(game) +
      ', expected ' + (visibleBalloons + expectedReserve));
    Object.keys(game.reserves).forEach((x) => {
      game.reserves[x].forEach((c) => {
        check(level.colors.indexOf(c) >= 0,
          'L' + level.id + ': reserve colour ' + c + ' not in level colours');
      });
    });
  });

  // 2. Bottommost rule: a balloon with a live balloon below it in the
  // same column is NOT shootable; the bottommost one IS.
  {
    const game = Logic.createGame(LevelData.levelById(1), { rng: Logic.mulberry32(7) });
    const bottom = game.board.find((b) => b.type === 'small' && b.y === 2);
    const above = game.board.find((b) => b.type === 'small' && b.x === bottom.x && b.y === 1);
    check(Logic.isShootable(game, bottom), 'bottom-row balloon should be shootable');
    check(!Logic.isShootable(game, above), 'balloon above a live one should NOT be shootable');
    // Pop the bottom one: the one above becomes shootable.
    bottom.alive = false;
    check(Logic.isShootable(game, above), 'after the one below pops, the one above is shootable');
  }

  // 3. Big balloon blocked by a small balloon below in either column.
  {
    const game = Logic.createGame(LevelData.levelById(4), { rng: Logic.mulberry32(9) });
    const big = game.board.find((b) => b.type === 'big');
    // Force the big to the top row so something is below it.
    const below = game.board.find((b) => b.type === 'small' && b.alive &&
      b.x >= big.x && b.x < big.x + 2 && b.y >= big.y + big.h);
    if (below) {
      check(!Logic.isShootable(game, big), 'big balloon blocked by a balloon below should NOT be shootable');
      // Clear everything below it in both columns, then it is shootable.
      game.board.forEach((b) => {
        if (b !== big && b.alive && b.x >= big.x && b.x < big.x + 2 && b.y >= big.y + big.h) b.alive = false;
      });
      check(Logic.isShootable(game, big), 'big balloon with nothing below should be shootable');
    } else {
      check(Logic.isShootable(game, big), 'big balloon already at the bottom should be shootable');
    }
  }

  // 4. A bow whose colour has no shootable target waits (no ammo used).
  {
    const game = Logic.createGame(LevelData.levelById(1), { rng: Logic.mulberry32(11) });
    const shootableColors = new Set(Logic.shootableTargets(game).map((t) => t.color));
    const other = game.level.colors.find((c) => !shootableColors.has(c));
    if (other) {
      Logic.selectColor(game, other);
      Logic.tapSlot(game, 0);
      const before = game.slots[0].ammo;
      Logic.fireOnce(game, POS);
      check(game.slots[0].ammo === before, 'bow with no shootable target must not waste ammo');
    }
  }

  // 5. Stuck detection: slots full of non-matching bows, no matching
  // bow placeable -> stuck; removing one un-sticks it.
  {
    const game = Logic.createGame(LevelData.levelById(1), { rng: Logic.mulberry32(13) });
    const shootable = Logic.shootableTargets(game);
    const shootColor = shootable[0].color;
    const other = game.level.colors.find((c) => c !== shootColor);
    // Make the board single-colour (kill every `other` balloon), so a
    // bow of `other` really cannot hit anything shootable. This is a
    // unit test for isStuck, not a real level.
    game.board.forEach((b) => { if (b.color === other) b.alive = false; });
    check(Logic.shootableTargets(game).every((t) => t.color === shootColor),
      'test setup: shootable targets should all be ' + shootColor + ' now');
    game.inventory = {};
    game.level.colors.forEach((c) => { game.inventory[c] = 0; });
    for (let i = 0; i < game.slots.length; i++) {
      game.slots[i] = { color: other, ammo: 5, id: 900 + i };
    }
    Logic.checkEnd(game);
    check(game.status === 'stuck', 'full slots of non-matching bows should be stuck (got ' + game.status + ')');
    // Removing a bow alone does NOT un-stick it here: inventory is
    // empty, so there is still no matching bow to place. The real
    // recovery is remove-a-bow + a matching bow in inventory
    // (e.g. the +弓 rewarded grant), which is what the game offers.
    Logic.tapSlot(game, 0);
    check(game.status === 'stuck', 'removing a bow with no matching bow in inventory stays stuck');
    game.inventory[shootColor] = 1;
    Logic.checkEnd(game);
    check(game.status !== 'stuck', 'removing a bow + a matching bow in inventory un-sticks the game');
  }

  // 5b. A bow with 0 arrows must not count as "able to hit" when
  // deciding stuck (it is about to leave; the slot is effectively dead).
  {
    const game = Logic.createGame(LevelData.levelById(1), { rng: Logic.mulberry32(17) });
    const shootable = Logic.shootableTargets(game);
    const shootColor = shootable[0].color;
    const other = game.level.colors.find((c) => c !== shootColor);
    game.board.forEach((b) => { if (b.color === other) b.alive = false; });
    game.inventory = {};
    game.level.colors.forEach((c) => { game.inventory[c] = 0; });
    game.slots[0] = { color: shootColor, ammo: 0, id: 800 };
    Logic.checkEnd(game);
    check(game.status === 'stuck',
      '0-ammo bows must not hide a stuck state (got ' + game.status + ')');
  }

  // 5c. Bow leaving is driven by update(dt), not setTimeout: spend all
  // 5 arrows and the slot must be free again after the frame loop runs.
  // Test setup: make the whole board + reserves the bow's colour, so
  // a shootable target of that colour always exists. (With 3 arrows
  // this passed on the raw board by luck; with 5, the last arrow can
  // starve when the remaining balloons of that colour are all blocked
  // behind other colours — the real game then wants a second bow, but
  // this test is only about the leaving path.)
  {
    const game = Logic.createGame(LevelData.levelById(1), { rng: Logic.mulberry32(19) });
    const color = Logic.shootableTargets(game)[0].color;
    Logic.selectColor(game, color);
    Logic.tapSlot(game, 0);
    const bow = game.slots[0];
    check(!!bow, 'test setup: bow should be placed');
    game.board.forEach((b) => { if (b.color !== color) b.alive = false; });
    Object.keys(game.reserves).forEach((x) => {
      game.reserves[x] = game.reserves[x].map(() => color);
    });
    game.reserveLeft = Logic.reserveLeft(game);
    let guard = 0;
    while (game.slots[0] === bow && guard < 1000) {
      guard += 1;
      Logic.update(game, 0.05, POS);
    }
    check(game.slots[0] !== bow,
      'bow should leave its slot through update() after its arrows are spent');
  }

  // 5d. A colour that has no balloon left anywhere makes its bows
  // leave automatically, so a dead colour cannot block a slot forever.
  // "Anywhere" includes the reserves: clear those too, or the bow
  // correctly stays (more of its colour is still going to drop in).
  {
    const game = Logic.createGame(LevelData.levelById(2), { rng: Logic.mulberry32(23) });
    const color = game.level.colors[0];
    game.board.forEach((b) => { if (b.color === color) b.alive = false; });
    Object.keys(game.reserves).forEach((x) => {
      game.reserves[x] = game.reserves[x].filter((c) => c !== color);
    });
    game.reserveLeft = Logic.reserveLeft(game);
    game.slots[0] = { color: color, ammo: 5, id: 801 };
    Logic.update(game, 0.05, POS);
    check(!!game.slots[0] && game.slots[0].leaving,
      'a bow of an exhausted colour should start leaving');
    Logic.update(game, 0.4, POS);
    check(!game.slots[0],
      'a bow of an exhausted colour should free its slot after the leave delay');
  }

  // 6. Star rule.
  check(LevelData.starsForLevel(2, false) === 3, 'stars: bows left, never stuck = 3');
  check(LevelData.starsForLevel(0, false) === 2, 'stars: no bows left, never stuck = 2');
  check(LevelData.starsForLevel(2, true) === 1, 'stars: stuck at least once = 1');

  // 6b. Responsive layout: slots, picker and bottom bar must not
  // overlap, and the board must fit inside the stage, on common
  // phone / tablet sizes (including the short iPhone SE screen).
  {
    const { Renderer } = require('../js/renderer.js');
    const sizes = [
      [320, 568], [375, 667], [390, 844], [428, 926], [768, 1024],
    ];
    sizes.forEach(([W, H]) => {
      const renderer = new Renderer({}, W, H);
      renderer.safeTop = 50;
      renderer.safeBottom = H;
      LevelData.LEVELS.forEach((level) => {
        const lay = renderer.layoutForLevel(level);
        const tag = W + 'x' + H + ' L' + level.id;
        check(lay.boardX >= 0 && lay.boardX + lay.boardW <= W,
          tag + ': board fits horizontally');
        check(lay.boardY + lay.boardH <= lay.slotsY - 8,
          tag + ': board does not overlap the slots');
        check(lay.slotsY + lay.slotH <= lay.pickY - 8,
          tag + ': slots do not overlap the picker');
        check(lay.pickY + lay.pickH <= lay.barY - 8,
          tag + ': picker does not overlap the bottom bar');
        check(lay.barY + lay.barH <= H - 8,
          tag + ': bottom bar stays on screen');
        check(lay.slotW > 30 && lay.pickW > 30,
          tag + ': slot / picker targets stay tappable');
        // The rewarded +1 slot (5 slots) re-divides the same row.
        const lay5 = renderer.layoutForLevel(level, 5);
        check(Math.abs(lay5.slotW - lay.innerW / 5) < 0.01,
          tag + ': 5-slot layout divides the row by 5 (got slotW ' + lay5.slotW + ')');
        check(lay5.slotW > 30, tag + ': 5th-slot targets stay tappable');
      });
    });
  }

  // 7. Auto-play every level to a win (seeded boards, refill on).
  // The reserves must drain exactly to zero on a win.
  for (let id = 1; id <= 30; id++) {
    const { game, steps } = await autoPlay(id);
    check(game.status === 'win',
      'L' + id + ': auto-play should win, got ' + game.status + ' after ' + steps + ' steps');
    if (game.status === 'win') {
      check(Logic.reserveLeft(game) === 0,
        'L' + id + ': reserves should drain to zero on a win, got ' + Logic.reserveLeft(game));
      check(Logic.remainingTotal(game) === 0,
        'L' + id + ': remaining total should be zero on a win, got ' + Logic.remainingTotal(game));
      console.log('L' + id + ': win, score ' + game.score + ', ' + steps + ' steps, stars ' +
        LevelData.starsForLevel(Logic.bowsLeft(game) + 0, game.stuckEver) +
        ' (inventory left ' + Object.values(game.inventory).join('+') + ')');
    }
  }

  // 8. Refill: popping a bottom balloon pulls the column down and
  // drops a reserve balloon in from above.
  // 8a. One pop in a column: the balloon above slides down one cell
  // (fall animation armed), exactly one reserve balloon enters at
  // the top, and the board stays full while reserves remain.
  {
    const game = Logic.createGame(LevelData.levelById(1), { rng: Logic.mulberry32(31) });
    const before = Logic.reserveLeft(game);
    const col = 0;
    const bottom = game.board.find((b) => b.type === 'small' && b.x === col && b.y === 2);
    const above = game.board.find((b) => b.type === 'small' && b.x === col && b.y === 1);
    check(!!bottom && !!above, 'test setup: L1 column 0 should have balloons at rows 1 and 2');
    bottom.alive = false;
    Logic.settleColumn(game, col);
    check(Logic.reserveLeft(game) === before - 1,
      'one pop should pull exactly one reserve balloon in (reserve ' + before + ' -> ' + Logic.reserveLeft(game) + ')');
    check(above.y === 2 && above.fallFrom === 1 && above.fallT === 0,
      'the balloon above should slide down to row 2 with fallFrom 1, fallT 0 (got y ' + above.y + ')');
    check(boardCells(game) === 4 * 3,
      'board should stay full after refill while reserves remain (got ' + boardCells(game) + ' cells)');
    const top = game.board.find((b) => b.alive && b.x === col && b.y === 0);
    check(!!top && top.fallFrom !== undefined && top.fallFrom < 0,
      'the new top balloon should drop in from above the board (fallFrom ' + (top && top.fallFrom) + ')');
    // 8e. The fall animation finishes through update(dt).
    Logic.update(game, 0.3, POS);
    check(above.fallT === 1 && top.fallT === 1,
      'fall animation should complete after 0.3s of update()');
  }

  // 8b. Big-balloon pop refills its 4 cells: the small balloons
  // above slide down and reserves drop in, board stays full.
  {
    const game = Logic.createGame(LevelData.levelById(4), { rng: Logic.mulberry32(33) });
    const big = game.board.find((b) => b.type === 'big');
    const before = Logic.reserveLeft(game);
    big.alive = false;
    Logic.settleColumn(game, big.x);
    Logic.settleColumn(game, big.x + 1);
    check(boardCells(game) === 5 * 4,
      'board should stay full after a big pop (got ' + boardCells(game) + ' cells)');
    check(Logic.reserveLeft(game) < before,
      'a big pop should consume reserve balloons (reserve ' + before + ' -> ' + Logic.reserveLeft(game) + ')');
    // No small balloon may have passed through the (dead) big's
    // footprint by teleporting: every alive small balloon must sit
    // on a distinct cell, which boardCells already proves.
  }

  // 8c. Win does NOT trigger while reserves remain, even with an
  // empty visible board; it triggers once the reserves are drained.
  {
    const game = Logic.createGame(LevelData.levelById(1), { rng: Logic.mulberry32(37) });
    game.board.forEach((b) => { b.alive = false; });
    Logic.checkEnd(game);
    check(game.status !== 'win',
      'empty board with reserves left must not be a win (got ' + game.status + ')');
    Object.keys(game.reserves).forEach((x) => { game.reserves[x] = []; });
    game.reserveLeft = 0;
    Logic.checkEnd(game);
    check(game.status === 'win',
      'empty board with drained reserves must be a win (got ' + game.status + ')');
  }

  // 8d. A bow whose colour only remains in the reserves must NOT
  // auto-leave: more of its colour is still going to drop in.
  {
    const game = Logic.createGame(LevelData.levelById(2), { rng: Logic.mulberry32(41) });
    const color = game.level.colors[0];
    game.board.forEach((b) => { if (b.color === color) b.alive = false; });
    check(Logic.hasColorLeft(game, color),
      'colour with reserve balloons left should count as still present');
    game.slots[0] = { color: color, ammo: 5, id: 802 };
    Logic.update(game, 0.05, POS);
    check(!game.slots[0].leaving,
      'a bow of a colour still in the reserves must not start leaving');
  }

  // 8e. Big-balloon gravity (regression, 2026-12-06): a big balloon
  // with nothing below it must drop to the board bottom instead of
  // floating in mid-air — the old settleColumn never moved big
  // balloons, so once the small balloons below popped and the
  // reserves ran out, the big stayed floating over empty cells.
  {
    const game = Logic.createGame(LevelData.levelById(4), { rng: Logic.mulberry32(43) });
    const big = game.board.find((b) => b.type === 'big');
    // Build the scenario by hand: big at rows 1-2, one small balloon
    // above it in each column, nothing below it, reserves drained.
    big.x = 1; big.y = 1;
    game.board.forEach((b) => {
      if (b !== big && b.alive && b.x >= big.x && b.x < big.x + 2) b.alive = false;
    });
    const aboveL = { type: 'small', x: 1, y: 0, w: 1, h: 1, color: 'red', alive: true, hp: 1, maxHp: 1, reserved: false };
    const aboveR = { type: 'small', x: 2, y: 0, w: 1, h: 1, color: 'blue', alive: true, hp: 1, maxHp: 1, reserved: false };
    game.board.push(aboveL, aboveR);
    game.reserves[1] = []; game.reserves[2] = [];
    const before = boardCells(game);
    Logic.settleColumn(game, big.x);
    Logic.settleColumn(game, big.x + 1);
    check(big.y === 2 && big.fallFrom === 1 && big.fallT === 0,
      'big balloon with nothing below should drop to the bottom row (y 2, got y ' + big.y + ', fallFrom ' + big.fallFrom + ')');
    check(aboveL.y === 1 && aboveL.fallFrom === 0 && aboveL.fallT === 0 &&
          aboveR.y === 1 && aboveR.fallFrom === 0 && aboveR.fallT === 0,
      'small balloons above the big should slide down behind it to row 1 (got ' + aboveL.y + ', ' + aboveR.y + ')');
    check(boardCells(game) === before,
      'no cells should be created or lost when the big drops (before ' + before + ', after ' + boardCells(game) + ')');
    check(Logic.isShootable(game, big),
      'big balloon on the board bottom should be shootable');
    // A second settle must not move it again (idempotent).
    Logic.settleColumn(game, big.x);
    Logic.settleColumn(game, big.x + 1);
    check(big.y === 2,
      'settling again must not move the big balloon further (y ' + big.y + ')');
    // The fall animation finishes through update(dt).
    Logic.update(game, 0.3, POS);
    check(big.fallT === 1 && aboveL.fallT === 1 && aboveR.fallT === 1,
      'big-balloon fall animation should complete after 0.3s of update()');
  }

  // 8f. A big balloon supported by only ONE column stays put: it
  // can only drop as far as the lower of its two columns allows.
  {
    const game = Logic.createGame(LevelData.levelById(4), { rng: Logic.mulberry32(47) });
    const big = game.board.find((b) => b.type === 'big');
    big.x = 1; big.y = 1;
    game.board.forEach((b) => {
      if (b !== big && b.alive && b.x >= big.x && b.x < big.x + 2) b.alive = false;
    });
    // One small balloon directly below the big in the right column
    // only; the left column below is empty, its reserve drained.
    const support = { type: 'small', x: 2, y: 3, w: 1, h: 1, color: 'green', alive: true, hp: 1, maxHp: 1, reserved: false };
    game.board.push(support);
    game.reserves[1] = []; game.reserves[2] = [];
    const before = boardCells(game);
    Logic.settleColumn(game, big.x);
    Logic.settleColumn(game, big.x + 1);
    check(big.y === 1 && big.fallFrom === undefined,
      'big balloon with a balloon below in one column must not fall (y ' + big.y + ')');
    check(support.y === 3, 'the supporting balloon should stay at row 3');
    check(boardCells(game) === before,
      'no cells should be created or lost while the big stays put');
  }

  // 8g. Top-only refill (regression, 2026-12-09 — the big balloon
  // still didn't fall in real play): with reserves AVAILABLE, popping
  // the smalls below the big must sink it. The old code refilled the
  // below segment from behind the big before checking the fall, so
  // the fall was always 0 and the big never moved until the reserves
  // drained — the §8e test passed but the user still saw a static
  // big balloon. Reserves must be consumed only at the top.
  {
    const game = Logic.createGame(LevelData.levelById(4), { rng: Logic.mulberry32(43) });
    const big = game.board.find((b) => b.type === 'big');
    big.x = 1; big.y = 1;
    game.board.forEach((b) => {
      if (b !== big && b.alive && b.x >= big.x && b.x < big.x + 2) b.alive = false;
    });
    const aboveL = { type: 'small', x: 1, y: 0, w: 1, h: 1, color: 'red', alive: true, hp: 1, maxHp: 1, reserved: false };
    const aboveR = { type: 'small', x: 2, y: 0, w: 1, h: 1, color: 'blue', alive: true, hp: 1, maxHp: 1, reserved: false };
    const belowL = { type: 'small', x: 1, y: 3, w: 1, h: 1, color: 'green', alive: true, hp: 1, maxHp: 1, reserved: false };
    const belowR = { type: 'small', x: 2, y: 3, w: 1, h: 1, color: 'yellow', alive: true, hp: 1, maxHp: 1, reserved: false };
    game.board.push(aboveL, aboveR, belowL, belowR);
    const before = Logic.reserveLeft(game);
    check(before > 0 && game.reserves[1].length > 0 && game.reserves[2].length > 0,
      'test setup: reserves should be available in both big columns (got ' + before + ')');
    // One column cleared: the big stays (held up by the other side)
    // and NOTHING is refilled below it — the reserve count is flat.
    belowL.alive = false;
    Logic.settleColumn(game, 1);
    check(big.y === 1, 'big with one column still supported must not fall yet (y ' + big.y + ')');
    check(Logic.reserveLeft(game) === before,
      'clearing one column below the big must consume no reserve (before ' + before + ', after ' + Logic.reserveLeft(game) + ')');
    check(!game.board.some((b) => b.alive && b.type === 'small' && b.x === 1 && b.y === 3),
      'the cleared column must keep a hole under the big (row 3, col 1)');
    // Second column cleared: the big sinks to the bottom, the smalls
    // above slide down behind it, and exactly one reserve balloon
    // per column enters — at the TOP, not below the big.
    belowR.alive = false;
    Logic.settleColumn(game, 2);
    check(big.y === 2 && big.fallFrom === 1 && big.fallT === 0,
      'big with both columns cleared must sink to the bottom (y ' + big.y + ', fallFrom ' + big.fallFrom + ')');
    check(aboveL.y === 1 && aboveR.y === 1,
      'smalls above the big should slide down behind it to row 1 (got ' + aboveL.y + ', ' + aboveR.y + ')');
    check(Logic.reserveLeft(game) === before - 2,
      'sinking the big should consume exactly 2 reserves, one per column at the top (before ' + before + ', after ' + Logic.reserveLeft(game) + ')');
    [1, 2].forEach((cx) => {
      const top = game.board.find((b) => b.alive && b.x === cx && b.y === 0);
      check(!!top && top.fallFrom !== undefined && top.fallFrom < 0,
        'the new balloon in column ' + cx + ' should drop in from above the board (fallFrom ' + (top && top.fallFrom) + ')');
    });
    check(!game.board.some((b) => b.alive && b.type === 'small' && b.x >= 1 && b.x <= 2 && b.y >= 2),
      'no small balloon may be refilled into the rows the big now occupies');
    check(Logic.isShootable(game, big),
      'a big balloon sunk to the board bottom should be shootable');
  }

  // 8h. One-column support with reserves available: the big stays
  // put and the hole under it in the other column is NOT refilled.
  // (Unlike §8f, the reserves are full here — the hole must stay
  // even though a reserve balloon could have filled it.)
  {
    const game = Logic.createGame(LevelData.levelById(4), { rng: Logic.mulberry32(73) });
    const big = game.board.find((b) => b.type === 'big');
    big.x = 1; big.y = 1;
    game.board.forEach((b) => {
      if (b !== big && b.alive && b.x >= big.x && b.x < big.x + 2) b.alive = false;
    });
    const aboveL = { type: 'small', x: 1, y: 0, w: 1, h: 1, color: 'red', alive: true, hp: 1, maxHp: 1, reserved: false };
    const aboveR = { type: 'small', x: 2, y: 0, w: 1, h: 1, color: 'blue', alive: true, hp: 1, maxHp: 1, reserved: false };
    const support = { type: 'small', x: 2, y: 3, w: 1, h: 1, color: 'green', alive: true, hp: 1, maxHp: 1, reserved: false };
    game.board.push(aboveL, aboveR, support);
    const before = Logic.reserveLeft(game);
    check(before > 0, 'test setup: reserves should be available (got ' + before + ')');
    Logic.settleColumn(game, big.x);
    Logic.settleColumn(game, big.x + 1);
    check(big.y === 1 && big.fallFrom === undefined,
      'big balloon held up on one side must not fall even with reserves available (y ' + big.y + ')');
    check(support.y === 3, 'the supporting balloon should stay at row 3');
    check(!game.board.some((b) => b.alive && b.type === 'small' && b.x === 1 && b.y === 3),
      'the hole under the big in the unsupported column must stay empty (not refilled)');
    check(Logic.reserveLeft(game) === before,
      'holding the big up must consume no reserve (before ' + before + ', after ' + Logic.reserveLeft(game) + ')');
  }

  // 8i. Shootability follows the sink: a big is NOT shootable while
  // anything is below it in either column, and IS shootable once it
  // has sunk to the board bottom.
  {
    const game = Logic.createGame(LevelData.levelById(4), { rng: Logic.mulberry32(79) });
    const big = game.board.find((b) => b.type === 'big');
    big.x = 1; big.y = 1;
    game.board.forEach((b) => {
      if (b !== big && b.alive && b.x >= big.x && b.x < big.x + 2) b.alive = false;
    });
    const belowL = { type: 'small', x: 1, y: 3, w: 1, h: 1, color: 'green', alive: true, hp: 1, maxHp: 1, reserved: false };
    const belowR = { type: 'small', x: 2, y: 3, w: 1, h: 1, color: 'yellow', alive: true, hp: 1, maxHp: 1, reserved: false };
    game.board.push(belowL, belowR);
    check(!Logic.isShootable(game, big), 'big with balloons below in both columns must not be shootable');
    belowL.alive = false;
    Logic.settleColumn(game, 1);
    check(!Logic.isShootable(game, big), 'big with a balloon below in one column must not be shootable');
    belowR.alive = false;
    Logic.settleColumn(game, 2);
    check(big.y === 2, 'big should have sunk to the bottom (y ' + big.y + ')');
    check(Logic.isShootable(game, big), 'big sunk to the board bottom must be shootable');
  }

  // 8j. After a big balloon pops, its 4 cells fill from ABOVE:
  // the smalls above slide down and exactly 2 reserve balloons per
  // column drop in at the top — no duplicates, board full again.
  {
    const game = Logic.createGame(LevelData.levelById(4), { rng: Logic.mulberry32(71) });
    const big = game.board.find((b) => b.type === 'big');
    const before = Logic.reserveLeft(game);
    big.alive = false;
    Logic.settleColumn(game, big.x);
    Logic.settleColumn(game, big.x + 1);
    check(boardCells(game) === 5 * 4,
      'board should be full again after a big pop (got ' + boardCells(game) + ' cells)');
    check(Logic.reserveLeft(game) === before - 4,
      'a big pop should consume exactly 4 reserves, 2 per column at the top (before ' + before + ', after ' + Logic.reserveLeft(game) + ')');
    let newTop = 0;
    game.board.forEach((b) => {
      if (b.alive && b.type === 'small' && (b.x === big.x || b.x === big.x + 1) &&
          b.fallFrom !== undefined && b.fallFrom < 0) newTop++;
    });
    check(newTop === 4,
      'exactly 4 new balloons should have dropped in from above the board (got ' + newTop + ')');
  }

  // 9. Four slots, one-tap place, +1 slot via rewarded video (2026-12-07).
  // 9a. A level starts with 4 slots, not 5, and the extra slot locked.
  {
    const game = Logic.createGame(LevelData.levelById(1), { rng: Logic.mulberry32(53) });
    check(LevelData.SLOTS === 4, 'LevelData.SLOTS should be 4 (got ' + LevelData.SLOTS + ')');
    check(game.slots.length === 4, 'a level should start with 4 slots (got ' + game.slots.length + ')');
    check(game.extraSlotUnlocked === false, 'extra slot should start locked');
  }
  // 9b. placeBow puts the bow in the FIRST empty slot and spends one bow.
  {
    const game = Logic.createGame(LevelData.levelById(1), { rng: Logic.mulberry32(59) });
    const color = game.level.colors[0];
    const before = game.inventory[color];
    game.slots[1] = { color: 'blue', ammo: 3, id: 901 };
    const idx = Logic.placeBow(game, color);
    check(idx === 0, 'placeBow should use the first empty slot (got ' + idx + ')');
    check(game.slots[0] && game.slots[0].color === color && game.slots[0].ammo === 5,
      'the placed bow should be in slot 0 with 5 arrows');
    check(game.inventory[color] === before - 1, 'placeBow should spend one bow from inventory');
  }
  // 9c. placeBow with full slots returns null and spends nothing.
  {
    const game = Logic.createGame(LevelData.levelById(1), { rng: Logic.mulberry32(61) });
    const color = game.level.colors[0];
    for (let i = 0; i < game.slots.length; i++) game.slots[i] = { color: 'blue', ammo: 5, id: 910 + i };
    const before = game.inventory[color];
    check(Logic.placeBow(game, color) === null, 'placeBow with full slots should return null');
    check(game.inventory[color] === before, 'placeBow with full slots must not spend inventory');
  }
  // 9d. placeBow with no bows of that colour returns null.
  {
    const game = Logic.createGame(LevelData.levelById(1), { rng: Logic.mulberry32(67) });
    const color = game.level.colors[0];
    game.inventory[color] = 0;
    check(Logic.placeBow(game, color) === null, 'placeBow with no bows left should return null');
  }
  // 9e. unlockExtraSlot grows the slots to 5 for this level only;
  // a second call is a no-op; a new level starts at 4 again.
  {
    const game = Logic.createGame(LevelData.levelById(1), { rng: Logic.mulberry32(71) });
    check(Logic.unlockExtraSlot(game) === true, 'first unlockExtraSlot should succeed');
    check(game.slots.length === 5 && game.extraSlotUnlocked === true,
      'unlock should grow slots to 5 (got ' + game.slots.length + ')');
    check(Logic.unlockExtraSlot(game) === false, 'second unlockExtraSlot should be a no-op');
    check(game.slots.length === 5, 'second unlock must not add another slot');
    const fresh = Logic.createGame(LevelData.levelById(1), { rng: Logic.mulberry32(73) });
    check(fresh.slots.length === 4 && fresh.extraSlotUnlocked === false,
      'a new level should start with 4 slots and the extra slot locked again');
  }
  // 9f. A bow placed in the 5th slot fires like any other slot.
  {
    const game = Logic.createGame(LevelData.levelById(1), { rng: Logic.mulberry32(79) });
    Logic.unlockExtraSlot(game);
    const color = Logic.shootableTargets(game)[0].color;
    const other = game.level.colors.find((c) => c !== color);
    for (let i = 0; i < 4; i++) game.slots[i] = { color: other, ammo: 5, id: 920 + i };
    const idx = Logic.placeBow(game, color);
    check(idx === 4, 'with slots 0-3 full, placeBow should use the extra slot 4 (got ' + idx + ')');
    Logic.fireOnce(game, POS);
    check(game.slots[4].ammo === 4,
      'the bow in the extra slot should fire and spend an arrow (ammo ' + (game.slots[4] && game.slots[4].ammo) + ')');
  }

  // 10. Ammo 5 + number badge, 7-row boards (2026-12-09).
  // 10a. A placed bow starts with 5 arrows and counts down
  // 5 -> 4 -> 3 -> 2 -> 1, then leaves (the badge never shows 0 —
  // the renderer hides it at 0). The badge pop arms on each shot:
  // badgePop is 0 right after the firing step, then clears after 0.12s.
  {
    check(LevelData.BOW_AMMO === 5, 'BOW_AMMO should be 5 (got ' + LevelData.BOW_AMMO + ')');
    const game = Logic.createGame(LevelData.levelById(1), { rng: Logic.mulberry32(83) });
    const color = Logic.shootableTargets(game)[0].color;
    Logic.placeBow(game, color);
    const bow = game.slots[0];
    check(!!bow && bow.ammo === 5, 'a placed bow should start with 5 arrows (got ' + (bow && bow.ammo) + ')');
    // Same single-colour setup as 5c: guarantee a shootable target
    // of this colour for all 5 shots.
    game.board.forEach((b) => { if (b.color !== color) b.alive = false; });
    Object.keys(game.reserves).forEach((x) => {
      game.reserves[x] = game.reserves[x].map(() => color);
    });
    game.reserveLeft = Logic.reserveLeft(game);
    const seq = [bow.ammo];
    let guard = 0, popChecked = false;
    while (game.slots[0] === bow && guard < 4000) {
      guard += 1;
      const before = bow.ammo;
      Logic.update(game, 0.05, POS);
      if (bow.ammo !== before) {
        seq.push(bow.ammo);
        if (!popChecked && bow.ammo === 4) {
          check(bow.badgePop === 0, 'badge pop should arm (badgePop 0) on the shot that spends an arrow (got ' + bow.badgePop + ')');
          Logic.update(game, 0.05, POS);
          check(bow.badgePop === 0.05, 'badge pop should advance with update(dt) (got ' + bow.badgePop + ')');
          Logic.update(game, 0.1, POS);
          check(bow.badgePop === null, 'badge pop should clear after 0.12s (got ' + bow.badgePop + ')');
          popChecked = true;
        }
      }
    }
    check(seq.join(',') === '5,4,3,2,1,0',
      'ammo should count down 5,4,3,2,1,0 (got ' + seq.join(',') + ')');
    check(game.slots[0] !== bow, 'the bow should leave its slot after its 5 arrows are spent');
    check(popChecked, 'the badge-pop timing should have been exercised');
  }
  // 10b. L9/L10 boards are 6 cols x 7 rows (42 cells) with the big
  // balloon still 2x2 inside them; totals grow with the visible board.
  {
    [9, 10].forEach((id) => {
      const level = LevelData.levelById(id);
      const game = Logic.createGame(level, { rng: Logic.mulberry32(89 + id) });
      check(level.cols === 6 && level.rows === 7,
        'L' + id + ' should be 6x7 (got ' + level.cols + 'x' + level.rows + ')');
      check(boardCells(game) === 42,
        'L' + id + ' board should cover 42 cells (got ' + boardCells(game) + ')');
      const big = game.board.find((b) => b.type === 'big');
      check(!!big && big.x + 2 <= 6 && big.y + 2 <= 7,
        'L' + id + ' big balloon should sit inside the 7-row board');
      check(Logic.remainingTotal(game) === 42 - 3 + level.reserve,
        'L' + id + ' total balloons should be 39 + reserve (got ' + Logic.remainingTotal(game) + ')');
    });
  }

  // 11. Cupid style + soft pastel chrome (2026-12-10): headless
  // render check with a fake canvas context. The renderer draws
  // heart-<colour>.png on the board and cupid-<colour>.png in the
  // slots/picker (never the old balloon-/bow- sprites), the chrome
  // has no Toy Sticker teal/honey left in it, no in-game text still
  // says 气球, and the Canvas fallback still draws with no sprites
  // loaded at all.
  {
    const { Renderer } = require('../js/renderer.js');
    const grad = { addColorStop() {} };
    function fakeCtx() {
      const calls = [];
      const fills = [];
      const ctx = {
        calls, fills,
        fillStyle: '', strokeStyle: '', lineWidth: 1, font: '',
        textAlign: '', textBaseline: '', globalAlpha: 1,
        lineCap: '', lineJoin: '', shadowColor: '', shadowBlur: 0,
        fontWeight: '',
      };
      const noop = () => {};
      ['fillRect', 'beginPath', 'arc', 'arcTo', 'moveTo', 'lineTo',
       'closePath', 'fill', 'stroke', 'clip', 'save', 'restore',
       'translate', 'rotate', 'scale', 'setLineDash', 'strokeText',
       'rect', 'quadraticCurveTo'
      ].forEach((m) => { ctx[m] = noop; });
      ctx.measureText = (t) => ({ width: String(t).length * 8 });
      ctx.createLinearGradient = () => grad;
      ctx.createRadialGradient = () => grad;
      ctx.fillText = (text) => { calls.push({ m: 'fillText', text: String(text) }); };
      ctx.drawImage = (img) => {
        calls.push({ m: 'drawImage', name: img && img.name ? img.name : '?' });
      };
      return new Proxy(ctx, {
        set(target, prop, value) {
          if (prop === 'fillStyle' || prop === 'strokeStyle') target.fills.push(value);
          target[prop] = value;
          return true;
        },
      });
    }
    function stubImg(name) {
      return { complete: true, naturalWidth: 256, name };
    }
    function loadStubs(renderer) {
      ['red', 'blue', 'green', 'yellow', 'purple', 'orange'].forEach((color) => {
        ['heart', 'arrow', 'cupid'].forEach((kind) => {
          renderer.images[kind + '-' + color] = stubImg(kind + '-' + color);
        });
      });
    }
    const drawnNames = (ctx) =>
      ctx.calls.filter((c) => c.m === 'drawImage').map((c) => c.name);
    const drawnTexts = (ctx) =>
      ctx.calls.filter((c) => c.m === 'fillText').map((c) => c.text).join('\n');

    // 11a. L4 play with sprites: hearts on the board, Cupids in the
    // slots and picker, no old sprites, no 气球 text, no Toy Sticker
    // teal/honey fills.
    [[390, 844], [320, 568]].forEach(([W, H]) => {
      const game = Logic.createGame(LevelData.levelById(4), { rng: Logic.mulberry32(97) });
      // The level message names the target; placeBow overwrites it
      // afterwards, so check it before placing.
      check(game.msg.includes('爱心') && !game.msg.includes('气球'),
        'L4 level message should say 爱心, not 气球 (got ' + game.msg + ')');
      Logic.placeBow(game, Logic.shootableTargets(game)[0].color);
      const ctx = fakeCtx();
      const renderer = new Renderer(ctx, W, H);
      renderer.safeTop = 50;
      renderer.safeBottom = H;
      loadStubs(renderer);
      const drawn = renderer.drawPlay(game);
      check(!!drawn.slotRects && drawn.slotRects.length === 4,
        W + 'x' + H + ': drawPlay should return 4 slot rects');
      const names = drawnNames(ctx);
      check(names.some((n) => n.indexOf('heart-') === 0),
        W + 'x' + H + ': drawPlay should draw heart sprites (got ' + names.slice(0, 5).join(',') + ')');
      check(names.some((n) => n.indexOf('cupid-') === 0),
        W + 'x' + H + ': drawPlay should draw Cupid sprites in the slots/picker');
      check(!names.some((n) => n.indexOf('balloon-') === 0 || n.indexOf('bow-') === 0),
        W + 'x' + H + ': drawPlay must not draw old balloon-/bow- sprites');
      check(!drawnTexts(ctx).includes('气球'),
        W + 'x' + H + ': no drawn text should still say 气球');
      check(!ctx.fills.includes('#0f6b78') && !ctx.fills.includes('#ffcf8a') &&
        !ctx.fills.includes('#ffe6ae') && !ctx.fills.includes('#3a2a18'),
        W + 'x' + H + ': no Toy Sticker teal/honey/cocoa fills should be drawn');
      check(ctx.fills.includes('#fff8fc'),
        W + 'x' + H + ': the pale pastel panel should be drawn');
      // Big heart: L4 has one; its number badge is drawn by numBadge
      // (fillText of the bare HP number) — the badge text is the HP.
      const big = game.board.find((b) => b.type === 'big');
      check(!!big && drawnTexts(ctx).includes(String(big.hp)),
        W + 'x' + H + ': the big heart HP number should be drawn');
    });

    // 11b. Fallback with NO sprites loaded: Canvas hearts + Canvas
    // bows must draw without exception, with zero drawImage calls.
    [[390, 844], [320, 568]].forEach(([W, H]) => {
      const game = Logic.createGame(LevelData.levelById(4), { rng: Logic.mulberry32(99) });
      Logic.placeBow(game, Logic.shootableTargets(game)[0].color);
      const ctx = fakeCtx();
      const renderer = new Renderer(ctx, W, H);
      renderer.safeTop = 50;
      renderer.safeBottom = H;
      let threw = null;
      try {
        renderer.drawPlay(game);
        renderer.drawHome({ unlockedLevel: 4, stars: {} }, 4, true);
        renderer.drawLevelSelect({ unlockedLevel: 4, stars: {} });
      } catch (e) { threw = e; }
      check(!threw, W + 'x' + H + ': fallback render must not throw (got ' + threw + ')');
      check(drawnNames(ctx).length === 0,
        W + 'x' + H + ': fallback render should call drawImage 0 times (got ' +
        drawnNames(ctx).length + ')');
      check(drawnTexts(ctx).length > 0,
        W + 'x' + H + ': fallback render should still draw text');
    });

    // 11c. Home + level select with sprites: decorative hearts (not
    // balloons) and no Toy Sticker fills.
    {
      const ctx = fakeCtx();
      const renderer = new Renderer(ctx, 390, 844);
      renderer.safeTop = 50;
      renderer.safeBottom = 844;
      loadStubs(renderer);
      renderer.drawHome({ unlockedLevel: 4, stars: {} }, 4, true);
      const names = drawnNames(ctx);
      check(names.some((n) => n.indexOf('heart-') === 0),
        'home should draw decorative heart sprites');
      check(!names.some((n) => n.indexOf('balloon-') === 0),
        'home must not draw old balloon sprites');
      check(!ctx.fills.includes('#ffcf5e') && !ctx.fills.includes('#ff7a5c'),
        'home must not use the sunset gradient colours');
    }
  }

  // 12. Thirty levels (2026-12-10): level select fits at 320x568
  // and 390x844 with 5 cols x 6 rows, and total stars max is 90.
  {
    check(LevelData.LEVELS.length === 30,
      'should be 30 levels (got ' + LevelData.LEVELS.length + ')');
    const allStars = {};
    LevelData.LEVELS.forEach((lv) => { allStars[lv.id] = 3; });
    check(LevelData.totalStars(allStars) === 90,
      'total stars max should be 90 (got ' + LevelData.totalStars(allStars) + ')');
    const { Renderer } = require('../js/renderer.js');
    const grad = { addColorStop() {} };
    function fakeCtx12() {
      const ctx = {
        fillStyle: '', strokeStyle: '', lineWidth: 1, font: '',
        textAlign: '', textBaseline: '', globalAlpha: 1,
        lineCap: '', lineJoin: '', shadowColor: '', shadowBlur: 0,
      };
      const noop = () => {};
      ['fillRect', 'beginPath', 'arc', 'arcTo', 'moveTo', 'lineTo',
       'closePath', 'fill', 'stroke', 'clip', 'save', 'restore',
       'translate', 'rotate', 'scale', 'setLineDash', 'strokeText',
       'rect', 'quadraticCurveTo', 'bezierCurveTo', 'fillText'
      ].forEach((m) => { ctx[m] = noop; });
      ctx.measureText = (t) => ({ width: String(t).length * 8 });
      ctx.createLinearGradient = () => grad;
      ctx.createRadialGradient = () => grad;
      return ctx;
    }
    [[390, 844], [320, 568]].forEach(([W, H]) => {
      const renderer = new Renderer(fakeCtx12(), W, H);
      renderer.safeTop = 50;
      renderer.safeBottom = H;
      const rects = renderer.drawLevelSelect({ unlockedLevel: 30, stars: allStars });
      const tiles = rects.filter((r) => r.id.indexOf('level:') === 0);
      const tag = W + 'x' + H + ' level select';
      check(tiles.length === 30,
        tag + ': should return 30 level tiles (got ' + tiles.length + ')');
      let tileSize = 0;
      tiles.forEach((t) => {
        tileSize = t.w;
        check(t.x >= 0 && t.x + t.w <= W,
          tag + ': tile ' + t.id + ' fits horizontally');
        check(t.y >= 50 + 100 && t.y + t.h <= H - 100,
          tag + ': tile ' + t.id + ' fits in the safeTop+100 .. H-100 band (y ' + t.y + '..' + (t.y + t.h) + ')');
        check(t.w >= 28,
          tag + ': tile ' + t.id + ' stays tappable (' + t.w + 'px)');
      });
      for (let i = 0; i < tiles.length; i++) {
        for (let j = i + 1; j < tiles.length; j++) {
          const a = tiles[i], b = tiles[j];
          check(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y,
            tag + ': tiles ' + a.id + ' and ' + b.id + ' must not overlap');
        }
      }
      const gridBottom = Math.max.apply(null, tiles.map((t) => t.y + t.h));
      const backBtn = rects.filter((r) => r.id === 'back' && r.w === 190)[0];
      check(!!backBtn && backBtn.y >= gridBottom + 8,
        tag + ': back button should sit below the grid (grid ends ' + gridBottom +
        ', button at ' + (backBtn && backBtn.y) + ')');
      console.log(tag + ': tile ' + tileSize + 'px, grid ends ' + gridBottom +
        ', back button at ' + (backBtn && backBtn.y));
    });
  }

  // 13. Fake leaderboard (2026-12-10, js/leaderboard.js): bots only,
  // absolute ladder, weekly reset, player never #1, best-score
  // persistence, and headless render at 390x844 + 320x568.
  {
    const LB = require('../js/leaderboard.js');
    check(LB.computeMaxTotal() === 42910,
      'max total should be 42910 (got ' + LB.computeMaxTotal() + ')');

    // 13a. Total 0: rank 15, pinned, all bots above with seeded
    // PlayerXXXXXX names and cupid colours.
    {
      const b = LB.buildBoard(0, new Date(2026, 11, 10, 12));
      check(b.entries.length === 15,
        'board should have 15 entries (got ' + b.entries.length + ')');
      check(b.playerRank === 15 && b.pinned === true,
        'total 0 should be rank 15 pinned (got rank ' + b.playerRank + ', pinned ' + b.pinned + ')');
      check(b.entries[14].isPlayer && b.entries[14].score === 0,
        'the last entry should be the player at 0');
      const bots = b.entries.filter((e) => !e.isPlayer);
      check(bots.length === 14 && bots.every((e) => e.score > 0),
        'all 14 bots should score above 0');
      check(bots.every((e) => /^Player[A-Z0-9]{6}$/.test(e.name)),
        'bot names should be Player + 6 alphanumerics');
      check(bots.every((e) => ['red', 'blue', 'green', 'yellow', 'purple', 'orange'].includes(e.avatarColor)),
        'bot avatars should be cupid colours');
      check(b.weekId === '2026-12-07',
        'Thu 2026-12-10 should be in week 2026-12-07 (got ' + b.weekId + ')');
      check(new Date(b.resetAt).getDay() === 1 && new Date(b.resetAt).getHours() === 0,
        'resetAt should be a Monday 00:00 local');
    }

    // 13b. Best-score persistence: replaying worse never lowers it.
    {
      let scores = {};
      LB.recordScore(scores, 1, 240);
      check(scores[1] === 240, 'first win should record 240 (got ' + scores[1] + ')');
      LB.recordScore(scores, 1, 200);
      check(scores[1] === 240, 'replaying worse must not lower the best (got ' + scores[1] + ')');
      LB.recordScore(scores, 1, 300);
      check(scores[1] === 300, 'replaying better should raise the best (got ' + scores[1] + ')');
      check(LB.totalScore({ 1: 300, 2: 300 }) === 600, 'total should sum bests');
      check(LB.totalScore({}) === 0 && LB.totalScore(null) === 0, 'empty total should be 0');
    }

    // 13c. Countdown formats + week boundaries.
    check(LB.formatCountdown((2 * 24 + 4) * 3600e3 + 12 * 60e3 + 33e3) === '剩余 2天 04:12:33',
      'over 24h left should show days (got ' + LB.formatCountdown((2 * 24 + 4) * 3600e3 + 12 * 60e3 + 33e3) + ')');
    check(LB.formatCountdown(9 * 3600e3 + 16 * 60e3 + 3e3) === '剩余 09:16:03',
      'under 24h left should show HH:MM:SS (got ' + LB.formatCountdown(9 * 3600e3 + 16 * 60e3 + 3e3) + ')');
    check(LB.formatCountdown(0) === '剩余 00:00:00', 'zero countdown should be 00:00:00');
    check(LB.weekInfo(new Date(2026, 11, 13)).weekId === '2026-12-07' &&
      LB.weekInfo(new Date(2026, 11, 14)).weekId === '2026-12-14',
      'Sunday 2026-12-13 and Monday 2026-12-14 should be different weeks');

    // 13d. Rank checkpoints, swept over 70 days (10 weeks): the
    // ladder must hold for every week seed, and the player must
    // NEVER be #1 at any total.
    {
      const totals = [0, 1000, 6290, 15000, 25000, 31000, 40000, 42910];
      const seen = { 6290: {}, 31000: {}, 42910: {} };
      for (let d = 0; d < 70; d++) {
        const now = new Date(2026, 10, 2 + d, 12);
        totals.forEach((t) => {
          const b = LB.buildBoard(t, now);
          check(b.entries[0].score > t,
            'day ' + d + ' total ' + t + ': #1 bot (' + b.entries[0].score +
            ') must stay above the player');
          check(!b.entries[0].isPlayer, 'day ' + d + ' total ' + t + ': player must never be #1');
          if (seen[t]) seen[t][b.playerRank] = (seen[t][b.playerRank] || 0) + 1;
        });
      }
      Object.keys(seen[6290]).forEach((r) => {
        check(+r >= 8 && +r <= 11,
          'total 6290 should rank 8-11, saw rank ' + r);
      });
      Object.keys(seen[31000]).forEach((r) => {
        check(+r >= 2 && +r <= 4,
          'total 31000 should rank 2-4, saw rank ' + r);
      });
      check(Object.keys(seen[42910]).join(',') === '2',
        'total 42910 (max) should always rank 2 (saw ' + Object.keys(seen[42910]).join(',') + ')');
      console.log('leaderboard ranks over 70 days: 6290 -> ' +
        JSON.stringify(seen[6290]) + ', 31000 -> ' + JSON.stringify(seen[31000]) +
        ', 42910 -> ' + JSON.stringify(seen[42910]));
    }

    // 13e. Daily jitter changes scores but never the #1 rule; a new
    // week re-rolls bot names; the same day is deterministic.
    {
      const dayA = LB.buildBoard(6290, new Date(2026, 11, 10, 12));
      const dayB = LB.buildBoard(6290, new Date(2026, 11, 11, 12));
      const sameDay = LB.buildBoard(6290, new Date(2026, 11, 10, 12));
      check(JSON.stringify(dayA.entries) === JSON.stringify(sameDay.entries),
        'the same day should build the identical board');
      const scoresA = dayA.entries.filter((e) => !e.isPlayer).map((e) => e.score).join(',');
      const scoresB = dayB.entries.filter((e) => !e.isPlayer).map((e) => e.score).join(',');
      check(scoresA !== scoresB, 'adjacent days should jitter bot scores');
      check(!dayB.entries[0].isPlayer, 'the next day must still never put the player #1');
      const weekA = LB.buildBoard(0, new Date(2026, 11, 7, 12));
      const weekB = LB.buildBoard(0, new Date(2026, 11, 14, 12));
      const namesA = weekA.entries.filter((e) => !e.isPlayer).map((e) => e.name).sort().join(',');
      const namesB = weekB.entries.filter((e) => !e.isPlayer).map((e) => e.name).sort().join(',');
      check(namesA !== namesB, 'a new week should re-roll bot names');
    }

    // 13f. Headless render: home dock gains a 4th button, and the
    // leaderboard fits at both sizes with podium + rows + pinned row.
    {
      const { Renderer } = require('../js/renderer.js');
      const grad = { addColorStop() {} };
      function fakeCtx() {
        const calls = [];
        const ctx = {
          calls,
          fillStyle: '', strokeStyle: '', lineWidth: 1, font: '',
          textAlign: '', textBaseline: '', globalAlpha: 1,
          lineCap: '', lineJoin: '', shadowColor: '', shadowBlur: 0,
        };
        const noop = () => {};
        ['fillRect', 'beginPath', 'arc', 'arcTo', 'moveTo', 'lineTo',
         'closePath', 'fill', 'stroke', 'clip', 'save', 'restore',
         'translate', 'rotate', 'scale', 'setLineDash', 'strokeText',
         'rect', 'quadraticCurveTo'
        ].forEach((m) => { ctx[m] = noop; });
        ctx.measureText = (t) => ({ width: String(t).length * 8 });
        ctx.createLinearGradient = () => grad;
        ctx.createRadialGradient = () => grad;
        ctx.fillText = (text) => { calls.push({ m: 'fillText', text: String(text) }); };
        ctx.drawImage = (img) => {
          calls.push({ m: 'drawImage', name: img && img.name ? img.name : '?' });
        };
        return ctx;
      }
      function stubImg(name) {
        return { complete: true, naturalWidth: 256, name };
      }
      function loadStubs(renderer) {
        ['red', 'blue', 'green', 'yellow', 'purple', 'orange'].forEach((color) => {
          ['heart', 'arrow', 'cupid'].forEach((kind) => {
            renderer.images[kind + '-' + color] = stubImg(kind + '-' + color);
          });
        });
      }
      const drawnNames = (ctx) =>
        ctx.calls.filter((c) => c.m === 'drawImage').map((c) => c.name);
      const drawnTexts = (ctx) =>
        ctx.calls.filter((c) => c.m === 'fillText').map((c) => c.text).join('\n');

      // Home dock: 4 buttons, all inside the screen, no overlap.
      [[390, 844], [320, 568]].forEach(([W, H]) => {
        const ctx = fakeCtx();
        const renderer = new Renderer(ctx, W, H);
        renderer.safeTop = 50;
        renderer.safeBottom = H;
        loadStubs(renderer);
        const rects = renderer.drawHome({ unlockedLevel: 4, stars: {} }, 4, true);
        const dock = rects.filter((r) => ['select', 'rules', 'leaderboard', 'sound'].includes(r.id));
        check(dock.length === 4,
          W + 'x' + H + ': home dock should have 4 buttons (got ' + dock.length + ')');
        dock.forEach((r) => {
          check(r.x >= 0 && r.x + r.w <= W && r.w >= 60,
            W + 'x' + H + ': dock button ' + r.id + ' should fit (' + r.w + 'px)');
        });
        for (let i = 0; i < dock.length; i++) {
          for (let j = i + 1; j < dock.length; j++) {
            const a = dock[i], b = dock[j];
            check(a.x + a.w <= b.x || b.x + b.w <= a.x,
              W + 'x' + H + ': dock buttons ' + a.id + ' and ' + b.id + ' must not overlap');
          }
        }
        check(drawnTexts(ctx).includes('排行榜'),
          W + 'x' + H + ': home should draw the 排行榜 dock label');
      });

      // Leaderboard: rank-15 board (pinned) and top board (no pin).
      [[390, 844], [320, 568]].forEach(([W, H]) => {
        [['new', 0], ['top', 31000]].forEach(([label, total]) => {
          const board = LB.buildBoard(total, new Date(2026, 11, 10, 12));
          const ctx = fakeCtx();
          const renderer = new Renderer(ctx, W, H);
          renderer.safeTop = 50;
          renderer.safeBottom = H;
          loadStubs(renderer);
          let threw = null, rects = null;
          try { rects = renderer.drawLeaderboard(board); } catch (e) { threw = e; }
          const tag = W + 'x' + H + ' leaderboard (' + label + ', rank ' + board.playerRank + ')';
          check(!threw, tag + ': must not throw (got ' + threw + ')');
          if (!rects) return;
          check(rects.some((r) => r.id === 'back'),
            tag + ': should return a back rect');
          rects.forEach((r) => {
            check(r.x >= 0 && r.x + r.w <= W && r.y >= 0 && r.y + r.h <= H,
              tag + ': rect ' + r.id + ' should fit on screen (' + r.x + ',' + r.y + ' ' + r.w + 'x' + r.h + ')');
          });
          const rows = rects.filter((r) => r.id.indexOf('row:') === 0 || r.id === 'playerRow');
          check(rows.length === (board.pinned ? 8 : 7),
            tag + ': should return ' + (board.pinned ? 8 : 7) + ' row rects (got ' + rows.length + ')');
          for (let i = 0; i < rows.length; i++) {
            for (let j = i + 1; j < rows.length; j++) {
              const a = rows[i], b = rows[j];
              check(a.y + a.h <= b.y || b.y + b.h <= a.y,
                tag + ': rows ' + a.id + ' and ' + b.id + ' must not overlap');
            }
          }
          check(!!rects.some((r) => r.id === 'playerRow') === board.pinned,
            tag + ': playerRow rect should be present iff pinned (pinned ' + board.pinned + ')');
          const texts = drawnTexts(ctx);
          check(texts.includes('排行榜'), tag + ': should draw the title');
          check(texts.includes('你'), tag + ': should draw the player as 你');
          check(texts.includes('點擊返回'), tag + ': should draw the bottom hint');
          check(texts.includes(board.countdown),
            tag + ': should draw the countdown (' + board.countdown + ')');
          check(drawnNames(ctx).some((n) => n.indexOf('cupid-') === 0),
            tag + ': should draw Cupid avatars');
          const rowH = rows.length ? rows[0].h : 0;
          console.log(tag + ': rowH ' + rowH + 'px, rows end ' +
            Math.max.apply(null, rows.map((r) => r.y + r.h)));
        });
      });

      // Fallback with NO sprites: Canvas bows must draw, no throw.
      {
        const board = LB.buildBoard(0, new Date(2026, 11, 10, 12));
        const ctx = fakeCtx();
        const renderer = new Renderer(ctx, 390, 844);
        renderer.safeTop = 50;
        renderer.safeBottom = 844;
        let threw = null;
        try { renderer.drawLeaderboard(board); } catch (e) { threw = e; }
        check(!threw, 'leaderboard fallback render must not throw (got ' + threw + ')');
        check(drawnNames(ctx).length === 0,
          'leaderboard fallback should call drawImage 0 times (got ' + drawnNames(ctx).length + ')');
      }
    }
  }

  // 14. Win screen (2026-12-10): fake percentile + encouragement +
  // two-screen flow (leaderboard first, then the data screen).
  // Percentile is a COMPUTED fake number (see leaderboard.js), not
  // a measurement of real players.
  {
    const LB = require('../js/leaderboard.js');
    const Lv = (id) => LevelData.levelById(id);

    // 14a. Percentile: range, one decimal, monotonic, different
    // across levels.
    check(LB.maxScoreForLevel(Lv(1)) === 280,
      'L1 maxScore should be (12+12+0)*10+40 = 280 (got ' + LB.maxScoreForLevel(Lv(1)) + ')');
    check(LB.maxScoreForLevel(Lv(10)) === 1140,
      'L10 maxScore should be (42+48+20)*10+40 = 1140 (got ' + LB.maxScoreForLevel(Lv(10)) + ')');
    check(LB.maxScoreForLevel(Lv(30)) === 2550,
      'L30 maxScore should be (63+128+60)*10+40 = 2550 (got ' + LB.maxScoreForLevel(Lv(30)) + ')');
    {
      const seen = new Set();
      for (let id = 1; id <= 30; id++) {
        [0.3, 0.85, 1.0].forEach((ratio) => {
          const score = Math.round(LB.maxScoreForLevel(Lv(id)) * ratio);
          const pct = LB.winPercentile(Lv(id), score);
          check(pct >= 80.0 && pct <= 99.5,
            'L' + id + ' ratio ' + ratio + ': pct should be in [80, 99.5] (got ' + pct + ')');
          check(/^\d{2}\.\d$/.test(pct.toFixed(1)),
            'L' + id + ' ratio ' + ratio + ': pct should format to one decimal (got ' + pct.toFixed(1) + ')');
          if (ratio === 0.85) seen.add(pct);
        });
        const p50 = LB.winPercentile(Lv(id), Math.round(LB.maxScoreForLevel(Lv(id)) * 0.5));
        const p70 = LB.winPercentile(Lv(id), Math.round(LB.maxScoreForLevel(Lv(id)) * 0.7));
        const p90 = LB.winPercentile(Lv(id), Math.round(LB.maxScoreForLevel(Lv(id)) * 0.9));
        check(p50 < p70 && p70 < p90,
          'L' + id + ': pct must rise with score (' + p50 + ' < ' + p70 + ' < ' + p90 + ')');
      }
      check(seen.size >= 10,
        'at ratio 0.85 the 30 levels should show >= 10 distinct % (got ' + seen.size + ')');
      console.log('win percentile at perfect play: L1 ' +
        LB.winPercentile(Lv(1), 240).toFixed(1) + '%, L10 ' +
        LB.winPercentile(Lv(10), 1100).toFixed(1) + '%, L30 ' +
        LB.winPercentile(Lv(30), 2510).toFixed(1) + '%');
    }

    // 14b. Encouragement tiers: distinct, deterministic, and tied
    // to what actually happened (best lines mention 纪录, stuck
    // lines mention 卡住）.
    {
      const best = LB.encouragement(3, true, false, 1);
      const perfect = LB.encouragement(3, false, false, 1);
      const good = LB.encouragement(2, false, false, 1);
      const stuck = LB.encouragement(1, false, true, 1);
      [best, perfect, good, stuck].forEach((line, i) => {
        check(typeof line === 'string' && line.length > 0,
          'encouragement tier ' + i + ' should be a non-empty string');
      });
      check(new Set([best, perfect, good, stuck]).size === 4,
        'the 4 tiers should give 4 distinct lines');
      check(LB.encouragement(3, true, false, 1) === best,
        'same inputs should give the same line (deterministic)');
      check(best.includes('纪录'),
        'the best tier should mention the new record (got ' + best + ')');
      check(stuck.includes('卡住'),
        'the stuck tier should mention being stuck (got ' + stuck + ')');
      check(LB.encouragement(3, true, false, 1) !== LB.encouragement(3, true, false, 2) ||
        LB.encouragement(2, false, false, 1) !== LB.encouragement(2, false, false, 2),
        'the line should vary across levels for at least one tier');
    }

    // 14c. New-best flag.
    check(LB.isNewBest({}, 1, 240) === true, 'first clear should be a new best');
    check(LB.isNewBest({ 1: 240 }, 1, 200) === false, 'replaying worse should not be a new best');
    check(LB.isNewBest({ 1: 240 }, 1, 300) === true, 'replaying better should be a new best');
    check(LB.isNewBest(null, 1, 240) === true, 'missing scores map should still count a first clear');

    // 14d. Two-screen flow: recordScore BEFORE building the board,
    // so the rank already reflects the level just cleared.
    {
      const date = new Date(2026, 11, 10, 12);
      const before = LB.buildBoard(0, date);
      check(before.playerRank === 15, 'pre-win board at total 0 should be rank 15');
      const lowestBot = before.entries.filter((e) => !e.isPlayer)
        .map((e) => e.score).sort((a, b) => a - b)[0];
      const scores = {};
      LB.recordScore(scores, 1, lowestBot - 100);
      const mid = LB.buildBoard(LB.totalScore(scores), date);
      check(mid.playerRank === 15,
        'total ' + (lowestBot - 100) + ' should still be rank 15 (lowest bot ' + lowestBot + ')');
      LB.recordScore(scores, 1, lowestBot + 100);
      const after = LB.buildBoard(LB.totalScore(scores), date);
      check(after.playerRank === 14,
        'total ' + (lowestBot + 100) + ' should climb to rank 14 (got ' + after.playerRank + ')');
      check(LB.totalScore(scores) === lowestBot + 100,
        'total should be the recorded best (' + LB.totalScore(scores) + ')');
    }

    // 14e. Popped counter: exact counts from deterministic auto-play.
    {
      const r1 = await autoPlay(1);
      check(r1.game.status === 'win', 'L1 auto-play should win');
      check(r1.game.score === 240 && r1.game.popped === 24,
        'L1 should pop 24 hearts for 240 (got popped ' + r1.game.popped + ', score ' + r1.game.score + ')');
      const r4 = await autoPlay(4);
      check(r4.game.status === 'win', 'L4 auto-play should win');
      check(r4.game.score === 460 && r4.game.popped === 37,
        'L4 should pop 37 hearts (36 small + big) for 460 (got popped ' + r4.game.popped + ', score ' + r4.game.score + ')');
    }

    // 14f. Headless render: continue-mode leaderboard + win overlay
    // at both sizes, no overflow/overlap.
    {
      const { Renderer } = require('../js/renderer.js');
      const grad = { addColorStop() {} };
      function fakeCtx() {
        const calls = [];
        const ctx = {
          calls,
          fillStyle: '', strokeStyle: '', lineWidth: 1, font: '',
          textAlign: '', textBaseline: '', globalAlpha: 1,
          lineCap: '', lineJoin: '', shadowColor: '', shadowBlur: 0,
        };
        const noop = () => {};
        ['fillRect', 'beginPath', 'arc', 'arcTo', 'moveTo', 'lineTo',
         'closePath', 'fill', 'stroke', 'clip', 'save', 'restore',
         'translate', 'rotate', 'scale', 'setLineDash', 'strokeText',
         'rect', 'quadraticCurveTo'
        ].forEach((m) => { ctx[m] = noop; });
        ctx.measureText = (t) => ({ width: String(t).length * 8 });
        ctx.createLinearGradient = () => grad;
        ctx.createRadialGradient = () => grad;
        ctx.fillText = (text) => { calls.push({ m: 'fillText', text: String(text) }); };
        ctx.drawImage = (img) => {
          calls.push({ m: 'drawImage', name: img && img.name ? img.name : '?' });
        };
        return ctx;
      }
      const drawnTexts = (ctx) =>
        ctx.calls.filter((c) => c.m === 'fillText').map((c) => c.text).join('\n');
      function winInfo(levelId, score, stars, bowsLeft, popped, isNewBest, wasStuck) {
        const level = Lv(levelId);
        return {
          levelId, score, stars, bowsLeft, popped, isNewBest, wasStuck,
          percentile: LB.winPercentile(level, score),
          cheer: LB.encouragement(stars, isNewBest, wasStuck, levelId),
          buttons: [
            { id: 'next', label: '下一关' },
            { id: 'share', label: '分享' },
            { id: 'select', label: '选关' },
          ],
        };
      }

      // Continue-mode leaderboard: footer says 點擊繼續, back rect present.
      [[390, 844], [320, 568]].forEach(([W, H]) => {
        const board = LB.buildBoard(0, new Date(2026, 11, 10, 12));
        const ctx = fakeCtx();
        const renderer = new Renderer(ctx, W, H);
        renderer.safeTop = 50;
        renderer.safeBottom = H;
        let threw = null, rects = null;
        try { rects = renderer.drawLeaderboard(board, { continueMode: true }); } catch (e) { threw = e; }
        const tag = W + 'x' + H + ' leaderboard continue-mode';
        check(!threw, tag + ': must not throw (got ' + threw + ')');
        check(drawnTexts(ctx).includes('點擊繼續'),
          tag + ': footer should say 點擊繼續');
        check(!drawnTexts(ctx).includes('點擊返回'),
          tag + ': footer should not say 點擊返回');
        check(rects && rects.some((r) => r.id === 'back'),
          tag + ': should return a back rect');
        const ctx2 = fakeCtx();
        const renderer2 = new Renderer(ctx2, W, H);
        renderer2.safeTop = 50;
        renderer2.safeBottom = H;
        renderer2.drawLeaderboard(board);
        check(drawnTexts(ctx2).includes('點擊返回'),
          W + 'x' + H + ' leaderboard default: footer should still say 點擊返回');
      });

      // Win overlay: 3 stars + new best, and 1 star + stuck.
      [[390, 844], [320, 568]].forEach(([W, H]) => {
        [
          ['best', winInfo(1, 240, 3, 2, 24, true, false)],
          ['stuck', winInfo(10, 900, 1, 0, 86, false, true)],
        ].forEach(([label, info]) => {
          const ctx = fakeCtx();
          const renderer = new Renderer(ctx, W, H);
          renderer.safeTop = 50;
          renderer.safeBottom = H;
          let threw = null, rects = null;
          try { rects = renderer.drawWinOverlay(info); } catch (e) { threw = e; }
          const tag = W + 'x' + H + ' win overlay (' + label + ')';
          check(!threw, tag + ': must not throw (got ' + threw + ')');
          if (!rects) return;
          const panel = rects.panel;
          check(panel && panel.y >= 0 && panel.y + panel.h <= H,
            tag + ': panel should fit on screen (y ' + (panel && panel.y) + ', h ' + (panel && panel.h) + ')');
          check(rects.length === 3 &&
            rects.map((r) => r.id).join(',') === 'next,share,select',
            tag + ': should return the 3 buttons next/share/select');
          rects.forEach((r) => {
            check(r.x >= 0 && r.x + r.w <= W && r.y >= 0 && r.y + r.h <= H,
              tag + ': button ' + r.id + ' should fit on screen');
          });
          for (let i = 0; i < rects.length; i++) {
            for (let j = i + 1; j < rects.length; j++) {
              const a = rects[i], b = rects[j];
              check(a.x + a.w <= b.x || b.x + b.w <= a.x,
                tag + ': buttons ' + a.id + ' and ' + b.id + ' must not overlap');
            }
          }
          const texts = drawnTexts(ctx);
          check(texts.includes('过关！'), tag + ': should draw the title');
          check(texts.includes('分数 ' + info.score),
            tag + ': should draw the score');
          check(texts.includes('爆了 ' + info.popped + ' 粒爱心'),
            tag + ': should draw the popped count');
          check(texts.includes('剩 ' + info.bowsLeft + ' 把弓'),
            tag + ': should draw the bows left');
          check(texts.includes('分数比 ' + info.percentile.toFixed(1) + '% 的玩家更高'),
            tag + ': should draw the percentile pill');
          check(texts.includes(info.cheer),
            tag + ': should draw the encouragement line');
          check(texts.includes('新纪录！') === info.isNewBest,
            tag + ': 新纪录！ should show iff new best');
          console.log(tag + ': panelH ' + panel.h + ' (y ' + panel.y + '–' + (panel.y + panel.h) + ')');
        });
      });
    }
  }

  if (failures === 0) console.log('Smoke test OK: levels, bottommost rule, big balloons, inventory, stuck, stars, auto-play 1-30, refill, ammo-5 badge, 7-row boards, cupid pastel, 30 levels, leaderboard, win screen');
  else { console.log(failures + ' check(s) FAILED'); process.exit(1); }
})();
