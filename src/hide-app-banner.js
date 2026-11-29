/*
 * hide-app-banner.js: ẩn bảng quảng cáo "Tải ngay ứng dụng / Đọc truyện online" (#wnAppFloatBanner).
 *
 * mbapp.js của trang tạo bảng này trên điện thoại (mỗi phiên một lần), nổi ở đáy màn hình với z-index
 * tối đa nên che bảng nghe audio. CSS của trang ép `#wnAppFloatBanner { display: block !important }` và
 * thẻ <style> đó có thể nằm sau thẻ của script, nên ở đây dùng bộ chọn cụ thể hơn để luôn thắng.
 * Chạy ở mọi trang webnovel.vn (anyPage).
 */
WN.define('hideAppBanner', function (WN) {
  WN.css('hideAppBanner', 'html body a#wnAppFloatBanner{display:none!important}');
  return {};
}, { anyPage: true });
