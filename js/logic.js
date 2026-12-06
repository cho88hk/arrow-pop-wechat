// logic.js — pure game logic for arrow-pop-wechat.
// No wx, no DOM, no canvas. Node-requireable; main.js drives it and
// renderer.js only draws the state it exposes. The v6 prototype rules
// (~/workspace/tank-pop-prototype/index.html) ported 1:1:
//
// - 5 deployment slots, colour picker below, NO queue: any colour can
//   be placed at any time, as long as bows of that colour remain.
// - A placed bow auto-fires every 0.65s at a matching-colour balloon.
//   3 arrows per bow, then it leaves the slot.
// - Only the bottommost alive balloon in each column is shootable.
//   Above balloons are blocked until the one below pops. A bow whose
//   colour has no shootable target waits and does NOT waste ammo.
// - Tap a placed bow to remove it (remaining ammo lost).
// - Big balloons (from L4) occupy 2x2 cells, have HP, obey the same
//   bottommost rule across both of their columns.
// - A flying arrow reserves its target so two bows never target the
//   same balloon. On arrival: +10 per hit, big pop adds +40 (= +50).
// - Win = all balloons cleared. Fail = no bows left anywhere
//   (inventory + slots) with balloons remaining. Stuck = slots full
//   of non-matching bows (or no matching bow can be placed) while a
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
      status: 'play', // 'play' | 'win' | 'fail' | 'stuck'
      selected: null, // colour id currently picked from the picker
      stuckEver: false,
      fireTimerMs: 0,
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

    game.inventory = LevelData.inventoryForBoard(game.board, level.colors);
    game.msg = '第 ' + level.id + ' 關：' + level.colors.length + ' 色' +
      (level.bigHp ? ' · 大氣球要 ' + level.bigHp + ' 箭' : '') + ' · 只射最底行';
    return game;
  }

  function remaining(game) { return game.board.filter(function (b) { return b.alive; }); }

  function occupies(b, cx, cy) {
    return cx >= b.x && cx < b.x + b.w && cy >= b.y && cy < b.y + b.h;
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
    if (remaining(game).length === 0) {
      game.status = 'win';
      game.msg = '🎉 過關！分數 ' + game.score;
      return;
    }
    var noBowsLeft = bowsLeft(game) === 0 &&
      game.slots.every(function (s) { return !s; }) &&
      game.projectiles.length === 0;
    if (noBowsLeft) {
      game.status = 'fail';
      game.msg = '弓用晒，仲有氣球剩 — 重玩本關';
      return;
    }
    if (isStuck(game)) {
      game.status = 'stuck';
      game.stuckEver = true;
      game.msg = '😵 卡住咗：最底行無啱色，撳格拎走一把再放啱色';
    } else if (game.status === 'stuck') {
      game.status = 'play';
    }
  }

  function selectColor(game, color) {
    if (game.status !== 'play' && game.status !== 'stuck') return false;
    if ((game.inventory[color] || 0) <= 0) {
      game.msg = LevelData.COLORS[color].name + '色弓用晒喇';
      return false;
    }
    game.selected = (game.selected === color) ? null : color;
    game.msg = game.selected
      ? '已揀 ' + LevelData.COLORS[game.selected].name + '色弓，撳上面空格放上去'
      : '取消選擇';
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
      game.msg = '拎走' + LevelData.COLORS[bow.color].name + '色弓（剩低嘅箭唔退）';
      if (game.status === 'stuck') game.status = 'play';
      checkEnd(game);
      return 'removed';
    }
    if (!game.selected) {
      game.msg = '先撳下面揀一隻色嘅弓';
      return null;
    }
    if ((game.inventory[game.selected] || 0) <= 0) {
      game.msg = LevelData.COLORS[game.selected].name + '色弓用晒喇';
      return null;
    }
    game.inventory[game.selected] -= 1;
    game.slots[slotIdx] = {
      color: game.selected, ammo: LevelData.BOW_AMMO, id: nextBowId++,
    };
    game.msg = LevelData.COLORS[game.selected].name + '色弓放咗上去，自己射最底行';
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
  // board (including a big balloon's remaining HP).
  function hasColorLeft(game, color) {
    return game.board.some(function (b) {
      return b.alive && b.color === color;
    });
  }

  // Advance time by dt seconds: firing timer, flying arrows, bursts,
  // and bows leaving their slots. `pos` is only needed to launch
  // arrows; effects keep animating after a win / fail / stuck so the
  // screen never freezes mid-arrow.
  // Returns an array of hit events { color, big, popped } for sound/score.
  function update(game, dt, pos) {
    var hits = [];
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
            label: t.hp > 0 ? '-1  剩 ' + t.hp : '+50' });
          game.bursts.push({ x: p.tx, y: p.ty, t: 0, color: p.color, big: true });
          if (t.hp <= 0) {
            t.alive = false;
            game.score += LevelData.BIG_POP_BONUS;
            hits.push({ color: p.color, big: true, popped: true });
          } else {
            hits.push({ color: p.color, big: true, popped: false });
          }
        } else {
          t.alive = false;
          game.pops.push({ x: t.x, y: t.y, w: 1, h: 1, t: 0, color: t.color, label: '+10' });
          game.bursts.push({ x: p.tx, y: p.ty, t: 0, color: p.color, big: false });
          hits.push({ color: p.color, big: false, popped: true });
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
        game.msg = LevelData.COLORS[bow.color].name + '色氣球清晒，把弓自己走';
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
    game.msg = '獎勵：' + LevelData.COLORS[color].name + '色弓 +1';
    if (game.status === 'stuck') { game.status = 'play'; checkEnd(game); }
  }

  var api = {
    mulberry32: mulberry32,
    createGame: createGame,
    remaining: remaining,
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
    fireOnce: fireOnce,
    update: update,
    hint: hint,
    grantBow: grantBow,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Logic = api;
})(typeof window !== 'undefined' ? window : globalThis);
