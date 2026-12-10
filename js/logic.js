// logic.js — pure game logic for arrow-pop-wechat.
// No wx, no DOM, no canvas. Node-requireable; main.js drives it and
// renderer.js only draws the state it exposes. The v6 prototype rules
// (~/workspace/tank-pop-prototype/index.html) ported 1:1:
//
// - 4 deployment slots (+1 per level via rewarded video), colour picker
//   below, NO queue: tap a colour and the bow goes straight onto the
//   first empty slot. 3 arrows per bow, then it leaves the slot.
// - Only the bottommost alive balloon in each column is shootable.
//   Above balloons are blocked until the one below pops. A bow whose
//   colour has no shootable target waits and does NOT waste ammo.
// - Tap a placed bow to remove it (remaining ammo lost).
// - Big balloons (from L4) occupy 2x2 cells, have HP, obey the same
//   bottommost rule across both of their columns.
// - A flying arrow reserves its target so two bows never target the
//   same balloon. On arrival: +10 per hit, big pop adds +40 (= +50).
// - Refill (2026-12-06, top-only since 2026-12-09): each level holds
//   extra SMALL balloons in per-column reserve queues (level.reserve,
//   dealt round-robin after a shuffle). Reserves ONLY enter at the
//   top of the board: when a balloon pops, the small balloons above
//   it in that column slide down (fall animation ~0.25s, driven by
//   update(dt)) and a reserve balloon drops in from above the board
//   at the top of the column. Nothing ever refills below a big
//   balloon — that segment empties permanently as its balloons pop.
// - Big-balloon gravity: a big balloon sinks as the balloons beneath
//   it are cleared — it drops as far as the lower of its two columns
//   allows (a single column holding it up keeps it in place, leaving
//   a hole under it in the other column), and the small balloons
//   above it slide down behind it. It is still never in the reserves.
// - Win = all visible balloons cleared AND every reserve empty.
//   Fail = no bows left anywhere (inventory + slots) with balloons
//   remaining (visible or reserve). Stuck = slots full of
//   non-matching bows (or no matching bow can be placed) while a
//   shootable target exists that no placed bow can hit.
// - When a colour has no balloons left anywhere, bows of that colour
//   leave the slots automatically: they could never fire again, so
//   they must not sit there blocking a slot. A bow that just spent its
//   last arrow also leaves after a short delay (handled in update(),
//   not with setTimeout, so the logic stays pure and deterministic).

(function (root) {
  'use strict';

  var LevelData = (typeof require === 'function')
    ? require('./levelData.js')
    : root.LevelData;

  // Small deterministic RNG for tests / reproducible boards.
  // Pass { seed: n } to createGame; otherwise Math.random is used.
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(arr, rng) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
  }

  var nextBowId = 1;

  function createGame(level, opts) {
    opts = opts || {};
    var rng = opts.rng || Math.random;
    var game = {
      level: level,
      board: [],
      inventory: {},
      slots: [],
      score: 0,
      popped: 0, // hearts actually popped (small pops + big kill)
      status: 'play', // 'play' | 'win' | 'fail' | 'stuck'
      selected: null, // colour id currently picked from the picker
      stuckEver: false,
      fireTimerMs: 0,
      extraSlotUnlocked: false, // +1 slot via rewarded video, this level only
      projectiles: [], // { sx, sy, tx, ty, t, color, target }
      bursts: [],      // { x, y, t, color, big }
      pops: [],        // { x, y, t, color, label }
      msg: '',
      hintTarget: null,
      hintUntil: 0,
    };
    for (var s = 0; s < LevelData.SLOTS; s++) game.slots.push(null);

    // --- board generation ---
    var big = null;
    if (level.bigHp > 0) {
      var bx = Math.floor(rng() * (level.cols - 1));
      var by = Math.floor(rng() * (level.rows - 1));
      var bigColor = level.colors[Math.floor(rng() * level.colors.length)];
      big = {
        type: 'big', x: bx, y: by, w: 2, h: 2, color: bigColor,
        alive: true, hp: level.bigHp, maxHp: level.bigHp, reserved: false,
      };
      game.board.push(big);
    }
    var cells = [];
    for (var y = 0; y < level.rows; y++) {
      for (var x = 0; x < level.cols; x++) {
        if (big && x >= big.x && x < big.x + 2 && y >= big.y && y < big.y + 2) continue;
        cells.push({ x: x, y: y });
      }
    }
    shuffle(cells, rng);
    cells.forEach(function (c, idx) {
      var col = level.colors[idx % level.colors.length];
      game.board.push({
        type: 'small', x: c.x, y: c.y, w: 1, h: 1, color: col,
        alive: true, hp: 1, maxHp: 1, reserved: false,
      });
    });

    // --- per-column reserve queues (refill) ---
    // Colours dealt round-robin (idx % colours) then shuffled, then
    // dealt one by one across the columns so every column gets a
    // similar count and a mixed colour order. shift() takes the next
    // balloon to drop in; the same seeded RNG feeds board + reserves,
    // so a level is reproducible from its seed.
    game.reserves = {};
    game.reserveLeft = 0;
    var reserveN = level.reserve || 0;
    if (reserveN > 0) {
      var rc = [];
      for (var ri = 0; ri < reserveN; ri++) rc.push(level.colors[ri % level.colors.length]);
      shuffle(rc, rng);
      for (var rx = 0; rx < level.cols; rx++) game.reserves[rx] = [];
      rc.forEach(function (c, i) { game.reserves[i % level.cols].push(c); });
      game.reserveLeft = reserveN;
    }

    // Inventory counts TOTAL hits (visible + reserve + big HP), so
    // refill levels stay solvable by construction.
    game.inventory = LevelData.inventoryForGame(game.board, game.reserves, level.colors);
    game.msg = '第 ' + level.id + ' 关：' + level.colors.length + ' 色' +
      (level.bigHp ? ' · 大爱心要 ' + level.bigHp + ' 箭' : '') + ' · 只射最底行' +
      (reserveN ? ' · 后备 ' + reserveN + ' 粒' : '');
    return game;
  }

  function remaining(game) { return game.board.filter(function (b) { return b.alive; }); }

  // Balloons still to come, visible + reserve (for the HUD and win).
  function reserveLeft(game) {
    var n = 0;
    if (game.reserves) {
      Object.keys(game.reserves).forEach(function (x) { n += game.reserves[x].length; });
    }
    return n;
  }
  function remainingTotal(game) { return remaining(game).length + reserveLeft(game); }

  // Segments of one column split by any alive big balloon: maximal
  // runs of rows the big balloon does not occupy. Rows are 0 (top)
  // .. rows-1 (bottom). A column with no big balloon has a single
  // segment covering the whole column.
  function segmentsForColumn(game, x) {
    var rows = game.level.rows;
    var bigRows = {};
    game.board.forEach(function (b) {
      if (b.alive && b.type === 'big' && x >= b.x && x < b.x + 2) {
        bigRows[b.y] = true; bigRows[b.y + 1] = true;
      }
    });
    var segments = [];
    var segStart = null;
    for (var r = 0; r < rows; r++) {
      if (bigRows[r]) {
        if (segStart !== null) { segments.push([segStart, r - 1]); segStart = null; }
      } else if (segStart === null) {
        segStart = r;
      }
    }
    if (segStart !== null) segments.push([segStart, rows - 1]);
    return segments;
  }

  // Compact one column's small balloons bottom-up inside their own
  // segment, so nothing ever slides through the big balloon. NO
  // refill here — refill is a separate step (refillTop) and only
  // ever happens at the top of the board. Purely logical — the fall
  // is only visual (b.fallFrom / b.fallT, advanced by update()), so
  // gameplay never waits for the animation.
  function compactColumn(game, x) {
    segmentsForColumn(game, x).forEach(function (seg) {
      var top = seg[0], bottom = seg[1];
      var smalls = game.board.filter(function (b) {
        return b.alive && b.type === 'small' && b.x === x && b.y >= top && b.y <= bottom;
      }).sort(function (a, b) { return a.y - b.y; });
      smalls.forEach(function (b, i) {
        var ty = bottom - (smalls.length - 1 - i);
        if (ty !== b.y) { b.fallFrom = b.y; b.fallT = 0; b.y = ty; }
      });
    });
  }

  // Refill ONLY the empty rows at the top of one column — the
  // segment that starts at row 0 — from that column's reserve queue.
  // New balloons drop in from above the board. The segment below a
  // big balloon is NEVER refilled: it empties permanently as its
  // balloons pop, which is what lets the big balloon sink toward
  // the bottom. If the big balloon sits at the very top (no segment
  // starts at row 0) there is nothing to refill in this column yet;
  // the entry opens once the big sinks or pops. A column with no
  // big balloon has a single segment starting at row 0, so this is
  // identical to the old whole-column refill for L1-L3.
  function refillTop(game, x) {
    var segments = segmentsForColumn(game, x);
    if (!segments.length || segments[0][0] !== 0) return;
    var top = 0, bottom = segments[0][1];
    var smalls = game.board.filter(function (b) {
      return b.alive && b.type === 'small' && b.x === x && b.y >= top && b.y <= bottom;
    });
    var emptyCount = (bottom - top + 1) - smalls.length;
    var q = game.reserves ? game.reserves[x] : null;
    for (var e = 0; e < emptyCount; e++) {
      if (!q || !q.length) break;
      var row = top + e;
      var color = q.shift();
      game.board.push({
        type: 'small', x: x, y: row, w: 1, h: 1, color: color,
        alive: true, hp: 1, maxHp: 1, reserved: false,
        // Stacked above the board: the balloon landing lowest
        // starts highest, so they drop in one after another.
        fallFrom: top - 1 - (emptyCount - 1 - e), fallT: 0,
      });
    }
    game.reserveLeft = reserveLeft(game);
  }

  function occupies(b, cx, cy) {
    return cx >= b.x && cx < b.x + b.w && cy >= b.y && cy < b.y + b.h;
  }

  // Any alive balloon occupying one cell (used to test whether the
  // space below the big balloon is empty).
  function occupantAt(game, cx, cy) {
    for (var i = 0; i < game.board.length; i++) {
      var o = game.board[i];
      if (o.alive && occupies(o, cx, cy)) return o;
    }
    return null;
  }

  // Settle one column after a pop: gravity FIRST, refill AFTER.
  // (1) Compact the column's small balloons bottom-up inside their
  // segments (no refill yet). (2) If the column holds a big balloon,
  // drop it by the min consecutive empty rows below it in its two
  // columns — a single column holding it up keeps it in place,
  // leaving a hole under it in the other column (intended, it
  // shows the big is held up on one side) — then re-compact the
  // segments above it in BOTH of its columns, since the rows it
  // vacated are the bottom of those segments. (3) Refill only the
  // empty rows at the top of the board from the reserve queue
  // (refillTop); the segment below the big is never refilled, so
  // the big sinks steadily as the player clears beneath it.
  // Idempotent: a second settleColumn on the big's other column
  // recomputes fall as 0, so the big never double-moves.
  function settleColumn(game, x) {
    compactColumn(game, x);
    var big = null;
    game.board.forEach(function (b) {
      if (b.alive && b.type === 'big' && x >= b.x && x < b.x + 2) big = b;
    });
    if (big) {
      var rows = game.level.rows;
      var fall = Infinity;
      for (var cx = big.x; cx < big.x + 2; cx++) {
        var empty = 0;
        for (var r = big.y + 2; r < rows; r++) {
          if (occupantAt(game, cx, r)) break;
          empty++;
        }
        if (empty < fall) fall = empty;
      }
      if (fall > 0) {
        var oldY = big.y;
        big.y += fall;
        big.fallFrom = oldY;
        big.fallT = 0;
        compactColumn(game, big.x);
        compactColumn(game, big.x + 1);
        refillTop(game, big.x);
        refillTop(game, big.x + 1);
        return;
      }
    }
    refillTop(game, x);
  }

  // Bottommost alive balloon in each column: nothing alive below it
  // in any column it occupies (both columns for a big balloon).
  function isShootable(game, b) {
    if (!b.alive) return false;
    for (var cx = b.x; cx < b.x + b.w; cx++) {
      for (var cy = b.y + b.h; cy < game.level.rows; cy++) {
        for (var i = 0; i < game.board.length; i++) {
          var o = game.board[i];
          if (o !== b && o.alive && occupies(o, cx, cy)) return false;
        }
      }
    }
    return true;
  }

  function shootableTargets(game) {
    return remaining(game).filter(function (b) {
      return isShootable(game, b) && !b.reserved;
    });
  }

  function bowsLeft(game) {
    var n = 0;
    Object.keys(game.inventory).forEach(function (c) { n += game.inventory[c] || 0; });
    return n;
  }

  // Bows currently in the slots that still have arrows (used by the
  // HUD, not by the star rule; stars deliberately only count the
  // quiver, per SPEC.md).
  function deployedBows(game) {
    return activeBows(game).length;
  }

  function activeBows(game) {
    return game.slots.filter(function (s) {
      return s && s.ammo > 0 && !s.leaving;
    });
  }

  function isStuck(game) {
    if (remaining(game).length === 0) return false;
    var shootable = shootableTargets(game);
    var canHit = activeBows(game).some(function (s) {
      return shootable.some(function (t) { return t.color === s.color; });
    });
    if (canHit) return false;
    // A leaving bow is about to free its slot: never pop the stuck
    // overlay for that one frame.
    if (game.slots.some(function (s) { return s && s.leaving; })) return false;
    if (game.slots.some(function (s) { return !s; })) {
      return !Object.keys(game.inventory).some(function (c) {
        return (game.inventory[c] || 0) > 0 &&
          shootable.some(function (t) { return t.color === c; });
      });
    }
    return true;
  }

  function checkEnd(game) {
    // Win only when the board is clear AND the reserves are drained;
    // a clear board with balloons still queued is not a win yet.
    if (remaining(game).length === 0 && reserveLeft(game) === 0) {
      game.status = 'win';
      game.msg = '🎉 过关！分数 ' + game.score;
      return;
    }
    var noBowsLeft = bowsLeft(game) === 0 &&
      game.slots.every(function (s) { return !s; }) &&
      game.projectiles.length === 0;
    if (noBowsLeft && remainingTotal(game) > 0) {
      game.status = 'fail';
      game.msg = '弓用完了，还有爱心剩下 — 重新玩本关';
      return;
    }
    if (isStuck(game)) {
      game.status = 'stuck';
      game.stuckEver = true;
      game.msg = '😵 卡住了：最底行没有合适颜色，按格子拿走一把再放一把合适的';
    } else if (game.status === 'stuck') {
      game.status = 'play';
    }
  }

  function selectColor(game, color) {
    if (game.status !== 'play' && game.status !== 'stuck') return false;
    if ((game.inventory[color] || 0) <= 0) {
      game.msg = LevelData.COLORS[color].name + '色弓用完了';
      return false;
    }
    game.selected = (game.selected === color) ? null : color;
    game.msg = game.selected
      ? '已选 ' + LevelData.COLORS[game.selected].name + '色弓，按上面的空格放上去'
      : '取消选择';
    return true;
  }

  // One-tap place (2026-12-07): tapping a colour in the picker puts
  // a bow of that colour straight into the FIRST empty slot — no more
  // tap-colour-then-tap-slot. Returns the slot index, or null if the
  // slots are full or no bow of that colour is left.
  // selectColor / tapSlot are kept for backward compat (tests).
  function placeBow(game, color) {
    if (game.status !== 'play' && game.status !== 'stuck') return null;
    if ((game.inventory[color] || 0) <= 0) {
      game.msg = LevelData.COLORS[color].name + '色弓用完了';
      return null;
    }
    var idx = -1;
    for (var i = 0; i < game.slots.length; i++) {
      if (!game.slots[i]) { idx = i; break; }
    }
    if (idx < 0) {
      game.msg = '格子满了，先拿走一把';
      return null;
    }
    game.inventory[color] -= 1;
    game.slots[idx] = { color: color, ammo: LevelData.BOW_AMMO, id: nextBowId++ };
    game.selected = null;
    game.msg = LevelData.COLORS[color].name + '色弓放上去了，自己射最底行';
    if (game.status === 'stuck') game.status = 'play';
    checkEnd(game);
    return idx;
  }

  // +1 slot for this level only (rewarded video, free once per level
  // while no ad unit is configured — the grant lives in main.js).
  // Appends one empty slot; a fresh createGame resets to SLOTS.
  // Returns true if a slot was added, false if already unlocked.
  function unlockExtraSlot(game) {
    if (game.extraSlotUnlocked) return false;
    game.extraSlotUnlocked = true;
    game.slots.push(null);
    game.msg = '加多一格！本关多一个弓位';
    return true;
  }

  // Tap a slot: occupied -> remove the bow (ammo lost); empty ->
  // place the selected colour (needs a bow in inventory).
  // Returns 'removed' | 'placed' | null.
  function tapSlot(game, slotIdx) {
    if (game.status !== 'play' && game.status !== 'stuck') return null;
    if (slotIdx < 0 || slotIdx >= game.slots.length) return null;
    var bow = game.slots[slotIdx];
    if (bow) {
      game.slots[slotIdx] = null;
      game.msg = '拿走' + LevelData.COLORS[bow.color].name + '色弓（剩下的箭不退）';
      if (game.status === 'stuck') game.status = 'play';
      checkEnd(game);
      return 'removed';
    }
    if (!game.selected) {
      game.msg = '先按下面选一只颜色的弓';
      return null;
    }
    if ((game.inventory[game.selected] || 0) <= 0) {
      game.msg = LevelData.COLORS[game.selected].name + '色弓用完了';
      return null;
    }
    game.inventory[game.selected] -= 1;
    game.slots[slotIdx] = {
      color: game.selected, ammo: LevelData.BOW_AMMO, id: nextBowId++,
    };
    game.msg = LevelData.COLORS[game.selected].name + '色弓放上去了，自己射最底行';
    game.selected = null;
    checkEnd(game);
    return 'placed';
  }

  // One firing round: every placed bow with ammo fires at the first
  // shootable target of its colour (if any). Firing launches a
  // projectile; the hit lands when the projectile arrives (~0.2s).
  // `pos` maps a slot index / balloon to screen coordinates, supplied
  // by the renderer layout: { slotPos(i), targetPos(balloon) }.
  // Returns the colours that fired (for sound).
  function fireOnce(game, pos) {
    if (game.status !== 'play') return [];
    var fired = [];
    game.slots.forEach(function (bow, si) {
      if (!bow || bow.ammo <= 0) return;
      var target = null;
      var list = shootableTargets(game);
      for (var i = 0; i < list.length; i++) {
        if (list[i].color === bow.color) { target = list[i]; break; }
      }
      if (!target) return; // waits, does not waste ammo
      bow.ammo -= 1;
      // Ammo-badge pop: the renderer scales the number badge
      // 1.25 -> 1.0 over ~0.12s; advanced by update(dt) below.
      bow.badgePop = 0;
      target.reserved = true;
      var from = pos.slotPos(si);
      var to = pos.targetPos(target);
      game.projectiles.push({
        sx: from.x, sy: from.y, tx: to.x, ty: to.y,
        t: 0, color: bow.color, target: target,
      });
      fired.push(bow.color);
      if (bow.ammo <= 0) {
        // Leaves shortly after its last arrow is away.
        bow.leaving = true;
        bow.leaveIn = 0.35;
      }
    });
    return fired;
  }

  // True while at least one alive balloon of this colour is on the
  // board (including a big balloon's remaining HP) or still queued
  // in a reserve — a bow of that colour must not auto-leave while
  // more of its colour is still going to drop in.
  function hasColorLeft(game, color) {
    if (game.board.some(function (b) {
      return b.alive && b.color === color;
    })) return true;
    if (game.reserves) {
      return Object.keys(game.reserves).some(function (x) {
        return game.reserves[x].indexOf(color) >= 0;
      });
    }
    return false;
  }

  // Advance time by dt seconds: firing timer, flying arrows, bursts,
  // and bows leaving their slots. `pos` is only needed to launch
  // arrows; effects keep animating after a win / fail / stuck so the
  // screen never freezes mid-arrow.
  // Returns an array of hit events { color, big, popped } for sound/score.
  function update(game, dt, pos) {
    var hits = [];
    // Fall animation: every balloon with fallT < 1 slides toward its
    // logical row over FALL_SECONDS. Purely visual — the logical
    // positions already moved, so gameplay never waits for it.
    game.board.forEach(function (b) {
      if (b.fallT !== undefined && b.fallT < 1) {
        b.fallT = Math.min(1, b.fallT + dt / LevelData.FALL_SECONDS);
      }
    });
    // Ammo-badge pop: advances 0 -> 0.12s after a shot, then clears
    // (the renderer reads it as a scale, 1.25 -> 1.0). Purely visual.
    game.slots.forEach(function (bow) {
      if (bow && bow.badgePop !== undefined && bow.badgePop !== null) {
        bow.badgePop += dt;
        if (bow.badgePop >= 0.12) bow.badgePop = null;
      }
    });
    if (game.status === 'play') {
      game.fireTimerMs += dt * 1000;
      if (game.fireTimerMs >= LevelData.FIRE_INTERVAL_MS) {
        game.fireTimerMs = 0;
        fireOnce(game, pos);
      }
    } else {
      game.fireTimerMs = 0;
    }
    var step = dt / (LevelData.ARROW_FLIGHT_MS / 1000);
    game.projectiles = game.projectiles.filter(function (p) {
      p.t += step;
      if (p.t < 1) return true;
      var t = p.target;
      if (t.alive) {
        t.reserved = false;
        game.score += LevelData.SMALL_SCORE;
        if (t.type === 'big') {
          t.hp -= 1;
          game.pops.push({ x: t.x, y: t.y, w: t.w, h: t.h, t: 0, color: t.color,
            label: t.hp > 0 ? '-1' : '+50' });
          game.bursts.push({ x: p.tx, y: p.ty, t: 0, color: p.color, big: true });
          if (t.hp <= 0) {
            t.alive = false;
            game.score += LevelData.BIG_POP_BONUS;
            game.popped += 1;
            hits.push({ color: p.color, big: true, popped: true });
            // The big balloon's 4 cells empty: settle both columns
            // so the small balloons above slide down and reserves
            // drop in from above.
            settleColumn(game, t.x);
            settleColumn(game, t.x + 1);
          } else {
            hits.push({ color: p.color, big: true, popped: false });
          }
        } else {
          t.alive = false;
          game.pops.push({ x: t.x, y: t.y, w: 1, h: 1, t: 0, color: t.color, label: '+10' });
          game.bursts.push({ x: p.tx, y: p.ty, t: 0, color: p.color, big: false });
          game.popped += 1;
          hits.push({ color: p.color, big: false, popped: true });
          // Bottom balloon gone: the ones above slide down and a
          // reserve balloon drops in from above the board.
          settleColumn(game, t.x);
        }
        checkEnd(game);
      }
      return false;
    });

    // Bows leave: (a) after their last arrow, (b) immediately-ish when
    // their colour has no balloon left anywhere. Removing here (rather
    // than in a setTimeout) keeps timing inside the frame loop.
    var slotChanged = false;
    game.slots.forEach(function (bow, idx) {
      if (!bow) return;
      if (!bow.leaving && bow.ammo > 0 && !hasColorLeft(game, bow.color)) {
        bow.leaving = true;
        bow.leaveIn = 0.3;
        game.msg = LevelData.COLORS[bow.color].name + '色爱心清完了，弓自己离开';
      }
      if (!bow.leaving) return;
      bow.leaveIn -= dt;
      if (bow.leaveIn <= 0) {
        game.slots[idx] = null;
        slotChanged = true;
      }
    });
    if (slotChanged) checkEnd(game);

    game.bursts = game.bursts.filter(function (b) { b.t += dt * 5; return b.t < 1; });
    game.pops = game.pops.filter(function (p) { p.t += dt * 2; return p.t < 1; });
    if (game.hintTarget && Date.now() > game.hintUntil) game.hintTarget = null;
    return hits;
  }

  // Hint: first shootable balloon (any colour). Returns it or null.
  function hint(game) {
    var list = shootableTargets(game);
    if (!list.length) return null;
    game.hintTarget = list[0];
    game.hintUntil = Date.now() + 2500;
    return list[0];
  }

  // Rewarded-video grant: +1 bow of the given colour in inventory.
  function grantBow(game, color) {
    game.inventory[color] = (game.inventory[color] || 0) + 1;
    game.msg = '奖励：' + LevelData.COLORS[color].name + '色弓 +1';
    if (game.status === 'stuck') { game.status = 'play'; checkEnd(game); }
  }

  var api = {
    mulberry32: mulberry32,
    createGame: createGame,
    remaining: remaining,
    reserveLeft: reserveLeft,
    remainingTotal: remainingTotal,
    settleColumn: settleColumn,
    occupies: occupies,
    isShootable: isShootable,
    shootableTargets: shootableTargets,
    bowsLeft: bowsLeft,
    deployedBows: deployedBows,
    hasColorLeft: hasColorLeft,
    isStuck: isStuck,
    checkEnd: checkEnd,
    selectColor: selectColor,
    tapSlot: tapSlot,
    placeBow: placeBow,
    unlockExtraSlot: unlockExtraSlot,
    fireOnce: fireOnce,
    update: update,
    hint: hint,
    grantBow: grantBow,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Logic = api;
})(typeof window !== 'undefined' ? window : globalThis);
