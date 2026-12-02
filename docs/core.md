# Lõi `WN` (src/core.js)

Mọi module dùng chung đối tượng `WN` do `src/core.js` tạo. File này là interface chốt; đổi interface thì
sửa cả file này.

## Cách ghép

`tools/build.py` ghép `src/core.js` rồi các module theo `modules` trong `src/meta.json`, bọc trong một hàm:

```js
(function () {
  'use strict';
  var WN_META = {...};      // id, version, minApp (từ src/meta.json)
  var WN_SETTINGS = {...};  // nguyên nội dung settings/webnovel-audio.json
  /* src/core.js */  var WN = (function () { ... })();
  /* src/highlight.js */ WN.define('highlight', function (WN) { ... });
  ...
  WN.start();
})();
```

- Một module là một file `src/<tên>.js`, chỉ chứa một lời gọi `WN.define(...)`. Biến của module để trong
  hàm `init`, không tạo biến toàn cục.
- Cú pháp: như `src/core.js` (`var`, `function`, không dùng arrow function, `let`/`const`, template string,
  class, async/await). Chạy trên Firefox Android, Chrome và Android WebView mới.
- `WN.start()` chạy ngay các module `anyPage` ở mọi trang. Các module còn lại chỉ chạy ở trang chương (có
  `#chapter-c`): lõi chờ trang có `#audio1`, `loadAudio`, `buildTTSMap`,
  jQuery (tối đa 5 giây), rồi gọi `init` của từng module theo thứ tự, mỗi module trong `try/catch` riêng
  (một module lỗi không làm hỏng module khác; lỗi ghi vào `WN.errors`). Nếu trang có `#click-to-show`
  (kể cả khi chưa có `#chapter-c` hoặc trình phát chưa sẵn sàng), lõi gọi `watchLockedChapter()` để tự
  khởi tạo/cập nhật khi chương được mở khoá tại chỗ.
- Sau khi các module chạy xong, lõi bọc `window.loadAudio` và `window.buildTTSMap` (đang dùng) để phát sự kiện.
- Gỡ lỗi: `window.__wnaudio` là `WN`; `WN.modules.<tên>` là giá trị `init` trả về; `WN.logs`, `WN.errors`.

## Module

| Hàm | Ý nghĩa |
|---|---|
| `WN.define(name, init, opts?)` | Khai báo module. `init(WN)` chạy một lần, trả về API (tuỳ chọn). `opts.gate`: danh sách khoá cài đặt kiểu bool, module chạy khi ít nhất một khoá bật; mặc định `[name + '.enabled']`. `opts.anyPage`: chạy ngay khi `WN.start()` ở mọi trang webnovel.vn (trước khi kiểm trang chương), không được dùng audio hay map dòng. |

## Cài đặt

| Hàm | Ý nghĩa |
|---|---|
| `WN.setting(key)` | Giá trị cài đặt. Thứ tự: `window.WNApp.settings[key]` (trong app) → `localStorage['wnfix.settings']` (JSON object) → `default` trong `settings/webnovel-audio.json`. Giá trị sai kiểu hoặc ngoài `min`/`max` bị bỏ qua. |
| `WN.setSetting(key, value)` | Ghi vào `localStorage['wnfix.settings']` (`undefined` = xoá). Có tác dụng từ lần tải trang sau. |
| `WN.app` | `window.WNApp` lúc khởi động (`null` khi chạy bằng Violentmonkey/Tampermonkey). |

## Sự kiện

`WN.on(name, fn)` trả về hàm huỷ; `WN.off(name, fn)`; `WN.emit(name, data)`. Lỗi trong `fn` được bắt và ghi log.

| Sự kiện | `data` | Khi nào |
|---|---|---|
| `ready` | `{}` | chỉ ở trang chương: trình phát đã sẵn sàng và các module trang chương đã chạy `init` (không phát ở trang thường; module `anyPage` không nhận được sự kiện này) |
| `line` | `{index, prev, count}` | dòng đang đọc đổi. `index = -1` khi audio chưa nạp. Báo theo `timeupdate`, `seeked`, `emptied`, `loadedmetadata` và mỗi khung hình khi trang hiện (khi tắt màn hình chỉ còn `timeupdate`, khoảng 4 lần/giây). |
| `mapbuilt` | `{count}` | `buildTTSMap` vừa dựng lại map dòng (audio nạp xong, đổi cỡ chữ, `WN.lines()`). |
| `chapterchange` | kết quả `WN.chapter()` | module autonext vừa thay nội dung sang chương khác (URL đã đổi, audio chưa nạp). |
| `userseek` | `{index}` | người dùng chọn nghe từ một dòng (`WN.seekToLine(..., {user: true})`), báo ngay khi gọi, trước khi audio nạp xong (chỉ số có thể đổi sau khi map dựng lại). |
| `loadstart` / `streamready` | `{}` | `loadAudio` của trang bắt đầu / nạp xong playlist. |
| `error` | `{tag, error}` | `WN.error` được gọi. |

`WN.onFrame(fn)`: gọi `fn({audio, playing, t, line})` mỗi khung hình (`requestAnimationFrame`), trả về hàm huỷ.
Không chạy khi tab ẩn hoặc tắt màn hình.

## Trang, chương

| Hàm | Ý nghĩa |
|---|---|
| `WN.audio()` | `#audio1` (cùng một thẻ suốt phiên, kể cả sau khi chuyển chương liền mạch) |
| `WN.content()` | `#chapter-c` |
| `WN.chapter()` | `{storyId, story, slug, number, chapId, title, url, cover}` từ biến của trang (`story_id`, `sname`, `slug`, `cnumber`, `chap_id`), `.reader__chapter`, `meta[property="og:image"]`. Số thiếu là `null`. |
| `WN.navUrl('next' \| 'prev')` | URL chương sau/trước, `null` nếu không có |
| `WN.go(dir, opts?)` | chuyển chương. Module autonext bật: liền mạch (không tải lại trang). Không thì tải trang chương đó; riêng khi "Auto play & next" đang bật thì chỉ tải khi chương đó có token (trang chương VIP chưa mở khoá vừa tải sẽ tự bật mở khoá, tức tự mua). `opts.autoplay`: phát sau khi chuyển (mặc định: nếu đang phát). |
| `WN.setNavigator(fn)` | (chỉ autonext) đăng ký `fn(dir, opts)` cho `WN.go` |
| `WN.autonextOn()` | công tắc "Auto play & next" (`#autonext`) của trang đang bật |
| `WN.fetchChapter(url, timeoutMs?)` | `Promise<{url, doc, title, token, hasContent, vars}>`: tải trang chương có cookie; `token = null` khi chương chưa nghe được; quá `timeoutMs` (mặc định 20 s) thì huỷ và báo lỗi |
| `WN.readPageVars(doc)` | biến chương trong script inline của `doc` |

## Dòng và thời gian

`window.ttsMap = [{el, start, end}]` (giây) do `buildTTSMap` dựng. Trước khi audio nạp, map rỗng.

| Hàm | Ý nghĩa |
|---|---|
| `WN.map()` | `window.ttsMap` (mảng, có thể rỗng) |
| `WN.lineCount()` | số dòng trong map |
| `WN.lineAt(t, map?)` | chỉ số dòng chứa giây `t`; trước dòng đầu → 0, sau dòng cuối → dòng cuối; map rỗng → -1 |
| `WN.currentLine()` | `WN.lineAt(audio.currentTime)` |
| `WN.lines()` | mảng phần tử dòng; map rỗng thì dựng trước (chưa có timeline, số dòng có thể đổi sau khi audio nạp) |
| `WN.lineOf(node)` | chỉ số dòng chứa `node` (phần tử hoặc text node), -1 nếu không thuộc dòng nào |
| `WN.scrollToLine(i, smooth)` | cuộn để dòng `i` nằm ở `WN.followPosition()` từ trên xuống (qua `WN.scrollTo`) |
| `WN.scrollTo(y, smooth)` | **mọi lần script tự cuộn trang phải gọi hàm này** (không gọi `window.scrollTo` trực tiếp); kẹp `y` trong trang |
| `WN.isAutoScrolling()` | đang có cuộn do script gây ra (150 ms sau `WN.scrollTo`, 1 giây nếu cuộn mượt). Sự kiện `scroll` lúc này không phải người dùng cuộn. |
| `WN.followPosition()` | cài đặt `follow.position` / 100 (mặc định 0.33) |

## Audio

| Hàm | Ý nghĩa |
|---|---|
| `WN.hasToken()` | `#audio1[data-token]` có token dùng được |
| `WN.isLoaded()` | `window.loaded` và audio có thời lượng |
| `WN.isLoading()` | `loadAudio` của trang đang chạy (chưa quá 20 giây) |
| `WN.ensureLoaded(timeoutMs?)` | `Promise`: nạp stream nếu cần (gọi `loadAudio` của trang, không phát), xong khi có metadata và map. Lỗi: `Error('notoken')`, `Error('timeout')`, `Error('noaudio')`, `Error('chapterchange')` (đổi chương trong lúc chờ). |
| `WN.play()` | nạp nếu cần, đặt `playbackRate = WN.speed()`, phát. `Promise<boolean>`, không reject; bị chặn tự phát thì tự báo. |
| `WN.pause()` | dừng |
| `WN.seek(t)` | tua tới giây `t` (chỉ khi đã nạp), trả `boolean` |
| `WN.seekToLine(target, opts?)` | tua tới đầu dòng. `target`: chỉ số dòng hoặc node trong dòng. `opts.play`: phát sau khi tua. `opts.user`: báo `userseek`. Nạp audio nếu cần. Có lần gọi mới hơn hoặc đổi chương trong lúc nạp thì lần cũ bỏ (trả `false`). `Promise<boolean>`, không reject. |
| `WN.speed()` | tốc độ ở `#speed` (hoặc `localStorage.tts_speed`), mặc định 1 |
| `WN.updatePlayButton()` | vẽ lại nút Phát/Dừng của trang |

## Giao diện, tiện ích

| Hàm | Ý nghĩa |
|---|---|
| `WN.css(id, text)` | thẻ `<style id="wnfix-css-<id>">`, gọi lại thì thay nội dung |
| `WN.el(tag, className?, text?)` | tạo phần tử giao diện của script (có thuộc tính `data-wnfix-ui`) |
| `WN.isUi(node)` | `node` nằm trong giao diện của script |
| `WN.notify(msg, type?)` | toast của trang; `type`: `'success'`, `'warning'` (mặc định), `'error'` |
| `WN.store.get(key, def)` / `.set(key, value)` / `.remove(key)` | `localStorage` dạng JSON, có `try/catch` |
| `WN.log(tag, ...)`, `WN.warn(tag, ...)`, `WN.error(tag, err)` | log có tiền tố `[wnfix:<tag>]`, lưu 300 dòng gần nhất ở `WN.logs` |
| `WN.waitFor(cond, timeoutMs, done)` | gọi `done(true)` khi `cond()` đúng (kiểm mỗi 100 ms), `done(false)` khi quá giờ |

## Trang webnovel.vn (tts.js) cần biết

- Biến toàn cục (thuộc tính của `window`, gán lại được): `currentAudio`, `loaded`, `ttsMap`, `timelineData`,
  `currentActiveIndex`, `autoScrollPaused`, `smoothScrollRAF`. Hàm: `buildTTSMap`, `loadAudio(onReady)`,
  `getAudioUrl`, `smoothAutoScroll`, `rebuildTTSMapDelayed`, `updatePlayButton`, `saveSettings`, `toast(type, msg)`.
  Trang gọi các hàm này bằng tên trần nên gán `window.x = ...` là trang dùng bản mới.
- `#speed` là `<select>` chỉ có 4 giá trị `0.75`, `1`, `1.25`, `1.5`. Trang đặt `audio.playbackRate =
  parseFloat($('#speed').val())` khi khởi động, khi bấm Phát, khi nạp metadata. `saveSettings()` ghi
  `localStorage.tts_speed = $('#speed').val()` và `tts_autonext`. **Nếu `tts_speed` là giá trị không có trong
  `<select>`, lần tải trang sau `val()` trả `null`, `playbackRate = NaN` ném lỗi và trang hỏng phần audio.**
- `loadAudio` tải playlist (`#EXT-X-TIMELINE` = thời lượng từng dòng), huỷ hls cũ, `pause()` và làm trống
  `<audio>`, rồi gắn hls.js; xong thì `loaded = true` và gọi `onReady`. Lỗi tải chỉ ghi console, `onReady`
  không được gọi.
- Trang tự cuộn bằng vòng `smoothAutoScroll` (requestAnimationFrame, dòng đang đọc ở 35% màn hình), dừng 3 giây
  khi chạm/cuộn (`autoScrollPaused`). Vòng gọi lại chính nó qua tên toàn cục.
- Khi mở trang mà "Auto play & next" đang bật, trang tự nạp và phát; nếu có nút `#chapterAutoLoad` (chương VIP
  chưa mở khoá) trang tự bấm bật nó. Script không bao giờ bấm nút này.

## Giao thức hoà hợp (Harmony Protocol)

Giao thức dùng chung giúp nhiều script/công cụ trên `webnovel.vn` phối hợp mà không xung đột:

1. **Lớp 1 — Cô lập ngữ cảnh iframe & khoá chống chạy trùng**:
   - `data-wn-unlock-iframe` (thuộc tính trên `<html>` / tên iframe): đánh dấu iframe ngầm dùng cho thao tác mở khoá để các script khác không tự chạy thừa bên trong iframe đó.
   - `data-wn-unlock-lock`: khoá chống mở khoá trùng cùng lúc cho một chương giữa các thành phần khác nhau.
2. **Lớp 2 — Báo trạng thái tác vụ nền (`wn.harmony.bg_busy`)**:
   - `localStorage['wn.harmony.bg_busy']`, thuộc tính `data-wn-bg-busy` trên `document.documentElement` và sự kiện `wn:bg-busy-change` trên `document` thông báo khi có tác vụ nền đang bận, giúp script tự động mở khoá tạm nhường thay vì gửi request chồng chéo.
3. **Lớp 3 — Tự động nhận biết mở khoá tại chỗ (`watchLockedChapter` trong `src/core.js`)**:
   - Khi trang chương có `#click-to-show`, `watchLockedChapter()` đăng ký lắng nghe sự kiện `wn:chapter-unlocked` trên `document` và gắn `MutationObserver` nhẹ trên `document.body || document.documentElement`.
   - Khi `#click-to-show` biến mất và `#chapter-c` có nội dung (hoặc nhận sự kiện `wn:chapter-unlocked`), `refreshAfterUnlock()` chạy với cờ chống tái nhập:
     - Nếu lõi chưa cài (`!installed`): chờ tối đa 8 giây cho `#audio1`, `loadAudio`, `buildTTSMap`, `jQuery`; gọi `WN.fetchChapter(location.href)` nếu thiếu `data-token`, gán `data-token` và biến trang, rồi gọi `install()` và dọn observer/listener.
     - Nếu lõi đã cài (`installed`): bỏ qua nếu `autonext` đã chuyển chương hoặc audio đã nạp đủ; nếu cần thì gọi `WN.fetchChapter(location.href)` cập nhật `data-token`/biến trang, đặt `window.loaded = false`, gọi `buildTTSMap()`, phát `WN.emit('chapterchange', WN.chapter())` và dọn observer/listener.
4. **Lớp 4 — Cầu nối `autonext` (`window.__wnUnlock` / `window.__wnFreeOpen`)**:
   - Script mở khoá miễn phí công bố API trên `window.__wnUnlock` và `window.__wnFreeOpen` (gồm `unlockFreeUrl(url, opts)` và tuỳ chọn `isAudioBridgeEnabled()`).
   - Khi `autonext.js` gặp chương sau thiếu `token`/`hasContent` nhưng `ch.doc` có `#click-to-show` và cầu nối sẵn sàng, `autonext.js` gọi `window.__wnUnlock.unlockFreeUrl(url, { source: 'autonext', auto })`.
   - Chỉ khi nhận được `{ status: 'unlocked' }` và tải lại `WN.fetchChapter(url)` có đủ `token` + `hasContent`, `autonext.js` mới chuyển chương liền mạch. Mọi trạng thái khác (`'paid'`, `'login'`, `'disabled'`, `'error'`) hoặc lỗi bất ngờ đều đi về nhánh dừng an toàn (không bao giờ tự mua chương VIP).
