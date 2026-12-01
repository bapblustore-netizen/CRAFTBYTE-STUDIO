# craftbyte Studio · Shopee Capture

1. Giải nén extension ZIP. Chrome → `chrome://extensions` → bật Chế độ nhà phát triển → Tải tiện ích đã giải nén → chọn thư mục có manifest.json.
2. Chạy `start.bat` của craftbyte Studio. Mở `http://127.0.0.1:8080/#accounts`, bấm Lấy mã ghép nối.
3. Mở trang chi tiết sản phẩm tại shopee.vn, bấm extension → Đọc sản phẩm Shopee.
4. Chọn 1–20 ảnh, kiểm tra tên/giá, nhập link affiliate của bạn. Ảnh không đảm bảo đều là gallery sản phẩm nếu trang không cung cấp JSON-LD; luôn xem lại lựa chọn.
5. Tải ảnh đã chọn dùng trình tải Chrome. Gửi vào studio tải bytes ảnh từ CDN rồi nhập các cảnh vào backend localhost. Chrome hỏi quyền từng hostname CDN và localhost khi cần.
6. Mở Thư viện dự án trong studio → Cập nhật. Mở sản phẩm, tạo kịch bản OpenAI hoặc brief ChatGPT, chọn giọng rồi dựng MP4. Muse là đường tạo clip AI riêng.

Chỉ đọc tab khi bấm nút. Không đọc cookie, mật khẩu hoặc token Shopee. Không vượt CAPTCHA/đăng nhập. Giới hạn gửi 10 MB/ảnh, 40 MB/tổng. Không tự rút gọn link affiliate, không tự khẳng định giá khuyến mãi. JSON-LD và DOM có thể thay đổi; nếu không tìm thấy ảnh hãy tải ảnh bằng tay rồi dùng Upload trong studio.

Mã ghép nối lưu trong chrome.storage.local trên profile Chrome, không đồng bộ đám mây. Có nút Xóa mã trong extension, Thu hồi mã cũ trong studio. Nguồn ảnh được lưu cùng URL sản phẩm. Dùng ảnh và nội dung mà bạn được phép khai thác.

Chưa cài extension và thử trên phiên Shopee thật trong lần bàn giao này. Kiểm thử trích xuất bằng fixture, quyền manifest, chặn URL sai và nhập multipart vào backend được ghi tại docs/VALIDATION.md.

Bản web: mở Studio web từ popup, đăng nhập cùng cửa sổ Chrome, chọn ảnh Shopee rồi bấm Gửi vào Studio web. Tài khoản đang đăng nhập sở hữu ảnh và kịch bản. Không cần chạy Python hoặc ghép mã localhost.
