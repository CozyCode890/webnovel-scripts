/*
 * core.js: lõi dùng chung cho mọi tính năng (đọc trang, map dòng <-> thời gian, trạng thái audio,
 * cài đặt, sự kiện). tools/build.py ghép file này với các module trong một hàm bao:
 *
 *   (function () { 'use strict'; var WN_META = {...}; var WN_SETTINGS = {...};
 *     <core.js> <các module> WN.start(); })();
 *
 * Mỗi module gọi WN.define(tên, init): init(WN) chạy một lần khi trang chương đã có trình phát
 * (module khai { anyPage: true } thì chạy ngay ở mọi trang), theo thứ tự trong src/meta.json, và chỉ
 * khi cài đặt "<tên>.enabled" bật (xem settings/*.json).
 * Interface của WN mô tả ở docs/core.md.
 *
 * Trang (tts.js) khai báo hàm và biến bằng `function x` / `var x` ở phạm vi toàn cục, nên chúng là
 * thuộc tính của window: gán lại window.x thì các lời gọi tên trần của trang dùng bản mới.
 */
var WN = (function () {
  var TAG = 'wnfix';
  var LOAD_TIMEOUT = 20000;
  var SETTINGS_KEY = 'wnfix.settings';

  var listeners = {};
  var defs = [];
  var frameFns = [];
  var logs = [];
  var errors = [];
  var started = false;
  var installed = false;
  var watchingLocked = false;
  var refreshingUnlock = false;
  var unlockObserver = null;
  var onUnlockedListener = null;
  var lastLine = -2;
  var loadingSince = 0;
  var loadWait = null;
  var loadCancel = null;
  var seekGen = 0;
  var chapterGen = 0;
  var navigator_ = null;
  var autoScrollUntil = 0;
  var stored = readStoredSettings();

  var schemaByKey = {};
  ((typeof WN_SETTINGS !== 'undefined' && WN_SETTINGS && WN_SETTINGS.items) || []).forEach(function (it) {
    schemaByKey[it.key] = it;
  });

  var WN = {
    version: typeof WN_META !== 'undefined' ? WN_META.version : 'dev',
    modules: {},
    logs: logs,
    errors: errors,
    app: null
  };

  /* ================= MODULE ================= */

  // init(WN) trả về API của module (tuỳ chọn), lưu ở WN.modules[name].
  // opts.gate: các khoá cài đặt kiểu bool; module chạy khi ít nhất một khoá bật.
  // Mặc định là [name + '.enabled'].
  // opts.anyPage: chạy ngay ở mọi trang webnovel.vn (không cần trang chương hay trình phát audio).
  WN.define = function (name, init, opts) {
    defs.push({
      name: name,
      init: init,
      gate: (opts && opts.gate) || [name + '.enabled'],
      anyPage: !!(opts && opts.anyPage)
    });
  };

  WN.start = function () {
    if (started) return;
    started = true;
    if (window.__wnfix || window.__wnaudio) {
      console.warn('[' + TAG + '] đã có một bản script khác đang chạy (tắt bản cũ "Webnovel Audio Fix"), bỏ qua');
      return;
    }
    // @match khớp cả tài liệu không phải HTML (sitemap.xml, RSS...): bỏ qua.
    if (document.contentType && !/html/i.test(document.contentType)) return;
    window.__wnfix = window.__wnaudio = WN;
    WN.app = window.WNApp || null;
    runModules(true);
    if (!document.getElementById('chapter-c')) {
      // Trang chương đang khoá có thể chưa render #chapter-c; theo dõi để tự cài khi mở khoá tại chỗ.
      if (document.getElementById('click-to-show')) watchLockedChapter();
      return; // phần còn lại chỉ chạy ở trang chương
    }
    waitFor(hasPlayerReady, 5000, function (ok) {
      if (ok) {
        install();
        if (document.getElementById('click-to-show')) watchLockedChapter();
      } else {
        WN.log('core', 'trang không có trình phát audio, bỏ qua');
        if (document.getElementById('click-to-show')) watchLockedChapter();
      }
    });
  };

  function hasPlayerReady() {
    return WN.audio() && typeof window.loadAudio === 'function' && typeof window.buildTTSMap === 'function' && window.jQuery;
  }

  function hasChapterContent() {
    var c = document.getElementById('chapter-c');
    return !!(c && (c.children.length > 0 || (c.textContent && c.textContent.trim().length > 0)));
  }

  function applyFetchedUnlockData(ch) {
    if (!ch || !ch.token) return false;
    var a = WN.audio();
    if (a) a.setAttribute('data-token', ch.token);
    if (ch.vars) {
      Object.keys(ch.vars).forEach(function (k) { window[k] = ch.vars[k]; });
    }
    return true;
  }

  function cleanupLockedWatcher() {
    watchingLocked = false;
    if (unlockObserver) {
      try { unlockObserver.disconnect(); } catch (e) { /* bỏ qua */ }
      unlockObserver = null;
    }
    if (onUnlockedListener) {
      document.removeEventListener('wn:chapter-unlocked', onUnlockedListener);
      onUnlockedListener = null;
    }
  }

  function finishUnlockCaseB() {
    var content = WN.content();
    if (content) {
      delete content.dataset.wnfixBuilt;
      delete content.dataset.wnfixHow;
      delete content.dataset.wnfixFor;
    }
    window.loaded = false;
    window.timelineData = [];
    window.ttsMap = [];
    window.currentActiveIndex = -1;
    if (typeof window.buildTTSMap === 'function') {
      try { window.buildTTSMap(); } catch (e) { WN.error('core', e); }
    }
    WN.emit('chapterchange', WN.chapter());
    if (installed && !document.getElementById('click-to-show')) cleanupLockedWatcher();
    refreshingUnlock = false;
  }

  // Lớp 3 (Harmony Protocol): khi chương khoá được mở khoá tại chỗ (bởi người dùng, trang hoặc script khác),
  // tự cài đặt audio/highlight hoặc nạp lại token và dựng lại map dòng.
  function refreshAfterUnlock() {
    if (refreshingUnlock) return;
    if (document.getElementById('click-to-show')) return;

    if (!installed) {
      if (!document.getElementById('chapter-c')) return;
      refreshingUnlock = true;
      waitFor(hasPlayerReady, 8000, function (ok) {
        if (!ok) {
          refreshingUnlock = false;
          WN.log('core', 'hết thời gian chờ trình phát sau mở khoá');
          return;
        }
        var finishCaseA = function () {
          install();
          if (installed && !document.getElementById('click-to-show')) cleanupLockedWatcher();
          refreshingUnlock = false;
        };
        if (WN.hasToken()) {
          finishCaseA();
          return;
        }
        WN.fetchChapter(location.href).then(function (ch) {
          applyFetchedUnlockData(ch);
          finishCaseA();
        }, function (e) {
          WN.warn('core', 'lấy token sau mở khoá lỗi', e);
          finishCaseA();
        });
      });
      return;
    }

    // Đã cài sẵn: tránh đụng vào phiên đang nghe nếu autonext đã chuyển chương hoặc audio đã nạp xong.
    var an = WN.modules && WN.modules.autonext;
    if (an && typeof an.state === 'function') {
      try {
        var st = an.state();
        if (st && (st.busy || st.swaps > 0)) {
          if (!document.getElementById('click-to-show')) cleanupLockedWatcher();
          return;
        }
      } catch (e) { /* bỏ qua */ }
    }
    if (WN.hasToken() && WN.isLoaded() && WN.map().length) {
      cleanupLockedWatcher();
      return;
    }

    refreshingUnlock = true;
    if (WN.hasToken()) {
      finishUnlockCaseB();
      return;
    }
    WN.fetchChapter(location.href).then(function (ch) {
      applyFetchedUnlockData(ch);
      finishUnlockCaseB();
    }, function (e) {
      WN.warn('core', 'lấy token sau mở khoá lỗi', e);
      finishUnlockCaseB();
    });
  }

  function watchLockedChapter() {
    if (watchingLocked) return;
    if (installed && !document.getElementById('click-to-show')) return;
    watchingLocked = true;

    onUnlockedListener = function () {
      refreshAfterUnlock();
    };
    document.addEventListener('wn:chapter-unlocked', onUnlockedListener);

    var root = document.body || document.documentElement;
    if (typeof MutationObserver === 'function' && root) {
      unlockObserver = new MutationObserver(function () {
        if (document.getElementById('click-to-show')) return;
        if (hasChapterContent()) refreshAfterUnlock();
      });
      unlockObserver.observe(root, { childList: true, subtree: true });
    }
  }

  function install() {
    if (installed) return;
    installed = true;
    var audio = WN.audio();
    wrapLoadAudio();
    // Đăng ký trước mọi module: sang chương khác thì bỏ lượt chờ nạp của chương cũ, để lần
    // ensureLoaded() sau gọi loadAudio với token mới thay vì đợi stream cũ.
    WN.on('chapterchange', function () {
      chapterGen++;
      loadingSince = 0;
      if (loadCancel) loadCancel(new Error('chapterchange'));
    });
    runModules(false);
    wrapBuildMap();
    ['timeupdate', 'seeked', 'emptied', 'loadedmetadata', 'durationchange'].forEach(function (ev) {
      audio.addEventListener(ev, function () {
        if (ev === 'loadedmetadata') loadingSince = 0;
        checkLine();
      });
    });
    requestAnimationFrame(tick);
    WN.log('core', 'v' + WN.version + ' đã cài' + (WN.app ? ' (trong app)' : ''));
    WN.emit('ready', {});
  }

  // Chạy init của các module anyPage (anyPage = true) hoặc module trang chương (false), theo thứ tự
  // trong src/meta.json, mỗi module trong try/catch riêng.
  function runModules(anyPage) {
    defs.forEach(function (d) {
      if (d.anyPage !== anyPage) return;
      var on = d.gate.some(function (k) { return WN.setting(k) !== false; });
      if (!on) {
        WN.log('core', 'tắt: ' + d.name);
        return;
      }
      try {
        WN.modules[d.name] = d.init(WN) || {};
        WN.log('core', 'bật: ' + d.name);
      } catch (e) {
        WN.error(d.name, e);
      }
    });
  }

  // Ghi lại lúc trang bắt đầu và xong nạp stream, để không gọi loadAudio chồng lên nhau.
  function wrapLoadAudio() {
    var orig = window.loadAudio;
    window.loadAudio = function (onReady) {
      loadingSince = Date.now();
      WN.emit('loadstart', {});
      return orig.call(this, function () {
        loadingSince = 0;
        WN.emit('streamready', {});
        if (typeof onReady === 'function') return onReady.apply(this, arguments);
      });
    };
  }

  // Bọc buildTTSMap đang dùng (của module highlight hoặc của trang) để báo 'mapbuilt'.
  function wrapBuildMap() {
    var orig = window.buildTTSMap;
    window.buildTTSMap = function () {
      var r = orig.apply(this, arguments);
      lastLine = -2;
      WN.emit('mapbuilt', { count: WN.lineCount() });
      checkLine();
      return r;
    };
  }

  /* ================= SỰ KIỆN ================= */

  WN.on = function (name, fn) {
    (listeners[name] = listeners[name] || []).push(fn);
    return function () { WN.off(name, fn); };
  };

  WN.off = function (name, fn) {
    var l = listeners[name];
    if (!l) return;
    var i = l.indexOf(fn);
    if (i >= 0) l.splice(i, 1);
  };

  WN.emit = function (name, data) {
    var l = (listeners[name] || []).slice();
    for (var i = 0; i < l.length; i++) {
      try {
        l[i](data || {});
      } catch (e) {
        // listener của 'error' ném lỗi thì chỉ ghi log, không gọi WN.error (tránh đệ quy vô hạn)
        if (name === 'error') record('error', 'event:error', [e]);
        else WN.error('event:' + name, e);
      }
    }
  };

  // fn({audio, playing, t, line}) được gọi mỗi khung hình (requestAnimationFrame) khi trang đang hiện.
  WN.onFrame = function (fn) {
    frameFns.push(fn);
    return function () {
      var i = frameFns.indexOf(fn);
      if (i >= 0) frameFns.splice(i, 1);
    };
  };

  function tick() {
    requestAnimationFrame(tick);
    var a = WN.audio();
    if (!a) return;
    checkLine();
    var info = { audio: a, playing: !a.paused && !a.ended, t: a.currentTime, line: lastLine };
    for (var i = 0; i < frameFns.length; i++) {
      try {
        frameFns[i](info);
      } catch (e) {
        WN.error('frame', e);
        frameFns.splice(i--, 1);
      }
    }
  }

  // Báo 'line' khi dòng đang đọc đổi. index = -1 khi audio chưa nạp.
  function checkLine() {
    var i = WN.isLoaded() ? WN.currentLine() : -1;
    if (i === lastLine) return;
    var prev = lastLine;
    lastLine = i;
    WN.emit('line', { index: i, prev: prev, count: WN.lineCount() });
  }

  /* ================= CÀI ĐẶT ================= */

  function readStoredSettings() {
    try {
      var raw = localStorage.getItem(SETTINGS_KEY);
      var o = raw ? JSON.parse(raw) : null;
      return o && typeof o === 'object' ? o : {};
    } catch (e) {
      return {};
    }
  }

  function validSetting(item, v) {
    if (v === undefined || v === null) return false;
    if (!item) return true;
    if (item.type === 'bool') return typeof v === 'boolean';
    if (item.type === 'int' || item.type === 'number') {
      if (typeof v !== 'number' || !isFinite(v)) return false;
      if (item.type === 'int' && Math.round(v) !== v) return false;
      if (typeof item.min === 'number' && v < item.min) return false;
      if (typeof item.max === 'number' && v > item.max) return false;
      return true;
    }
    if (item.type === 'enum') {
      return (item.options || []).some(function (o) { return o.value === v; });
    }
    if (item.type === 'string') return typeof v === 'string';
    return true;
  }

  // Thứ tự: window.WNApp.settings (trong app) -> localStorage['wnfix.settings'] -> mặc định trong
  // settings/*.json. Giá trị sai kiểu hoặc ngoài khoảng thì bỏ qua, xét nguồn tiếp theo.
  WN.setting = function (key) {
    var item = schemaByKey[key];
    var app = window.WNApp && window.WNApp.settings;
    var sources = [app && typeof app === 'object' ? app : null, stored];
    for (var i = 0; i < sources.length; i++) {
      var s = sources[i];
      if (s && Object.prototype.hasOwnProperty.call(s, key) && validSetting(item, s[key])) return s[key];
    }
    return item ? item.default : undefined;
  };

  // Ghi vào localStorage (dùng trên trình duyệt, ví dụ gõ trong console). Có tác dụng từ lần tải trang sau.
  WN.setSetting = function (key, value) {
    stored = readStoredSettings();
    if (value === undefined) delete stored[key];
    else stored[key] = value;
    WN.store.set(SETTINGS_KEY, stored);
  };

  /* ================= LƯU TRỮ, LOG ================= */

  WN.store = {
    get: function (key, def) {
      try {
        var raw = localStorage.getItem(key);
        return raw == null ? def : JSON.parse(raw);
      } catch (e) {
        return def;
      }
    },
    set: function (key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
        return true;
      } catch (e) {
        WN.warn('store', 'ghi lỗi', key, e);
        return false;
      }
    },
    remove: function (key) {
      try { localStorage.removeItem(key); } catch (e) { /* bỏ qua */ }
    }
  };

  function record(level, tag, args) {
    var parts = Array.prototype.slice.call(args);
    var text = parts.map(function (x) {
      if (x instanceof Error) return x.name + ': ' + x.message;
      if (typeof x === 'object') {
        try { return JSON.stringify(x); } catch (e) { return String(x); }
      }
      return String(x);
    }).join(' ');
    logs.push({ t: Date.now(), level: level, tag: tag, msg: text });
    if (logs.length > 300) logs.shift();
    var c = level === 'info' ? console.info : console.warn;
    c.apply(console, ['[' + TAG + ':' + tag + ']'].concat(parts));
  }

  WN.log = function (tag) { record('info', tag, Array.prototype.slice.call(arguments, 1)); };
  WN.warn = function (tag) { record('warn', tag, Array.prototype.slice.call(arguments, 1)); };
  WN.error = function (tag, err) {
    errors.push({ t: Date.now(), tag: tag, msg: err && err.stack ? String(err.stack) : String(err) });
    if (errors.length > 50) errors.shift();
    record('error', tag, Array.prototype.slice.call(arguments, 1));
    WN.emit('error', { tag: tag, error: err });
  };

  /* ================= TRANG, CHƯƠNG ================= */

  WN.audio = function () { return document.getElementById('audio1'); };
  WN.content = function () { return document.getElementById('chapter-c'); };

  // Thông tin chương đang mở. Biến của trang: var story_id = 110,sname = '...',slug = '...',cnumber=2,chap_id=113270;
  WN.chapter = function () {
    var el = document.querySelector('.reader__chapter');
    var title = el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
    if (!title) title = String(document.title || '').split(' - ')[0].trim();
    var og = document.querySelector('meta[property="og:image"]');
    return {
      storyId: toNum(window.story_id),
      story: typeof window.sname === 'string' ? window.sname : '',
      slug: typeof window.slug === 'string' ? window.slug : '',
      number: toNum(window.cnumber),
      chapId: toNum(window.chap_id),
      title: title,
      url: location.href,
      cover: og && og.content ? og.content : ''
    };
  };

  // Link chương trước/sau ('prev' | 'next'), null nếu không có.
  WN.navUrl = function (rel) {
    var a = document.querySelector('.reader__actions a[rel="' + rel + '"]');
    if (!a || a.hasAttribute('disabled')) return null;
    var href = a.getAttribute('href');
    if (!href || /^javascript:/i.test(href)) return null;
    return new URL(href, location.href).href;
  };

  // Công tắc "Tự chuyển chương" của trang.
  WN.autonextOn = function () {
    var b = document.getElementById('autonext');
    return !!b && b.getAttribute('aria-pressed') === 'true';
  };

  // Module autonext đăng ký fn(dir, opts) để chuyển chương liền mạch; không có thì tải trang chương đó.
  WN.setNavigator = function (fn) { navigator_ = fn; };

  // dir: 'next' | 'prev'. opts.autoplay: phát luôn sau khi chuyển (mặc định: nếu đang phát).
  WN.go = function (dir, opts) {
    if (navigator_) return navigator_(dir, opts || {});
    var url = WN.navUrl(dir);
    if (!url) {
      WN.notify(dir === 'next' ? 'Đã hết chương.' : 'Không có chương trước.');
      return false;
    }
    if (!WN.autonextOn()) {
      location.href = url;
      return true;
    }
    // "Auto play & next" bật: trang chương VIP chưa mở khoá vừa tải sẽ tự bật mở khoá (tự mua),
    // nên chỉ chuyển khi chương đó đã nghe được.
    WN.fetchChapter(url).then(function (ch) {
      if (ch.token) location.href = url;
      else WN.notify('Chương đó chưa nghe được (có thể là chương VIP chưa mở khoá). Đã dừng, không tự mua.', 'error');
    }, function (e) {
      WN.warn('core', 'tải chương lỗi', e);
    });
    return true;
  };

  // Tải trang chương (có cookie), trả {url, doc, title, token, hasContent, vars}.
  // token = null khi chương chưa nghe được (chưa mở khoá, chưa đăng nhập...).
  // Quá timeoutMs (mặc định 20 giây, mạng di động có thể treo) thì huỷ và báo lỗi.
  WN.fetchChapter = function (url, timeoutMs) {
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || LOAD_TIMEOUT) : 0;
    var opts = { credentials: 'include' };
    if (ctrl) opts.signal = ctrl.signal;
    return fetch(url, opts).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text().then(function (html) {
        clearTimeout(timer);
        var doc = new DOMParser().parseFromString(html, 'text/html');
        var a = doc.getElementById('audio1');
        var token = a && a.getAttribute('data-token');
        return {
          url: res.url || url,
          doc: doc,
          title: doc.title,
          token: token && token !== 'false' ? token : null,
          hasContent: !!doc.getElementById('chapter-c'),
          vars: WN.readPageVars(doc)
        };
      });
    }).catch(function (e) {
      clearTimeout(timer);
      throw e;
    });
  };

  WN.readPageVars = function (doc) {
    var vars = {};
    var scripts = doc.querySelectorAll('script:not([src])');
    for (var i = 0; i < scripts.length; i++) {
      var s = scripts[i].textContent;
      if (!/chap_id\s*=/.test(s)) continue;
      var re = /\b(story_id|sname|slug|cnumber|chap_id)\s*=\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|-?\d+)/g;
      var m;
      while ((m = re.exec(s))) {
        vars[m[1]] = /^-?\d+$/.test(m[2]) ? +m[2] : m[2].slice(1, -1).replace(/\\(.)/g, '$1');
      }
      break;
    }
    return vars;
  };

  /* ================= DÒNG <-> THỜI GIAN ================= */

  // window.ttsMap: [{el, start, end}] (giây), theo thứ tự dòng.
  WN.map = function () {
    var m = window.ttsMap;
    return Array.isArray(m) ? m : [];
  };

  WN.lineCount = function () { return WN.map().length; };

  // Dòng chứa giây t (tìm nhị phân). Trước dòng đầu -> 0, sau dòng cuối -> dòng cuối, map rỗng -> -1.
  WN.lineAt = function (t, map) {
    map = map || WN.map();
    var n = map.length;
    if (!n) return -1;
    if (!(t > map[0].start)) return 0;
    if (t >= map[n - 1].end) return n - 1;
    var lo = 0;
    var hi = n - 1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (map[mid].end <= t) lo = mid + 1;
      else if (map[mid].start > t) hi = mid - 1;
      else return mid;
    }
    return Math.max(0, Math.min(n - 1, lo));
  };

  // Dòng ứng với giây hiện tại của audio (-1 nếu chưa có map). Không xét audio đã nạp hay chưa.
  WN.currentLine = function () {
    var a = WN.audio();
    return WN.lineAt(a ? a.currentTime : 0);
  };

  // Các phần tử dòng. Chưa có map (audio chưa nạp) thì dựng trước bằng buildTTSMap của trang/module
  // highlight; khi audio nạp xong map được dựng lại theo timeline thật (số dòng có thể đổi).
  WN.lines = function () {
    if (!WN.map().length && typeof window.buildTTSMap === 'function') {
      try {
        window.buildTTSMap();
      } catch (e) {
        WN.error('core', e);
      }
    }
    return WN.map().map(function (m) { return m.el; });
  };

  // Chỉ số dòng chứa node (phần tử hoặc text node), -1 nếu không thuộc dòng nào.
  WN.lineOf = function (node) {
    if (!node) return -1;
    var map = WN.map();
    for (var i = 0; i < map.length; i++) {
      var el = map[i].el;
      if (el && (el === node || el.contains(node))) return i;
    }
    return -1;
  };

  /* ================= AUDIO ================= */

  WN.hasToken = function () {
    var a = WN.audio();
    var t = a && a.getAttribute('data-token');
    return !!t && t !== 'false';
  };

  // Stream của chương hiện tại đã nạp và có thời lượng.
  WN.isLoaded = function () {
    var a = WN.audio();
    return !!(window.loaded && a && a.readyState >= 1 && isFinite(a.duration) && a.duration > 0);
  };

  // Trang đang nạp stream (loadAudio chưa xong).
  WN.isLoading = function () {
    return loadingSince > 0 && Date.now() - loadingSince < LOAD_TIMEOUT;
  };

  // Promise xong khi audio đã nạp (gọi loadAudio của trang nếu cần, không phát).
  // Lỗi: Error('notoken') chương chưa nghe được, Error('timeout'), Error('noaudio').
  WN.ensureLoaded = function (timeoutMs) {
    if (WN.isLoaded()) return Promise.resolve();
    if (loadWait) return loadWait;
    var a = WN.audio();
    if (!a || typeof window.loadAudio !== 'function') return Promise.reject(new Error('noaudio'));
    if (!WN.hasToken()) return Promise.reject(new Error('notoken'));
    loadWait = new Promise(function (resolve, reject) {
      var done = false;
      var timer = setTimeout(function () {
        loadingSince = 0; // lượt nạp treo: lần sau gọi loadAudio lại
        finish(new Error('timeout'));
      }, timeoutMs || LOAD_TIMEOUT);
      function check() {
        // để handler loadedmetadata của trang (dựng map) chạy trước
        if (WN.isLoaded()) setTimeout(function () { finish(null); }, 0);
      }
      function finish(err) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        a.removeEventListener('loadedmetadata', check);
        a.removeEventListener('durationchange', check);
        loadWait = null;
        loadCancel = null;
        if (err) reject(err);
        else resolve();
      }
      loadCancel = finish;
      a.addEventListener('loadedmetadata', check);
      a.addEventListener('durationchange', check);
      if (!WN.isLoading()) window.loadAudio(check);
      check();
    });
    return loadWait;
  };

  // Tốc độ đang chọn ở #speed của trang (hoặc localStorage.tts_speed), mặc định 1.
  WN.speed = function () {
    var v = NaN;
    var el = document.getElementById('speed');
    if (el) v = parseFloat(el.value);
    if (!(v > 0)) {
      try { v = parseFloat(localStorage.getItem('tts_speed')); } catch (e) { v = NaN; }
    }
    return v > 0 ? v : 1;
  };

  // Nạp nếu cần rồi phát. Promise<boolean>, không bao giờ reject. Tự báo khi bị chặn tự phát.
  WN.play = function () {
    var a = WN.audio();
    return WN.ensureLoaded().then(function () {
      a.playbackRate = WN.speed();
      return a.play();
    }).then(function () {
      WN.updatePlayButton();
      return true;
    }, function (err) {
      WN.updatePlayButton();
      if (err && err.name === 'NotAllowedError') WN.notify('Trình duyệt chặn tự phát. Bấm ▶ để nghe tiếp.');
      else if (err && err.message === 'notoken') WN.notify('Chương này chưa nghe được (cần đăng nhập hội viên hoặc chương chưa mở khoá).');
      else WN.warn('core', 'phát lỗi', err);
      return false;
    });
  };

  WN.pause = function () {
    var a = WN.audio();
    if (a && !a.paused) a.pause();
    WN.updatePlayButton();
  };

  // Tua tới giây t (chỉ khi đã nạp). Trả true nếu tua được.
  WN.seek = function (t) {
    var a = WN.audio();
    if (!WN.isLoaded() || !(t >= 0)) return false;
    a.currentTime = Math.min(t, Math.max(0, a.duration - 0.25));
    return true;
  };

  // Tua tới đầu một dòng. target: chỉ số dòng, hoặc một node nằm trong dòng.
  // opts.play: phát sau khi tua. opts.user: người dùng chọn dòng (báo 'userseek').
  // Nạp audio nếu cần; giữ một text node của dòng để tìm lại dòng sau khi map được dựng lại.
  // Promise<boolean>, không bao giờ reject.
  WN.seekToLine = function (target, opts) {
    opts = opts || {};
    var index = typeof target === 'number' ? target : WN.lineOf(target);
    var m = WN.map()[index];
    var anchor = firstText(m && m.el) || (target && target.nodeType ? target : null);
    var gen = ++seekGen;
    var chapter = chapterGen;
    // Báo ngay (trước khi nạp) để resume huỷ khôi phục, follow theo dõi lại...
    if (opts.user) WN.emit('userseek', { index: index });
    return WN.ensureLoaded().then(function () {
      // Có lần tua mới hơn, hoặc đã sang chương khác trong lúc nạp: bỏ lần này.
      if (gen !== seekGen || chapter !== chapterGen) return false;
      var map = WN.map();
      var i = anchor && anchor.isConnected ? WN.lineOf(anchor) : -1;
      if (i < 0) i = index;
      if (!(i >= 0 && i < map.length)) return false;
      WN.seek(map[i].start + 0.01);
      checkLine();
      if (opts.play && WN.audio().paused) return WN.play();
      return true;
    }, function (err) {
      if (err && err.message === 'notoken') WN.notify('Chương này chưa nghe được (cần đăng nhập hội viên hoặc chương chưa mở khoá).');
      else if (!(err && err.message === 'chapterchange')) WN.warn('core', 'tua tới dòng lỗi', err);
      return false;
    });
  };

  WN.updatePlayButton = function () {
    if (typeof window.updatePlayButton === 'function') {
      try { window.updatePlayButton(); } catch (e) { /* bỏ qua */ }
    }
  };

  /* ================= CUỘN, GIAO DIỆN ================= */

  // Vị trí dòng đang đọc khi tự cuộn, tính từ trên xuống (0..1).
  WN.followPosition = function () {
    var p = WN.setting('follow.position');
    return (typeof p === 'number' ? p : 33) / 100;
  };

  // Mọi lần script tự cuộn trang đi qua đây, để module khác phân biệt với người dùng cuộn
  // (sự kiện 'scroll' không cho biết ai cuộn).
  WN.scrollTo = function (y, smooth) {
    var max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    y = Math.max(0, Math.min(max, y));
    autoScrollUntil = Date.now() + (smooth ? 1000 : 150);
    window.scrollTo({ top: y, behavior: smooth ? 'smooth' : 'auto' });
  };

  // Đang có cuộn do script gây ra (trong 150 ms sau WN.scrollTo, hoặc 1 giây nếu cuộn mượt).
  WN.isAutoScrolling = function () {
    return Date.now() < autoScrollUntil;
  };

  // Cuộn để dòng i nằm ở vị trí followPosition() của màn hình.
  WN.scrollToLine = function (i, smooth) {
    var m = WN.map()[i];
    if (!m || !m.el) return false;
    var r = m.el.getBoundingClientRect();
    WN.scrollTo(r.top + window.pageYOffset - window.innerHeight * WN.followPosition(), smooth);
    return true;
  };

  // Thẻ <style> riêng của module (gọi lại thì thay nội dung).
  WN.css = function (id, text) {
    var elId = 'wnfix-css-' + id;
    var s = document.getElementById(elId);
    if (!s) {
      s = document.createElement('style');
      s.id = elId;
      (document.head || document.documentElement).appendChild(s);
    }
    s.textContent = text;
    return s;
  };

  // Tạo phần tử giao diện của script (có thuộc tính data-wnfix-ui).
  WN.el = function (tag, className, text) {
    var e = document.createElement(tag);
    e.setAttribute('data-wnfix-ui', '');
    if (className) e.className = className;
    if (text != null) e.textContent = text;
    return e;
  };

  // node thuộc giao diện của script?
  WN.isUi = function (node) {
    var e = node && (node.nodeType === 1 ? node : node.parentElement);
    return !!(e && e.closest && e.closest('[data-wnfix-ui]'));
  };

  // Báo ngắn bằng toast của trang. type: 'success' | 'warning' | 'error' (mặc định 'warning').
  WN.notify = function (msg, type) {
    WN.log('notify', msg);
    if (typeof window.toast === 'function') {
      try {
        window.toast(type || 'warning', msg);
        return;
      } catch (e) { /* dùng hộp báo riêng bên dưới */ }
    }
    var box = WN.el('div', null, msg);
    box.style.cssText = 'position:fixed;left:16px;right:16px;bottom:16px;z-index:2147483647;padding:12px 16px;border-radius:8px;background:#222;color:#fff;font:14px/1.4 sans-serif;text-align:center';
    document.body.appendChild(box);
    setTimeout(function () { box.remove(); }, 6000);
  };

  /* ================= TIỆN ÍCH ================= */

  function toNum(v) {
    var n = typeof v === 'number' ? v : parseInt(v, 10);
    return isFinite(n) ? n : null;
  }

  function firstText(el) {
    if (!el) return null;
    var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
    var n;
    while ((n = w.nextNode())) {
      if (n.textContent.trim()) return n;
    }
    return null;
  }

  function waitFor(cond, timeout, done) {
    var t0 = Date.now();
    (function poll() {
      var ok = false;
      try { ok = !!cond(); } catch (e) { ok = false; }
      if (ok) return done(true);
      if (Date.now() - t0 > timeout) return done(false);
      setTimeout(poll, 100);
    })();
  }
  WN.waitFor = waitFor;

  return WN;
})();
