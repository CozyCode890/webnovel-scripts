# webnovel-scripts

Userscript giúp sửa trình phát audio của trang webnovel.vn để nghe truyện ổn định và tiện hơn. Script dùng được trong app Android "Nghe Truyện" (app tự tải và cập nhật script từ repo này) hoặc cài trực tiếp trên trình duyệt bằng trình quản lý userscript.

## Tính năng

- **Chuyển chương liền mạch**: Hết chương thì phát tiếp chương sau ngay trên trang, không tải lại trang (cần bật "Auto play & next" trong bảng audio của trang). Nút Trước/Tiếp cũng chuyển như vậy. Chương chưa mở khoá thì dừng và báo, không tự mua.
- **Tô sáng đúng dòng đang đọc**: Sửa lỗi tô sáng chạy trước giọng đọc một dòng.
- **Tự nạp lại khi audio bị đứng và nghe lại từ đầu câu**: Audio đang phát mà không chạy tiếp thì nạp lại đúng chỗ đó, lấy token mới nếu cần. Bấm phát lại sau khi bị ngắt hoặc dừng lâu thì đọc lại từ đầu dòng đang đọc.
- **Chạm giữ dòng để nghe từ dòng đó**: Chạm giữ ngắn vào một dòng thì audio nhảy tới đầu dòng đó.
- **Tự cuộn theo dòng đang đọc**: Tự cuộn theo dòng đang phát. Khi bạn tự cuộn tay, script ngừng tự cuộn và hiện nút "Về dòng đang đọc".
- **Menu tốc độ kiểu YouTube**: Số to, nút −/+, thanh kéo 0.5x–2.5x và nút chọn nhanh. Dùng chung một tốc độ cho mọi truyện.
- **Nhớ vị trí đang nghe**: Mỗi truyện nhớ chương, giây và dòng đang nghe. Mở lại đúng chương thì cuộn tới dòng đó, bấm Phát là nghe tiếp.
- **Điều khiển trên màn hình khoá (trong trình duyệt)**: Hiện tên chương, tên truyện, "Dòng x/y" và ảnh bìa trên màn hình khoá và thông báo, có nút Phát/Dừng, Chương trước, Chương sau. Trong app Nghe Truyện thì app tự làm phần này.
- **Ẩn quảng cáo "Tải ngay ứng dụng"**: Ẩn bảng quảng cáo app của trang nổi ở đáy màn hình trên điện thoại (che bảng nghe).

> Lưu ý: Bạn cần có tài khoản hội viên của webnovel.vn để nghe audio. Script không lách giới hạn hội viên và không tự mua chương VIP.

### Script đi kèm: Mở khoá chương 0 Xu (`scripts/webnovel-free-open.user.js`)

Ngoài `webnovel-audio.user.js`, repo còn cung cấp userscript độc lập **`webnovel-free-open.user.js`**:

- **Tự động bấm mở khoá chương miễn phí 0 Xu**: Khi mở chương bị khoá có nút mở khoá miễn phí (`0 Xu`), script tự bấm mở khoá mà **không bật** công tắc tự mua chương của trang.
- **Không bao giờ mua chương VIP có phí**: Nếu chương yêu cầu trả phí (xu > 0) hoặc cần đăng nhập, script bỏ qua hoàn toàn.
- **Chạy độc lập hoặc song song với `webnovel-audio.user.js`**:
  - Khi mở trực tiếp chương 0 Xu, `webnovel-audio` tự nhận biết sau khi mở khoá tại chỗ để khởi tạo trình phát và tô sáng dòng.
  - Khi chuyển chương liền mạch (`autonext`) gặp chương 0 Xu, hai script phối hợp mở khoá miễn phí rồi phát tiếp (chương VIP có phí vẫn dừng an toàn).

## Link cài

### 1. Sửa trình phát audio (`webnovel-audio.user.js`)

Mở trực tiếp: [https://raw.githubusercontent.com/CozyCode890/webnovel-scripts/main/scripts/webnovel-audio.user.js](https://raw.githubusercontent.com/CozyCode890/webnovel-scripts/main/scripts/webnovel-audio.user.js)

Hoặc sao chép link dưới đây:

```text
https://raw.githubusercontent.com/CozyCode890/webnovel-scripts/main/scripts/webnovel-audio.user.js
```

### 2. Tự mở khoá chương 0 Xu (`webnovel-free-open.user.js`)

Mở trực tiếp: [https://raw.githubusercontent.com/CozyCode890/webnovel-scripts/main/scripts/webnovel-free-open.user.js](https://raw.githubusercontent.com/CozyCode890/webnovel-scripts/main/scripts/webnovel-free-open.user.js)

Hoặc sao chép link dưới đây:

```text
https://raw.githubusercontent.com/CozyCode890/webnovel-scripts/main/scripts/webnovel-free-open.user.js
```

## Cài trên điện thoại Android (Firefox + Violentmonkey)

1. Cài **Firefox** từ Google Play.
2. Trong Firefox, chạm menu **⋮** → **Tiện ích bổ sung (Add-ons)** → tìm **Violentmonkey** → bấm **Thêm** → bấm **Thêm** lần nữa để xác nhận. *(Hoặc mở `addons.mozilla.org` và tìm Violentmonkey.)*
3. Mở link cài ở mục trên bằng Firefox. Violentmonkey sẽ hiện trang cài, bạn bấm **Cài đặt (Install)**.
4. Mở một chương truyện trên `webnovel.vn` (đã đăng nhập tài khoản hội viên) rồi bấm nút nghe.
5. Nếu bấm Phát mà không có tiếng hoặc chuyển chương bị dừng: chạm biểu tượng ổ khoá hoặc cái khiên cạnh thanh địa chỉ → **Cài đặt trang (Site settings)** → **Tự động phát (Autoplay)** → chọn **Cho phép âm thanh và video**.
6. Để nghe khi tắt màn hình: mở **Cài đặt Android** → **Ứng dụng** → **Firefox** → **Pin** → chọn **Không hạn chế**. *(Tên mục có thể khác tuỳ hãng máy, như "Tối ưu hoá pin" hoặc "Quản lý pin".)*
7. Cập nhật: Violentmonkey tự kiểm tra bản mới (mặc định mỗi ngày). Nếu muốn cập nhật ngay, hãy mở Violentmonkey và chạm biểu tượng kiểm tra cập nhật.

## Cài trên máy tính (Tampermonkey hoặc Violentmonkey)

1. Cài tiện ích **Tampermonkey** hoặc **Violentmonkey** cho trình duyệt Chrome, Edge hoặc Firefox.
2. Mở link cài ở trên rồi bấm **Install**.
3. Nếu dùng Chrome bản mới với Tampermonkey, bạn có thể cần bật **Allow User Scripts** (hoặc **Developer mode**) trong trang quản lý tiện ích của Chrome dành cho Tampermonkey.
4. Nếu trước đây từng cài bản cũ **"Webnovel Audio Fix"**, hãy tắt hoặc xoá bản đó đi để tránh xung đột.

## Bật/tắt từng tính năng

- **Trong app Nghe Truyện**: vào màn **Cài đặt** (app tự dựng giao diện từ `settings/webnovel-audio.json`).
- **Trên trình duyệt**: mở Console của trang chương truyện và chạy lệnh, ví dụ:
  - Tắt tự cuộn: `__wnaudio.setSetting('follow.enabled', false)` rồi tải lại trang.
  - Đưa về mặc định: `__wnaudio.setSetting('follow.enabled')` rồi tải lại trang.
  - Danh sách khoá cài đặt nằm ở `settings/webnovel-audio.json`.
  - Cài đặt được lưu trong `localStorage['wnfix.settings']`.

## Dữ liệu script lưu trong trình duyệt

Các dữ liệu dưới đây được lưu trong `localStorage` của trang `webnovel.vn` (phục vụ cho app và người viết code):

- `wnfix.settings`: object ánh xạ từ khoá cài đặt sang giá trị đang chọn.
- `wnfix.speed`: dạng `{ "v": 1.35, "page": "1.25" }` lưu tốc độ đang dùng; `page` là giá trị gần nhất có trong ô chọn tốc độ của trang mà script ghi vào `tts_speed` của trang (trang chỉ chấp nhận `0.75`, `1`, `1.25`, `1.5`).
- `wnfix.resume`: lưu vị trí đang nghe theo từng truyện với định dạng cố định:

```json
{
  "v": 1,
  "stories": {
    "35": {
      "storyId": 35,
      "slug": "luan-hoi-nhac-vien",
      "story": "Luân Hồi Nhạc Viên",
      "chapter": 2,
      "chapId": 149097,
      "title": "Chương 2: Liệp sát giả",
      "url": "https://webnovel.vn/luan-hoi-nhac-vien/chuong-2/",
      "time": 123.4,
      "line": 17,
      "lines": 90,
      "cover": "https://cdn.webnovel.vn/img/....webp",
      "at": 1764400000000
    }
  }
}
```

- Khoá trong `stories`: `String(storyId)`; không có `storyId` thì dùng `slug`. Không có cả hai thì không lưu.
- `time`: giây (1 chữ số thập phân); `line`: chỉ số dòng bắt đầu từ 0; `lines`: số dòng của chương; `at`: `Date.now()` lúc ghi. Các trường lấy từ `WN.chapter()`.
- Giữ tối đa 200 truyện: quá thì xoá các truyện có `at` cũ nhất.
- Dữ liệu đọc lên sai dạng (không phải object, `v` khác 1) thì coi như rỗng.

## Cho người phát triển

### Cấu trúc thư mục

| Đường dẫn | Vai trò |
|---|---|
| `src/` | Mã nguồn lõi (`core.js`), thông tin phát hành (`meta.json`) và các module tính năng |
| `docs/core.md` | Tài liệu API lõi `WN` dùng chung cho các module |
| `settings/` | Định nghĩa các mục cài đặt dạng JSON (như `settings/webnovel-audio.json`, `settings/webnovel-free-open.json`) |
| `scripts/` | Thư mục chứa file userscript đã build (file sinh ra) |
| `index.json` | File danh mục script để app đọc (file sinh ra) |
| `tools/build.py` | Script ghép `src/` thành `scripts/*.user.js` và tạo `index.json` |
| `tools/watch_site.py` | Script kiểm tra thay đổi code trên webnovel.vn |
| `watch/state.json` | Lưu trạng thái theo dõi trang web cho `watch_site.py` |
| `.github/workflows/watch-site.yml` | Workflow GitHub Actions chạy kiểm tra web hằng ngày |

### Build và phát hành

- Sửa code ở trong thư mục `src/`, không sửa trực tiếp file trong `scripts/` hay `index.json`.
- Chạy `python tools/build.py` ở thư mục gốc repo để ghép script và cập nhật `index.json`.
- Chạy `python tools/build.py --check` để kiểm tra file sinh ra đã khớp với `src/` chưa.
- Tăng `version` trong `src/meta.json` mỗi lần phát hành để Violentmonkey và app nhận bản mới.

### Định dạng `index.json` (app đọc)

- `schema`: số phiên bản định dạng của `index.json`; `repo`, `branch`: repo và nhánh chứa script.
- `scripts[]`: danh sách script, mỗi phần tử gồm:
  - `id`, `name`, `version`, `description`: lấy từ `src/meta.json`.
  - `path`: đường dẫn tương đối tới file script trong repo.
  - `url`: URL raw đầy đủ để tải file script.
  - `sha256`: mã băm SHA-256 của đúng file script.
  - `size`: dung lượng file script (byte).
  - `minApp`: phiên bản giao thức cầu nối với app; app cũ hơn mức này sẽ bỏ qua bản cập nhật.
  - `settings`: toàn bộ nội dung của `settings/webnovel-audio.json`.

### Định dạng `settings/*.json`

- `schema`: số phiên bản định dạng file cài đặt.
- `id`: định danh script tương ứng.
- `items[]`: danh sách các mục cài đặt, mỗi mục gồm:
  - `key`: tên khoá duy nhất.
  - `type`: kiểu dữ liệu (`bool`, `int`, `enum`, `string`).
  - `default`: giá trị mặc định.
  - `label`: tên hiển thị của mục cài đặt.
  - `help`: mô tả chi tiết (tuỳ chọn).
  - `min`, `max`, `unit`: giới hạn và đơn vị (dùng cho kiểu số).
  - `options`: danh sách lựa chọn dạng `[{ "value": ..., "label": "..." }]` (dùng cho kiểu `enum`).
  - `parent`: khoá `bool` mà mục này phụ thuộc; chỉ hiển thị khi khoá cha đang bật.

### Theo dõi thay đổi từ web

Job `.github/workflows/watch-site.yml` chạy mỗi ngày để kiểm tra trang web; nếu web đổi code thì tự động mở issue trên repo.

---

Dự án cá nhân, không liên quan tới webnovel.vn.
