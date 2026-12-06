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
    const shootable = Logic.shootableTargets(game);
    const canHit = game.slots.some((s) => s &&
      shootable.some((t) => t.color === s.color));
    if (!canHit && shootable.length) {
      const color = shootable[0].color;
      const empty = game.slots.findIndex((s) => !s);
      if (empty >= 0) {
        Logic.selectColor(game, color);
        const res = Logic.tapSlot(game, empty);
        check(res === 'placed', 'L' + levelId + ': should place a ' + color + ' bow');
      }
    }
    Logic.update(game, 0.05, POS);
  }
  return { game, steps };
}

(async () => {
  // 1. Every level: board covers every cell exactly once, colours ramp.
  const expectedColors = [2, 3, 3, 4, 4, 5, 5, 6, 6, 6];
  LevelData.LEVELS.forEach((level, i) => {
    const game = Logic.createGame(level, { rng: Logic.mulberry32(42) });
    check(level.colors.length === expectedColors[i],
      'L' + level.id + ': ' + level.colors.length + ' colours, expected ' + expectedColors[i]);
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
    // Inventory formula: ceil(hits/3)+1 per colour, and enough ammo.
    const hits = LevelData.hitsNeeded(game.board);
    const inv = LevelData.inventoryForBoard(game.board, level.colors);
    level.colors.forEach((c) => {
      check(inv[c] === Math.ceil((hits[c] || 0) / 3) + 1,
        'L' + level.id + ' ' + c + ': inventory ' + inv[c] + ' != ceil(' + (hits[c] || 0) + '/3)+1');
      check(inv[c] * 3 >= (hits[c] || 0),
        'L' + level.id + ' ' + c + ': inventory ammo ' + (inv[c] * 3) + ' < hits ' + (hits[c] || 0));
    });
    check(JSON.stringify(inv) === JSON.stringify(game.inventory),
      'L' + level.id + ': game inventory matches the formula');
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
      game.slots[i] = { color: other, ammo: 3, id: 900 + i };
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
  // 3 arrows and the slot must be free again after the frame loop runs.
  {
    const game = Logic.createGame(LevelData.levelById(1), { rng: Logic.mulberry32(19) });
    const color = Logic.shootableTargets(game)[0].color;
    Logic.selectColor(game, color);
    Logic.tapSlot(game, 0);
    const bow = game.slots[0];
    check(!!bow, 'test setup: bow should be placed');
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
  {
    const game = Logic.createGame(LevelData.levelById(2), { rng: Logic.mulberry32(23) });
    const color = game.level.colors[0];
    game.board.forEach((b) => { if (b.color === color) b.alive = false; });
    game.slots[0] = { color: color, ammo: 3, id: 801 };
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
      });
    });
  }

  // 7. Auto-play every level to a win (seeded boards).
  for (let id = 1; id <= 10; id++) {
    const { game, steps } = await autoPlay(id);
    check(game.status === 'win',
      'L' + id + ': auto-play should win, got ' + game.status + ' after ' + steps + ' steps');
    if (game.status === 'win') {
      console.log('L' + id + ': win, score ' + game.score + ', ' + steps + ' steps, stars ' +
        LevelData.starsForLevel(Logic.bowsLeft(game) + 0, game.stuckEver) +
        ' (inventory left ' + Object.values(game.inventory).join('+') + ')');
    }
  }

  if (failures === 0) console.log('Smoke test OK: levels, bottommost rule, big balloons, inventory, stuck, stars, auto-play 1-10');
  else { console.log(failures + ' check(s) FAILED'); process.exit(1); }
})();
