// wechat.js — ALL WeChat calls go through here, direct wx.* calls
// (no engine wrapper, no Cocos). Every call is guarded, so the same
// code runs in a plain browser preview when `wx` is undefined
// (in-memory storage, no-op ads, console fallback for share/toast).
// Mirrors arrows-wechat-native/js/wechat.js.
//
// Ad unit IDs are NOT invented: paste the real IDs issued in the
// WeChat backend (流量主) into AD_UNITS below. Empty string = that
// ad is disabled and the game still works: rewarded grants fall back
// to a free grant with a toast, so the game is never blocked by a
// missing ad (same as Arrows' free hint / revive).

(function (root) {
  'use strict';

  var STORAGE_KEYS = {
    progress: 'arrowpop.progress.v1', // { unlockedLevel, stars: { [levelId]: number }, scores: { [levelId]: bestScore } }
    settings: 'arrowpop.settings.v1', // { sound: bool }
  };

  // TODO (owner): paste real ad unit IDs from the WeChat mini-game
  // backend (流量主) here. Until then every ad call is a safe no-op.
  var AD_UNITS = {
    rewardedVideo: '', // e.g. 'adunit-xxxxxxxxxxxxxxxx'
    interstitial: '',
    banner: '',
  };

  function isWeChat() { return typeof wx !== 'undefined'; }

  // ---- storage ----
  var memoryStore = {};
  function save(key, data) {
    if (isWeChat()) wx.setStorageSync(key, data);
    else memoryStore[key] = data;
  }
  function load(key, fallback) {
    if (isWeChat()) {
      var v = wx.getStorageSync(key);
      return (v === undefined || v === null || v === '') ? fallback : v;
    }
    return memoryStore[key] !== undefined ? memoryStore[key] : fallback;
  }
  function loadProgress() {
    var p = load(STORAGE_KEYS.progress, { unlockedLevel: 1, stars: {}, scores: {} });
    if (!p || typeof p !== 'object') p = { unlockedLevel: 1, stars: {}, scores: {} };
    if (!p.stars || typeof p.stars !== 'object') p.stars = {};
    // Migrate old saves (pre-leaderboard): no scores map yet.
    if (!p.scores || typeof p.scores !== 'object') p.scores = {};
    if (typeof p.unlockedLevel !== 'number') p.unlockedLevel = 1;
    return p;
  }
  function saveProgress(p) { save(STORAGE_KEYS.progress, p); }
  function loadSettings() { return load(STORAGE_KEYS.settings, { sound: true }); }
  function saveSettings(s) { save(STORAGE_KEYS.settings, s); }

  // ---- sound (WebAudio synthesis, no audio files) ----
  // Tiny synth: short oscillator blips. wx.createWebAudioContext on
  // WeChat (base library 2.19.0+), window.AudioContext in the browser.
  // Sound is decorative: every failure is swallowed.
  var audioCtx = null;
  var audioOK = true;
  function getAudioCtx() {
    if (audioCtx) return audioCtx;
    if (!audioOK) return null;
    try {
      if (isWeChat() && wx.createWebAudioContext) audioCtx = wx.createWebAudioContext();
      else if (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) {
        var AC = window.AudioContext || window.webkitAudioContext;
        audioCtx = new AC();
      } else { audioOK = false; return null; }
    } catch (e) { audioOK = false; return null; }
    return audioCtx;
  }
  // Call on the first real touch: a suspended context resumes inside
  // the user gesture (needed by some devices before any sound plays).
  function unlockAudio() {
    var ac = getAudioCtx();
    if (ac && ac.state === 'suspended') {
      try { ac.resume(); } catch (e) { /* ignore */ }
    }
  }
  function soundOn() {
    try { return loadSettings().sound !== false; } catch (e) { return true; }
  }
  function blip(freq, delay, dur, type, vol) {
    var ac = getAudioCtx();
    if (!ac) return;
    try {
      if (ac.state === 'suspended') ac.resume();
      var t0 = ac.currentTime + delay;
      var osc = ac.createOscillator();
      var gain = ac.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(vol || 0.15, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    } catch (e) { /* ignore */ }
  }
  function playTap() { if (soundOn()) blip(660, 0, 0.09, 'sine', 0.15); }
  function playBlocked() { if (soundOn()) blip(160, 0, 0.16, 'square', 0.07); }
  function playShoot(freq) { if (soundOn()) blip(freq, 0, 0.09, 'sine', 0.12); }
  function playPop(freq) {
    if (!soundOn()) return;
    blip(freq, 0, 0.1, 'sine', 0.15);
    blip(freq * 1.5, 0.05, 0.12, 'sine', 0.1);
  }
  function playClear() {
    if (!soundOn()) return;
    blip(523, 0, 0.12, 'sine', 0.15);
    blip(659, 0.09, 0.12, 'sine', 0.15);
    blip(784, 0.18, 0.22, 'sine', 0.15);
  }
  function playFail() {
    if (!soundOn()) return;
    blip(392, 0, 0.15, 'sine', 0.12);
    blip(311, 0.12, 0.25, 'sine', 0.12);
  }

  function vibrateBlocked() {
    if (isWeChat()) {
      try { wx.vibrateShort({ type: 'light' }); } catch (e) { /* ignore */ }
    }
  }

  // ---- feedback ----
  function toast(title) {
    if (isWeChat()) {
      try { wx.showToast({ title: title, icon: 'none', duration: 1500 }); } catch (e) { /* ignore */ }
    } else if (typeof console !== 'undefined') console.log('[toast] ' + title);
  }
  function modal(title, content) {
    if (isWeChat()) {
      try { wx.showModal({ title: title, content: content, showCancel: false }); } catch (e) { /* ignore */ }
    } else if (typeof console !== 'undefined') console.log('[modal] ' + title + ': ' + content);
  }

  // ---- ads (direct wx.* calls) ----
  var rewardedAd = null;
  var interstitialAd = null;
  var bannerAd = null;

  // Rewarded video. Resolves true only if watched to the end.
  // Returns false when no ad unit is set (caller grants free instead).
  function showRewardedVideo() {
    if (!isWeChat() || !AD_UNITS.rewardedVideo) return Promise.resolve(false);
    try {
      if (!rewardedAd) rewardedAd = wx.createRewardedVideoAd({ adUnitId: AD_UNITS.rewardedVideo });
      return rewardedAd.load().then(function () {
        return new Promise(function (resolve) {
          var done = false;
          var onClose = function (res) {
            if (done) return;
            done = true;
            try { rewardedAd.offClose(onClose); } catch (e) { /* ignore */ }
            resolve(res && res.isEnded);
          };
          rewardedAd.onClose(onClose);
          rewardedAd.show().catch(function () { resolve(false); });
        });
      }).catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }

  // Interstitial, called after every 3rd cleared level. No-op without ID.
  function showInterstitial() {
    if (!isWeChat() || !AD_UNITS.interstitial) return Promise.resolve();
    try {
      if (!interstitialAd) interstitialAd = wx.createInterstitialAd({ adUnitId: AD_UNITS.interstitial });
      return interstitialAd.load().then(function () { return interstitialAd.show(); })
        .catch(function () { /* never let an ad failure break the game */ });
    } catch (e) { return Promise.resolve(); }
  }

  // Banner on the level-select screen only. No-op without an ID.
  function showBanner() {
    if (!isWeChat() || !AD_UNITS.banner) return;
    try {
      if (!bannerAd) {
        var info = wx.getSystemInfoSync();
        var bottom = (info.safeArea && info.safeArea.bottom) || info.windowHeight;
        bannerAd = wx.createBannerAd({
          adUnitId: AD_UNITS.banner,
          style: {
            left: 0,
            top: Math.max(0, bottom - 90),
            width: info.windowWidth,
            height: 90,
          },
        });
      }
      bannerAd.show().catch(function () { /* ignore */ });
    } catch (e) { /* ignore */ }
  }
  function hideBanner() {
    try { if (bannerAd) bannerAd.hide(); } catch (e) { /* ignore */ }
  }

  // ---- sharing ----
  var shareLevelId = 1;
  function sharePayload() {
    return {
      title: '丘比特心动箭：按颜色放弓，箭自己射爆爱心！',
      query: 'level=' + shareLevelId,
    };
  }
  function setupShare(levelId) {
    if (typeof levelId === 'number') shareLevelId = levelId;
    if (!isWeChat()) return;
    try { wx.showShareMenu({ withShareTicket: true, menus: ['shareAppMessage', 'shareTimeline'] }); } catch (e) { /* ignore */ }
    try {
      if (wx.onShareAppMessage) {
        wx.onShareAppMessage(function () { return sharePayload(); });
      }
      if (wx.onShareTimeline) {
        wx.onShareTimeline(function () { return { title: sharePayload().title }; });
      }
    } catch (e) { /* ignore */ }
  }
  function shareLevel(levelId) {
    if (!isWeChat()) { toast('分享需在微信内打开'); return false; }
    try {
      shareLevelId = levelId;
      wx.shareAppMessage(sharePayload());
      return true;
    } catch (e) { return false; }
  }

  function getSystemInfo() {
    if (isWeChat()) {
      try { return wx.getSystemInfoSync(); } catch (e) { /* fall through */ }
    }
    return {
      windowWidth: (typeof window !== 'undefined' ? window.innerWidth : 390),
      windowHeight: (typeof window !== 'undefined' ? window.innerHeight : 844),
      pixelRatio: (typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1),
      safeArea: null,
    };
  }

  var api = {
    STORAGE_KEYS: STORAGE_KEYS,
    AD_UNITS: AD_UNITS,
    isWeChat: isWeChat,
    save: save, load: load,
    loadProgress: loadProgress, saveProgress: saveProgress,
    loadSettings: loadSettings, saveSettings: saveSettings,
    playTap: playTap, playBlocked: playBlocked,
    playShoot: playShoot, playPop: playPop,
    playClear: playClear, playFail: playFail,
    unlockAudio: unlockAudio,
    vibrateBlocked: vibrateBlocked,
    toast: toast, modal: modal,
    showRewardedVideo: showRewardedVideo,
    showInterstitial: showInterstitial,
    showBanner: showBanner, hideBanner: hideBanner,
    setupShare: setupShare, shareLevel: shareLevel,
    getSystemInfo: getSystemInfo,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WeChat = api;
})(typeof window !== 'undefined' ? window : globalThis);
