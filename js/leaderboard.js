// leaderboard.js — FAKE leaderboard (bots only, no network).
// Pure + Node-requireable, same IIFE pattern as the other js files.
// Own mulberry32 + string hash; does NOT depend on Logic. Reads
// LevelData only to compute the max achievable total (falls back to
// 42910, the sum of all 30 level bests, if LevelData is unavailable).
//
// The board is entirely local: 14 seeded bots + the player, no real
// players, no wx.login, no cloud, no open-data, no network calls.
// The game stays 单机 (single-player offline) — see SPEC.md §10.
//
// Model (user decision, 2026-12-10): an ABSOLUTE ladder the player
// climbs. Bot base scores are absolute, seeded per week, spanning
// roughly 2,000 to 42,000 — the max player total is ~42,910, so the
// top bots sit near that ceiling. A new player starts at rank 15
// and climbs one bot at a time as their 總分 grows; they only reach
// the top 3 in the late game (~30,000+).
//
//   - Metric: 總分 = sum of the player's BEST score per cleared
//     level (progress.scores, see recordScore / totalScore).
//   - Weekly reset: weekId is the Monday starting the ISO week
//     (local time); resetAt is the next Monday 00:00 local. A new
//     week re-rolls bot names + base scores; the player's 總分
//     persists across weeks — only the bots refresh.
//   - Daily jitter ±2%, seeded by (weekId, day-of-year, bot), so
//     ranks wobble day to day without changing the ladder.
//   - Rubber-band ONLY at the top: after sorting + jitter, if the
//     player would be #1, the #1 bot is lifted to player +
//     max(30, 3%). The player can reach #2 and fluctuate 2-4 near
//     the top, but can NEVER be #1 ("永遠都係差d"). Never fabricate
//     a rank-1 player.

(function (root) {
  'use strict';

  var LevelData = null;
  try {
    if (typeof require === 'function') LevelData = require('./levelData.js');
  } catch (e) { LevelData = null; }
  if (!LevelData && typeof root !== 'undefined' && root.LevelData) {
    LevelData = root.LevelData;
  }

  var BOT_COUNT = 14; // 14 bots + the player = 15 entries
  var MAX_TOTAL_FALLBACK = 42910; // sum of all 30 level best scores
  // Ladder rungs as fractions of the max total. Spacing is dense at
  // the bottom (a new player climbs fast) and sparse at the top:
  // total ~6,290 (after L10) lands around rank 10-11, ~31,000
  // around rank 2-4, and the top rung sits just under the ceiling.
  var RUNGS = [0.05, 0.08, 0.105, 0.13, 0.15, 0.20, 0.26, 0.33,
    0.41, 0.50, 0.59, 0.67, 0.77, 0.98];
  var CUPID_COLORS = ['red', 'blue', 'green', 'yellow', 'purple', 'orange'];
  var HANDLE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

  // Small deterministic RNG (same as js/logic.js mulberry32).
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // djb2 string hash -> uint32, for seeding from weekId / day.
  function hashString(s) {
    var h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return h >>> 0;
  }

  // Max achievable 總分: sum over levels of (hits * 10 + big bonus).
  // Hits = small balloons (cells - 4 if a 2x2 big) + big HP + reserve.
  function computeMaxTotal() {
    if (LevelData && LevelData.LEVELS) {
      var t = 0;
      LevelData.LEVELS.forEach(function (lv) {
        var cells = lv.cols * lv.rows;
        var small = cells - (lv.bigHp > 0 ? 4 : 0);
        var hits = small + (lv.bigHp || 0) + (lv.reserve || 0);
        t += hits * 10 + (lv.bigHp > 0 ? 40 : 0);
      });
      if (t > 0) return t;
    }
    return MAX_TOTAL_FALLBACK;
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function mondayOf(d) {
    var m = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    var diff = (m.getDay() + 6) % 7; // days since Monday (Mon=0 .. Sun=6)
    m.setDate(m.getDate() - diff);
    return m;
  }

  // { weekId: 'YYYY-MM-DD' of the Monday starting this week (local),
  //   resetAt: ms timestamp of next Monday 00:00 local }
  function weekInfo(now) {
    var monday = mondayOf(now);
    var weekId = monday.getFullYear() + '-' + pad2(monday.getMonth() + 1) +
      '-' + pad2(monday.getDate());
    var resetAt = new Date(monday.getFullYear(), monday.getMonth(),
      monday.getDate() + 7).getTime();
    return { weekId: weekId, resetAt: resetAt };
  }

  function dayOfYear(d) {
    var jan1 = new Date(d.getFullYear(), 0, 1);
    return Math.floor((d - jan1) / 86400000) + 1;
  }

  function randomHandle(rng) {
    var s = 'Player';
    for (var i = 0; i < 6; i++) {
      s += HANDLE_CHARS[Math.floor(rng() * HANDLE_CHARS.length)];
    }
    return s;
  }

  // Countdown text: over 24h left -> 「剩余 2天 04:12:33」,
  // otherwise -> 「剩余 09:16:03」.
  function formatCountdown(ms) {
    if (ms < 0) ms = 0;
    var s = Math.floor(ms / 1000);
    var d = Math.floor(s / 86400); s -= d * 86400;
    var h = Math.floor(s / 3600); s -= h * 3600;
    var m = Math.floor(s / 60); s -= m * 60;
    if (d > 0) return '剩余 ' + d + '天 ' + pad2(h) + ':' + pad2(m) + ':' + pad2(s);
    return '剩余 ' + pad2(h) + ':' + pad2(m) + ':' + pad2(s);
  }

  // 總分: sum of best scores per cleared level.
  function totalScore(scores) {
    var t = 0;
    if (scores) {
      Object.keys(scores).forEach(function (k) { t += scores[k] || 0; });
    }
    return t;
  }

  // Record a win: keep the BEST score per level (replaying worse
  // never lowers it). Mutates + returns the scores map.
  function recordScore(scores, levelId, score) {
    if (!scores || typeof scores !== 'object') scores = {};
    var prev = scores[levelId] || 0;
    if (score > prev) scores[levelId] = score;
    return scores;
  }

  // Score desc; the player loses ties, so a tied player ranks below
  // the bot (and can never tie into #1).
  function sortEntries(entries) {
    entries.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      if (a.isPlayer !== b.isPlayer) return a.isPlayer ? 1 : -1;
      return 0;
    });
  }

  // ---- win screen (2026-12-10): fake percentile + encouragement ----
  // The win screen shows the just-played level's data plus emotional
  // support. Both helpers are pure + deterministic so the smoke test
  // can pin them. Like the leaderboard itself, the percentile is a
  // COMPUTED fake number, not a measurement of real players: it maps
  // the player's score onto 80.0-99.5% with a per-level jitter, so
  // every level shows a different % and a better score on the same
  // level always shows a higher %.
  //
  // maxScore(level) = (cols*rows + reserve + bigHp) * 10 + 40.
  // (Deliberately over-counts the big balloon's 4 cells, so even a
  // perfect run scores a ratio just under 1 and the percentile
  // never hits 100.)
  function maxScoreForLevel(level) {
    if (!level) return 0;
    return (level.cols * level.rows + (level.reserve || 0) +
      (level.bigHp || 0)) * 10 + 40;
  }

  // One-decimal percentile in [80.0, 99.5]. jitter is seeded by
  // levelId only, so the same level + same score always gives the
  // same % (monotonic in score), while different levels differ.
  function winPercentile(level, score) {
    var max = maxScoreForLevel(level);
    if (!level || max <= 0) return 80.0;
    var ratio = Math.max(0, Math.min(1, (score || 0) / max));
    var jrng = mulberry32(hashString('pct|' + level.id));
    var jitter = (jrng() * 2 - 1) * 1.5;
    var pct = 80 + ratio * 19.5 + jitter;
    if (pct < 80) pct = 80;
    if (pct > 99.5) pct = 99.5;
    return Math.round(pct * 10) / 10;
  }

  // True when this score beats the stored best for the level
  // (first clear counts: no stored best means 0).
  function isNewBest(scores, levelId, score) {
    if (!scores || typeof scores !== 'object') return (score || 0) > 0;
    return (score || 0) > (scores[levelId] || 0);
  }

  // Encouragement lines (all Simplified Chinese). Tiers are picked
  // from what actually happened — stars, new best, stuck recovery —
  // and the variant is picked deterministically by (tier, levelId),
  // so the line varies across levels. 1 star always means the
  // player was stuck (see starsForLevel), so the stuck lines are
  // only used when they are true.
  var CHEER = {
    best: [ // 3 stars + new best
      '新纪录！你就是丘比特本人！',
      '满星破纪录，这关被你征服了！',
      '3 星加新纪录，你是全场最佳！',
    ],
    perfect: [ // 3 stars
      '3 星通关，干净利落！',
      '一颗星都没丢，太漂亮了！',
      '满星过关，箭箭命中！',
    ],
    good: [ // 2 stars
      '过关了！留一把弓就是 3 星。',
      '稳稳通关，再冲一次满星吧！',
      '通关成功，3 星就在眼前！',
    ],
    stuck: [ // 1 star (was stuck, recovered and won)
      '卡住了也能过关，你真厉害！',
      '卡住不可怕，过关的你最棒！',
      '卡住了也通关了，慢慢来也没关系！',
    ],
  };

  function encouragement(stars, isNewBestFlag, wasStuck, levelId) {
    var tier = 'good';
    if (stars >= 3 && isNewBestFlag) tier = 'best';
    else if (stars >= 3) tier = 'perfect';
    else if (stars <= 1 || wasStuck) tier = 'stuck';
    var lines = CHEER[tier];
    var rng = mulberry32(hashString('cheer|' + tier + '|' + levelId));
    return lines[Math.floor(rng() * lines.length)];
  }

  // Build the week's board for a player total. Deterministic for a
  // given (playerTotal, date): same week + same day -> same board.
  // Returns { entries (15, sorted desc, each {rank, name,
  // avatarColor, score, isPlayer}), weekId, resetAt, countdown,
  // playerRank, pinned (true when the player's rank is > 10) }.
  function buildBoard(playerTotal, now) {
    now = now || new Date();
    playerTotal = Math.max(0, playerTotal || 0);
    var wi = weekInfo(now);
    var maxTotal = computeMaxTotal();
    var weekRng = mulberry32(hashString('lb-week|' + wi.weekId));

    // Avatar colours: shuffled cycle so the first 6 bots differ.
    var colors = CUPID_COLORS.slice();
    for (var i = colors.length - 1; i > 0; i--) {
      var j = Math.floor(weekRng() * (i + 1));
      var tmp = colors[i]; colors[i] = colors[j]; colors[j] = tmp;
    }

    var doy = dayOfYear(now);
    var bots = [];
    for (var k = 0; k < BOT_COUNT; k++) {
      // Absolute base: rung x max total, re-rolled ±8% each week.
      var base = Math.round(RUNGS[k] * maxTotal * (0.92 + 0.16 * weekRng()));
      // Daily jitter ±2%, seeded by (week, day, bot).
      var jrng = mulberry32(hashString('lb-day|' + wi.weekId + '|' + doy + '|' + k));
      var score = Math.max(1, Math.round(base * (0.98 + 0.04 * jrng())));
      bots.push({
        name: randomHandle(weekRng),
        avatarColor: colors[k % colors.length],
        score: score,
        isPlayer: false,
      });
    }

    var entries = bots.slice();
    entries.push({ name: '你', avatarColor: 'red', score: playerTotal, isPlayer: true });
    sortEntries(entries);

    // Rubber-band ONLY at the top: if the player would be #1, lift
    // the top bot to just above them. The player can reach #2 and
    // fluctuate 2-4 near the top, but NEVER #1.
    if (entries[0].isPlayer) {
      var top = entries[1];
      top.score = playerTotal + Math.max(30, Math.round(playerTotal * 0.03));
      sortEntries(entries);
    }
    entries.forEach(function (e, idx) { e.rank = idx + 1; });

    var playerEntry = null;
    entries.forEach(function (e) { if (e.isPlayer) playerEntry = e; });
    return {
      entries: entries,
      weekId: wi.weekId,
      resetAt: wi.resetAt,
      countdown: formatCountdown(wi.resetAt - now.getTime()),
      playerRank: playerEntry ? playerEntry.rank : 15,
      pinned: playerEntry ? playerEntry.rank > 10 : false,
    };
  }

  var api = {
    BOT_COUNT: BOT_COUNT,
    RUNGS: RUNGS,
    buildBoard: buildBoard,
    formatCountdown: formatCountdown,
    totalScore: totalScore,
    recordScore: recordScore,
    weekInfo: weekInfo,
    dayOfYear: dayOfYear,
    computeMaxTotal: computeMaxTotal,
    maxScoreForLevel: maxScoreForLevel,
    winPercentile: winPercentile,
    isNewBest: isNewBest,
    encouragement: encouragement,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Leaderboard = api;
})(typeof window !== 'undefined' ? window : globalThis);
