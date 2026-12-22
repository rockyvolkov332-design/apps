/* gameweb.js — the web build's layer around the Flutter game (Capy Soak, Yarn Kitty).
 * Shared by both games; each page sets window.GAME_CFG first.
 *  - "Get the app" cards: after levels 3, 6 and 10, then once per later session;
 *    a soft gate from level C.gateFrom+1 (app, or one rewarded ad per level);
 *    shop / Club / coin taps ("that's in the app").
 *  - Slim install bar on iPhone in-app browsers (Facebook / Instagram), where
 *    Apple's own Smart App Banner never shows; QR panel on desktop.
 *  - Web ads: Google Ad Placement API (adBreak). Rewarded ads only when tapped;
 *    an ad between levels at most every 3rd level, 2 min apart, never on a
 *    level that shows an app card. No ad available = the player is never blocked.
 *  - Meta pixel events for the ad campaigns.
 * The Dart side calls window.GameWeb.{event, rewarded, between, gate, app}.
 */
(function () {
  'use strict';
  var C = window.GAME_CFG;
  var ua = navigator.userAgent || '';
  var isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var isAndroid = /Android/.test(ua);
  var isPhone = isIOS || isAndroid || /Mobi/.test(ua);
  var inApp = /FBAN|FBAV|FB_IAB|Instagram/.test(ua);
  var qs = new URLSearchParams(location.search);
  var debug = qs.has('debug') || C.debug;
  var platform = isIOS ? 'ios' : isAndroid ? 'android' : 'desktop';
  if (qs.has('gwtest')) { C.gateFrom = Number(qs.get('gwtest')) || 0; }

  // ---------- storage ----------
  function k(n) { return C.key + '_' + n; }
  function get(n, d) { try { var v = localStorage.getItem(k(n)); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }
  function set(n, v) { try { localStorage.setItem(k(n), JSON.stringify(v)); } catch (e) {} }
  function sget(n, d) { try { var v = sessionStorage.getItem(k(n)); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }
  function sset(n, v) { try { sessionStorage.setItem(k(n), JSON.stringify(v)); } catch (e) {} }

  var sessions = get('sessions', 0);
  if (!sget('counted', false)) { sessions += 1; set('sessions', sessions); sset('counted', true); }

  // ---------- pixel ----------
  /* eslint-disable */
  !function (f, b, e, v, n, t, s) { if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments) };
    if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = []; t = b.createElement(e); t.async = !0;
    t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s) }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
  /* eslint-enable */
  if (C.pixel) { fbq('init', C.pixel); fbq('track', 'PageView'); }
  function track(name, data) {
    data = Object.assign({ platform: platform, in_app: inApp ? 1 : 0 }, data || {});
    try { if (C.pixel) fbq('trackCustom', name, data); } catch (e) {}
    if (debug) console.log('[gameweb]', name, JSON.stringify(data));
  }
  function once(name, data) { if (!get('once_' + name, false)) { set('once_' + name, true); track(name, data); } }

  // ---------- app links ----------
  function appUrl(where) {
    return 'https://apps.apple.com/app/apple-store/id' + C.appId + '?pt=129540122&ct=' + encodeURIComponent(C.ct + '_' + where) + '&mt=8';
  }
  function goApp(where) {
    track('AppPromptClick', { where: where });
    if (C.pixel) try { fbq('track', 'Lead', { content_name: C.ct + '_' + where }); } catch (e) {}
    set('clickedApp', true);
    setTimeout(function () { location.href = appUrl(where); }, 120);
  }

  // ---------- sound: Web Audio (low latency; one unlock on the first tap) ----------
  var muted = false;
  var origPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { if (muted) return Promise.resolve(); return origPlay.apply(this, arguments); };
  var AC = window.AudioContext || window.webkitAudioContext;
  var actx = null, bufs = {}, loading = {}, loops = {};
  function ctx() { if (!actx && AC) { try { actx = new AC(); } catch (e) {} } return actx; }
  function load(name) {
    if (bufs[name] || loading[name] || !ctx()) return loading[name];
    loading[name] = fetch('sfx/' + name + '.mp3').then(function (r) { return r.arrayBuffer(); })
      .then(function (a) { return new Promise(function (ok, no) { var r = actx.decodeAudioData(a, ok, no); if (r && r.catch) r.catch(no); }); })
      .then(function (b) { bufs[name] = b; return b; })
      .catch(function () { delete loading[name]; });
    return loading[name];
  }
  function unlock() {
    var c = ctx(); if (!c) return;
    if (c.state !== 'running' && !muted) c.resume();
    try { var s = c.createBufferSource(); s.buffer = c.createBuffer(1, 1, 22050); s.connect(c.destination); s.start(0); } catch (e) {}
  }
  ['pointerdown', 'touchend', 'keydown'].forEach(function (ev) { window.addEventListener(ev, unlock, { capture: true, passive: true }); });
  function sfx(name, vol) {
    var c = ctx(); if (!c || muted) return;
    var b = bufs[name];
    if (!b) { load(name); return; }
    if (c.state !== 'running') c.resume();
    var src = c.createBufferSource(), g = c.createGain();
    src.buffer = b; g.gain.value = Math.max(0, Math.min(1, Number(vol)));
    src.connect(g); g.connect(c.destination); src.start(0);
  }
  function loop(name, vol) {
    var c = ctx(); if (!c) return;
    vol = Math.max(0, Math.min(1, Number(vol)));
    var l = loops[name];
    if (vol <= 0) { if (l) { try { l.src.stop(); } catch (e) {} delete loops[name]; } return; }
    if (l) { l.g.gain.setTargetAtTime(vol, c.currentTime, 0.05); return; }
    var b = bufs[name]; if (!b || muted) { load(name); return; }
    var src = c.createBufferSource(), g = c.createGain();
    src.buffer = b; src.loop = true; g.gain.value = vol; src.connect(g); g.connect(c.destination); src.start(0);
    loops[name] = { src: src, g: g };
  }
  function mute(on) {
    muted = on;
    var c = actx; if (!c) return;
    if (on) c.suspend(); else c.resume();
  }
  document.addEventListener('visibilitychange', function () { if (actx) { if (document.hidden) actx.suspend(); else if (!muted) actx.resume(); } });

  // ---------- web ads (Google Ad Placement API) ----------
  window.adsbygoogle = window.adsbygoogle || [];
  window.adBreak = window.adConfig = function (o) { window.adsbygoogle.push(o); };
  var adsReady = false;
  try { adConfig({ preloadAdBreaks: 'on', sound: 'on', onReady: function () { adsReady = true; track('AdsReady'); } }); } catch (e) {}

  function adNext() {
    return new Promise(function (res) {
      if (!adsReady) return res(false);
      var done = false, fin = function (v) { if (!done) { done = true; mute(false); res(v); } };
      try {
        adBreak({ type: 'next', name: 'between_levels',
          beforeAd: function () { mute(true); },
          afterAd: function () { mute(false); },
          adBreakDone: function (i) { track('AdBreak', { type: 'next', status: i && i.breakStatus }); fin(i && i.breakStatus === 'viewed'); } });
      } catch (e) { fin(false); }
      setTimeout(function () { fin(false); }, 60000);
    });
  }

  /** Rewarded ad. Resolves true when watched, and also when no ad could be
   *  had (the web build never withholds a hint because ads are missing). */
  function adReward(kind) {
    return new Promise(function (res) {
      if (!adsReady) { track('RewardNoAd', { kind: kind }); return res(true); }
      var ok = false, shown = false, done = false;
      var fin = function (v) { if (!done) { done = true; mute(false); res(v); } };
      try {
        adBreak({ type: 'reward', name: kind,
          beforeAd: function () { mute(true); },
          afterAd: function () { mute(false); },
          beforeReward: function (showAdFn) { shown = true; showAdFn(); },
          adDismissed: function () { ok = false; },
          adViewed: function () { ok = true; },
          adBreakDone: function (i) { if (!shown) ok = true; track('RewardDone', { kind: kind, status: i && i.breakStatus, ok: ok ? 1 : 0 }); fin(ok); } });
      } catch (e) { fin(true); }
      setTimeout(function () { fin(!shown); }, 90000);
    });
  }

  // ---------- UI ----------
  var css = document.createElement('style');
  css.textContent = [
    '.gw-veil{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px;',
    'background:rgba(40,30,25,.42);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);opacity:0;transition:opacity .22s ease;font-family:Nunito,system-ui,-apple-system,sans-serif}',
    '.gw-veil.on{opacity:1}',
    '.gw-card{width:100%;max-width:360px;background:' + C.paper + ';border-radius:28px;padding:26px 22px 18px;text-align:center;color:#3a2e28;',
    'box-shadow:0 24px 60px rgba(40,25,15,.28);transform:translateY(14px) scale(.97);transition:transform .32s cubic-bezier(.2,1.4,.4,1)}',
    '.gw-veil.on .gw-card{transform:none}',
    '.gw-icon{width:84px;height:84px;border-radius:20px;box-shadow:0 8px 20px rgba(0,0,0,.15);margin:-62px auto 10px;display:block;background:#fff}',
    '.gw-kicker{font-size:13px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:' + C.accent + ';margin:4px 0 2px}',
    '.gw-title{font-size:23px;font-weight:900;line-height:1.15;margin:2px 0 8px}',
    '.gw-body{font-size:15px;line-height:1.4;font-weight:600;color:#6b5a50;margin:0 0 12px}',
    '.gw-list{list-style:none;padding:0;margin:0 0 16px;text-align:left;display:inline-block}',
    '.gw-list li{font-size:15px;font-weight:700;margin:6px 0;padding-left:26px;position:relative}',
    '.gw-list li:before{content:"";position:absolute;left:2px;top:4px;width:14px;height:14px;border-radius:50%;background:' + C.accent + ';',
    'box-shadow:inset 0 0 0 4px ' + C.paper + ',0 0 0 2px ' + C.accent + '}',
    '.gw-btn{display:block;width:100%;border:0;border-radius:18px;padding:15px 14px;font:900 18px Nunito,system-ui,sans-serif;cursor:pointer;margin:0 0 8px;',
    '-webkit-tap-highlight-color:transparent}',
    '.gw-main{background:' + C.accent + ';color:#fff;box-shadow:0 5px 0 ' + C.accentDark + '}',
    '.gw-main:active{transform:translateY(3px);box-shadow:0 2px 0 ' + C.accentDark + '}',
    '.gw-main small{display:block;font-size:12px;font-weight:700;opacity:.9;margin-top:1px}',
    '.gw-alt{background:rgba(0,0,0,.05);color:#3a2e28;font-size:16px;padding:13px}',
    '.gw-link{background:none;color:#8a786d;font-size:15px;font-weight:800;padding:8px;margin:0}',
    '.gw-qr{width:150px;height:150px;margin:4px auto 8px;display:block;border-radius:12px;background:#fff;padding:6px}',
    '.gw-note{font-size:12px;font-weight:700;color:#9a887c;margin:2px 0 8px}',
    '.gw-bar{position:fixed;left:0;right:0;top:0;height:' + C.barH + 'px;z-index:2147482000;display:flex;align-items:center;gap:10px;padding:0 10px 0 8px;',
    'background:#fff;border-bottom:1px solid rgba(0,0,0,.08);font-family:Nunito,system-ui,sans-serif;color:#3a2e28;box-sizing:border-box}',
    '.gw-bar img{width:36px;height:36px;border-radius:9px}',
    '.gw-bar .t{flex:1;min-width:0;line-height:1.15}.gw-bar b{display:block;font-size:14px;font-weight:900}.gw-bar span{font-size:12px;font-weight:700;color:#8a786d;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:block}',
    '.gw-bar .g{background:' + C.accent + ';color:#fff;border:0;border-radius:999px;padding:7px 16px;font:900 14px Nunito,system-ui,sans-serif}',
    '.gw-bar .x{background:none;border:0;color:#b3a398;font-size:20px;padding:4px 2px;line-height:1}',
    '.gw-side{position:fixed;top:50%;transform:translateY(-50%);left:calc(50% + 250px);width:230px;text-align:center;font-family:Nunito,system-ui,sans-serif;color:#3a2e28}',
    '.gw-side img.q{width:170px;height:170px;background:#fff;border-radius:16px;padding:8px;box-shadow:0 10px 30px rgba(0,0,0,.08)}',
    '.gw-side b{display:block;font-size:20px;font-weight:900;margin:12px 0 4px}.gw-side span{font-size:14px;font-weight:700;color:#8a786d}',
  ].join('');
  document.head.appendChild(css);

  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }

  var open = null;
  /** Shows a card; resolves with the id of the button pressed. */
  function card(opt) {
    if (open) return Promise.resolve('busy');
    return new Promise(function (res) {
      var v = el('div', 'gw-veil'), c = el('div', 'gw-card');
      c.appendChild(el('img', 'gw-icon')).src = C.icon;
      if (opt.kicker) c.appendChild(el('div', 'gw-kicker', opt.kicker));
      c.appendChild(el('div', 'gw-title', opt.title));
      if (opt.body) c.appendChild(el('p', 'gw-body', opt.body));
      if (opt.list) { var ul = el('ul', 'gw-list'); opt.list.forEach(function (t) { ul.appendChild(el('li', '', t)); }); c.appendChild(ul); }
      if (opt.qr) { c.appendChild(el('img', 'gw-qr')).src = C.qr; c.appendChild(el('div', 'gw-note', 'Scan with your iPhone camera')); }
      opt.buttons.forEach(function (b) {
        var x = c.appendChild(el('button', 'gw-btn ' + (b.cls || 'gw-alt'), b.html));
        x.onclick = function (ev) { ev.stopPropagation(); close(b.id); };
      });
      v.appendChild(c);
      v.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      document.body.appendChild(v);
      open = v;
      requestAnimationFrame(function () { requestAnimationFrame(function () { v.classList.add('on'); }); });
      function close(id) { v.classList.remove('on'); setTimeout(function () { v.remove(); open = null; res(id); }, 200); }
    });
  }

  var appleSvg = '<svg width="15" height="18" viewBox="0 0 15 18" style="vertical-align:-2px;margin-right:7px" fill="#fff"><path d="M12.5 9.6c0-2.3 1.9-3.4 2-3.5-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.1-2.8.9-3.5.9-.7 0-1.8-.8-3-.8C3 4.4 1.6 5.3.8 6.7c-1.6 2.8-.4 6.9 1.1 9.2.8 1.1 1.7 2.3 2.9 2.3 1.2 0 1.6-.7 3-.7s1.8.7 3 .7c1.3 0 2.1-1.1 2.8-2.2.9-1.3 1.3-2.5 1.3-2.6-.1 0-2.4-.9-2.4-3.8zM10.3 2.9c.6-.8 1.1-1.8 1-2.9-.9 0-2.1.6-2.7 1.4-.6.7-1.1 1.8-1 2.8 1 .1 2.1-.5 2.7-1.3z"/></svg>';

  /** The "get the app" card in the right form for this device. */
  function appCard(where, o) {
    track('AppPromptView', { where: where });
    var btns = [];
    if (isAndroid) {
      btns.push({ id: 'stay', cls: 'gw-main', html: o.stayAndroid || 'Keep playing' });
      if (o.extra) btns.push(o.extra);
      return card({ kicker: o.kicker, title: o.title, body: C.androidBody, list: null, buttons: btns }).then(function (id) {
        track('AppPromptClose', { where: where, choice: id }); return id;
      });
    }
    if (!isPhone) {
      btns.push({ id: 'stay', cls: 'gw-main', html: o.stay || 'Keep playing' });
      if (o.extra) btns.push(o.extra);
      return card({ kicker: o.kicker, title: o.title, body: o.body, list: null, qr: true, buttons: btns }).then(function (id) {
        track('AppPromptClose', { where: where, choice: id }); return id;
      });
    }
    btns.push({ id: 'app', cls: 'gw-main', html: appleSvg + 'Get the free app<small>' + C.appLine + '</small>' });
    if (o.extra) btns.push(o.extra);
    btns.push({ id: 'stay', cls: 'gw-link', html: o.stay || 'Keep playing here' });
    return card({ kicker: o.kicker, title: o.title, body: o.body, list: o.list || C.bullets, buttons: btns }).then(function (id) {
      if (id === 'app') goApp(where); else track('AppPromptClose', { where: where, choice: id });
      return id;
    });
  }

  // ---------- install bar (iPhone in-app browsers) / desktop QR ----------
  var barOn = false;
  function layout() {
    var g = document.getElementById('game');
    if (!g) return;
    g.style.top = barOn ? C.barH + 'px' : '0px';
  }
  function showBar() {
    if (!isIOS || sget('barClosed', false)) return;
    // Safari shows Apple's own banner (apple-itunes-app meta); ours is for in-app browsers and others.
    var safari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua) && !inApp;
    if (safari) return;
    var b = el('div', 'gw-bar', '<img src="' + C.icon + '" alt=""><div class="t"><b>' + C.name + '</b><span>' + C.barLine + '</span></div>');
    var g = b.appendChild(el('button', 'g', 'GET'));
    var x = b.appendChild(el('button', 'x', '&times;'));
    g.onclick = function () { goApp('bar'); };
    x.onclick = function () { b.remove(); barOn = false; sset('barClosed', true); layout(); track('AppBarClose'); };
    document.body.appendChild(b);
    barOn = true; layout();
    track('AppBarView');
  }
  function showSide() {
    if (isPhone || window.innerWidth < 980) return;
    var s = el('div', 'gw-side', '<img class="q" src="' + C.qr + '" alt=""><b>' + C.name + ' on iPhone</b><span>Scan to get the free app: ' + C.sideLine + '</span>');
    document.body.appendChild(s);
  }

  // ---------- the game's calls ----------
  var lastAd = get('lastAd', 0), sinceAd = get('sinceAd', 0);
  var passed = sget('passed', {});
  var sessionCardShown = false;

  function levelWord(i) { return C.levelWord + ' ' + (i + 1); }

  var GW = {
    event: function (name, json) {
      var d = {}; try { d = JSON.parse(json || '{}'); } catch (e) {}
      track(name, d);
      if (name === 'LevelComplete') {
        var wins = get('wins', 0) + 1; set('wins', wins);
        once('FirstWin', d);
        if (wins === 3) once('ThreeWins', d);
        if (wins === 10) once('TenWins', d);
      }
      if (name === 'TutorialComplete') once('TutorialDone');
    },

    rewarded: function (kind) { return adReward(kind); },

    sfx: function (name, vol) { if (debug) { GW._sfx = (GW._sfx || 0) + 1; } sfx(String(name), vol); },
    loop: function (name, vol) { loop(String(name), vol); },

    /** After a won level (index), before the next. */
    between: function (i) {
      i = Number(i);
      var shown = get('cards', []);
      var due = C.cardsAfter.indexOf(i) >= 0 && shown.indexOf(i) < 0;
      if (!due && !sessionCardShown && sessions > 1 && i >= 2 && !sget('sessCard', false)) due = 'session';
      if (due) {
        if (due !== 'session') { shown.push(i); set('cards', shown); }
        sessionCardShown = true; sset('sessCard', true);
        var n = i + 1, msg = C.win[Math.min(C.cardsAfter.indexOf(i) < 0 ? 2 : C.cardsAfter.indexOf(i), C.win.length - 1)];
        return appCard('win' + n, { kicker: levelWord(i) + ' solved', title: msg.title, body: msg.body });
      }
      sinceAd += 1; set('sinceAd', sinceAd);
      if (i >= C.adFrom && sinceAd >= 3 && Date.now() - lastAd > 120000) {
        return adNext().then(function (v) { if (v) { sinceAd = 0; lastAd = Date.now(); set('sinceAd', 0); set('lastAd', lastAd); } });
      }
      return Promise.resolve();
    },

    /** Before level i opens. false = go back. */
    gate: function (i) {
      i = Number(i);
      if (i < C.gateFrom || passed[i]) return Promise.resolve(true);
      var extra = { id: 'ad', cls: 'gw-alt', html: adsReady ? '&#9654;&#xFE0E; Watch an ad, play ' + levelWord(i) : 'Play ' + levelWord(i) + ' here' };
      return appCard('gate' + (i + 1), {
        kicker: 'Free web levels done',
        title: C.gate.title,
        body: C.gate.body,
        stay: 'Back',
        stayAndroid: 'Back',
        extra: extra,
      }).then(function (id) {
        if (id === 'ad') {
          return adReward('gate').then(function (ok) {
            if (ok) { passed[i] = true; sset('passed', passed); track('GatePass', { level: i + 1 }); }
            return ok;
          });
        }
        return id === 'app' ? false : false;
      });
    },

    /** Shop, Club, coins: things only the app has. */
    app: function (where) {
      return appCard(String(where), { kicker: 'In the free app', title: C.shop.title, body: C.shop.body, stay: 'Back to the game', stayAndroid: 'Back to the game' });
    },
  };
  window.GameWeb = GW;

  // ---------- page life ----------
  var t0 = performance.now();
  window.addEventListener('flutter-first-frame', function () {
    var s = document.getElementById('splash');
    if (s) { s.classList.add('gone'); setTimeout(function () { s.remove(); }, 400); }
    track('GameLoaded', { ms: Math.round(performance.now() - t0), session: sessions });
    // Sounds load once the game is on screen, so they never slow the start.
    setTimeout(function () { (C.sounds || []).forEach(load); }, 400);
  });
  // The first puzzle opens by itself, so TutorialStart no longer means "wants to
  // play". The first touch on the game (not the bar) does: once per browser.
  document.addEventListener('pointerdown', function (e) {
    var g = document.getElementById('game');
    if (g && g.contains(e.target)) once('FirstTouch', { ms: Math.round(performance.now() - t0) });
  }, true);
  function boot() { showBar(); showSide(); layout(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
