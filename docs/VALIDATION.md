# Kiểm thử v0.2 — 01/12/2026

## Kết quả thực hiện

| Bộ kiểm tra | Kết quả | Phạm vi |
|---|---|---|
| `python tests/test_studio.py` | 16/16 PASS | CRUD 20 studio, validation, origin/host, media upload, MP4 thật, audio, waveform, trim/dub, ZIP, snapshot, restart và tiến trình |
| `python tests/test_automation.py` | 13/13 PASS | Pairing/CORS, import idempotency, OpenAI schema/refusal, quota rotation, submit mơ hồ, download retry, restart, Page approval và trạng thái publish |
| `node tests/test_extension.cjs` | PASS | JSON-LD Product, lọc ảnh fallback, loại URL ngoài CDN, bỏ trùng URL, chặn trang khác và manifest tối thiểu |
| `npm run check` | PASS | Cú pháp app/connections/service worker/popup JavaScript |
| `python -m py_compile …` và `git diff --check` | PASS | Cú pháp Python và whitespace |

Các bộ Python chạy riêng tiến trình vì mỗi bộ sở hữu database/server tạm. Không dùng unittest discover gộp hai bộ trong cùng tiến trình.

Test MP4 nhiều cảnh dựng video 4 giây với ảnh đỏ và xanh riêng; trích frame ở 0.5s và 2.5s để xác minh ảnh thay đổi đúng cảnh. Đồng thời kiểm tra voice=skipped, visuals=done, compose=done và xuất bản chỉ ở ready khi chưa đăng Page. Một test restart cũ có job thiếu project_id làm lộ lỗi tổng hợp pipeline; đã sửa để bỏ qua record không thuộc dự án và chạy lại 16/16 thành công.

Test provider dùng mock, KHÔNG phải lời gọi tài khoản thật. Không dùng key hoặc token thật, không tạo video có phí và không đăng bài Facebook trong quá trình kiểm thử.

## Giao diện

Đã dùng trình duyệt với bản static preview:

- Tổng quan, Muse Studio, Tài khoản & Kết nối và Đăng Facebook Page hiển thị đúng.
- Truyện → Video có đủ 7 bước theo ảnh tham khảo, style đen–vàng Craftbyte.
- Điền truyện, mở brief ChatGPT, nhập JSON 2 cảnh, lưu bản nháp và xem trạng thái sẵn sàng/chưa chạy.
- Xác minh thay ảnh riêng từng cảnh có control; nút Gemini viết nội dung chỉ xuất hiện khi được cấu hình.
- Bản hosted ghi rõ xem thử; render và kết nối provider cần backend local.

Backend được kiểm thử bằng FastAPI TestClient và FFmpeg. Cloud browser không mở được cổng backend 8080; không coi kiểm tra static preview là kiểm thử giao diện end-to-end với backend. Console có lỗi metadata từ extension điều khiển trình duyệt, không phải JavaScript của ứng dụng.

## Chưa xác minh trên môi trường thật

- Cài đặt và chạy start.bat trên Windows thực tế.
- Cài extension unpacked, quyền Chrome và trích gallery trên phiên Shopee thật. DOM Shopee có thể đổi; chưa bảo đảm bắt toàn bộ gallery hoặc loại mọi ảnh đề xuất.
- OpenAI model/key thực, Muse/useapi account/quota thực, tài nguyên trả về và chất lượng video AI.
- Facebook Page token, quyền Meta app/App Review, upload thật, lịch đăng thật; chưa có OAuth UI.
- Edge TTS trực tiếp, ngôn ngữ/giọng đọc; phụ thuộc dịch vụ.
- Video nhân vật nhất quán, lip sync, longform Muse, stitch nhiều clip và timeline nhiều track chưa triển khai.

Các thử nghiệm trên không đủ để tuyên bố clone hoàn chỉnh iCast hoặc vận hành kênh tự động không giám sát.
