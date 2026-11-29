// ==UserScript==
// @name        Nghe Truyện: audio webnovel.vn
// @namespace   io.github.cozycode890.nghetruyen
// @version     0.2.0
// @description Sửa trình phát audio của webnovel.vn: chuyển chương liền mạch, tô sáng đúng dòng, tự cuộn, chạm dòng để nghe, menu tốc độ, nhớ vị trí, điều khiển trên màn hình khoá.
// @homepageURL https://github.com/CozyCode890/webnovel-scripts
// @supportURL  https://github.com/CozyCode890/webnovel-scripts/issues
// @updateURL   https://raw.githubusercontent.com/CozyCode890/webnovel-scripts/main/scripts/webnovel-audio.user.js
// @downloadURL https://raw.githubusercontent.com/CozyCode890/webnovel-scripts/main/scripts/webnovel-audio.user.js
// @match       https://webnovel.vn/*
// @run-at      document-end
// @grant       none
// @inject-into page
// @noframes
// ==/UserScript==

/* File sinh ra bằng tools/build.py từ src/. Sửa ở src/ rồi build lại, đừng sửa file này. */
(function () {
  'use strict';

  var WN_META = {"id": "webnovel-audio", "version": "0.2.0", "minApp": 1};
  var WN_SETTINGS = {"schema": 1, "id": "webnovel-audio", "items": [{"key": "autonext.enabled", "type": "bool", "default": true, "label": "Chuyển chương liền mạch", "help": "Hết chương thì phát tiếp chương sau ngay trên trang, không tải lại trang (cần bật \"Tự chuyển chương\" của trang). Nút Trước/Tiếp cũng chuyển như vậy. Chương chưa mở khoá thì dừng và báo, không tự mua."}, {"key": "highlight.enabled", "type": "bool", "default": true, "label": "Tô sáng đúng dòng đang đọc", "help": "Sửa lỗi tô sáng chạy trước giọng đọc một dòng."}, {"key": "recover.enabled", "type": "bool", "default": true, "label": "Tự nạp lại khi audio bị đứng", "help": "Audio đang phát mà không chạy tiếp thì nạp lại đúng chỗ đó, lấy token mới nếu cần."}, {"key": "recover.stallSeconds", "type": "int", "default": 10, "min": 5, "max": 60, "unit": "giây", "label": "Coi là bị đứng sau", "parent": "recover.enabled"}, {"key": "recover.rewind", "type": "bool", "default": true, "label": "Nghe lại từ đầu câu sau khi dừng", "help": "Bấm phát lại sau khi bị ngắt hoặc dừng lâu thì đọc lại từ đầu dòng đang đọc."}, {"key": "recover.rewindAfterSeconds", "type": "int", "default": 5, "min": 1, "max": 600, "unit": "giây", "label": "Dừng lâu hơn", "parent": "recover.rewind"}, {"key": "tapToListen.enabled", "type": "bool", "default": true, "label": "Chạm giữ dòng để nghe từ dòng đó", "help": "Chạm giữ ngắn vào một dòng thì audio nhảy tới đầu dòng đó."}, {"key": "tapToListen.holdMs", "type": "int", "default": 100, "min": 50, "max": 600, "unit": "ms", "label": "Thời gian chạm giữ", "parent": "tapToListen.enabled"}, {"key": "follow.enabled", "type": "bool", "default": true, "label": "Tự cuộn theo dòng đang đọc", "help": "Tự cuộn tay thì ngừng tự cuộn và hiện nút \"Về dòng đang đọc\"."}, {"key": "follow.position", "type": "int", "default": 33, "min": 10, "max": 60, "unit": "%", "label": "Vị trí dòng đang đọc (tính từ trên xuống)", "parent": "follow.enabled"}, {"key": "speed.enabled", "type": "bool", "default": true, "label": "Menu tốc độ kiểu YouTube", "help": "Số to, nút −/+, thanh kéo 0.5x–2.5x, nút chọn nhanh. Một tốc độ cho mọi truyện."}, {"key": "resume.enabled", "type": "bool", "default": true, "label": "Nhớ vị trí đang nghe", "help": "Mỗi truyện nhớ chương, giây và dòng đang nghe. Mở lại đúng chương thì cuộn tới dòng đó, bấm Phát là nghe tiếp."}, {"key": "mediasession.enabled", "type": "bool", "default": true, "label": "Điều khiển trên màn hình khoá (trong trình duyệt)", "help": "Hiện tên chương, tên truyện, Dòng x/y và ảnh bìa trên màn hình khoá và thông báo, có nút Phát/Dừng, Chương trước, Chương sau. Trong app Nghe Truyện thì app tự làm phần này."}]};

  /* ---------- src/core.js ---------- */
  /*
   * core.js: lõi dùng chung cho mọi tính năng (đọc trang, map dòng <-> thời gian, trạng thái audio,
   * cài đặt, sự kiện). tools/build.py ghép file này với các module trong một hàm bao:
   *
   *   (function () { 'use strict'; var WN_META = {...}; var WN_SETTINGS = {...};
   *     <core.js> <các module> WN.start(); })();
   *
   * Mỗi module gọi WN.define(tên, init): init(WN) chạy một lần khi trang chương đã có trình phát,
   * theo thứ tự trong src/meta.json, và chỉ khi cài đặt "<tên>.enabled" bật (xem settings/*.json).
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
    var lastLine = -2;
    var loadingSince = 0;
    var loadWait = null;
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
    WN.define = function (name, init, opts) {
      defs.push({ name: name, init: init, gate: (opts && opts.gate) || [name + '.enabled'] });
    };

    WN.start = function () {
      if (started) return;
      started = true;
      if (window.__wnfix || window.__wnaudio) {
        console.warn('[' + TAG + '] đã có một bản script khác đang chạy (tắt bản cũ "Webnovel Audio Fix"), bỏ qua');
        return;
      }
      if (!document.getElementById('chapter-c')) return; // chỉ chạy ở trang chương
      window.__wnfix = window.__wnaudio = WN;
      WN.app = window.WNApp || null;
      waitFor(function () {
        return WN.audio() && typeof window.loadAudio === 'function' && typeof window.buildTTSMap === 'function' && window.jQuery;
      }, 5000, function (ok) {
        if (ok) install();
        else WN.log('core', 'trang không có trình phát audio, bỏ qua');
      });
    };

    function install() {
      if (installed) return;
      installed = true;
      var audio = WN.audio();
      wrapLoadAudio();
      defs.forEach(function (d) {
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
          WN.error('event:' + name, e);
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
      location.href = url;
      return true;
    };

    // Tải trang chương (có cookie), trả {url, doc, title, token, hasContent, vars}.
    // token = null khi chương chưa nghe được (chưa mở khoá, chưa đăng nhập...).
    WN.fetchChapter = function (url) {
      return fetch(url, { credentials: 'include' }).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.text().then(function (html) {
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
        var timer = setTimeout(function () { finish(new Error('timeout')); }, timeoutMs || LOAD_TIMEOUT);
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
          if (err) reject(err);
          else resolve();
        }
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
      return WN.ensureLoaded().then(function () {
        var map = WN.map();
        var i = anchor && anchor.isConnected ? WN.lineOf(anchor) : -1;
        if (i < 0) i = index;
        if (!(i >= 0 && i < map.length)) return false;
        WN.audio().currentTime = map[i].start + 0.01;
        if (opts.user) WN.emit('userseek', { index: i });
        checkLine();
        if (opts.play && WN.audio().paused) return WN.play();
        return true;
      }, function (err) {
        if (err && err.message === 'notoken') WN.notify('Chương này chưa nghe được (cần đăng nhập hội viên hoặc chương chưa mở khoá).');
        else WN.warn('core', 'tua tới dòng lỗi', err);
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

  /* ---------- src/highlight.js ---------- */
  /*
   * highlight.js: tô sáng đúng dòng đang đọc (từ webnovel-audio-fix.user.js 0.1.0).
   *
   * Lỗi của trang: server trả timeline gồm thời lượng (ms) của từng dòng. Trang chia nội dung thành dòng
   * bằng cách cắt ở hai <br> liên tiếp, nhưng banner quảng cáo truyện (div.bastorypush) chèn vào giữa
   * nội dung thay cho một <br>. Bộ chia của trang gặp thẻ div thì đặt lại bộ đếm <br>, nên gộp hai dòng
   * làm một; từ chỗ banner trở đi tô sáng luôn đi trước một dòng.
   * Ở đây: coi mọi thẻ khối là ranh giới dòng, chọn cách chia có số dòng khớp với timeline, không dựng
   * lại lồng nhau khi đổi cỡ chữ, và tô sáng theo sự kiện 'line' của lõi (mỗi khung hình khi trang
   * hiện, theo timeupdate khi tắt màn hình) thay vì chỉ theo timeupdate.
   *
   * Dựng dòng trước khi audio nạp (WN.lines()) được: khi đó chưa có timeline nên chia kiểu "coarse";
   * lúc có timeline mà số dòng không khớp thì gỡ ra chia lại.
   */
  WN.define('highlight', function (WN) {
    var INLINE = { A: 1, ABBR: 1, B: 1, CITE: 1, CODE: 1, EM: 1, FONT: 1, I: 1, MARK: 1, Q: 1, S: 1, SMALL: 1, SPAN: 1, STRONG: 1, SUB: 1, SUP: 1, TIME: 1, U: 1 };
    var origBuild = window.buildTTSMap;
    var api = { last: null };

    // tts.js gọi buildTTSMap() bằng tên trần, nên gán lại ở đây là các lời gọi của trang dùng bản này.
    window.buildTTSMap = function () {
      try {
        buildMap();
      } catch (e) {
        WN.warn('highlight', 'dựng map lỗi, dùng bản gốc của trang', e);
        origBuild();
      }
    };
    var audio = WN.audio();
    if (audio.readyState >= 1 && WN.map().length) window.buildTTSMap();

    WN.on('line', function (e) { setActive(e.index); });

    return api;

    function buildMap() {
      var content = WN.content();
      if (!content) return;
      var tl = Array.isArray(window.timelineData)
        ? window.timelineData.map(function (v) { return Math.max(0, parseInt(v, 10) || 0); })
        : [];

      clearActive();
      window.currentActiveIndex = -1;

      var lines, how;
      if (document.querySelector('.unlock__switch--wrapper')) {
        // Chương VIP: nội dung là các span[data-banquyen] sắp lại bằng CSS order; giữ cách lấy dòng
        // của trang, chỉ tính lại thời gian.
        origBuild();
        lines = WN.map().map(function (m) { return m.el; });
        how = 'vip';
      } else {
        var r = buildNormalLines(content, tl.length);
        lines = r.lines;
        how = r.how;
      }

      var a = WN.audio();
      var map = computeTimes(lines, tl, a && a.duration);
      window.ttsMap = map.items;
      api.last = { how: how, lines: lines.length, timeline: tl.length, timing: map.mode, scale: +map.scale.toFixed(4) };
      if (tl.length && lines.length !== tl.length) WN.warn('highlight', 'số dòng không khớp timeline, chia theo độ dài chữ', api.last);
      else WN.log('highlight', 'map', api.last);
    }

    function buildNormalLines(content, expected) {
      if (content.dataset.wnfixBuilt === '1') {
        var built = content.querySelectorAll('[data-wnfix-line]');
        var reuse = built.length && (!expected || built.length === expected || content.dataset.wnfixFor === String(expected));
        if (reuse) return { lines: slice(built), how: content.dataset.wnfixHow || 'cached' };
        unwrapOwnLines(content);
      }
      unwrapPageLines(content);

      var coarse = groupNodes(content, false);
      var fine = groupNodes(content, true);
      var groups, how;
      if (!expected || coarse.length === expected) {
        groups = coarse;
        how = 'coarse';
      } else if (fine.length === expected) {
        groups = fine;
        how = 'fine';
      } else {
        var useFine = Math.abs(fine.length - expected) < Math.abs(coarse.length - expected);
        groups = useFine ? fine : coarse;
        how = (useFine ? 'fine' : 'coarse') + '-mismatch';
      }

      var lines = groups.map(wrapGroup);
      content.dataset.wnfixBuilt = '1';
      content.dataset.wnfixHow = how;
      content.dataset.wnfixFor = String(expected || 0);
      return { lines: lines, how: how };
    }

    // Gỡ các dòng script đã dựng (để chia lại khi có timeline).
    function unwrapOwnLines(content) {
      slice(content.querySelectorAll('[data-wnfix-line]')).reverse().forEach(function (el) {
        el.classList.remove('tts-line', 'tts-active');
        el.removeAttribute('data-i');
        el.removeAttribute('data-wnfix-line');
        if (el.hasAttribute('data-wnfix-wrap')) el.replaceWith.apply(el, slice(el.childNodes));
      });
      delete content.dataset.wnfixBuilt;
      delete content.dataset.wnfixHow;
      delete content.dataset.wnfixFor;
    }

    // Gỡ các span.tts-line mà bản gốc của trang đã dựng (nếu có), trả nội dung về như cũ.
    function unwrapPageLines(content) {
      slice(content.querySelectorAll('span.tts-line')).reverse().forEach(function (sp) {
        sp.replaceWith.apply(sp, slice(sp.childNodes));
      });
    }

    // Chia các node con của nội dung thành từng dòng mà không sửa DOM.
    // fine = true: mỗi <br> là một ranh giới. fine = false: cần hai <br> liền nhau (cách của trang).
    // Thẻ khối (banner, quảng cáo...) luôn là ranh giới và nằm ngoài dòng.
    function groupNodes(content, fine) {
      var groups = [];
      var cur = [];
      var pending = [];
      var br = 0;

      function add(n) {
        if (cur.length) cur = cur.concat(pending);
        pending = [];
        cur.push(n);
        br = 0;
      }
      function flush() {
        if (cur.length) groups.push(cur);
        cur = [];
        pending = [];
        br = 0;
      }

      Array.prototype.forEach.call(content.childNodes, function (n) {
        if (n.nodeType === 3) {
          if (n.textContent.trim()) add(n);
          else if (cur.length) pending.push(n);
          return;
        }
        if (n.nodeType !== 1) return;
        var tag = n.tagName;
        if (tag === 'BR') {
          if (!cur.length) return;
          br++;
          if (fine || br >= 2) flush();
          else pending.push(n);
          return;
        }
        if (INLINE[tag]) {
          if (n.textContent.trim()) add(n);
          else if (cur.length) pending.push(n);
          return;
        }
        flush();
        if (tag === 'P' && n.textContent.trim()) groups.push([n]);
      });
      flush();
      return groups;
    }

    function wrapGroup(g, i) {
      var el;
      if (g.length === 1 && g[0].nodeType === 1 && g[0].tagName === 'P') {
        el = g[0];
      } else {
        el = document.createElement('span');
        el.setAttribute('data-wnfix-wrap', '');
        g[0].parentNode.insertBefore(el, g[0]);
        g.forEach(function (n) { el.appendChild(n); });
      }
      el.classList.add('tts-line');
      el.setAttribute('data-i', String(i));
      el.setAttribute('data-wnfix-line', '');
      return el;
    }

    function computeTimes(lines, tl, duration) {
      var n = lines.length;
      var durs, mode;
      if (n && tl.length === n) {
        durs = tl.map(function (ms) { return ms / 1000; });
        mode = 'timeline';
      } else {
        // Không khớp timeline: chia thời lượng audio theo số ký tự của từng dòng.
        durs = lines.map(function (el) { return Math.max(1, el.textContent.trim().length) * 0.055; });
        mode = 'chars';
      }
      var sum = durs.reduce(function (a, b) { return a + b; }, 0);
      var scale = 1;
      if (isFinite(duration) && duration > 0 && sum > 0) {
        var r = duration / sum;
        if (mode === 'chars' || (r > 0.9 && r < 1.1)) scale = r;
      }
      var items = [];
      var t = 0;
      for (var i = 0; i < n; i++) {
        var d = durs[i] * scale;
        items.push({ el: lines[i], start: t, end: t + d });
        t += d;
      }
      return { items: items, mode: mode, scale: scale };
    }

    function setActive(idx) {
      var map = WN.map();
      var item = idx >= 0 ? map[idx] : null;
      if (item && idx === window.currentActiveIndex && item.el.classList.contains('tts-active')) return;
      clearActive();
      window.currentActiveIndex = item ? idx : -1;
      if (item) item.el.classList.add('tts-active');
    }

    function clearActive() {
      var act = document.querySelectorAll('#chapter-c .tts-active');
      for (var i = 0; i < act.length; i++) act[i].classList.remove('tts-active');
    }

    function slice(list) {
      return Array.prototype.slice.call(list);
    }
  });

  /* ---------- src/autonext.js ---------- */
  /*
   * autonext.js: chuyển chương liền mạch (từ webnovel-audio-fix.user.js 0.1.0).
   *
   * Lỗi của trang: khi hết chương trang bấm link chương sau, cả trang tải lại, rồi trang mới tự gọi
   * play() mà không có thao tác người dùng nên trình duyệt chặn, nhất là khi tắt màn hình.
   * Ở đây: tải ngầm trang chương sau (khoảng 60 giây trước khi hết), thay tiêu đề, nội dung, link
   * trước/sau và token audio ngay trên trang đang mở, đổi URL bằng history.pushState rồi phát tiếp
   * trên chính thẻ <audio> cũ. Nút Trước/Tiếp của bảng audio và WN.go() (màn hình khoá) cũng đi đường này.
   * Chương sau chưa có token (thường là chương VIP chưa mở khoá) thì dừng và báo, không tự mua.
   */
  WN.define('autonext', function (WN) {
    var PREFETCH_BEFORE_END = 60; // giây trước khi hết chương thì tải ngầm chương sau
    var PREFETCH_MAX_AGE = 5 * 60 * 1000; // bản tải sẵn quá 5 phút thì tải lại (token có thể hết hạn)
    var busy = false;
    var prefetch = null;
    var swaps = 0;
    var audio = WN.audio();

    audio.onended = onEnded; // thay handler của trang (bấm link chương sau, tải lại trang)
    audio.addEventListener('timeupdate', maybePrefetch);
    window.addEventListener('click', onPanelNavClick, true);
    window.addEventListener('popstate', function () {
      if (swaps) location.reload();
    });
    WN.setNavigator(navigate);

    return {
      goTo: goTo,
      state: function () { return { busy: busy, swaps: swaps, prefetch: prefetch ? prefetch.url : null }; }
    };

    function onEnded() {
      WN.updatePlayButton();
      if (!WN.autonextOn()) return;
      var url = WN.navUrl('next');
      if (!url) {
        WN.notify('Đã hết chương.');
        return;
      }
      goTo(url, { autoplay: true, auto: true });
    }

    function maybePrefetch() {
      if (busy || !WN.autonextOn()) return;
      if (!isFinite(audio.duration) || audio.duration - audio.currentTime > PREFETCH_BEFORE_END) return;
      var url = WN.navUrl('next');
      if (!url) return;
      if (prefetch && prefetch.url === url && Date.now() - prefetch.at < PREFETCH_MAX_AGE) return;
      prefetch = { url: url, at: Date.now(), promise: WN.fetchChapter(url) };
      prefetch.promise.catch(function (e) { WN.warn('autonext', 'tải ngầm chương sau lỗi', e); });
    }

    // dir: 'next' | 'prev'. Audio chưa nạp thì tải trang chương đó như bình thường.
    function navigate(dir, opts) {
      var url = WN.navUrl(dir);
      if (!url) {
        WN.notify(dir === 'next' ? 'Đã hết chương.' : 'Không có chương trước.');
        return false;
      }
      if (busy) return true;
      if (!window.loaded) {
        location.href = url;
        return true;
      }
      var autoplay = typeof opts.autoplay === 'boolean' ? opts.autoplay : !audio.paused || audio.ended;
      goTo(url, { autoplay: autoplay, auto: false });
      return true;
    }

    // Nút Trước/Tiếp trên bảng audio: chuyển liền mạch khi audio đã nạp.
    function onPanelNavClick(e) {
      var t = e.target;
      var btn = t && t.closest && t.closest('.reader-float-panel__btn[aria-label="Tiếp"], .reader-float-panel__btn[aria-label="Trước"]');
      if (!btn || !window.loaded || busy) return;
      var dir = btn.getAttribute('aria-label') === 'Tiếp' ? 'next' : 'prev';
      if (!WN.navUrl(dir)) return; // để trang tự báo hết chương
      e.preventDefault();
      e.stopImmediatePropagation();
      navigate(dir, {});
    }

    function goTo(url, opts) {
      if (busy) return;
      busy = true;
      var p = prefetch && prefetch.url === url && Date.now() - prefetch.at < PREFETCH_MAX_AGE
        ? prefetch.promise.catch(function () { return null; })
        : Promise.resolve(null);
      p.then(function (ch) {
        return ch && ch.token ? ch : WN.fetchChapter(url);
      }).then(function (ch) {
        if (!ch.token || !ch.hasContent) {
          if (opts.auto) {
            WN.notify('Chương sau chưa nghe được (có thể là chương VIP chưa mở khoá). Đã dừng, không tự mua.');
            return;
          }
          location.href = url;
          return;
        }
        applyChapter(ch);
        WN.emit('chapterchange', WN.chapter());
        return WN.ensureLoaded().then(function () {
          if (opts.autoplay) return WN.play();
          WN.updatePlayButton();
        });
      }).catch(function (e) {
        WN.warn('autonext', 'chuyển chương liền mạch lỗi, tải lại trang', e);
        location.href = url;
      }).then(function () {
        busy = false;
      });
    }

    function applyChapter(ch) {
      var doc = ch.doc;

      ['nav.breadcrumb', '.reader__chapter', '.word-count-container', 'p.storypush'].forEach(function (sel) {
        var cur = document.querySelector(sel);
        var nxt = doc.querySelector(sel);
        if (cur && nxt) cur.replaceWith(document.adoptNode(nxt));
      });

      ['prev', 'next'].forEach(function (rel) {
        var curs = document.querySelectorAll('.reader__actions a[rel="' + rel + '"]');
        var nxts = doc.querySelectorAll('.reader__actions a[rel="' + rel + '"]');
        Array.prototype.forEach.call(curs, function (a, i) {
          var b = nxts[i] || nxts[0];
          if (!b) return;
          ['href', 'disabled', 'title'].forEach(function (attr) {
            if (b.hasAttribute(attr)) a.setAttribute(attr, b.getAttribute(attr));
            else a.removeAttribute(attr);
          });
        });
      });

      var content = WN.content();
      var nc = doc.getElementById('chapter-c');
      content.replaceChildren.apply(content, Array.prototype.slice.call(nc.childNodes).map(function (n) {
        return document.adoptNode(n);
      }));
      ['class', 'style'].forEach(function (attr) {
        if (nc.hasAttribute(attr)) content.setAttribute(attr, nc.getAttribute(attr));
        else content.removeAttribute(attr);
      });
      delete content.dataset.wnfixBuilt;
      delete content.dataset.wnfixHow;
      delete content.dataset.wnfixFor;

      // CSS sắp thứ tự dòng của chương VIP
      Array.prototype.forEach.call(document.querySelectorAll('style'), function (s) {
        if (s.textContent.indexOf('data-banquyen') !== -1) s.remove();
      });
      Array.prototype.forEach.call(doc.querySelectorAll('style'), function (s) {
        if (s.textContent.indexOf('data-banquyen') !== -1) document.head.appendChild(document.adoptNode(s));
      });

      Object.keys(ch.vars).forEach(function (k) { window[k] = ch.vars[k]; });

      document.title = ch.title;
      history.pushState({ wnfix: true }, '', ch.url);
      swaps++;
      prefetch = null;

      window.loaded = false;
      window.timelineData = [];
      window.ttsMap = [];
      window.currentActiveIndex = -1;
      audio.setAttribute('data-token', ch.token);

      var header = document.querySelector('.reader__header');
      if (header) WN.scrollTo(header.getBoundingClientRect().top + window.pageYOffset, false);
    }
  });

  /* ---------- src/follow.js ---------- */
  /*
   * follow.js: (chưa viết, xem .agy/specs/follow.md)
   */
  WN.define('follow', function (WN) {
    return {};
  });

  /* ---------- src/speed.js ---------- */
  /*
   * speed.js: (chưa viết, xem .agy/specs/speed.md)
   */
  WN.define('speed', function (WN) {
    return {};
  });

  /* ---------- src/recover.js ---------- */
  /*
   * recover.js: (chưa viết, xem .agy/specs/recover.md)
   */
  WN.define('recover', function (WN) {
    return {};
  });

  /* ---------- src/tap-to-listen.js ---------- */
  /*
   * tap-to-listen.js: chạm giữ ngắn vào một dòng trong nội dung chương để nghe từ đầu dòng đó.
   *
   * Tránh kích hoạt nhầm khi người dùng đang cuộn, vừa chạm để dừng cú vuốt cuộn, di ngón tay,
   * giữ lâu để bôi đen chữ, hoặc chạm vào link/nút/banner quảng cáo.
   */
  WN.define('tapToListen', function (WN) {
    var DEFAULT_HOLD_MS = 100;
    var MAX_HOLD_MS = 1000;
    var MAX_MOVE_PX = 10;
    var MAX_SCROLL_PX = 2;
    var SCROLL_COOLDOWN_MS = 250;
    var FLASH_MS = 450;

    var IGNORE_SEL = 'a, button, input, select, textarea, label, [role="button"], [onclick], [contenteditable], #panel-tts, .bastorypush, ins, iframe';
    var INLINE_TAGS = {
      ABBR: 1, B: 1, BR: 1, CITE: 1, CODE: 1, EM: 1, FONT: 1, I: 1,
      MARK: 1, Q: 1, S: 1, SMALL: 1, SPAN: 1, STRONG: 1, SUB: 1, SUP: 1, TIME: 1, U: 1
    };

    var active = null;
    var lastScrollAt = 0;
    var flashEl = null;
    var flashTimer = 0;
    var passiveOpts = { passive: true };

    WN.css(
      'tapToListen',
      '#chapter-c .tts-line{transition:background-color 0.2s ease}' +
      '#chapter-c .wnfix-tap{background-color:rgba(255,213,79,0.35)!important;border-radius:3px;transition:background-color 0.2s ease}'
    );

    document.addEventListener('pointerdown', onPointerDown, passiveOpts);
    document.addEventListener('pointermove', onPointerMove, passiveOpts);
    document.addEventListener('pointerup', onPointerUp, passiveOpts);
    document.addEventListener('pointercancel', onPointerCancel, passiveOpts);
    window.addEventListener('scroll', onScroll, passiveOpts);

    WN.on('chapterchange', function () {
      active = null;
      clearFlash();
    });

    return {
      tapAt: function (node) {
        return WN.seekToLine(node, { play: true, user: true });
      }
    };

    function getHoldMs() {
      var v = WN.setting('tapToListen.holdMs');
      return typeof v === 'number' ? v : DEFAULT_HOLD_MS;
    }

    function onScroll() {
      try {
        // Script tự cuộn (theo dòng đang đọc) không phải người dùng cuộn: không huỷ lần chạm.
        if (WN.isAutoScrolling()) {
          if (active) active.auto = true;
          return;
        }
        lastScrollAt = Date.now();
        active = null;
      } catch (e) {
        WN.error('tapToListen', e);
      }
    }

    function onPointerDown(e) {
      try {
        if (!e.isPrimary) {
          // Ngón thứ hai chạm vào (ví dụ phóng to/thu nhỏ): huỷ lần chạm đang theo dõi.
          active = null;
          return;
        }
        active = null;
        if (e.pointerType === 'mouse' && e.button !== 0) return;

        var now = Date.now();
        // Tránh kích hoạt khi người dùng chạm để dừng cú vuốt cuộn quán tính.
        if (now - lastScrollAt <= SCROLL_COOLDOWN_MS) return;
        if (!isValidTarget(e.target)) return;

        active = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          at: now,
          scrollY: window.pageYOffset,
          auto: WN.isAutoScrolling(),
          target: e.target
        };
      } catch (err) {
        WN.error('tapToListen', err);
      }
    }

    function onPointerMove(e) {
      try {
        if (!active || e.pointerId !== active.id) return;
        var dx = e.clientX - active.x;
        var dy = e.clientY - active.y;
        if (dx * dx + dy * dy > MAX_MOVE_PX * MAX_MOVE_PX) active = null;
      } catch (err) {
        WN.error('tapToListen', err);
      }
    }

    function onPointerCancel(e) {
      try {
        if (active && e.pointerId === active.id) active = null;
      } catch (err) {
        WN.error('tapToListen', err);
      }
    }

    function onPointerUp(e) {
      try {
        if (!active || !e.isPrimary || e.pointerId !== active.id) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;

        var st = active;
        active = null;

        var dur = Date.now() - st.at;
        if (dur < getHoldMs() || dur > MAX_HOLD_MS) return;

        var dx = e.clientX - st.x;
        var dy = e.clientY - st.y;
        if (dx * dx + dy * dy > MAX_MOVE_PX * MAX_MOVE_PX) return;

        if (!st.auto && Math.abs(window.pageYOffset - st.scrollY) > MAX_SCROLL_PX) return;
        if (hasSelection()) return;

        // Dựng map dòng trước (nếu audio chưa nạp) rồi tìm text node tại điểm chạm.
        WN.lines();
        var node = nodeFromPoint(e.clientX, e.clientY, e.target, st.target);
        var idx = WN.lineOf(node);
        if (idx < 0) return;

        var item = WN.map()[idx];
        if (item && item.el) flashLine(item.el);

        WN.log('tapToListen', 'dòng', idx);
        WN.seekToLine(node, { play: true, user: true });
      } catch (err) {
        WN.error('tapToListen', err);
      }
    }

    function isValidTarget(target) {
      var content = WN.content();
      if (!content || !target) return false;
      var el = target.nodeType === 1 ? target : target.parentElement;
      if (!el || !content.contains(el)) return false;
      if (WN.isUi(el)) return false;
      if (el.closest && el.closest(IGNORE_SEL)) return false;

      // Loại thẻ khối không phải dòng nằm trong #chapter-c (banner, quảng cáo...).
      for (var cur = el; cur && cur !== content; cur = cur.parentElement) {
        if (
          (cur.classList && cur.classList.contains('tts-line')) ||
          cur.hasAttribute('data-wnfix-line') ||
          cur.hasAttribute('data-banquyen')
        ) {
          break;
        }
        var tag = cur.tagName;
        if (tag !== 'P' && !INLINE_TAGS[tag]) return false;
      }
      return true;
    }

    function hasSelection() {
      var sel = window.getSelection && window.getSelection();
      if (!sel || sel.isCollapsed) return false;
      return !!sel.toString().trim();
    }

    function nodeFromPoint(x, y, fallback, downTarget) {
      var node = null;
      // Khi chữ nằm thẳng trong #chapter-c, e.target là cả #chapter-c nên cần lấy text node tại điểm chạm.
      if (typeof document.caretPositionFromPoint === 'function') {
        var pos = document.caretPositionFromPoint(x, y);
        if (pos && pos.offsetNode) node = pos.offsetNode;
      }
      if (!node && typeof document.caretRangeFromPoint === 'function') {
        var range = document.caretRangeFromPoint(x, y);
        if (range && range.startContainer) node = range.startContainer;
      }
      if (node && WN.lineOf(node) >= 0) return node;
      if (fallback && WN.lineOf(fallback) >= 0) return fallback;
      if (downTarget && WN.lineOf(downTarget) >= 0) return downTarget;
      return node || fallback || downTarget;
    }

    function flashLine(el) {
      clearFlash();
      flashEl = el;
      el.classList.add('wnfix-tap');
      flashTimer = setTimeout(clearFlash, FLASH_MS);
    }

    function clearFlash() {
      if (flashTimer) {
        clearTimeout(flashTimer);
        flashTimer = 0;
      }
      if (flashEl) {
        flashEl.classList.remove('wnfix-tap');
        flashEl = null;
      }
    }
  });

  /* ---------- src/resume.js ---------- */
  /*
   * resume.js: (chưa viết, xem .agy/specs/resume.md)
   */
  WN.define('resume', function (WN) {
    return {};
  });

  /* ---------- src/mediasession.js ---------- */
  /*
   * mediasession.js: (chưa viết, xem .agy/specs/mediasession.md)
   */
  WN.define('mediasession', function (WN) {
    return {};
  });

  WN.start();
})();
